"use strict";
/* The panels at the right: what is selected, layers, and the page. And the strip of pages below. */

let tab = "look", colorOf = "fill", fontList = { families: {}, usual: null };
const field = (label, value, set, more = {}) => {
  const input = el("input", { type: "text", inputMode: "decimal", value: value == null ? "" : String(Math.round(value * 100) / 100), ariaLabel: more.title || label, spellcheck: false });
  const use = () => { const v = number(input.value); if (v != null && v !== value) set(more.min != null ? Math.max(more.min, v) : v); else input.value = value == null ? "" : String(Math.round(value * 100) / 100); };
  input.onchange = use; input.onfocus = () => input.select();
  input.onkeydown = e => { if (e.key === "Enter") input.blur(); if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); input.value = String((number(input.value) || 0) + (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : more.step || 1)); use(); } };
  return el("label", { className: "field", title: more.title || label }, el("span", { textContent: label }), input, ...(more.unit ? [el("i", { textContent: more.unit })] : []));
};
/** Numbers as people write them: "12,5", "30 mm", "2*4". The panel counts in points or millimeters. */
function number(text) {
  const m = /^\s*(-?[\d.,]+)\s*(mm|cm|in|pt|px)?\s*(?:([-+*/])\s*(-?[\d.,]+))?\s*$/i.exec(text); if (!m) return null;
  const n = s => parseFloat(s.replace(",", ".")); let v = n(m[1]);
  if (m[2]) v = v * { mm: 72 / 25.4, cm: 720 / 25.4, in: 72, pt: 1, px: 1 }[m[2].toLowerCase()] / unit.size;
  if (m[3]) v = { "+": v + n(m[4]), "-": v - n(m[4]), "*": v * n(m[4]), "/": v / n(m[4]) }[m[3]];
  return isFinite(v) ? v : null;
}
const UNITS = { pt: 1, mm: 72 / 25.4 };
const unit = { name: localStorage.unit === "pt" ? "pt" : "mm", get size() { return UNITS[this.name]; } };
const button = (name, title, fn, on) => { const b = el("button", { type: "button", className: "icon", title, ariaLabel: title, onclick: fn }, icon(name)); if (on != null) b.setAttribute("aria-pressed", on); return b; };
const wordButton = (text, fn, title = "") => el("button", { type: "button", className: "small", textContent: text, title, onclick: fn });
const pickOne = (options, value, set, title) => { const s = el("select", { ariaLabel: title, title }); for (const [v, t] of Object.entries(options)) s.append(el("option", { value: v, textContent: t, selected: v === value })); s.onchange = () => set(s.value); return s; };
const line = (...kids) => el("div", { className: "line" }, ...kids);
const head = text => el("h3", { textContent: text });
const common = (nodes, get) => nodes.length && nodes.every(n => JSON.stringify(get(n)) === JSON.stringify(get(nodes[0]))) ? get(nodes[0]) : undefined;

let panelsShown = "", panelCost = 0;
function drawPanels() {
  if ($("right").contains(document.activeElement) && document.activeElement.type === "range" && fingersDown) return;
  if (fingers?.moved && !fingers.pan && panelCost > 8) return; // in large drawings the panels wait for the end of a drag
  $("undo").disabled = !past.length; $("redo").disabled = !future.length;
  if (document.activeElement !== $("name")) $("name").value = doc.name || "Untitled";
  $("modes").value = doc.mode || "rgb";
  for (const b of document.querySelectorAll("#tabs button")) b.setAttribute("aria-selected", b.dataset.tab === tab);
  const now = tab + JSON.stringify([[...sel], [...points].length, tool, boardId, unit.name, style, shapeSet, textStyle, colorOf]) + version();
  if (now === panelsShown) return; panelsShown = now; const began = performance.now();
  for (const [id, make] of [["pane", { look: lookPanel, page: pagePanel }[tab]], ["bar", barRow], ["layers", layerPanel]]) { const at0 = id === "layers" ? $("layers").querySelector(".rows")?.scrollTop : $(id).scrollTop; $(id).replaceChildren(...make()); if (at0) (id === "layers" ? $("layers").querySelector(".rows") || $(id) : $(id)).scrollTop = at0; }
  panelCost = performance.now() - began;
}
let counted = new WeakMap(), count = 0, fingersDown = false;
const version = () => { if (!counted.has(doc)) counted.set(doc, ++count); return counted.get(doc); };
addEventListener("pointerdown", () => { fingersDown = true; }, true); addEventListener("pointerup", () => { fingersDown = false; }, true);

/* ---- look: place, color, line, text ---- */
function lookPanel() {
  const nodes = picked(), leaves = nodes.flatMap(n => [...walk([n])]).filter(n => !n.children), out = [];
  if (nodes.length) out.push(...placeRows(nodes));
  if (tool === "free") out.push(head("Freehand"), slider("Smoothness", shapeSet.smooth, 0, 100, v => { shapeSet.smooth = v; draw(); }));
  if (tool === "star") out.push(head("Polygon and star"), line(field("Sides", shapeSet.sides, v => { shapeSet.sides = clamp(Math.round(v), 3, 60); draw(); })), slider("Depth", Math.round((1 - shapeSet.inner) * 100), 0, 95, v => { shapeSet.inner = 1 - v / 100; draw(); }), hint("Depth 0 makes a polygon."));
  const texts = leaves.filter(n => n.type === "text"); if (texts.length && texts.length === leaves.length || tool === "text") out.push(...textRows(texts));
  if (!nodes.length || leaves.some(n => n.type !== "image")) out.push(...colorRows(leaves.filter(n => n.type !== "image")));
  const pictures = leaves.filter(n => n.type === "image"); if (pictures.length === 1 && nodes.length === 1) out.push(...pictureRows(pictures[0]));
  if (!nodes.length && tool === "select") out.unshift(hint("Nothing is selected. New shapes get the colors below."));
  return out;
}
const hint = text => el("p", { className: "hint", textContent: text });
const slider = (name, value, min, max, set, unitText = "") => { const o = el("output", { textContent: value + unitText }), i = el("input", { type: "range", min, max, value, ariaLabel: name }); i.oninput = () => { o.textContent = i.value + unitText; set(+i.value); }; return el("label", { className: "slider" }, name, o, i); };
function placeRows(nodes) {
  const b = pickedBox(); if (!b) return [];
  const u = unit.size, base = boardUnder(b), w = b[2] - b[0], h = b[3] - b[1], keep = $("ratio")?.checked ?? true;
  const resize = (nw, nh) => { if (!w || !h) { if (w && nw) nh = null; } const sx = nw != null && w ? nw / w : 1, sy = nh != null && h ? nh / h : 1; commit(patched(sel, n => moveNode(n, around([sx, 0, 0, sy, 0, 0], b[0], b[1])))); };
  const locked = el("input", { type: "checkbox", id: "ratio", checked: keep });
  const out = [line(field("X", (b[0] - base.x) / u, v => commit(patched(sel, n => moveNode(n, shift(v * u + base.x - b[0], 0)))), { title: "Distance from the left edge of the page", unit: unit.name }), field("Y", (b[1] - base.y) / u, v => commit(patched(sel, n => moveNode(n, shift(0, v * u + base.y - b[1])))), { title: "Distance from the top edge of the page", unit: unit.name })),
    line(field("W", w / u, v => resize(v * u, $("ratio").checked ? h * v * u / w : null), { title: "Width", min: .01, unit: unit.name }), field("H", h / u, v => resize($("ratio").checked ? w * v * u / h : null, v * u), { title: "Height", min: .01, unit: unit.name })),
    line(el("label", { className: "tick" }, locked, "Keep shape"), field("Turn", 0, v => commit(patched(sel, n => moveNode(n, around(turn(v * Math.PI / 180), (b[0] + b[2]) / 2, (b[1] + b[3]) / 2)))), { title: "Turn by this many degrees", unit: "°" }))];
  const boxes = nodes.filter(n => n.rect); if (boxes.length && boxes.length === nodes.length) out.push(line(field("Corners", (common(boxes, n => n.rect.r) ?? 0) / u, v => commit(patched(sel, n => { const rect = { ...n.rect, r: v * u }; return { ...n, rect, shape: rectShape(rect.x, rect.y, rect.w, rect.h, rect.r) }; })), { min: 0, title: "Radius of the corners", unit: unit.name })));
  out.push(slider("Opacity", Math.round((common(nodes, n => n.opacity ?? 1) ?? 1) * 100), 0, 100, v => restyle({ opacity: v / 100, fillOpacity: undefined, strokeOpacity: undefined }, "opacity"), " %"),
    line(el("span", { className: "grow", textContent: "Blending" }), pickOne({ normal: "Normal", multiply: "Multiply", screen: "Screen", overlay: "Overlay", darken: "Darken", lighten: "Lighten", "color-dodge": "Color dodge", "color-burn": "Color burn", "hard-light": "Hard light", "soft-light": "Soft light", difference: "Difference", exclusion: "Exclusion", hue: "Hue", saturation: "Saturation", color: "Color", luminosity: "Luminosity" }, common(nodes, n => n.blend || "normal"), v => restyle({ blend: v }), "Blending with what is below")));
  return out;
}

function colorRows(nodes) {
  const value = which => nodes.length ? common(nodes, n => n[which] || null) : style[which], out = [head("Color")];
  const well = (which, name) => { const p = value(which), b = el("button", { type: "button", className: "well" + (p === null ? " none" : "") + (p === undefined ? " mixed" : ""), title: name, onclick: () => { colorOf = which; draw(); } }, el("i", { style: `background:${showPaint(p) || "none"}` }), name); b.setAttribute("aria-pressed", colorOf === which); return b; };
  out.push(line(well("fill", "Fill"), well("stroke", "Line"), button("swap", "Swap fill and line (Shift+X)", swapColors)));
  out.push(picker(value(colorOf), (p, label) => restyle({ [colorOf]: p }, label)));
  const stroke = value("stroke"), w = nodes.length ? common(nodes, n => n.width || 1) : style.width;
  if (stroke !== null) out.push(head("Line"), line(field("Width", w, v => restyle({ width: v }), { min: .05, step: .5, unit: "pt" }), field("Dash", (common(nodes, n => n.dash?.[0] || 0) ?? 0), v => restyle({ dash: v > 0 ? [v, common(nodes, n => n.dash?.[1]) || v] : undefined }), { min: 0, title: "Length of dashes, 0 for a full line" }), field("Gap", (common(nodes, n => n.dash?.[1] ?? n.dash?.[0] ?? 0) ?? 0), v => restyle({ dash: v > 0 ? [common(nodes, n => n.dash?.[0]) || v, v] : undefined }), { min: 0, title: "Space between dashes" })),
    line(pickOne({ butt: "Flat ends", round: "Round ends", square: "Square ends" }, nodes.length ? common(nodes, n => n.cap || "butt") : style.cap, v => restyle({ cap: v }), "Ends of lines"), pickOne({ miter: "Sharp corners", round: "Round corners", bevel: "Cut corners" }, nodes.length ? common(nodes, n => n.join || "miter") : style.join, v => restyle({ join: v }), "Corners of lines")));
  return out;
}
function swapColors() { const n = picked().find(x => x.type !== "image"), a = n ? n.fill : style.fill, b = n ? n.stroke : style.stroke; restyle({ fill: b || null, stroke: a || null }); }

/** Choosing a color: free choice, ink values for print, shades of grey, swatches, and gradients. */
let stopNow = 0;
function picker(paint, set) {
  const box = el("div", { className: "picker" }), kind = paint === null ? "none" : paint?.kind || "solid", first = paint?.kind ? paint.stops[0] : paint || { rgb: "#000000" };
  const kinds = el("div", { className: "choice", role: "group", ariaLabel: "Kind of color" });
  for (const [k, name] of Object.entries({ none: "None", solid: "Color", linear: "Linear", radial: "Round" })) { const b = el("button", { type: "button", textContent: name, onclick: () => { stopNow = 0; set(k === "none" ? null : k === "solid" ? strip(first) : { ...(paint?.kind ? { stops: paint.stops } : { stops: [{ at: 0, ...strip(first) }, { at: 1, rgb: mix(first.rgb, "#ffffff", .15) }] }), kind: k, rgb: first.rgb }); } }); b.setAttribute("aria-pressed", kind === k); kinds.append(b); }
  box.append(kinds);
  if (kind === "none") return box;
  let current = first, put = (p, label) => set(p, label);
  if (paint?.kind) {
    stopNow = clamp(stopNow, 0, paint.stops.length - 1); current = paint.stops[stopNow];
    const change = (stops, label) => set({ ...paint, stops, rgb: stops[0].rgb }, label);
    put = (p, label) => change(paint.stops.map((s, i) => i === stopNow ? { at: s.at, ...p } : s), label);
    const bar = el("div", { className: "stops", title: "Click to add a color. Drag a color to move it." }); bar.style.background = showPaint({ ...paint, kind: "linear" });
    bar.onpointerdown = e => { const r = bar.getBoundingClientRect(), place = ev => r3(clamp((ev.clientX - r.left) / r.width, 0, 1)); let i = e.target.dataset.stop == null ? -1 : +e.target.dataset.stop, stops = paint.stops;
      if (i < 0) { const t = place(e), next = stops.findIndex(s => s.at > t), a = stops[next < 0 ? stops.length - 1 : Math.max(next - 1, 0)], b = stops[next < 0 ? stops.length - 1 : next], share = b.at > a.at ? (t - a.at) / (b.at - a.at) : 0; i = next < 0 ? stops.length : next; stops = [...stops.slice(0, i), { at: t, rgb: mix(b.rgb, a.rgb, share) }, ...stops.slice(i)]; }
      stopNow = i; change(stops, "stop"); const move = ev => { const low = stops[i - 1]?.at ?? 0, high = stops[i + 1]?.at ?? 1; stops = stops.map((s, k) => k === i ? { ...s, at: clamp(place(ev), low, high) } : s); change(stops, "stop"); }, up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); }; addEventListener("pointermove", move); addEventListener("pointerup", up); };
    paint.stops.forEach((s, i) => { const d = el("i", { className: i === stopNow ? "on" : "" }); d.dataset.stop = i; d.style.left = s.at * 100 + "%"; d.style.background = s.rgb; bar.append(d); });
    box.append(bar, line(wordButton("Turn around", () => change(paint.stops.map(s => ({ ...s, at: r3(1 - s.at) })).reverse())), wordButton("Remove color", () => { if (paint.stops.length > 2) { const i = stopNow; stopNow = 0; change(paint.stops.filter((_, k) => k !== i)); } else note("A gradient needs two colors."); }), wordButton("Place", () => setTool("gradient"), "Drag over the shape to place the gradient")));
  }
  if (current.spot) box.append(hint(`Special ink: ${current.spot.name}, ${Math.round(current.spot.tint * 100)} %. Choosing another color replaces it.`));
  const mode = doc.mode || "rgb";
  if (mode === "grey") { const v = Math.round((1 - luminanceOf(current.rgb)) * 100); box.append(slider("Black", v, 0, 100, x => { const g = 1 - x / 100; put({ rgb: toHex([g * 255, g * 255, g * 255]), gray: r3(g) }, "color"); }, " %")); }
  else {
    box.append(square(current, put));
    if (mode === "cmyk") { const ink = current.cmyk || screenToInk(current.rgb); ["Cyan", "Magenta", "Yellow", "Black"].forEach((name, i) => box.append(slider(name, Math.round(ink[i] * 100), 0, 100, v => { ink[i] = v / 100; put({ rgb: inkToScreen(ink), cmyk: [...ink] }, "color"); }, " %"))); box.append(hint(current.cmyk ? "These exact inks go to the print shop." : "The inks are an estimate. When saving, the print profile sets them, unless you move a slider.")); }
  }
  const hex = el("input", { type: "text", value: current.rgb, ariaLabel: "Color code", spellcheck: false, className: "hex" }); hex.onchange = () => { const v = hex.value.trim().replace(/^#?/, "#").toLowerCase(), full = /^#[0-9a-f]{3}$/.test(v) ? "#" + [...v.slice(1)].map(c => c + c).join("") : v; if (/^#[0-9a-f]{6}$/.test(full)) put({ rgb: full }); else hex.value = current.rgb; };
  box.append(line(hex, ...(window.EyeDropper ? [button("dropper", "Pick a color from the screen", async () => { try { put({ rgb: (await new EyeDropper().open()).sRGBHex }); } catch { /* closed again */ } })] : [])));
  const swatches = el("div", { className: "swatches" }), seen = new Set();
  for (const p of [...PALETTE.map(rgb => ({ rgb })), ...usedColors()]) { const k = JSON.stringify(p); if (seen.has(k) || !p.cmyk && seen.has(p.rgb)) continue; seen.add(k); seen.add(p.rgb); const b = el("button", { type: "button", title: p.spot ? p.spot.name : p.cmyk ? p.cmyk.map(v => Math.round(v * 100)).join(" / ") : p.rgb, onclick: () => put(strip(p)) }); b.style.background = p.rgb; swatches.append(b); }
  box.append(swatches); return box;
}
const strip = ({ at, ...p }) => p.kind ? { rgb: p.rgb } : p;
const luminanceOf = hex => { const [r, g, b] = parts(hex); return (.2126 * r + .7152 * g + .0722 * b) / 255; };
function square(current, put) {
  let [h, s, v] = toHsv(current.rgb); if (!s && lastHue != null) h = lastHue;
  const field2 = el("div", { className: "square" }, el("i")), hue = el("input", { type: "range", min: 0, max: 359, value: Math.round(h), className: "hue", ariaLabel: "Hue" });
  const show = () => { field2.style.backgroundColor = fromHsv(h, 1, 1); field2.firstChild.style.left = s * 100 + "%"; field2.firstChild.style.top = (1 - v) * 100 + "%"; field2.firstChild.style.background = fromHsv(h, s, v); };
  const use = () => { lastHue = h; show(); put({ rgb: fromHsv(h, s, v) }, "color"); };
  field2.onpointerdown = e => { const r = field2.getBoundingClientRect(), move = ev => { s = clamp((ev.clientX - r.left) / r.width, 0, 1); v = 1 - clamp((ev.clientY - r.top) / r.height, 0, 1); use(); }, up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); }; addEventListener("pointermove", move); addEventListener("pointerup", up); move(e); };
  hue.oninput = () => { h = +hue.value; use(); }; show();
  return el("div", {}, field2, hue);
}
let lastHue = null;

/* ---- text ---- */
function textRows(nodes) {
  const get = (f, own) => nodes.length ? common(nodes, f) : own, all = patch => { Object.assign(textStyle, patch); if (nodes.length) nodes.forEach(n => retype(n.id, patch)); else draw(); };
  const font = get(n => n.font, textStyle.font), info = font?.key && fontList.byKey?.[font.key], size = get(n => r3(n.size * scaleOf(n.m)), textStyle.size);
  const open = el("button", { type: "button", className: "fontname", onclick: () => openFonts(open, k => all({ font: { key: k } })) }, el("span", { textContent: info ? info.family : font?.name || (font ? "Font" : nodes.length ? "Several fonts" : "Choose a font") })); if (info) open.style.fontFamily = `"${info.family}"`;
  const styles = info ? fontList.families[info.family] : null, out = [head("Text"), open];
  if (styles?.length > 1) out.push(line(pickOne(Object.fromEntries(styles.map(s => [s.key, s.style])), font.key, k => all({ font: { key: k } }), "Style of the font")));
  if (font?.inside) out.push(hint("This font came with the file. It holds only the letters that were used in it."));
  out.push(line(field("Size", size, v => { textStyle.size = v; nodes.length ? nodes.forEach(n => retype(n.id, { size: r3(v / scaleOf(n.m)) })) : draw(); }, { min: .5, unit: "pt" }), field("Lines", get(n => n.leading || 1.2, textStyle.leading), v => all({ leading: v }), { min: .1, step: .1, title: "Distance between lines, 1.2 is usual" }), field("Letters", get(n => n.tracking || 0, textStyle.tracking), v => all({ tracking: v }), { step: 10, title: "Space between letters, in thousandths of the size" })));
  const now = get(n => n.align || "left", textStyle.align);
  out.push(line(...[["left", "Left"], ["center", "Center"], ["right", "Right"], ["justify", "Both sides"]].map(([k, t]) => button("text-" + k, t, () => all({ align: k }), now === k))));
  if (nodes.length === 1) out.push(line(wordButton("Edit words", () => startTyping(nodes[0].id)), wordButton("Turn into shapes", textToShapes, "Change the form of the letters point by point"), ...(nodes[0].wrap ? [wordButton("Free width", () => retype(nodes[0].id, { wrap: undefined }))] : [])));
  else if (nodes.length) out.push(line(wordButton("Turn into shapes", textToShapes), wordButton("One text", joinTexts, "Make one text with a frame out of these lines")));
  return out;
}
/** Lines that were separate in an opened file become one text with a frame. */
const joinTexts = attempt(async () => {
  const nodes = picked().filter(n => n.type === "text" && Math.abs(n.m[1]) < 1e-3); if (nodes.length < 2) return note("Choose at least two lines of text that are not turned.");
  const lines = [...nodes].sort((a, b) => a.m[5] - b.m[5] || a.m[4] - b.m[4]), first = lines[0], size = first.size * first.m[3]; let text = "", y = null; const steps = [];
  for (const n of lines) { if (y == null || Math.abs(n.m[5] - y) < size * .4) text += (text && !/\s$/.test(text) ? " " : "") + n.text; else { steps.push(n.m[5] - y); text += (n.m[5] - y > size * 2 ? "\n\n" : /-$/.test(text) ? "" : " ") + n.text; } y = n.m[5]; }
  const b = lines.map(boxOf).reduce(join2), small = steps.length ? Math.min(...steps) / size : 1.2, node = { ...first, id: newId(), text: text.trim(), m: [first.m[0], 0, 0, first.m[3], b[0], first.m[5]], wrap: r3((b[2] - b[0]) / first.m[0] + size * .1), leading: r3(clamp(small, .8, 3)), align: "left" };
  delete node.codes; const r = await api("text", { ...node, key }); Object.assign(node, { d: r.d, box: r.box, codes: r.codes }); if (!r.codes) { node.font = r.font; delete node.codes; }
  gather(() => [node]);
});
function openFonts(near2, use) {
  const pop = $("fonts"), r = near2.getBoundingClientRect(), input = el("input", { type: "search", placeholder: "Find a font", ariaLabel: "Find a font" }), list = el("div", { className: "list" });
  const fill = () => { const q = input.value.toLowerCase(); list.replaceChildren(...Object.entries(fontList.families).filter(([f]) => f.toLowerCase().includes(q)).slice(0, 400).map(([f, styles]) => { const b = el("button", { type: "button", textContent: f, onclick: () => { closePopups(); use((styles.find(s => s.weight === 400 && !s.italic) || styles[0]).key); } }); b.style.fontFamily = `"${f}"`; return b; })); };
  input.oninput = fill; input.onkeydown = e => { if (e.key === "Enter") list.firstChild?.click(); }; pop.replaceChildren(input, list); fill(); pop.hidden = false; pop.style.top = clamp(r.bottom + 6, 8, innerHeight - 380) + "px"; pop.style.left = clamp(r.left, 8, innerWidth - 300) + "px"; input.focus();
}
function closePopups() { $("fonts").hidden = true; $("menu").hidden = true; }

/* ---- pictures ---- */
const traceSet = { colors: 6, detail: 50 };
function pictureRows(n) {
  const out = [head("Picture")], dpi = n.pixels ? Math.round(n.pixels / (n.w * Math.hypot(n.m[0], n.m[1]) / 72)) : 0;
  if (dpi) out.push(hint(dpi < 200 ? `${dpi} dots per inch at this size. Print shops usually ask for 300.` : `${dpi} dots per inch at this size.`));
  out.push(slider("Colors", traceSet.colors, 1, 32, v => { traceSet.colors = v; }), slider("Detail", traceSet.detail, 0, 100, v => { traceSet.detail = v; }), line(wordButton("Turn into vector shapes", () => traceIt(n))), hint("With 1 color it becomes a black drawing without background. Drawings and logos work better than photos."));
  return out;
}
const traceIt = attempt(async n => {
  note("Finding the shapes.", true);
  const r = await api("trace", { key, src: n.src, ...traceSet }), m = mul([n.w / r.w, 0, 0, n.h / r.h, 0, 0], n.m);
  if (!r.shapes.length) return note("No shapes were found. Try more colors or more detail.");
  const g = { id: newId(), type: "group", name: "Traced picture", opacity: 1, children: r.shapes.map(s => ({ id: newId(), type: "path", shape: moveShape(s.shape, m), fill: { rgb: s.fill }, stroke: null, opacity: 1 })) };
  commit(withLayers(remap(doc.layers, x => x.id === n.id ? [{ ...x, visible: false }, g] : x))); choose([g.id]); note(`${r.shapes.length} shapes. The picture is still there, hidden below them.`);
});

/* ---- the bar above the drawing: what can be done now ---- */
const HELP = { select: "Click an object to select it. Double-click goes into a group or changes the points. Alt and drag makes a copy.", points: "Click a shape to see its points. Double-click a line to add a point. Alt moves one handle alone.", pen: "Click for corners, drag for curves. Click the first point to close. Esc ends the line.",
  free: "Draw with the button held down. End where you started to close the shape.", line: "Drag a line. Shift keeps it straight.", rect: "Drag a rectangle. Shift makes a square, Alt starts from the middle.", ellipse: "Drag an ellipse. Shift makes a circle, Alt starts from the middle.", star: "Drag a star. Set the number of sides at the right.",
  text: "Click to write, or drag a frame that breaks the lines by itself.", gradient: "Drag over the selected shape to place its gradient.", dropper: "Click an object to take over its look.", page: "Drag a page to move it, or its edges to change its size.", hand: "Drag to move the view.", zoom: "Click to come closer. Alt and click goes back." };
function barRow() {
  const nodes = picked(), gap = () => el("hr"), out = [], shapes = nodes.flatMap(n => [...walk([n])]).filter(n => n.type === "path");
  if (tool === "points" || tool === "pen") { if (points.size) out.push(wordButton("Corner", () => toggleSmooth("corner")), wordButton("Smooth", () => toggleSmooth("smooth"))); if (shapes.some(n => n.shape.some(p => !p.closed))) out.push(wordButton("Close or join", joinEnds, "Close an open line, or connect the ends of two lines")); if (out.length) out.push(gap()); return [...out, hint(HELP[tool])]; }
  if (!nodes.length || tool !== "select") return [hint(HELP[tool])];
  out.push(button("al-left", "Align left", () => align("left")), button("al-center", "Align centers", () => align("center")), button("al-right", "Align right", () => align("right")), button("al-top", "Align tops", () => align("top")), button("al-middle", "Align middles", () => align("middle")), button("al-bottom", "Align bottoms", () => align("bottom")));
  if (nodes.length > 2) out.push(button("spread-x", "Even space from left to right", () => align("spreadX")), button("spread-y", "Even space from top to bottom", () => align("spreadY")));
  out.push(gap(), button("front", "Bring to front (Ctrl+Shift+])", () => order("front")), button("back", "Send to back (Ctrl+Shift+[)", () => order("back")), button("flip-x", "Mirror left and right", () => flip("x")), button("flip-y", "Mirror top and bottom", () => flip("y")));
  if (shapes.length > 1) out.push(gap(), button("unite", "Unite", () => combine("unite")), button("minus", "Cut the front shapes out of the back one", () => combine("minus")), button("intersect", "Keep only where they overlap", () => combine("intersect")), button("exclude", "Take out where they overlap", () => combine("exclude")));
  out.push(gap()); if (nodes.length > 1) out.push(wordButton("Group", group, "Ctrl+G"), wordButton("Clip", clip, "The top shape becomes a frame for the rest (Ctrl+7)")); if (nodes.some(n => n.type === "group")) out.push(wordButton("Ungroup", ungroup, "Ctrl+Shift+G"));
  if (shapes.length > 1 && nodes.every(n => n.type === "path")) out.push(wordButton("Holes", compound, "One shape out of several, with holes where they overlap")); else if (shapes.length === 1 && shapes[0].shape.length > 1) out.push(wordButton("Separate parts", compound));
  out.push(button("trash", "Delete (Del)", remove)); return out;
}

/* ---- layers ---- */
const openRows = new Set(), NAMES = { path: "Shape", text: "Text", image: "Picture", group: "Group", layer: "Layer" };
function layerPanel() {
  const rows = [], row = (n, depth) => {
    const kids = n.children, open = openRows.has(n.id), isLayer = n.type === "layer";
    const face = el("i", { className: "face" }); if (n.type === "path" || n.type === "text") face.style.background = showPaint(n.fill) || showPaint(n.stroke) || "none"; else if (n.type === "image") face.style.background = `url("/drawings/${key}/${n.src}") center/cover`; else if (kids) face.append(icon(isLayer ? "layers" : "folder"));
    const name = el("span", { className: "grow", textContent: n.name || (n.type === "text" ? n.text : n.rect ? "Rectangle" : NAMES[n.type]) });
    const r = el("div", { className: "row1" + (sel.has(n.id) || isLayer && n.id === activeLayer()?.id ? " on" : "") + (n.visible === false ? " off" : ""), draggable: true, tabIndex: 0 },
      kids ? el("button", { type: "button", className: "fold", title: open ? "Close" : "Open", textContent: open ? "\u25be" : "\u25b8", onclick: e => { e.stopPropagation(); open ? openRows.delete(n.id) : openRows.add(n.id); panelsShown = ""; draw(); } }) : el("b", { className: "fold" }), face, name,
      small(n.visible === false ? "eye-off" : "eye", n.visible === false ? "Show" : "Hide", () => commit(patched(new Set([n.id]), x => ({ ...x, visible: x.visible === false })))), small(n.locked ? "lock" : "unlock", n.locked ? "Unlock" : "Lock", () => { if (!n.locked) for (const x of walk([n])) sel.delete(x.id); commit(patched(new Set([n.id]), x => ({ ...x, locked: !x.locked }))); }));
    r.style.paddingLeft = 4 + depth * 14 + "px";
    r.onclick = e => { if (isLayer) { layerId = n.id; panelsShown = ""; if (!n.locked) { choose(e.detail > 1 ? [] : n.children.filter(x => !x.locked).map(x => x.id)); } return draw(); } if (find(n.id).trail.some(x => x.locked) || n.locked) return note("This object is locked."); e.shiftKey || e.ctrlKey ? sel.has(n.id) ? sel.delete(n.id) : sel.add(n.id) : choose([n.id]); draw(); };
    name.ondblclick = e => { e.stopPropagation(); const i = el("input", { type: "text", value: n.name || name.textContent, className: "rename", maxLength: 80 }); name.replaceWith(i); i.focus(); i.select(); i.onblur = () => { panelsShown = ""; const v = i.value.trim(); if (v && v !== n.name) commit(patched(new Set([n.id]), x => ({ ...x, name: v }))); else draw(); }; i.onkeydown = ev => { ev.stopPropagation(); if (ev.key === "Enter") i.blur(); }; };
    r.ondragstart = e => { e.dataTransfer.setData("text/plain", n.id); dragged = n.id; }; r.ondragover = e => { if (!dragged || dragged === n.id) return; e.preventDefault(); const b = r.getBoundingClientRect(), t = (e.clientY - b.top) / b.height; r.dataset.drop = kids && t > .28 && (t < .72 || isLayer && find(dragged).node.type !== "layer") ? "in" : t < .5 ? "above" : "below"; }; r.ondragleave = () => { delete r.dataset.drop; };
    r.ondrop = e => { e.preventDefault(); const where = r.dataset.drop; delete r.dataset.drop; dropRow(dragged, n.id, where); dragged = null; };
    rows.push(r); if (kids && open) for (const k of [...kids].reverse().slice(0, 500)) row(k, depth + 1);
  };
  for (const l of [...doc.layers].reverse()) row(l, 0);
  const fold = el("button", { type: "button", className: "layerhead", onclick: () => { document.body.toggleAttribute("data-nolayers"); } }, "Layers");
  return [el("div", { className: "line" }, fold, button("plus", "New layer", () => { const l = newLayer("Layer " + (doc.layers.length + 1)); layerId = l.id; commit(withLayers([...doc.layers, l])); }), button("trash", "Delete the marked layer", () => { const l = activeLayer(); if (!l) return; if (doc.layers.length < 2) return note("A drawing needs at least one layer."); choose([]); commit(withLayers(doc.layers.filter(x => x.id !== l.id))); })), el("div", { className: "rows", title: "Drag to change the order. Double-click a name to change it." }, ...rows)];
}
let dragged = null;
const small = (name, title, fn) => el("button", { type: "button", className: "tiny", title, ariaLabel: title, onclick: e => { e.stopPropagation(); fn(); } }, icon(name));
/** The list shows the top first, the drawing keeps the bottom first. */
function dropRow(id, target, where) {
  const a = find(id)?.node, t = find(target); if (!a || !where || id === target || t.trail.some(n => n.id === id)) return;
  if (a.type === "layer" && t.node.type !== "layer" || a.type !== "layer" && t.node.type === "layer" && where !== "in") return;
  if (a.type === "layer") where = where === "in" ? "above" : where;
  let layers = remap(doc.layers, n => n.id === id ? null : n);
  layers = remap(layers, n => n.id !== target ? n : where === "in" ? { ...n, children: [...n.children, a] } : where === "above" ? [n, a] : [a, n]); commit(withLayers(layers));
}

/* ---- pages ---- */
const mm = v => r3(v * 72 / 25.4);
const SIZES = { "A3": [297, 420], "A4": [210, 297], "A5": [148, 210], "A6": [105, 148], "Letter": [215.9, 279.4], "Half letter": [139.7, 215.9], "Business card": [85, 55], "Square": [210, 210] };
function changeBoard(patch, label) { const b = board(); commit({ ...doc, artboards: doc.artboards.map(x => x.id === b.id ? { ...x, ...patch } : x) }, label); }
function pagePanel() {
  const b = board(), u = unit.size, sized = (patch, next) => "w" in patch || "h" in patch ? settle(next) : next, sizeName = Object.entries(SIZES).find(([, [w, h]]) => Math.abs(mm(w) - Math.min(b.w, b.h)) < 1.5 && Math.abs(mm(h) - Math.max(b.w, b.h)) < 1.5 || Math.abs(mm(h) - b.h) < 1.5 && Math.abs(mm(w) - b.w) < 1.5)?.[0] || "own", all = $("everyPage")?.checked;
  const put = (patch, label) => all || $("everyPage")?.checked ? commit(sized(patch, { ...doc, artboards: doc.artboards.map(x => ({ ...x, ...patch })) }), label) : commit(sized(patch, { ...doc, artboards: doc.artboards.map(x => x.id === b.id ? { ...x, ...patch } : x) }), label);
  return [head(b.name), line(pickOne({ ...Object.fromEntries(Object.keys(SIZES).map(k => [k, k])), own: "Own size" }, sizeName, k => { if (SIZES[k]) { const [w, h] = SIZES[k].map(mm), wide = b.w > b.h && w < h; put({ w: wide ? h : w, h: wide ? w : h }); } }, "Page size"), wordButton("Turn page", () => put({ w: b.h, h: b.w }), "Upright or wide")),
    line(field("W", b.w / u, v => put({ w: r3(v * u) }), { min: 1, title: "Page width", unit: unit.name }), field("H", b.h / u, v => put({ h: r3(v * u) }), { min: 1, title: "Page height", unit: unit.name })),
    head("Help lines"), line(field("Margin", (b.margin || 0) / u, v => put({ margin: r3(v * u) }), { min: 0, unit: unit.name }), field("Bleed", (b.bleed || 0) / u, v => put({ bleed: r3(v * u) }), { min: 0, title: "Extra picture around the page that is cut off after printing. 3 mm is usual", unit: unit.name })),
    line(field("Columns", b.columns || 1, v => put({ columns: clamp(Math.round(v), 1, 12) }), { min: 1 }), field("Gap", (b.gap ?? 12) / u, v => put({ gap: r3(v * u) }), { min: 0, title: "Space between columns", unit: unit.name })),
    el("label", { className: "tick" }, el("input", { type: "checkbox", id: "everyPage", checked: !!all }), "Change all pages together"), ...(doc.artboards.length > 2 ? [el("label", { className: "tick", title: "Pages 2 and 3, 4 and 5, and so on lie side by side, the way an open booklet looks" }, el("input", { type: "checkbox", checked: !!doc.facing, onchange: e => commit(inRow({ ...doc, facing: e.target.checked })) }), "Facing pages")] : []), el("label", { className: "tick" }, el("input", { type: "checkbox", checked: showLines, onchange: e => { showLines = e.target.checked; draw(); } }), "Show help lines"),
    head("Measure in"), pickOne({ mm: "Millimeters", pt: "Points" }, unit.name, v => { unit.name = v; localStorage.unit = v; draw(); }, "Unit"), head("Page"), line(wordButton("Rename", () => { const v = prompt2("Name of the page", b.name); void v; }), wordButton("Duplicate", () => addPage(true)), wordButton("Delete page", removePage)), hint("Help lines are not printed. With the page tool (Shift+O) you can move and stretch pages.")];
}
function prompt2(title, value) { ask(title, value, v => changeBoard({ name: v })); }
/** Pages in one row, in their order, with what lies on them. Facing pages touch, the way an open booklet looks. */
function inRow(next) {
  const own = new Map(); for (const b of doc.artboards) for (const n of contentOf(b)) if (!own.has(n.id)) own.set(n.id, b.id);
  let x = next.artboards[0].x; const y = next.artboards[0].y, moves = new Map();
  const artboards = next.artboards.map((b, i) => { const out = { ...b, x: r3(x), y }; moves.set(b.id, shift(r3(x - b.x), r3(y - b.y))); x += b.w + (next.facing && i % 2 && i < next.artboards.length - 1 ? 0 : 40); return out; });
  return { ...next, artboards, layers: remap(next.layers, n => { const m = moves.get(own.get(n.id) || n.onPage); if (n.onPage) { n = { ...n }; delete n.onPage; } return m && (m[4] || m[5]) ? moveNode(n, m) : n; }) };
}
/** Files from elsewhere may have their pages in several rows. Those stay where they are. */
const oneRow = () => doc.artboards.every(b => Math.abs(b.y - doc.artboards[0].y) < 1);
const settle = next => oneRow() ? inRow(next) : next;
function contentOf(b) { return doc.layers.flatMap(l => l.children.filter(n => { const q = boxOf(n); return q && (q[0] + q[2]) / 2 >= b.x && (q[0] + q[2]) / 2 <= b.x + b.w && (q[1] + q[3]) / 2 >= b.y && (q[1] + q[3]) / 2 <= b.y + b.h; })); }
function addPage(copyIt) {
  const b = board(), i = doc.artboards.indexOf(b), right = Math.max(...doc.artboards.map(x => x.x + x.w)), next = { ...b, id: newId(), name: `Page ${doc.artboards.length + 1}`, x: r3(right + 40) }; let layers = doc.layers;
  if (copyIt) { const own = new Set(contentOf(b).map(n => n.id)), m = shift(next.x - b.x, 0); layers = layers.map(l => { const twins = l.children.filter(n => own.has(n.id)).map(n => ({ ...moveNode(fresh(n), m), onPage: next.id })); return twins.length ? { ...l, children: [...l.children, ...twins] } : l; }); }
  boardId = next.id; commit(settle({ ...doc, layers, artboards: [...doc.artboards.slice(0, i + 1), next, ...doc.artboards.slice(i + 1)] })); showBoard(board());
}
function removePage() {
  if (doc.artboards.length < 2) return note("A drawing needs at least one page."); const b = board(), i = doc.artboards.indexOf(b), own = new Set(contentOf(b).map(n => n.id)), left = doc.artboards.filter(x => x.id !== b.id);
  boardId = left[Math.min(i, left.length - 1)].id; commit(settle({ ...withLayers(remap(doc.layers, n => own.has(n.id) ? null : n)), artboards: left })); choose([]); showBoard(board());
}
let pagesShown = "";
/** Small pictures of the pages, made in quiet moments. */
let thumbTimer = 0, thumbDoc = null;
function drawThumbs() {
  clearTimeout(thumbTimer); if (thumbDoc === doc) return;
  thumbTimer = setTimeout(() => {
    if (fingers) return drawThumbs(); thumbDoc = doc; const all = [...walk(doc.layers)].length; if (all > 4000) return;
    document.querySelectorAll(".pagecard").forEach((card, i) => { const b = doc.artboards[i]; if (!b) return; const s = svg("svg", { viewBox: `${b.x} ${b.y} ${b.w} ${b.h}`, "aria-hidden": "true" });
      for (const l of doc.layers) { if (l.visible === false) continue; const g = svg("g"); for (const n of l.children) { const q = boxOf(n), item = made.get(n.id)?.item; if (item && q && n.visible !== false && q[0] < b.x + b.w && q[2] > b.x && q[1] < b.y + b.h && q[3] > b.y) g.append(item.cloneNode(true)); } s.append(g); }
      if (doc.mode === "grey") s.classList.add("grey"); card.firstChild.replaceChildren(s); });
  }, 500);
}
function drawPages() {
  drawThumbs();
  const now = JSON.stringify([doc.artboards.map(b => [b.id, b.name, b.w, b.h]), board().id]); if (now === pagesShown) return; pagesShown = now; thumbDoc = null; drawThumbs();
  $("pageList").replaceChildren(...doc.artboards.map((b, i) => { const s = 44 / Math.max(b.w, b.h), p = el("button", { type: "button", className: "pagecard", draggable: true, title: `${b.name}. Drag to change the order.`, onclick: () => showBoard(b) }, el("i"), `${i + 1}`); p.firstChild.style.cssText = `width:${b.w * s}px;height:${b.h * s}px`; p.setAttribute("aria-pressed", b.id === board().id);
    p.ondragstart = e => e.dataTransfer.setData("page", b.id); p.ondragover = e => { if (e.dataTransfer.types.includes("page")) e.preventDefault(); }; p.ondrop = e => { e.preventDefault(); e.stopPropagation(); const from = doc.artboards.find(x => x.id === e.dataTransfer.getData("page")); if (!from || from.id === b.id) return; const rest = doc.artboards.filter(x => x.id !== from.id); rest.splice(doc.artboards.indexOf(b), 0, from); commit(settle({ ...doc, artboards: rest })); }; return p; }));
}
