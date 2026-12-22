"use strict";
/* New drawings, opening files, placing pictures, and saving finished files. */

const HOMES = { "A4": [210, 297], "A4 wide": [297, 210], "A5": [148, 210], "A3": [297, 420], "Square": [210, 210], "Business card": [85, 55] };
const newBoard = (name, w, h, x = 0, more = {}) => ({ id: newId(), name, x: r3(x), y: 0, w: mm(w), h: mm(h), bleed: 0, margin: 0, columns: 1, ...more });
function startNew(name, boards, mode = "rgb") { take(null, { name, mode, artboards: boards, layers: [newLayer("Layer 1")] }); changed(); }
/** Open a drawing in a tab of its own. */
function take(k, drawing) { if (typing) stopTyping(); enter(k, drawing); show2(k, drawing); }
function show2(k, drawing) {
  key = k; doc = drawing; past = []; future = []; sel.clear(); points.clear(); inside = null; layerId = null; pen = null; dirty = false; pending.clear(); for (const id of made.keys()) dropDefs(id); made.clear(); $("art").replaceChildren(); $("defs").replaceChildren(); panelsShown = boardsShown = "";
  if (!doc.layers.length) doc = { ...doc, layers: [newLayer("Layer 1")] }; boardId = doc.artboards[0].id; if (k) localStorage.last = k;
  $("savedText").textContent = "Saved"; $("start").hidden = true; openRows.clear(); if (doc.layers.length === 1) openRows.add(doc.layers[0].id); if (!style.fill?.kind && !past.length) Object.assign(style, { fill: white(), stroke: black(), width: 1, cap: "butt", join: "miter" }); setTool("select"); showAll();
}
/** Pictures need a place on the disk, so the drawing has to be saved once first. */
const settled = async () => { if (!key || dirty) await save(); if (!key) throw new Error("The drawing could not be saved."); };

const openStart = attempt(async () => {
  if (doc && dirty) await save();
  const box = el("div"), pages = (n, w, h, more) => Array.from({ length: n }, (_, i) => newBoard(`Artboard ${i + 1}`, w, h, i * (mm(w) + 40), more));
  const card = (name, text, w, h, fn, cls = "") => { const s = 92 / Math.max(w, h), i = el("i", { className: cls }); i.style.cssText = `width:${w * s}px;height:${h * s}px`; return el("button", { type: "button", className: "card", onclick: fn }, i, el("span", { textContent: name }), el("small", { textContent: text })); };
  box.append(el("h1", {}, el("span", { className: "seal" }), "Ahhbode Vector"),
    el("h2", { textContent: "New file" }), el("div", { className: "cards" }, ...Object.entries(HOMES).map(([n, [w, h]]) => card(n, `${w} x ${h} mm`, w, h, () => startNew("Untitled", [newBoard("Artboard 1", w, h)]))),
      card("Zine", "8 pages, A6, for folding", 210, 148, () => { startNew("Zine", pages(8, 105, 148, { margin: mm(8), bleed: mm(3) }), "cmyk"); doc = inRow({ ...doc, facing: true }); showAll(); draw(); }, "fold2"),
      card("Custom", "Size, artboards, bleed", 160, 200, newDialog)),
    el("div", { className: "open" }, el("button", { type: "button", className: "primary", textContent: "Open a file", onclick: () => pickFiles("open") }), el("p", { textContent: "PDF, Illustrator (AI), Photoshop (PSD), SVG, or a picture. You can also drop a file here. Your original file is never changed." })));
  if (doc) box.append(el("button", { type: "button", className: "icon close", title: "Back to the drawing", ariaLabel: "Back to the drawing", onclick: () => { $("start").hidden = true; } }, icon("close")));
  $("start").replaceChildren(box); $("start").hidden = false;
  const { drawings } = await api("drawings"); if (!drawings.length) return;
  const old = el("div", { className: "cards" }); box.append(el("h2", { textContent: "Recent" }), old);
  for (const d of drawings.slice(0, 60)) { const c = el("div", { className: "card", tabIndex: 0, role: "button", title: d.name }, el("img", { src: `/preview/${d.key}?${Math.round(d.changed)}`, alt: "", loading: "lazy" }), el("span", { textContent: d.name }), el("small", { textContent: new Date(d.changed * 1000).toLocaleString([], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) }), small("trash", "Delete this drawing", () => askYes(`Delete "${d.name}"?`, "The drawing goes away from this list. Files you saved are not touched.", "Delete", attempt(async () => { if (d.key === key) { clearTimeout(saveTimer); dirty = false; doc = null; key = null; current = null; delete localStorage.last; } await api("remove", { key: d.key }); c.remove(); if (!doc) box.querySelector(".close")?.remove(); docs = docs.filter(x => x.key !== d.key); }))));
    const go = attempt(async () => { const there = docs.find(x => x.key === d.key); if (there) { await showDoc(there); $("start").hidden = true; return; } const r = await api("load", { key: d.key }); take(r.key, r.drawing); }); c.onclick = go; c.onkeydown = e => { if (e.key === "Enter" && e.target === c) go(); }; old.append(c); }
});

/* ---- small questions ---- */
function ask(title, value, then) {
  const d = $("asking"), i = el("input", { type: "text", value, ariaLabel: title }), ok = () => { d.close(); then(i.value.trim()); };
  i.onkeydown = e => { if (e.key === "Enter") ok(); }; d.replaceChildren(el("h2", { textContent: title }), i, el("div", { className: "row" }, el("button", { type: "button", className: "text", textContent: "Cancel", onclick: () => d.close() }), el("button", { type: "button", className: "primary", textContent: "OK", onclick: ok }))); d.showModal(); i.select();
}
function askYes(title, text, yes, then) { const d = $("asking"); d.replaceChildren(el("h2", { textContent: title }), el("p", { textContent: text }), el("div", { className: "row" }, el("button", { type: "button", className: "text", textContent: "Cancel", onclick: () => d.close() }), el("button", { type: "button", className: "primary", textContent: yes, onclick: () => { d.close(); then(); } }))); d.showModal(); }

/* ---- opening ---- */
let filesFor = "open";
function pickFiles(what) { filesFor = what; $("files").value = ""; $("files").click(); }
const isPicture = f => /\.(png|jpe?g|webp|tiff?|bmp|gif)$/i.test(f.name) || /^image\/(?!svg)/.test(f.type) && !/photoshop/.test(f.type);
/** Documents open as a drawing of their own. Pictures and SVG go onto the page when there is one. */
const takeFiles = attempt(async (files, where = "place", spot) => {
  const list = [...files], papers = list.filter(f => /\.(pdf|ai|eps|psd|psb)$/i.test(f.name)), rest = list.filter(f => !papers.includes(f)), alone = where === "open" || !doc || !$("start").hidden;
  if (papers.length) { if (papers.length > 1) note("One file is opened at a time."); await openPaper(papers[0]); return; }
  const good = rest.filter(f => isPicture(f) || /\.svg$/i.test(f.name) || f.type === "image/svg+xml"); if (!good.length) return note("This kind of file cannot be opened here. PDF, AI, PSD, SVG, PNG, JPG, WebP, and TIFF work.");
  if (alone) { const f = good[0], svgFile = /svg/i.test(f.name + f.type), size = svgFile ? null : await sizeOf(f); if (doc && dirty) await save(); startNew(f.name.replace(/\.\w+$/, ""), [{ ...newBoard("Artboard 1", 210, 297), ...(size ? { w: size[0], h: size[1] } : {}) }]); }
  for (const f of good) /svg/i.test(f.name + f.type) ? await placeSvg(await f.text(), alone) : await placePicture(f, alone, spot);
});
async function sizeOf(f) { try { const b = await createImageBitmap(f), s = Math.min(1, 1200 / Math.max(b.width, b.height)); return [r3(b.width * s), r3(b.height * s)]; } catch { return null; } }
async function openPaper(file) {
  note(`Opening ${file.name}.`, true); if (doc && dirty) await save();
  if (/\.ps[db]$/i.test(file.name)) return openPsd(file);
  const r = await api("open?name=" + encodeURIComponent(file.name), null, file); take(r.key, { ...r.drawing, from: file.name.split(".").pop().toLowerCase() }); changed();
  note(r.notes.length ? "Open. Please note:\n" + r.notes.join("\n") : "Open. Your original file stays as it is.");
}
const placePicture = async (file, fill, spot) => {
  await settled(); const p = await api("picture?key=" + key, null, file), b = board(), unit1 = p.dpi ? 72 / p.dpi : .75, room = fill ? 1 : .8, s = fill ? Math.min(b.w / p.w, b.h / p.h) : Math.min(unit1, b.w * room / p.w, b.h * room / p.h), w = p.w * s, h = p.h * s, at0 = spot || [b.x + b.w / 2, b.y + b.h / 2];
  const n = { id: newId(), type: "image", name: file.name || "Picture", src: p.src, w: r3(w), h: r3(h), pixels: p.w, m: shift(r3(at0[0] - w / 2), r3(at0[1] - h / 2)), opacity: 1 }; choose([n.id]); setTool("select"); commit(withNew([n]));
};

/** A Photoshop file: every layer becomes an object. The reader is shared with the image editor. */
async function openPsd(file) {
  const { readPsd, rgb } = await import("/shared/files/psd.js"), psd = await readPsd(await file.arrayBuffer()), s = 72 / (psd.dpi || 72), notes = new Set();
  const drawing = { name: file.name.replace(/\.\w+$/, ""), from: "psd", mode: psd.mode, artboards: [{ ...newBoard("Artboard 1", 1, 1), w: r3(psd.width * s), h: r3(psd.height * s) }], layers: [] }; const k = (await api("keep", { drawing })).key; await api("fonts");
  const BLENDS = ["multiply", "screen", "overlay", "darken", "lighten", "color-dodge", "color-burn", "hard-light", "soft-light", "difference", "exclusion", "hue", "saturation", "color", "luminosity"];
  const base = l => { const b = String(l.blend || "normal").replace(/ /g, "-"); if (b !== "normal" && b !== "pass-through" && !BLENDS.includes(b)) notes.add(`The blending "${l.blend}" does not exist here and became normal.`); return { id: newId(), name: l.name, visible: l.visible !== false, locked: false, opacity: r3((l.opacity ?? 1) * (l.fill ?? 1)), ...(BLENDS.includes(b) ? { blend: b } : {}) }; };
  const upload = async (canvas, x, y, l) => { if (!canvas?.width || !canvas.height) return null; const blob = canvas.convertToBlob ? await canvas.convertToBlob() : await new Promise(done => canvas.toBlob(done)); const r = await api("picture?key=" + k, null, blob); return { ...base(l), type: "image", src: r.src, pixels: r.w, w: r3(r.w * s), h: r3(r.h * s), m: shift(r3(x * s), r3(y * s)) }; };
  /** Masks and clipping are worked into the pixels, because pictures here have no masks of their own. */
  const cut = (l, below) => { if (!(l.mask?.on && l.mask.canvas) && !(l.clip && below?.canvas)) return l.canvas; const c = document.createElement("canvas"); c.width = l.canvas.width; c.height = l.canvas.height; const g = c.getContext("2d"); g.drawImage(l.canvas, 0, 0);
    const keep = (m, x, y, outside) => { const t = document.createElement("canvas"); t.width = c.width; t.height = c.height; const h = t.getContext("2d"); if (outside) { h.fillRect(0, 0, t.width, t.height); h.clearRect(x - l.x, y - l.y, m.width, m.height); } h.drawImage(m, x - l.x, y - l.y); g.globalCompositeOperation = "destination-in"; g.drawImage(t, 0, 0); };
    if (l.mask?.on && l.mask.canvas) { keep(l.mask.canvas, l.mask.x, l.mask.y, l.mask.outside); notes.add("Masks are worked into the pictures now."); } if (l.clip && below?.canvas) keep(below.canvas, below.x, below.y); return c; };
  const convert = async list => { const out = []; let below = null;
    for (const l of list) {
      if (!l.clip) below = l; let n = null;
      if (l.effects && Object.keys(l.effects).length) notes.add("Layer effects such as shadows are left out.");
      if (l.kind === "group") n = { ...base(l), type: "group", children: await convert(l.children || []) };
      else if (l.kind === "adjustment") notes.add("Adjustment layers are left out. Open the file in the image editor to work with them.");
      else if (l.kind === "text" && l.text?.text?.trim() && !((l.text.warp || l.text.warped) && l.canvas)) {
        const node = { ...base(l), ...psdText(l, s, rgb) }, r = await api("text", { ...node, key: k }); n = { ...node, ...Object.fromEntries(["d", "bits", "box", "rest", "font", "runs"].filter(x => r[x] != null).map(x => [x, r[x]])) }; notes.add("Text can be edited. It looks different if its font is not on this computer.");
        if (l.text.vertical) notes.add("Vertical text runs from left to right now.");
      } else if (l.kind === "shape" && l.paths?.length && l.paint?.type === "color" && !l.line) n = { ...base(l), type: "path", rule: "evenodd", fill: { rgb: colorText(rgb, l.paint.color) }, stroke: null, shape: psdShape(l.paths, s) };
      else if (l.canvas) n = await upload(cut(l, below), l.x, l.y, l);
      if (l.kind === "text" && (l.text?.warp || l.text?.warped) && n?.type === "image") notes.add("Warped text became a picture, so that it looks the same.");
      if (n) { if (n.type !== "group" && !l.canvas === false && l.kind === "smart") notes.add("Smart objects became pictures."); out.push(n); }
    } return out; };
  const kids = await convert(psd.layers), saved = (psd.paths || []).filter(p => p.paths?.some(q => q.knots?.length)).map(p => ({ id: newId(), name: p.name, type: "path", rule: "evenodd", fill: null, stroke: null, opacity: 1, shape: psdShape(p.paths, s) }));
  drawing.layers = [newLayer(...(kids.length ? ["Photoshop", kids] : ["Layer 1"])), ...(saved.length ? [newLayer("Paths", saved)] : [])]; if (saved.length) notes.add("The saved paths are in the layer \"Paths\". They have no color yet. View > Outline shows them."); for (const t of psd.notes || []) notes.add(t);
  take(k, drawing); changed(); note(notes.size ? "Open. Please note:\n" + [...notes].join("\n") : "Open. Your original file stays as it is.");
}
const psdShape = (paths, s) => paths.filter(p => p.knots?.length).map(p => ({ closed: !p.open, p: p.knots.map(({ points: q }) => [q[2], q[3], q[0], q[1], q[4], q[5]].map(v => r3(v * s))) }));
/** A text of a Photoshop file as a text object. Its styles have nearly the same names there (../shared/files/psd.js). */
function psdText(l, s, rgb) {
  const t = l.text, words = t.text.replace(/\r\n?/g, "\n"), pick2 = (o, names) => Object.fromEntries(names.filter(k => o[k] != null).map(k => [k, o[k]]));
  const letter = o => ({ ...pick2(o, ["autoLeading", "leading", "tracking", "baselineShift", "horizontalScale", "verticalScale", "fauxBold", "fauxItalic", "fontCaps", "fontBaseline", "underline", "strikethrough", "ligatures", "dLigatures", "noBreak"]), ...(o.autoKerning === false ? { kerning: o.kerning || 0 } : {}), fontSize: r3(o.fontSize || 12), font: { name: o.font?.name || "Arial" }, fill: { rgb: colorText(rgb, o.fillColor) } });
  const looks = (t.styleRuns?.length ? t.styleRuns.map(r => ({ n: r.length, s: letter(r.style) })) : [{ n: words.length, s: letter({ ...pick2(t, ["leading", "tracking"]), autoLeading: !t.leading, fontSize: t.size, fauxBold: t.bold, fauxItalic: t.italic, font: { name: t.font }, fillColor: t.color }) }]), first = looks[0].s;
  // "first" is the look of the whole object. The others keep only what differs from it.
  const differs = (o, usual, from) => Object.fromEntries([...new Set([...Object.keys(o), ...Object.keys(from)])].map(k => [k, o[k] ?? usual[k] ?? null]).filter(([k, v]) => !same2(v, from[k] ?? usual[k] ?? null)));
  const { fontSize, font, fill, tracking = 0, ...rest } = first; let at0 = 0; const runs = runsOf(looks.map(r => ({ a: at0, b: Math.min(at0 += r.n, words.length), s: differs(r.s, LETTER_USUAL, first) })));
  const para = o => pick2(o, ["justification", "autoLeading", ...Object.keys(PARA_USUAL).filter(k => k !== "everyLine" && k !== "tabs")]), blocks = t.paragraphRuns?.length ? t.paragraphRuns : [{ length: words.length, style: { justification: t.align || "left" } }];
  let from = 0; const each = words.split("\n").map(line => { let end = 0; const i = from, found = blocks.find(r => i < (end += r.length)) || blocks[blocks.length - 1]; from += line.length + 1; return para(found.style); }), whole = each[0], paras = cleanParas(each.map(o => differs(o, { justification: "left", autoLeading: 1.2, ...PARA_USUAL }, whole)));
  const kind = whole.justification || "left", out = { type: "text", text: words, size: fontSize, font, fill, stroke: null, tracking, leading: r3(whole.autoLeading || 1.2), align: kind.startsWith("justify") ? "justify" : kind, style: some2(differs(rest, LETTER_USUAL, {})), runs, para: some2(differs(whole, { justification: "left", autoLeading: 1.2, ...PARA_USUAL }, {})), paras };
  const m0 = t.matrix || [1, 0, 0, 1, l.x, l.y + (t.size || 12)], b = t.box && !t.path ? t.box : null, m = b ? [...m0.slice(0, 4), ...at(m0, b[0], b[1])] : m0; out.m = mul(m, [s, 0, 0, s, 0, 0]);
  if (b) Object.assign(out, { wrap: r3(b[2] - b[0]), height: r3(b[3] - b[1]), top: 0 });
  if (t.path) { // Photoshop's place on the path is where the straight text has its zero: the start, the middle, or the end of the words
    const along = { path: psdShape([t.path], 1), flip: t.path.flip || undefined }, track = trackOf(along), long = track[track.length - 1][2] || 1, open = !along.path[0].closed, share = (t.path.start || 0) / long, u = open ? clamp(share, 0, 1) : (share % 1 + 1) % 1, z = t.path.flip ? 1 - u : u, half = Math.min(z, 1 - z);
    const [start, end] = open ? kind === "center" ? [z - half, z + half] : kind === "right" ? [0, z] : [z, 1] : kind === "center" ? [(z + .5) % 1, (z + .5) % 1] : [z % 1, z % 1]; out.along = { ...along, start, end };
  }
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined));
}
const colorText = (rgb, c) => { const v = Array.isArray(c) ? c : rgb(c || { r: 0, g: 0, b: 0 }); return typeof v === "string" ? v : toHex(Array.isArray(v) ? v : [v.r, v.g, v.b]); };

/** SVG: the browser works out places and colors, and the helper reads the lines. */
async function placeSvg(text, fitPage, exact) {
  const parsed = new DOMParser().parseFromString(text, "image/svg+xml"), root = parsed.documentElement; if (root.tagName !== "svg") throw new Error("This SVG file cannot be read.");
  root.querySelectorAll("script,foreignObject,iframe,animate,animateTransform,set").forEach(n => n.remove()); for (const n of [root, ...root.querySelectorAll("*")]) for (const a of [...n.attributes]) if (/^on/i.test(a.name) || /href$/i.test(a.name) && !/^(#|data:image\/)/.test(a.value.trim())) n.removeAttribute(a.name);
  const box = root.getAttribute("viewBox")?.split(/[\s,]+/).map(Number), size = (name, i) => { const v = root.getAttribute(name), m = /^([\d.]+)(px|pt|mm|cm|in)?$/.exec(v || ""); return m ? m[1] * { px: .75, pt: 1, mm: 72 / 25.4, cm: 720 / 25.4, in: 72 }[m[2] || "px"] : box ? box[2 + i] * .75 : i ? 112.5 : 225; };
  const w = size("width", 0), h = size("height", 1), host = el("div"); host.style.cssText = "position:fixed;left:0;top:0;width:0;height:0;overflow:hidden;opacity:0;pointer-events:none"; const live = document.importNode(root, true); live.setAttribute("width", w); live.setAttribute("height", h); live.style.cssText = "fill:#000;stroke:none;stroke-width:1px;stroke-linecap:butt;stroke-linejoin:miter;width:" + w + "px;height:" + h + "px"; host.append(live); document.body.append(host);
  try {
    if (fitPage) commit({ ...doc, artboards: doc.artboards.map(b => ({ ...b, w: r3(w), h: r3(h) })) }); const b = board(), c = $("canvas"), mid = exact === "view" ? [(c.clientWidth / 2 - view.x) / view.z - w / 2, (c.clientHeight / 2 - view.y) / view.z - h / 2] : [b.x, b.y], s = fitPage || exact ? 1 : Math.min(1, b.w * .8 / w, b.h * .8 / h), put = exact ? [1, 0, 0, 1, r3(mid[0]), r3(mid[1])] : [s, 0, 0, s, fitPage ? b.x : b.x + (b.w - w * s) / 2, fitPage ? b.y : b.y + (b.h - h * s) / 2];
    const kids = await svgNodes(live, put, host.getBoundingClientRect(), live); if (!kids.length) throw new Error("There is nothing in this SVG file that can be shown.");
    const nodes = fitPage || exact ? kids : [{ id: newId(), type: "group", name: "SVG", opacity: 1, children: kids }]; choose(fitPage ? [] : nodes.map(n => n.id)); setTool("select"); commit(withNew(nodes)); if (fitPage) showAll();
  } finally { host.remove(); }
}
async function svgNodes(parent, put, zero, live) {
  const out = [];
  for (const n of parent.children) {
    const tag = n.tagName.toLowerCase(); if (["defs", "symbol", "clippath", "mask", "marker", "pattern", "lineargradient", "radialgradient", "style", "title", "desc", "metadata", "filter"].includes(tag)) continue;
    const css = getComputedStyle(n); if (css.display === "none") continue; const look = { id: newId(), name: n.getAttribute("inkscape:label") || n.id || undefined, opacity: r3(+css.opacity), ...(css.mixBlendMode !== "normal" ? { blend: css.mixBlendMode } : {}) };
    const c = n.getScreenCTM?.(); if (!c) continue; const m = mul([c.a, c.b, c.c, c.d, c.e - zero.left, c.f - zero.top], put);
    if (["g", "a", "svg", "switch"].includes(tag)) { const children = await svgNodes(n, put, zero, live); if (children.length) out.push({ ...look, type: "group", children }); continue; }
    if (tag === "use") { const t = live.querySelector(CSS.escape ? "#" + CSS.escape((n.getAttribute("href") || n.getAttribute("xlink:href") || "#x").slice(1)) : "#x"); if (!t) continue; const g = document.createElementNS(SVG, "g"); g.setAttribute("transform", `translate(${n.x.baseVal.value} ${n.y.baseVal.value})`); const twin = t.tagName === "symbol" ? document.createElementNS(SVG, "g") : t.cloneNode(true); if (t.tagName === "symbol") twin.append(...[...t.childNodes].map(k => k.cloneNode(true))); twin.removeAttribute("id"); g.append(twin); const hold = document.createElementNS(SVG, "g"); for (const a of n.attributes) if (!["href", "xlink:href", "x", "y", "id"].includes(a.name)) hold.setAttribute(a.name, a.value); hold.append(g); n.replaceWith(hold); const children = await svgNodes(g, put, zero, live); if (children.length) out.push({ ...look, type: "group", children }); continue; }
    const num = k => n[k]?.baseVal?.value ?? 0; let shape = null, rule = css.fillRule;
    if (tag === "image") { const href = n.getAttribute("href") || n.getAttribute("xlink:href"); if (!href) continue; await settled(); const r = await api("picture?key=" + key, null, await (await fetch(href)).blob()); out.push({ ...look, type: "image", src: r.src, pixels: r.w, w: num("width") || r.w, h: num("height") || r.h, m: mul(shift(num("x"), num("y")), m) }); continue; }
    if (tag === "rect") shape = rectShape(num("x"), num("y"), num("width"), num("height"), num("rx") || num("ry"));
    else if (tag === "circle") shape = ellipseShape(num("cx") - num("r"), num("cy") - num("r"), 2 * num("r"), 2 * num("r")); else if (tag === "ellipse") shape = ellipseShape(num("cx") - num("rx"), num("cy") - num("ry"), 2 * num("rx"), 2 * num("ry"));
    else if (tag === "line") shape = [{ closed: false, p: [corner(num("x1"), num("y1")), corner(num("x2"), num("y2"))] }]; else if (tag === "polygon" || tag === "polyline") shape = [{ closed: tag === "polygon", p: [...n.points].map(q => corner(q.x, q.y)) }];
    else if (tag === "path") shape = n.getAttribute("d") ? (await api("letters", { d: n.getAttribute("d") })).parts : null;
    const grow = scaleOf(m), stroke = svgPaint(css.stroke, +css.strokeOpacity, n, m, live), fill = svgPaint(css.fill, +css.fillOpacity, n, m, live), dress2 = { fill: fill?.paint || null, stroke: stroke?.paint || null, ...(fill && fill.a < 1 ? { fillOpacity: fill.a } : {}), ...(stroke && stroke.a < 1 ? { strokeOpacity: stroke.a } : {}), width: r3(parseFloat(css.strokeWidth) * grow), cap: css.strokeLinecap, join: css.strokeLinejoin === "miter-clip" ? "miter" : css.strokeLinejoin, miter: +css.strokeMiterlimit, ...(css.strokeDasharray !== "none" ? { dash: css.strokeDasharray.split(/[,\s]+/).map(v => r3(parseFloat(v) * grow)) } : {}) };
    if (tag === "text") { const spans = n.children.length ? [...n.children] : [n]; for (const t of spans) { const words = t.textContent.trim(); if (!words || !t.getStartPositionOfChar) continue; const q = t.getStartPositionOfChar(0), f = getComputedStyle(t); const node = { ...look, ...dress2, id: newId(), type: "text", text: words, size: parseFloat(f.fontSize), font: { name: f.fontFamily.split(",")[0].replace(/["']/g, "") + (+f.fontWeight >= 600 ? " Bold" : "") + (f.fontStyle === "italic" ? " Italic" : "") }, align: "left", tracking: 0, leading: 1.2, m: mul(shift(q.x, q.y), m) }; const r = await api("text", { ...node, key }); out.push({ ...node, d: r.d, box: r.box, font: r.font }); } continue; }
    if (shape?.length) out.push({ ...look, type: "path", shape: moveShape(shape, m), ...(rule === "evenodd" ? { rule } : {}), ...dress2 });
  }
  return out;
}
function svgPaint(value, opacity, n, m, live) {
  const c = /^rgba?\(([\d.]+), ([\d.]+), ([\d.]+)(?:, ([\d.]+))?\)/.exec(value); if (c) { const a = r3((c[4] == null ? 1 : +c[4]) * opacity); return a ? { paint: { rgb: toHex([+c[1], +c[2], +c[3]]) }, a } : null; }
  const link = /url\(["']?[^#]*#([^"')]+)/.exec(value), g = link && live.querySelector("#" + CSS.escape(link[1])); if (!g || !/Gradient$/.test(g.tagName)) return null;
  let from = g; const chain = [g]; while (chain.length < 6) { const h = from.getAttribute("href") || from.getAttribute("xlink:href"); from = h && live.querySelector("#" + CSS.escape(h.slice(1))); if (!from) break; chain.push(from); }
  const get = (k, d) => { for (const x of chain) if (x.hasAttribute(k)) return x.getAttribute(k); return d; }, own = get("gradientUnits", "objectBoundingBox") === "userSpaceOnUse", v = (k, d) => { const t = String(get(k, d)); return parseFloat(t) / (/%$/.test(t) ? 100 : 1); }, stops = [...(chain.find(x => x.querySelector("stop"))?.querySelectorAll("stop") || [])].map(x => { const s = getComputedStyle(x), q = /([\d.]+), ([\d.]+), ([\d.]+)/.exec(s.stopColor) || [0, 0, 0, 0], o = x.getAttribute("offset") || "0"; return { at: clamp(parseFloat(o) / (/%$/.test(o) ? 100 : 1), 0, 1), rgb: toHex([+q[1], +q[2], +q[3]]) }; });
  if (!stops.length) return null; if (stops.length === 1) return { paint: { rgb: stops[0].rgb }, a: opacity };
  const t = (chain.find(x => x.gradientTransform?.baseVal.length) || g).gradientTransform?.baseVal.consolidate()?.matrix, b = n.getBBox(), kind = g.tagName.startsWith("linear") ? "linear" : "radial"; let mm2 = t ? [t.a, t.b, t.c, t.d, t.e, t.f] : ONE; if (!own) mm2 = mul(mm2, [b.width, 0, 0, b.height, b.x, b.y]);
  return { paint: { kind, p: kind === "linear" ? [v("x1", 0), v("y1", 0), v("x2", 1), v("y2", 0)] : [v("cx", .5), v("cy", .5), v("r", .5), v("fx", get("cx", .5)), v("fy", get("cy", .5))], m: mul(mm2, m), stops, rgb: stops[0].rgb }, a: opacity };
}

/* ---- saving finished files ---- */
const FORMATS = { pdf: ["PDF", "For printing and sending. Opens here again with everything in place.", "application/pdf"], ai: ["AI", "For Illustrator. It is a PDF inside, without Illustrator's own extra data, so live effects cannot be changed there afterwards.", "application/postscript"], svg: ["SVG", "One page for websites and other drawing programs. Letters become shapes.", "image/svg+xml"], png: ["PNG", "One page as a picture.", "image/png"], jpg: ["JPG", "One page as a smaller picture.", "image/jpeg"] };
const saveSet = { format: "pdf", marks: false, bleed: true, booklet: false, dpi: 300, clear: false, whole: true };
function openSave(only) {
  if (!doc) return; stopTyping(); const list2 = Object.keys(FORMATS).filter(k => !only || only.includes(k)); if (!list2.includes(saveSet.format)) saveSet.format = list2[0]; const d = $("saving");
  const show = () => {
    const f = saveSet.format, paper = f === "pdf" || f === "ai", hasBleed = doc.artboards.some(b => b.bleed), options = [], tick = (name, k, title) => { const i = el("input", { type: "checkbox", checked: saveSet[k], onchange: () => { saveSet[k] = i.checked; show(); } }); return el("label", { className: "tick", title }, i, name); };
    const pick = (list, now, set) => { const box = el("div", { className: "choice", role: "group" }); for (const [k, t] of Object.entries(list)) { const b = el("button", { type: "button", textContent: t, onclick: () => { set(k); show(); } }); b.setAttribute("aria-pressed", k === String(now)); box.append(b); } return box; };
    if (paper) { options.push(tick("Crop marks", "marks", "Thin lines that show where the paper is cut")); if (hasBleed) options.push(tick("Include the bleed", "bleed", "The extra picture around the page")); if (f === "pdf" && doc.artboards.length > 1) options.push(tick("Booklet order for folding, two pages on each sheet", "booklet", "Print on both sides and flip on the short edge")); if (!(f === "pdf" && saveSet.booklet && doc.artboards.length > 1)) options.push(tick("Keep everything editable in Ahhbode", "whole", "Puts the drawing itself into the file, with hidden layers. Turn it off before you give the file to others, if they should not get them. The file is smaller then.")); }
    else if (f !== "svg") { options.push(el("h3", { textContent: "Size" }), pick({ 72: "Screen", 150: "Medium", 300: "Print", 600: "Very fine" }, saveSet.dpi, v => { saveSet.dpi = +v; })); if (f === "png") options.push(tick("Transparent background", "clear")); }
    if (!paper && doc.artboards.length > 1) options.push(el("p", { textContent: `This saves "${board().name}", the artboard you are working on.` }));
    d.replaceChildren(el("h2", { textContent: only ? "Save As" : "Export" }), el("h3", { textContent: "Format" }), pick(Object.fromEntries(list2.map(k => [k, FORMATS[k][0]])), f, k => { saveSet.format = k; }), el("p", { textContent: FORMATS[f][1] }),
      ...(f === "svg" ? [] : [el("h3", { textContent: "Color Mode" }), pick(paper ? { rgb: "RGB", cmyk: "CMYK", grey: "Grayscale" } : { rgb: "RGB", grey: "Grayscale" }, paper || doc.mode === "grey" ? doc.mode || "rgb" : "rgb", v => commit({ ...doc, mode: v })), ...(paper && doc.mode === "cmyk" ? [el("p", { textContent: "Colors are changed to ink with the profile ISO Coated v2 (300 %). Colors you chose as ink stay exactly as they are." })] : [])]), ...options,
      el("div", { className: "row" }, el("button", { type: "button", className: "primary", id: "saveNow", textContent: only ? "Save" : "Export", onclick: () => saveFile() }), el("button", { type: "button", className: "small", textContent: "Cancel", onclick: () => d.close() })));
  };
  show(); if (!d.open) d.showModal();
}
/** Save writes the same file again, once it has a place. */
function saveAgain() { if (typing) stopTyping(); current?.file ? saveFile(current.file) : openSave(["ai", "pdf", "svg"]); }
const saveFile = attempt(async known => {
  if (known) Object.assign(saveSet, known.set);
  const f = saveSet.format, name = (doc.name || "Untitled").replace(/[<>:"/\\|?*]/g, "") + (doc.from === f ? " edited" : ""), order2 = { drawing: finished(doc), format: f, mode: doc.mode || "rgb", marks: saveSet.marks, bleed: saveSet.bleed && doc.artboards.some(b => b.bleed), booklet: f === "pdf" && saveSet.booklet && doc.artboards.length > 1, page: doc.artboards.indexOf(board()), dpi: saveSet.dpi, clear: saveSet.clear, ...((f === "pdf" || f === "ai") && saveSet.whole ? { whole: doc } : {}) };
  let place2 = known?.place || null; if (!known && window.showSaveFilePicker) try { place2 = await showSaveFilePicker({ suggestedName: `${name}.${f}`, types: [{ description: FORMATS[f][0], accept: { [FORMATS[f][2]]: ["." + f] } }] }); } catch (e) { if (e.name === "AbortError") return; }
  $("saving").close(); await settled(); note("Saving the file.", true); let notes;
  if (place2) { const r = await api("export", { ...order2, key }); const w = await place2.createWritable(); await w.write(r.bytes); await w.close(); notes = r.notes; if (f !== "png" && f !== "jpg") { current.file = { place: place2, set: { ...saveSet } }; current.kept = doc; } note([`${place2.name} is saved.`, ...notes].join("\n")); }
  else { const r = await api("finish", { ...order2, key, drawing: { ...finished(doc), name }, again: known?.name }); if (f !== "png" && f !== "jpg") { current.file = { name: r.file, set: { ...saveSet } }; current.kept = doc; } note([`Saved in the folder of the app: ${r.file}`, ...r.notes].join("\n")); drawDocs(); }
});
/** The selected objects alone, as a picture without background. */
const exportSelection = attempt(async () => {
  const b = pickedBox(); if (!b) return note("Choose an object first."); await settled(); const nodes = picked(), wide = Math.max(...nodes.map(n => n.stroke ? n.width || 1 : 0)) / 2, part = { ...doc, name: (doc.name || "Untitled") + " selection", artboards: [{ id: "part", name: "Selection", x: b[0] - wide, y: b[1] - wide, w: b[2] - b[0] + 2 * wide, h: b[3] - b[1] + 2 * wide }], layers: [newLayer("Layer 1", nodes)] };
  const r = await api("finish", { drawing: finished(part), key, format: "png", mode: doc.mode === "grey" ? "grey" : "rgb", marks: false, bleed: false, booklet: false, page: 0, dpi: 300, clear: true }); note(`Saved in the folder of the app: ${r.file}`);
});
/** The browser prints the finished PDF, so paper and file are the same. */
const printIt = attempt(async () => {
  if (typing) stopTyping(); await settled(); note("Getting the pages ready.", true); const r = await api("export", { drawing: finished(doc), key, format: "pdf", mode: doc.mode || "rgb", marks: false, bleed: false, booklet: false }), old = $("printing"); old?.remove();
  const f = el("iframe", { id: "printing", src: URL.createObjectURL(new Blob([r.bytes], { type: "application/pdf" })) }); f.onload = () => setTimeout(() => { note(""); try { f.contentWindow.focus(); f.contentWindow.print(); } catch { open(f.src); } }, 300); document.body.append(f);
});
