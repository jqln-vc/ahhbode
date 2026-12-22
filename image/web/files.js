/* Opening, keeping, and saving. The file that was opened is never changed: a project in this folder is the working copy, and finished files are new ones. */
import { readPsd, writePsd } from "/shared/files/psd.js";
import { state, start, layer, insert, commit, place, newCanvas, onChange } from "./model.js";
import { picture } from "./render.js";
import { writePdf } from "./pdf.js";
import { $, el, say, dialog, ask, choice, toggle, slider, button } from "./ui.js";

export const MODES = { rgb: "RGB", cmyk: "CMYK", grey: "Grayscale" };
const NUMBER = { 1: "grey", 3: "rgb", 4: "cmyk" }, BIGGEST = 16384;
async function send(path, body) { const answer = await fetch(path, body instanceof Blob || body instanceof Uint8Array ? { method: "PUT", body } : { method: "POST", body: JSON.stringify(body || {}) }), data = await answer.json(); if (!answer.ok) throw new Error(data.error || "Something went wrong."); return data; }
export const post = send;
const plain = name => name.replace(/\.[^.]+$/, "");
const blob = (canvas, type, quality) => new Promise((done, fail) => canvas.toBlob(b => b ? done(b) : fail(new Error("This picture is too large for this format.")), type, quality));

/* ---------- a window over the page while something takes long ---------- */
export async function wait(text, work) {
  $("waitText").textContent = text; const timer = setTimeout(() => { $("wait").hidden = false; }, 180); await new Promise(r => setTimeout(r, 20));
  try { return await work(); } finally { clearTimeout(timer); $("wait").hidden = true; }
}

/* ---------- the working copy ---------- */
const keep = { id: null, dirty: false, busy: null, timer: null, took: 0 };
const status = text => { $("saved").textContent = text; };
function begin(doc, name, project = null) {
  keep.id = project; keep.dirty = false; clearTimeout(keep.timer);
  doc.name = name; keep.version = doc.version; start(doc); document.dispatchEvent(new Event("doc-opened")); status(project ? "Saved" : "");
  if (!project) touch();
}
export function touch() { keep.dirty = true; status("Not saved yet"); clearTimeout(keep.timer); keep.timer = setTimeout(store, Math.min(20000, Math.max(1800, keep.took * 3))); }
onChange(what => { if (!["live", "sel", "doc", "view"].includes(what) && state.doc && state.doc.version !== keep.version) { keep.version = state.doc.version; touch(); } });
/** Write the project. Two at once would be waste, so the second waits for the first. */
export async function store() {
  if (keep.busy) { await keep.busy; if (!keep.dirty) return true; }
  if (!state.doc || !keep.dirty) return true;
  clearTimeout(keep.timer); keep.dirty = false; status("Saving");
  keep.busy = (async () => {
    const began = performance.now(), { doc } = state;
    try {
      const mode = NUMBER[doc.keep?.colorMode] === doc.mode ? doc.mode : "rgb"; // print colors only when the file came with them, because each way there and back loses a little
      const bytes = await writePsd({ ...doc, mode }), k = Math.min(1, 420 / Math.max(doc.width, doc.height)), small = newCanvas(doc.width * k, doc.height * k), c = small.getContext("2d");
      c.fillStyle = "#fff"; c.fillRect(0, 0, small.width, small.height); c.drawImage(picture(doc, { scale: k }), 0, 0, small.width, small.height);
      const id = keep.id; const made = await send("/api/note", { ...(id ? { id } : {}), name: doc.name, width: doc.width, height: doc.height, mode: doc.mode }); keep.id = made.id;
      await send(`/api/projects/${made.id}/picture.psd`, bytes); await send(`/api/projects/${made.id}/small.jpg`, await blob(small, "image/jpeg", .85));
      if (!keep.dirty) status("Saved"); localStorage.imageLast = made.id; return true;
    } catch (error) { keep.dirty = true; status("Not saved"); say(`Your work could not be saved. ${error.message}`, "Try again", store); return false; }
    finally { keep.took = performance.now() - began; }
  })();
  const good = await keep.busy; keep.busy = null; return good;
}
addEventListener("beforeunload", e => { if (keep.dirty || keep.busy) { store(); e.preventDefault(); } });
/** Before another picture opens. False when the person wants to stay. */
const leave = async () => await store() || await ask("Your work is not saved", "Another picture would replace it on the screen, and the last changes would be lost.", "Open anyway");

async function openProject(p) {
  if (!await leave()) return;
  await wait("Opening", async () => { const doc = await readPsd(new Uint8Array(await (await fetch(`/api/projects/${p.id}/picture.psd`)).arrayBuffer())); doc.mode = p.mode; doc.notes = []; begin(doc, p.name, p.id); localStorage.imageLast = p.id; }).catch(e => say(e.message));
}
export const list = async () => (await fetch("/api/projects")).json();
export async function projects() {
  let all = await list();
  await dialog("Projects", close => {
    const grid = el("div", { class: "cards" }), fill = () => grid.replaceChildren(...all.map(p => el("div", { class: "card" + (p.id === keep.id ? " on" : "") },
      el("button", { type: "button", class: "face", onclick: () => { close(); if (p.id !== keep.id) openProject(p); } }, p.small ? el("img", { src: `/api/projects/${p.id}/small.jpg?${p.saved}`, alt: "" }) : el("span", { class: "blank" }), el("b", {}, p.name), el("small", {}, `${p.width} × ${p.height}, ${MODES[p.mode] || "RGB"}`), el("small", {}, new Date(p.saved * 1000).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }))),
      p.id !== keep.id && button("trash", `Delete ${p.name}`, async () => { if (await ask(`Delete "${p.name}"?`, "The project is removed from this computer. Finished images stay.", "Delete")) { await send("/api/delete", { id: p.id }); all = all.filter(q => q !== p); fill(); } }))));
    fill();
    return [el("div", { class: "row" }, el("button", { type: "button", class: "primary", onclick: () => { close(); create(); } }, "New picture"), el("button", { type: "button", class: "plain", onclick: () => { close(); choose(); } }, "Open a file"), el("button", { type: "button", class: "plain", onclick: () => send("/api/folder") }, "Finished images")), all.length ? grid : el("p", {}, "Nothing here yet. Everything you open or start is kept here by itself.")];
  }, { class: "wide" });
}
export async function last() { const all = await list(), p = all.find(q => q.id === localStorage.imageLast); return p ? openProject(p) : null; }

/* ---------- new ---------- */
const SIZES = { square: ["Square", 1080, 1080, 72], portrait: ["Portrait 4:5", 1080, 1350, 72], story: ["Story 9:16", 1080, 1920, 72], wide: ["Wide 16:9", 1920, 1080, 72], a5: ["A5, print", 1748, 2480, 300], a4: ["A4, print", 2480, 3508, 300], a3: ["A3, print", 3508, 4961, 300] };
export async function create() {
  const s = { name: "Untitled", w: 1080, h: 1080, dpi: 72, mode: "rgb", white: true };
  const good = await dialog("New picture", close => {
    const w = el("input", { type: "number", min: 1, max: BIGGEST, value: s.w, "aria-label": "Width" }), h = el("input", { type: "number", min: 1, max: BIGGEST, value: s.h, "aria-label": "Height" }), dpi = el("input", { type: "number", min: 1, max: 1200, value: s.dpi, "aria-label": "Pixels per inch" }), size = el("small"), modes = el("div");
    const show = () => { s.w = +w.value; s.h = +h.value; s.dpi = +dpi.value; size.textContent = `${(s.w / s.dpi * 2.54).toFixed(1)} × ${(s.h / s.dpi * 2.54).toFixed(1)} cm when printed`; }, mode = () => modes.replaceChildren(choice(MODES, s.mode, v => { s.mode = v; }, "Colors"));
    [w, h, dpi].forEach(i => i.addEventListener("input", show)); show(); mode();
    return [el("div", { class: "chips" }, Object.values(SIZES).map(([name, a, b, d]) => el("button", { type: "button", onclick: () => { w.value = a; h.value = b; dpi.value = d; s.mode = d === 300 ? "cmyk" : "rgb"; mode(); show(); } }, name))),
      el("div", { class: "fields" }, el("label", {}, "Width", w), el("label", {}, "Height", h), el("label", {}, "Pixels per inch", dpi)), size, el("h3", {}, "Colors"), modes, el("small", {}, "RGB for screens, CMYK for a print shop, Grayscale for black and white. You can change it later."),
      toggle("White background", true, v => { s.white = v; }), el("div", { class: "row end" }, el("button", { type: "button", class: "primary", autofocus: true, onclick: () => { show(); close(true); } }, "Start"))];
  });
  if (!good || !await leave()) return;
  const width = Math.max(1, Math.min(BIGGEST, Math.round(s.w) || 1)), height = Math.max(1, Math.min(BIGGEST, Math.round(s.h) || 1)), layers = [];
  if (s.white) { const canvas = newCanvas(width, height), c = canvas.getContext("2d"); c.fillStyle = "#fff"; c.fillRect(0, 0, width, height); layers.push(layer({ name: "Background", canvas })); }
  layers.push(layer({ name: "Layer 1" })); begin({ width, height, dpi: Math.max(1, s.dpi || 72), mode: s.mode, layers, angle: 120, notes: [], keep: {} }, s.name);
}

/* ---------- open ---------- */
export const ACCEPT = ".psd,.psb,.pdf,.ai,image/png,image/jpeg,image/webp,image/gif,image/bmp,image/avif,image/svg+xml";
export function choose(add = false) { const input = el("input", { type: "file", accept: ACCEPT, multiple: add }); input.addEventListener("change", () => take([...input.files], add)); input.click(); }
/** Files from the file window, from the clipboard, or dropped on the page. */
export async function take(files, add = false) {
  for (const file of files) {
    try { const doc = await read(file); if (!doc) continue; if (add && state.doc) join(doc, plain(file.name)); else if (await leave()) { begin(doc, plain(file.name) || "Picture"); if (doc.notes.length) dialog("About this file", close => [...doc.notes.map(n => el("p", {}, n)), el("p", {}, "The file itself stays as it is. You work on a copy."), el("div", { class: "row end" }, el("button", { type: "button", class: "primary", autofocus: true, onclick: () => close() }, "Good"))]); } else return; }
    catch (error) { console.warn(error); say(error.message); }
    if (!add) return;
  }
}
async function read(file) {
  const head = new Uint8Array(await file.slice(0, 1024).arrayBuffer()), first = String.fromCharCode(...head);
  if (first.startsWith("8BPS")) return wait(`Opening ${file.name}`, async () => { const doc = await readPsd(new Uint8Array(await file.arrayBuffer())); check(doc.width, doc.height); return doc; });
  if (first.includes("%PDF-") || /\.(pdf|ai|eps)$/i.test(file.name)) return pages(file);
  return wait(`Opening ${file.name}`, async () => {
    let shown;
    if (/svg/.test(file.type)) { shown = new Image(); shown.src = URL.createObjectURL(file); await shown.decode().catch(() => { throw new Error("This picture could not be read."); }); } else shown = await createImageBitmap(file).catch(() => { throw new Error("This kind of file cannot be opened here."); });
    check(shown.width, shown.height); const canvas = newCanvas(shown.width, shown.height); canvas.getContext("2d").drawImage(shown, 0, 0);
    return { width: canvas.width, height: canvas.height, dpi: 72, mode: "rgb", angle: 120, notes: [], keep: {}, layers: [layer({ name: plain(file.name) || "Picture", canvas })] };
  });
}
function check(w, h) { if (w > BIGGEST || h > BIGGEST) throw new Error(`This picture is ${w} × ${h} pixels. The largest that fits here is ${BIGGEST} on each side.`); }
async function pages(file) {
  const { openPages } = await import("/shared/files/pages.js"); let book, password;
  while (!book) try { book = await wait(`Opening ${file.name}`, async () => openPages(new Uint8Array(await file.arrayBuffer()), password)); } catch (error) {
    if (!error.locked) throw error;
    password = await dialog("This file is locked", close => { const input = el("input", { type: "password", "aria-label": "Password", autofocus: true }); return el("form", { onsubmit: e => { e.preventDefault(); close(input.value); } }, el("p", {}, password === undefined ? "Type its password." : "That password does not fit. Try again."), input, el("div", { class: "row end" }, el("button", { class: "primary" }, "Open"))); });
    if (password === undefined) return null;
  }
  const s = { page: 1, dpi: 300, layers: true, paper: book.kind === "pdf" };
  const good = await dialog(book.kind === "ai" ? "Open Illustrator file" : "Open PDF", close => {
    const strip = el("div", { class: "cards pages" }), facts = el("small"), more = el("div");
    const show = async () => { const p = book.pages[s.page - 1]; facts.textContent = `${Math.round(p.width / 72 * s.dpi)} × ${Math.round(p.height / 72 * s.dpi)} pixels`; for (const [i, b] of [...strip.children].entries()) b.classList.toggle("on", i + 1 === s.page); const at = s.page, names = await book.layers(at); if (at === s.page) more.replaceChildren(names.length ? toggle(`Keep its ${names.length} layers apart`, s.layers, v => { s.layers = v; }, names.map(n => n.name).join(", ").slice(0, 120)) : ""); };
    book.pages.slice(0, 200).forEach((p, i) => strip.append(el("button", { type: "button", class: "card face", onclick: () => { s.page = i + 1; show(); } }, el("span", { class: "blank" }), el("small", {}, book.kind === "ai" ? `Artboard ${i + 1}` : `Page ${i + 1}`))));
    const seen = new IntersectionObserver(entries => entries.forEach(async e => { if (!e.isIntersecting) return; seen.unobserve(e.target); const i = [...strip.children].indexOf(e.target), p = book.pages[i]; try { e.target.querySelector(".blank").replaceWith(await book.draw(i + 1, { dpi: 72 * 200 / Math.max(p.width, p.height), paper: true })); } catch { /* no preview */ } }), { root: null });
    [...strip.children].forEach(c => seen.observe(c)); show();
    return [el("p", {}, book.kind === "ai" ? "It opens as pictures made of pixels. To change its lines and points, use Ahhbode Vector." : "The page opens as a picture made of pixels."), strip, el("h3", {}, "Sharpness"), choice({ 72: "Screen, 72", 150: "Medium, 150", 300: "Print, 300" }, "300", v => { s.dpi = +v; show(); }, "Pixels per inch"), facts, more, toggle("White paper", s.paper, v => { s.paper = v; }), el("div", { class: "row end" }, el("button", { type: "button", class: "primary", autofocus: true, onclick: () => close(true) }, "Open"))];
  }, { class: "wide" });
  if (!good) { book.close(); return null; }
  return wait("Drawing the page", async () => {
    const p = book.pages[s.page - 1], names = s.layers ? await book.layers(s.page) : [], layers = [], width = Math.round(p.width / 72 * s.dpi), height = Math.round(p.height / 72 * s.dpi); check(width, height);
    if (s.paper) { const canvas = newCanvas(width, height), c = canvas.getContext("2d"); c.fillStyle = "#fff"; c.fillRect(0, 0, width, height); layers.push(layer({ name: "Paper", canvas })); }
    for (let i = 0; i < Math.max(1, names.length); i++) layers.push(layer({ name: names[i]?.name || `Page ${s.page}`, visible: names[i]?.visible ?? true, canvas: await book.draw(s.page, { dpi: s.dpi, layer: names.length ? i : null }) }));
    book.close(); return { width, height, dpi: s.dpi, mode: "rgb", angle: 120, notes: [], keep: {}, layers };
  });
}
/** Another picture as a layer of this one. Many layers become a group. */
export function join(doc, name) {
  const { doc: here } = state, k = Math.min(1, here.width / doc.width, here.height / doc.height), node = doc.layers.length === 1 ? doc.layers[0] : layer({ name, kind: "group", blend: "pass through", open: false, children: doc.layers });
  if (doc.layers.length === 1) node.name = name;
  insert(node); place(node, [k, 0, 0, k, Math.round((here.width - doc.width * k) / 2), Math.round((here.height - doc.height * k) / 2)]); commit("Add a picture");
}

/* ---------- finished files ---------- */
const KINDS = { psd: ["Photoshop", "All layers, for Photoshop and other programs."], pdf: ["PDF", "For print shops and for reading."], png: ["PNG", "Sharp, and can be see-through."], jpg: ["JPEG", "Small. Good for photos."], webp: ["WebP", "Very small, for the web."] };
const TYPES = { psd: "image/vnd.adobe.photoshop", pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", webp: "image/webp" };
function crc(bytes) { let c = ~0; for (const b of bytes) { c ^= b; for (let k = 0; k < 8; k++) c = c >>> 1 ^ (c & 1 ? 0xedb88320 : 0); } return ~c >>> 0; }
/** The browser forgets how large a picture is on paper. This writes it into the file. */
async function sized(file, kind, dpi) {
  const raw = new Uint8Array(await file.arrayBuffer());
  if (kind === "jpg" && raw[6] === 0x4a && raw[7] === 0x46) { raw[13] = 1; raw[14] = raw[16] = Math.round(dpi) >> 8; raw[15] = raw[17] = Math.round(dpi) & 255; }
  if (kind === "png") { const chunk = new Uint8Array(21), v = new DataView(chunk.buffer), d = Math.round(dpi / .0254); v.setUint32(0, 9); chunk.set([112, 72, 89, 115], 4); v.setUint32(8, d); v.setUint32(12, d); chunk[16] = 1; v.setUint32(17, crc(chunk.subarray(4, 17))); return new Blob([raw.subarray(0, 33), chunk, raw.subarray(33)], { type: file.type }); }
  return new Blob([raw], { type: file.type });
}
export async function finished({ kind, mode, quality = 90, layers = true, paper = false }) {
  const { doc } = state;
  if (kind === "psd") return new Blob([await writePsd({ ...doc, mode, composite: picture({ ...doc, mode }) })], { type: TYPES.psd });
  if (kind === "pdf") return writePdf(doc, { mode, layers, paper, title: doc.name });
  return sized(await blob(picture({ ...doc, mode: mode === "grey" ? "grey" : "rgb" }, { paper: paper || kind === "jpg" }), TYPES[kind], quality / 100), kind, doc.dpi);
}
export async function save() {
  const { doc } = state, s = { kind: localStorage.imageKind in KINDS ? localStorage.imageKind : "psd", mode: doc.mode, quality: 90, layers: true, paper: false };
  await dialog("Export", close => {
    const name = el("input", { value: doc.name, "aria-label": "Name", class: "long" }), more = el("div");
    const go = async place => {
      const title = name.value.trim() || doc.name, file = `${title}.${s.kind}`; localStorage.imageKind = s.kind; let handle;
      if (place) try { handle = await showSaveFilePicker({ suggestedName: file, types: [{ description: KINDS[s.kind][0], accept: { [TYPES[s.kind]]: [`.${s.kind}`] } }] }); } catch { return; }
      close();
      try { await wait("Saving", async () => { const made = await finished(s); if (handle) { const w = await handle.createWritable(); await w.write(made); await w.close(); say(`Saved as ${handle.name}.`); } else { const answer = await send(`/api/finished/${encodeURIComponent(file)}`, made); say(`Saved as ${answer.name}.`, "Show it", () => send("/api/folder")); } }); }
      catch (error) { console.warn(error); say(error.message); }
    };
    const show = () => more.replaceChildren(...[el("small", {}, KINDS[s.kind][1]), el("h3", {}, "Colors"),
      ["psd", "pdf"].includes(s.kind) ? choice(MODES, s.mode, v => { s.mode = v; }, "Colors") : choice({ rgb: "RGB", grey: "Grayscale" }, s.mode === "grey" ? "grey" : "rgb", v => { s.mode = v; }, "Colors"),
      ["psd", "pdf"].includes(s.kind) ? el("small", {}, "CMYK uses the profile ISO Coated v2 (FOGRA39) for coated paper, or the one the opened file came with.") : el("small", {}, "Screens show RGB. For a print shop, choose PDF or Photoshop."),
      s.kind === "pdf" && toggle("Keep the layers apart", s.layers, v => { s.layers = v; }, "Where the PDF can show them the same way"), ["jpg", "webp"].includes(s.kind) && slider("Quality", [10, 100, 90, 1, "%"], s.quality, v => { s.quality = v; }),
      ["png", "pdf", "webp"].includes(s.kind) && toggle("White paper behind it", s.paper, v => { s.paper = v; })].filter(Boolean));
    show();
    return [el("label", { class: "stack" }, "Name", name), choice(Object.fromEntries(Object.entries(KINDS).map(([k, [n]]) => [k, n])), s.kind, v => { s.kind = v; show(); }, "Format"), more, el("div", { class: "row end" }, window.showSaveFilePicker && el("button", { type: "button", class: "plain", onclick: () => go(true) }, "Choose a place"), el("button", { type: "button", class: "primary", autofocus: true, onclick: () => go(false) }, "Save to Finished images"))];
  });
}
