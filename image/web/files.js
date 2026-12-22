/* Opening, keeping, and saving. The file that was opened is never changed: a project in this folder is the working copy, and finished files are new ones. */
import { packSmart, settle } from "./smart.js";
import { readPsd, writePsd } from "/shared/files/psd.js";
import { state, start, show, shut, opened, here, docOf, changed, layer, insert, commit, place, newCanvas, onChange } from "./model.js";
import { picture } from "./render.js";
import { writePdf } from "./pdf.js";
import { $, el, say, dialog, ask, choice, check, pull, oks, slider, button, icon } from "./ui.js";

export const MODES = { rgb: "RGB Color", cmyk: "CMYK Color", grey: "Grayscale" }, SHORT = { rgb: "RGB", cmyk: "CMYK", grey: "Gray" };
const NUMBER = { 1: "grey", 3: "rgb", 4: "cmyk" }, BIGGEST = 16384;
export const SIZE_MOST = BIGGEST;
async function send(path, body) { const answer = await fetch(path, body instanceof Blob || body instanceof Uint8Array ? { method: "PUT", body } : { method: "POST", body: JSON.stringify(body || {}) }), data = await answer.json(); if (!answer.ok) throw new Error(data.error || "Something went wrong."); return data; }
export const post = send;
const plain = name => name.replace(/\.[^.]+$/, "");
const blob = (canvas, type, quality) => new Promise((done, fail) => canvas.toBlob(b => b ? done(b) : fail(new Error("This picture is too large for this format.")), type, quality));

/* ---------- a window over the page while something takes long ---------- */
export async function wait(text, work) {
  $("waitText").textContent = text; const timer = setTimeout(() => { $("wait").hidden = false; }, 180); await new Promise(r => setTimeout(r, 20));
  try { return await work(); } finally { clearTimeout(timer); $("wait").hidden = true; }
}

/* ---------- the working copy. Every tab has its own `keep` ---------- */
const status = () => { const k = here()?.keep; $("saved").textContent = k?.status || ""; };
const mark = (keep, text) => { keep.status = text; status(); };
/** Has it changed since it was opened or saved as a file? */
export const loose = entry => docOf(entry).version !== entry.keep.file;
function begin(doc, name, project = null, extra = {}) {
  doc.name = name; doc.version ||= 1; const keep = { id: project, dirty: false, busy: null, timer: null, took: 0, version: doc.version, file: project ? -1 : doc.version, status: project ? "Saved" : "", ...extra }; start(doc, { keep }); status();
  if (!project) touch();
}
export function touch(entry = here()) { const { keep } = entry; keep.dirty = true; mark(keep, "Not saved yet"); clearTimeout(keep.timer); keep.timer = setTimeout(() => store(entry), Math.min(20000, Math.max(1800, keep.took * 3))); }
onChange(what => { const now = here(); if (what === "doc") status(); if (!["live", "sel", "doc", "view", "tabs"].includes(what) && now?.keep && state.doc.version !== now.keep.version) { now.keep.version = state.doc.version; touch(); } });
/** Write the project of a tab. Two at once would be waste, so the second waits for the first. */
export async function store(entry = here()) {
  const keep = entry?.keep; if (!keep) return true;
  if (keep.busy) { await keep.busy; if (!keep.dirty) return true; }
  if (!keep.dirty) return true;
  clearTimeout(keep.timer); keep.dirty = false; mark(keep, "Saving");
  keep.busy = (async () => {
    const began = performance.now(), doc = docOf(entry);
    try {
      const mode = NUMBER[doc.keep?.colorMode] === doc.mode ? doc.mode : "rgb"; // print colors only when the file came with them, because each way there and back loses a little
      const bytes = await writePsd({ ...await packSmart(doc), mode }), k = Math.min(1, 420 / Math.max(doc.width, doc.height)), small = newCanvas(doc.width * k, doc.height * k), c = small.getContext("2d");
      c.fillStyle = "#fff"; c.fillRect(0, 0, small.width, small.height); c.drawImage(picture(doc, { scale: k }), 0, 0, small.width, small.height);
      const id = keep.id, made = await send("/api/note", { ...(id ? { id } : {}), name: doc.name, width: doc.width, height: doc.height, mode: doc.mode }); keep.id = made.id;
      await send(`/api/projects/${made.id}/picture.psd`, bytes); await send(`/api/projects/${made.id}/small.jpg`, await blob(small, "image/jpeg", .85));
      if (!keep.dirty) mark(keep, "Saved"); return true;
    } catch (error) { keep.dirty = true; mark(keep, "Not saved"); say(`Your work could not be saved. ${error.message}`, "Try again", () => store(entry)); return false; }
    finally { keep.took = performance.now() - began; }
  })();
  const good = await keep.busy; keep.busy = null; return good;
}
export const storeAll = async () => (await Promise.all(opened.map(e => store(e)))).every(Boolean);
addEventListener("beforeunload", e => { if (opened.some(o => o.keep.dirty || o.keep.busy)) { storeAll(); e.preventDefault(); } });
/** Close a tab. The picture stays in the app, under Open Recent. */
export async function close(entry = here()) { if (!entry) return; document.dispatchEvent(new Event("leaving")); if (await store(entry) || await ask("Your work is not saved", "The last changes would be lost.", "Close anyway")) shut(entry); }

export async function openProject(p) {
  const there = opened.find(e => e.keep.id === p.id); if (there) return show(there);
  await wait("Opening", async () => { const doc = await readPsd(new Uint8Array(await (await fetch(`/api/projects/${p.id}/picture.psd`)).arrayBuffer())); doc.mode = p.mode; doc.notes = []; await settle(doc); begin(doc, p.name, p.id); }).catch(e => say(e.message));
}
export const list = async () => (await fetch("/api/projects")).json();
export async function projects() {
  let all = await list();
  await dialog("All pictures in this app", close => {
    const grid = el("div", { class: "cards" }), fill = () => grid.replaceChildren(...all.map(p => el("div", { class: "card" + (here()?.keep.id === p.id ? " on" : "") },
      el("button", { type: "button", class: "face", onclick: () => { close(); openProject(p); } }, p.small ? el("img", { src: `/api/projects/${p.id}/small.jpg?${p.saved}`, alt: "" }) : el("span", { class: "blank" }), el("b", {}, p.name), el("small", {}, `${p.width} × ${p.height}, ${MODES[p.mode] || "RGB"}`), el("small", {}, new Date(p.saved * 1000).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }))),
      !opened.some(e => e.keep.id === p.id) && button("trash", `Delete ${p.name}`, async () => { if (await ask(`Delete "${p.name}"?`, "The project is removed from this computer. Finished images stay.", "Delete")) { await send("/api/delete", { id: p.id }); all = all.filter(q => q !== p); fill(); } }))));
    fill();
    return [el("div", { class: "row" }, el("button", { type: "button", class: "primary", onclick: () => { close(); create(); } }, "New"), el("button", { type: "button", class: "plain", onclick: () => { close(); choose(); } }, "Open"), el("button", { type: "button", class: "plain", onclick: () => send("/api/folder") }, "Finished images folder")), all.length ? grid : el("p", {}, "Nothing here yet. Everything you open or start is kept here by itself.")];
  }, { class: "wide" });
}

/* ---------- new ---------- */
const SIZES = { Photo: [["Default", 2100, 1500, 300, "rgb"], ["Portrait, 2 × 3 in", 600, 900, 300, "rgb"], ["Landscape, 6 × 4 in", 1800, 1200, 300, "rgb"], ["10 × 15 cm", 1181, 1772, 300, "rgb"]],
  Print: [["A4", 2480, 3508, 300, "cmyk"], ["A5", 1748, 2480, 300, "cmyk"], ["A6", 1240, 1748, 300, "cmyk"], ["A3", 3508, 4961, 300, "cmyk"], ["Letter", 2550, 3300, 300, "cmyk"]],
  "Art and Illustration": [["Square", 1080, 1080, 72, "rgb"], ["Portrait 4:5", 1080, 1350, 72, "rgb"], ["Story 9:16", 1080, 1920, 72, "rgb"], ["Poster, 50 × 70 cm", 5906, 8268, 300, "cmyk"]], Web: [["Large, 1920 × 1080", 1920, 1080, 72, "rgb"], ["Common, 1366 × 768", 1366, 768, 72, "rgb"], ["Small, 1280 × 720", 1280, 720, 72, "rgb"]] };
/** Lengths. A size in pixels, shown in another unit. */
export const UNITS = { px: ["Pixels", () => 1, 0], in: ["Inches", dpi => dpi, 3], cm: ["Centimeters", dpi => dpi / 2.54, 2], mm: ["Millimeters", dpi => dpi / 25.4, 1], pt: ["Points", dpi => dpi / 72, 1] };
export const measure = (v, unit, dpi) => +(v / UNITS[unit][1](dpi)).toFixed(UNITS[unit][2]);
export async function create() {
  const s = { name: `Untitled-${opened.length + 1}`, w: 2100, h: 1500, dpi: 300, mode: "rgb", back: "white", unit: "px" };
  const good = await dialog("New Document", close => {
    const name = el("input", { value: s.name, "aria-label": "Name", class: "long" }), number = label => el("input", { type: "number", min: 0, step: "any", "aria-label": label }), w = number("Width"), h = number("Height"), dpi = number("Resolution"), grid = el("div", { class: "cards sizes" }), modes = el("div"), unit = el("div");
    const show = () => { w.value = measure(s.w, s.unit, s.dpi); h.value = measure(s.h, s.unit, s.dpi); dpi.value = s.dpi; modes.replaceChildren(pull(Object.entries(MODES), s.mode, v => { s.mode = v; }, "Color Mode")); unit.replaceChildren(pull(Object.entries(UNITS).map(([k, u]) => [k, u[0]]), s.unit, v => { s.unit = v; show(); }, "Unit")); };
    name.addEventListener("input", () => { s.name = name.value.trim() || "Untitled"; }); w.addEventListener("input", () => { s.w = +w.value * UNITS[s.unit][1](s.dpi); }); h.addEventListener("input", () => { s.h = +h.value * UNITS[s.unit][1](s.dpi); });
    dpi.addEventListener("input", () => { const to = +dpi.value; if (!(to >= 1)) return; if (s.unit !== "px") { s.w *= to / s.dpi; s.h *= to / s.dpi; } s.dpi = to; });
    const fill = kind => grid.replaceChildren(...SIZES[kind].map(([n, a, b, d, mode]) => el("button", { type: "button", class: "card face", onclick: e => { Object.assign(s, { w: a, h: b, dpi: d, mode }); show(); for (const c of grid.children) c.classList.toggle("on", c === e.currentTarget); } }, el("span", { class: "blank" }, el("i", { style: `aspect-ratio:${a}/${b};${a > b ? "width:54px" : "height:54px"}` })), el("b", {}, n), el("small", {}, `${a} × ${b} px @ ${d} ppi`)))); fill("Photo"); show();
    return el("div", { class: "fresh" }, el("div", {}, choice(Object.fromEntries(Object.keys(SIZES).map(k => [k, k])), "Photo", fill, "Kind"), grid), el("div", { class: "form" }, el("small", {}, "PRESET DETAILS"), name, el("label", {}, "Width", el("div", { class: "row" }, w, unit)), el("label", {}, "Height", h), el("label", {}, "Resolution, pixels per inch", dpi), el("label", {}, "Color Mode", modes), el("label", {}, "Background Contents", pull([["white", "White"], ["black", "Black"], ["second", "Background Color"], ["none", "Transparent"]], s.back, v => { s.back = v; }, "Background Contents")), oks(close, "Create")));
  }, { class: "wide" });
  if (!good) return;
  const width = Math.max(1, Math.min(BIGGEST, Math.round(s.w) || 1)), height = Math.max(1, Math.min(BIGGEST, Math.round(s.h) || 1)), canvas = newCanvas(width, height), c = canvas.getContext("2d");
  if (s.back !== "none") { c.fillStyle = { white: "#fff", black: "#000", second: state.second }[s.back]; c.fillRect(0, 0, width, height); }
  begin({ width, height, dpi: Math.max(1, s.dpi || 72), mode: s.mode, layers: [layer(s.back === "none" ? { name: "Layer 1" } : { name: "Background", canvas })], angle: 120, notes: [], keep: {} }, s.name);
}

/* ---------- open ---------- */
export const ACCEPT = ".psd,.psb,.pdf,.ai,image/png,image/jpeg,image/webp,image/gif,image/bmp,image/avif,image/svg+xml";
export function choose(add = false) { const input = el("input", { type: "file", accept: ACCEPT, multiple: true }); input.addEventListener("change", () => take([...input.files], add)); input.click(); }
/** Files from the file window, from the clipboard, or dropped on the page. */
export async function take(files, add = false) {
  for (const file of files) {
    try { if (/\.abr$/i.test(file.name)) { await (await import("./brushes.js")).importBrushes(file); continue; } const doc = await read(file); if (!doc) continue; if (add && state.doc) join(doc, plain(file.name)); else { begin(doc, plain(file.name) || "Picture"); if (doc.notes.length) dialog("About this file", close => [...doc.notes.map(n => el("p", {}, n)), el("p", {}, "The file itself stays as it is. You work on a copy."), el("div", { class: "row end" }, el("button", { type: "button", class: "primary", autofocus: true, onclick: () => close() }, "OK"))]); } }
    catch (error) { console.warn(error); say(error.message); }
  }
}
async function read(file) {
  const head = new Uint8Array(await file.slice(0, 1024).arrayBuffer()), first = String.fromCharCode(...head);
  if (first.startsWith("8BPS")) return wait(`Opening ${file.name}`, async () => { const doc = await readPsd(new Uint8Array(await file.arrayBuffer())); small(doc.width, doc.height); return settle(doc); });
  if (first.includes("%PDF-") || /\.(pdf|ai|eps)$/i.test(file.name)) return pages(file);
  return wait(`Opening ${file.name}`, async () => {
    let shown;
    if (/svg/.test(file.type)) { shown = new Image(); shown.src = URL.createObjectURL(file); await shown.decode().catch(() => { throw new Error("This picture could not be read."); }); } else shown = await createImageBitmap(file).catch(() => { throw new Error("This kind of file cannot be opened here."); });
    small(shown.width, shown.height); const canvas = newCanvas(shown.width, shown.height); canvas.getContext("2d").drawImage(shown, 0, 0);
    return { width: canvas.width, height: canvas.height, dpi: 72, mode: "rgb", angle: 120, notes: [], keep: {}, layers: [layer({ name: plain(file.name) || "Picture", canvas })] };
  });
}
function small(w, h) { if (w > BIGGEST || h > BIGGEST) throw new Error(`This picture is ${w} × ${h} pixels. The largest that fits here is ${BIGGEST} on each side.`); }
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
    const show = async () => { const p = book.pages[s.page - 1]; facts.textContent = `${Math.round(p.width / 72 * s.dpi)} × ${Math.round(p.height / 72 * s.dpi)} pixels`; for (const [i, b] of [...strip.children].entries()) b.classList.toggle("on", i + 1 === s.page); const at = s.page, names = await book.layers(at); if (at === s.page) more.replaceChildren(names.length ? check(`Keep its ${names.length} layers apart`, s.layers, v => { s.layers = v; }, names.map(n => n.name).join(", ").slice(0, 300)) : ""); };
    book.pages.slice(0, 200).forEach((p, i) => strip.append(el("button", { type: "button", class: "card face", onclick: () => { s.page = i + 1; show(); } }, el("span", { class: "blank" }), el("small", {}, book.kind === "ai" ? `Artboard ${i + 1}` : `Page ${i + 1}`))));
    const seen = new IntersectionObserver(entries => entries.forEach(async e => { if (!e.isIntersecting) return; seen.unobserve(e.target); const i = [...strip.children].indexOf(e.target), p = book.pages[i]; try { e.target.querySelector(".blank").replaceWith(await book.draw(i + 1, { dpi: 72 * 200 / Math.max(p.width, p.height), paper: true })); } catch { /* no preview */ } }), { root: null });
    [...strip.children].forEach(c => seen.observe(c)); show();
    return [el("p", {}, book.kind === "ai" ? "It opens as pictures made of pixels. To change its lines and points, use Ahhbode Vector." : "The page opens as a picture made of pixels."), strip, el("h3", {}, "Sharpness"), choice({ 72: "Screen, 72", 150: "Medium, 150", 300: "Print, 300" }, "300", v => { s.dpi = +v; show(); }, "Pixels per inch"), facts, more, check("White paper", s.paper, v => { s.paper = v; }), oks(close, "Open")];
  }, { class: "wide" });
  if (!good) { book.close(); return null; }
  return wait("Drawing the page", async () => {
    const p = book.pages[s.page - 1], names = s.layers ? await book.layers(s.page) : [], layers = [], width = Math.round(p.width / 72 * s.dpi), height = Math.round(p.height / 72 * s.dpi); small(width, height);
    if (s.paper) { const canvas = newCanvas(width, height), c = canvas.getContext("2d"); c.fillStyle = "#fff"; c.fillRect(0, 0, width, height); layers.push(layer({ name: "Paper", canvas })); }
    for (let i = 0; i < Math.max(1, names.length); i++) layers.push(layer({ name: names[i]?.name || `Page ${s.page}`, visible: names[i]?.visible ?? true, canvas: await book.draw(s.page, { dpi: s.dpi, layer: names.length ? i : null }) }));
    book.close(); return { width, height, dpi: s.dpi, mode: "rgb", angle: 120, notes: [], keep: {}, layers };
  });
}
/** Another picture as a layer of this one. Many layers become a group. */
export function join(doc, name) {
  const { doc: now } = state, k = Math.min(1, now.width / doc.width, now.height / doc.height), node = doc.layers.length === 1 ? doc.layers[0] : layer({ name, kind: "group", blend: "pass through", open: false, children: doc.layers });
  if (doc.layers.length === 1) node.name = name;
  insert(node); place(node, [k, 0, 0, k, Math.round((now.width - doc.width * k) / 2), Math.round((now.height - doc.height * k) / 2)]); commit("Place Embedded");
}

/* ---------- finished files ---------- */
const KINDS = { psd: ["Photoshop (PSD)", "All layers, for Photoshop and other programs."], pdf: ["PDF", "For print shops and for reading."], png: ["PNG", "Sharp, and can be see-through."], jpg: ["JPEG", "Small. Good for photos."], webp: ["WebP", "Very small, for the web."] };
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
  if (kind === "psd") return new Blob([await writePsd({ ...await packSmart(doc), mode, composite: picture({ ...doc, mode }) })], { type: TYPES.psd });
  if (kind === "pdf") return writePdf(doc, { mode, layers, paper, title: doc.name });
  return sized(await blob(picture({ ...doc, mode: mode === "grey" ? "grey" : "rgb" }, { paper: paper || kind === "jpg" }), TYPES[kind], quality / 100), kind, doc.dpi);
}
const write = async (handle, made) => { const w = await handle.createWritable(); await w.write(made); await w.close(); };
/** Save: into the same file as last time. The first time, and with `anew`, a window asks for the kind of file and the place. */
export async function save(anew) {
  const entry = here(), to = entry?.keep.to; if (!entry) return; document.dispatchEvent(new Event("leaving"));
  if (anew || !to) return saveAs("Save As", ["psd", "pdf"].includes(to?.kind) ? to.kind : "psd");
  try { const { version } = state.doc; await wait("Saving", async () => write(to.handle, await finished({ ...to, mode: ["psd", "pdf"].includes(to.kind) ? state.doc.mode : to.mode }))); entry.keep.file = version; changed("tabs"); say(`Saved as ${to.handle.name}.`); } catch (error) { console.warn(error); say(`It could not be saved there. ${error.message}`, "Save As", () => save(true)); }
}
export const exportAs = () => saveAs("Export As", localStorage.imageKind in KINDS ? localStorage.imageKind : "png");
/** One click: a PNG in the folder for finished images. */
export async function quick() { try { const answer = await wait("Saving", async () => send(`/api/finished/${encodeURIComponent(state.doc.name + ".png")}`, await finished({ kind: "png", mode: state.doc.mode }))); say(`Saved as ${answer.name}.`, "Show it", () => send("/api/folder")); } catch (error) { say(error.message); } }
async function saveAs(title, kind) {
  const entry = here(), { doc } = state, s = { kind, mode: doc.mode, quality: 90, layers: true, paper: false };
  await dialog(title, close => {
    const name = el("input", { value: doc.name, "aria-label": "File name", class: "long" }), more = el("div");
    const go = async place => {
      const called = name.value.trim() || doc.name, file = `${called}.${s.kind}`; if (title === "Export As") localStorage.imageKind = s.kind; let handle;
      if (place) try { handle = await showSaveFilePicker({ suggestedName: file, types: [{ description: KINDS[s.kind][0], accept: { [TYPES[s.kind]]: [`.${s.kind}`] } }] }); } catch { return; }
      close(); const { version } = state.doc;
      try { await wait("Saving", async () => { const made = await finished(s); if (handle) await write(handle, made); const { name } = handle || await send(`/api/finished/${encodeURIComponent(file)}`, made); say(`Saved as ${name}.`, handle ? null : "Show it", () => send("/api/folder"));
        if (title === "Save As") { entry.keep.file = version; if (handle && (s.kind === "psd" || doc.layers.length < 2)) entry.keep.to = { ...s, handle }; /* layers never go lost with Ctrl+S */ if (handle && docOf(entry) === doc) { doc.name = plain(name); touch(entry); } changed("tabs"); } }); }
      catch (error) { console.warn(error); say(error.message); }
    };
    const show = () => more.replaceChildren(...[el("small", {}, KINDS[s.kind][1]), el("label", { class: "line" }, "Color", ["psd", "pdf"].includes(s.kind) ? pull(Object.entries(MODES), s.mode, v => { s.mode = v; }, "Color") : pull([["rgb", "RGB Color"], ["grey", "Grayscale"]], s.mode === "grey" ? "grey" : "rgb", v => { s.mode = v; }, "Color")),
      ["psd", "pdf"].includes(s.kind) ? el("small", {}, "CMYK uses the profile ISO Coated v2 (FOGRA39) for coated paper, or the one the opened file came with.") : el("small", {}, "Screens show RGB. For a print shop, choose PDF or Photoshop."),
      s.kind === "pdf" && check("Layers", s.layers, v => { s.layers = v; }, "Kept apart where a PDF can show them the same way"), ["jpg", "webp"].includes(s.kind) && slider("Quality", [10, 100, 90, 1, "%"], s.quality, v => { s.quality = v; }),
      ["png", "pdf", "webp"].includes(s.kind) && check("White paper behind it", s.paper, v => { s.paper = v; })].filter(Boolean));
    show();
    return [el("label", { class: "line" }, "File name", name), el("label", { class: "line" }, "Format", pull(Object.entries(KINDS).map(([k, [n]]) => [k, n]), s.kind, v => { s.kind = v; show(); }, "Format")), more, el("div", { class: "row end" }, el("button", { type: "button", class: "plain", onclick: () => go(false) }, "Put in Finished images"), el("span", { class: "gap" }), el("button", { type: "button", class: "plain", onclick: () => close() }, "Cancel"), window.showSaveFilePicker && el("button", { type: "button", class: "primary", onclick: () => go(true) }, title === "Save As" ? "Save" : "Export"))];
  });
}
/** Print it at its real size. */
export async function print() {
  const { doc } = state, file = URL.createObjectURL(await finished({ kind: "png", mode: doc.mode, paper: true })), w = doc.width / doc.dpi, h = doc.height / doc.dpi, frame = el("iframe", { class: "paper" }); document.body.append(frame);
  const page = frame.contentDocument; page.head.append(Object.assign(page.createElement("style"), { textContent: `@page{size:${w}in ${h}in;margin:0}body{margin:0}img{display:block;width:${w}in;height:${h}in}` })); page.title = doc.name;
  const img = page.createElement("img"); img.src = file; page.body.append(img); await img.decode(); frame.contentWindow.addEventListener("afterprint", () => { frame.remove(); URL.revokeObjectURL(file); }); frame.contentWindow.print();
}
