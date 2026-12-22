"use strict";
/* What stands in the panels at the right and in the control bar. frame.js puts them into their places. */

let colorOf = "fill", fontList = { families: {}, usual: null };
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
const UNITS = { mm: 72 / 25.4, cm: 720 / 25.4, in: 72, pt: 1, px: 1 }, UNIT_NAMES = { mm: "Millimeters", cm: "Centimeters", in: "Inches", pt: "Points", px: "Pixels" };
const setUnit = k => { unit.name = k; localStorage.unit = k; panelsShown = ""; draw(); };
const unit = { name: UNITS[localStorage.unit] ? localStorage.unit : "mm", get size() { return UNITS[this.name]; } };
const button = (name, title, fn, on) => { const b = el("button", { type: "button", className: "icon", title, ariaLabel: title, onclick: fn }, icon(name)); if (on != null) b.setAttribute("aria-pressed", on); return b; };
const wordButton = (text, fn, title = "") => el("button", { type: "button", className: "small", textContent: text, title, onclick: fn });
const pickOne = (options, value, set, title) => { const s = el("select", { ariaLabel: title, title }); for (const [v, t] of Object.entries(options)) s.append(el("option", { value: v, textContent: t, selected: v === value })); s.onchange = () => set(s.value); return s; };
const line = (...kids) => el("div", { className: "line" }, ...kids);
const head = text => el("h3", { textContent: text });
const common = (nodes, get) => nodes.length && nodes.every(n => JSON.stringify(get(n)) === JSON.stringify(get(nodes[0]))) ? get(nodes[0]) : undefined;

let panelsShown = "", panelCost = 0;
function drawPanels() {
  const held = document.activeElement; if (fingersDown && held?.type === "range" && ($("right").contains(held) || $("pop").contains(held) || $("bar").contains(held))) return;
  if (fingers?.moved && !fingers.pan && panelCost > 8) return; // in large drawings the panels wait for the end of a drag
  const now = JSON.stringify([[...sel], [...points].length, tool, boardId, unit.name, style, shapeSet, textStyle, colorOf, dock, refPoint, snap, showLines, rulers, !!popMake]) + version();
  if (now === panelsShown) return; panelsShown = now; const began = performance.now();
  const was = $("bar").contains(held) && held.matches("input,select") && held.ariaLabel; $("bar").replaceChildren(...barRow()); if (was) [...$("bar").querySelectorAll("input,select")].find(x => x.ariaLabel === was)?.focus();
  drawDock(); if (popMake) { const at0 = $("pop").scrollTop; $("pop").replaceChildren(...popMake()); $("pop").scrollTop = at0; } drawThumbs();
  panelCost = performance.now() - began;
}
/** A panel that opens below a button, as the color fields of the control bar do. */
let popMake = null;
function openPop(near2, make) { closePopups(); popMake = make; const p = $("pop"), q = near2.getBoundingClientRect(); p.replaceChildren(...make()); p.hidden = false; p.style.left = clamp(q.left, 4, innerWidth - p.offsetWidth - 6) + "px"; p.style.top = clamp(q.bottom + 3, 4, Math.max(4, innerHeight - p.offsetHeight - 6)) + "px"; }
let counted = new WeakMap(), count = 0, fingersDown = false;
const version = () => { if (!counted.has(doc)) counted.set(doc, ++count); return counted.get(doc); };
addEventListener("pointerdown", () => { fingersDown = true; }, true); addEventListener("pointerup", () => { fingersDown = false; }, true);

/* ---- parts that several panels and the control bar use ---- */
const leavesOf = nodes => nodes.flatMap(n => [...walk([n])]).filter(n => !n.children), chosenLeaves = () => leavesOf(picked()), painted = () => chosenLeaves().filter(n => n.type !== "image"), chosenTexts = () => chosenLeaves().filter(n => n.type === "text");
const kindOf = nodes => !nodes.length ? "No Selection" : nodes.length > 1 ? "Mixed Objects" : { path: nodes[0].shape?.length > 1 ? "Compound Path" : nodes[0].rect ? "Rectangle" : "Path", text: "Type", image: "Image", group: nodes[0].clip ? "Clip Group" : "Group" }[nodes[0].type];
function propertiesPanel() {
  const nodes = picked(), leaves = leavesOf(nodes), texts = chosenTexts(), out = [el("p", { className: "kind", textContent: tool === "page" ? board().name : nodes.length ? kindOf(nodes) : tool === "select" || tool === "points" ? "No Selection" : TOOL_NAMES[tool] })];
  if (tool === "page") return [out[0], ...artboardRows()];
  if (nodes.length) out.push(head("Transform"), ...placeRows(nodes));
  if (TIP_TOOLS.includes(tool)) out.push(head(TOOL_NAMES[tool]), line(field("Size", tips[tool], v => { tips[tool] = clamp(v, .5, 500); draw(); }, { min: .5, unit: "pt", title: "The keys [ and ] change this too" })));
  if (["free", "brush", "smooth"].includes(tool)) out.push(head(TOOL_NAMES[tool]), slider("Smoothness", shapeSet.smooth, 0, 100, v => { shapeSet.smooth = v; draw(); }, " %"));
  if (!nodes.length && (tool === "polygon" || tool === "star")) out.push(head(TOOL_NAMES[tool]), line(field("Sides", shapeSet.sides, v => { shapeSet.sides = clamp(Math.round(v), 3, 60); draw(); }, { title: "Arrow keys change this while you draw" })), ...(tool === "star" ? [slider("Depth", Math.round((1 - shapeSet.inner) * 100), 5, 95, v => { shapeSet.inner = 1 - v / 100; draw(); }, " %")] : []));
  if (nodes.length || !["select", "points", "page", "hand", "zoom"].includes(tool)) out.push(head("Appearance"), ...(nodes.length && !painted().length ? [] : paintRows()), ...(nodes.length ? opacityRows(nodes) : []));
  if (texts.length && texts.length === leaves.length || tool === "text") out.push(head("Character"), ...characterRows(), head("Paragraph"), ...paragraphRows());
  if (nodes.length) out.push(head("Align"), alignRow()); if (leaves.filter(n => n.type === "path").length > 1) out.push(head("Pathfinder"), pathfinderRow());
  if (leaves.length === 1 && leaves[0].type === "image") out.push(...pictureRows(leaves[0]));
  if (!nodes.length && ["select", "points", "page", "hand", "zoom"].includes(tool)) out.push(...documentRows()); else if (nodes.length) out.push(head("Quick Actions"), el("div", { className: "actions" }, ...quickActions(nodes)));
  return out;
}
function documentRows() {
  const flag = (name, on, set) => el("label", { className: "tick" }, el("input", { type: "checkbox", checked: on, onchange: e => { set(e.target.checked); panelsShown = ""; draw(); } }), name);
  return [head("Document"), line(el("span", { className: "grow", textContent: "Units" }), pickOne(UNIT_NAMES, unit.name, setUnit, "Units")), line(el("span", { className: "grow", textContent: "Color Mode" }), pickOne(MODES, doc.mode || "rgb", v => commit({ ...doc, mode: v }), "Color Mode")),
    line(wordButton("Edit Artboards", () => { setTool("page"); showPanel("properties"); }), wordButton("Document Setup", setupDialog)), head("Ruler and Guides"), flag("Rulers", rulers, v => { rulers = v; keepFrame(); }), flag("Smart Guides", snap, v => { snap = v; }), flag("Margins, columns, and bleed", showLines, v => { showLines = v; })];
}
function quickActions(nodes) {
  const leaves = leavesOf(nodes), paths = leaves.filter(n => n.type === "path"), out = [], act = (name, fn, title) => out.push(wordButton(name, fn, title));
  if (nodes.length > 1) act("Group", group, "Ctrl+G"); if (nodes.some(n => n.type === "group" && !n.clip)) act("Ungroup", ungroup, "Ctrl+Shift+G"); if (nodes.length > 1) act("Make Clipping Mask", clip, "The top shape becomes the frame of the rest (Ctrl+7)"); if (nodes.some(n => n.clip)) act("Release Clipping Mask", releaseClip, "Ctrl+Alt+7");
  if (leaves.some(n => n.type === "text")) act("Create Outlines", textToShapes, "The letters become shapes, point by point (Ctrl+Shift+O)"); if (nodes.length > 1 && nodes.every(n => n.type === "text")) act("Join Lines into One Text", joinTexts, "Make one text with a frame out of these lines");
  if (nodes.length > 1 && nodes.every(n => n.type === "path")) act("Make Compound Path", () => compound(true), "One shape with holes where they overlap (Ctrl+8)"); else if (nodes.length === 1 && paths.length === 1 && paths[0].shape.length > 1) act("Release Compound Path", () => compound(false), "Ctrl+Alt+Shift+8");
  if (paths.some(n => n.stroke && n.width)) act("Outline Stroke", outlineStroke, "The line becomes a shape with an edge on both sides"); act("Arrange", e => { const q = e.target.getBoundingClientRect(); showMenu(MENUS().Object.find(i => i?.name === "Arrange").sub, q.left, q.bottom); });
  return out;
}
const hint = text => el("p", { className: "hint", textContent: text });
const slider = (name, value, min, max, set, unitText = "") => { const o = el("output", { textContent: value + unitText }), i = el("input", { type: "range", min, max, value, ariaLabel: name }); i.oninput = () => { o.textContent = i.value + unitText; set(+i.value); }; return el("label", { className: "slider" }, name, o, i); };
/** The point that X and Y mean, and around which sizes change. */
let refPoint = [.5, .5];
function placeRows(nodes) {
  const b = pickedBox(); if (!b) return [];
  const u = unit.size, base = boardUnder(b), w = b[2] - b[0], h = b[3] - b[1], [rx, ry] = refPoint, ox = b[0] + w * rx, oy = b[1] + h * ry, keep = placeRows.keep, size = { unit: unit.name };
  const resize = (nw, nh) => { const sx = nw != null && w ? nw / w : 1, sy = nh != null && h ? nh / h : 1; commit(transform(around([sx, 0, 0, sy, 0, 0], ox, oy))); };
  const grid = el("div", { className: "ref", role: "group", ariaLabel: "Reference point" }); for (const y of [0, .5, 1]) for (const x of [0, .5, 1]) { const d = el("button", { type: "button", title: "Reference point", ariaLabel: `Reference point ${["top", "middle", "bottom"][y * 2]} ${["left", "center", "right"][x * 2]}`, onclick: () => { refPoint = [x, y]; draw(); } }); d.setAttribute("aria-pressed", x === rx && y === ry); grid.append(d); }
  const link = button(keep ? "lock" : "unlock", "Constrain Width and Height Proportions", () => { placeRows.keep = !keep; panelsShown = ""; draw(); }, keep);
  const out = [el("div", { className: "place" }, grid, el("div", {}, line(field("X", (ox - base.x) / u, v => commit(transform(shift(v * u + base.x - ox, 0))), { title: "X, from the left edge of the artboard", ...size }), field("W", w / u, v => resize(v * u, keep ? h * v * u / w : null), { title: "Width", min: .01, ...size })),
    line(field("Y", (oy - base.y) / u, v => commit(transform(shift(0, v * u + base.y - oy))), { title: "Y, from the top edge of the artboard", ...size }), field("H", h / u, v => resize(keep ? w * v * u / h : null, v * u), { title: "Height", min: .01, ...size }))), link),
    line(field("Rotate", 0, v => commit(transform(around(turn(-v * Math.PI / 180), ox, oy))), { title: "Rotate by this angle", unit: "°" }), button("flip-x", "Flip Horizontally", () => flip("x")), button("flip-y", "Flip Vertically", () => flip("y")))];
  const boxes = nodes.filter(n => n.rect); if (boxes.length && boxes.length === nodes.length) out.push(line(field("Corners", (common(boxes, n => n.rect.r) ?? 0) / u, v => commit(patched(sel, n => withCorner(n, v * u))), { min: 0, title: "Corner Radius", ...size })));
  return out;
}
placeRows.keep = false;
const withCorner = (n, r) => { const rect = { ...n.rect, r: r3(clamp(r, 0, Math.min(n.rect.w, n.rect.h) / 2)) }; return { ...n, rect, shape: rectShape(rect.x, rect.y, rect.w, rect.h, rect.r) }; };
const BLENDINGS = { normal: "Normal", darken: "Darken", multiply: "Multiply", "color-burn": "Color Burn", lighten: "Lighten", screen: "Screen", "color-dodge": "Color Dodge", overlay: "Overlay", "soft-light": "Soft Light", "hard-light": "Hard Light", difference: "Difference", exclusion: "Exclusion", hue: "Hue", saturation: "Saturation", color: "Color", luminosity: "Luminosity" };
const opacityField = nodes => field("Opacity", Math.round((common(nodes, n => n.opacity ?? 1) ?? 1) * 100), v => restyle({ opacity: clamp(v, 0, 100) / 100, fillOpacity: undefined, strokeOpacity: undefined }, "opacity"), { unit: "%", min: 0 });
const opacityRows = nodes => [line(opacityField(nodes), pickOne(BLENDINGS, common(nodes, n => n.blend || "normal"), v => restyle({ blend: v }), "Blending Mode"))];

/* ---- fill and stroke ---- */
/** A field with the color, which opens swatches and sliders. */
function well(which, short) {
  const p = value2(which), title = which === "fill" ? "Fill" : "Stroke", b = el("button", { type: "button", className: "well" + (p === null ? " none" : "") + (p === undefined ? " mixed" : ""), title: title + " Color", ariaLabel: title + " Color", onclick: () => { colorOf = which; draw(); const at0 = b.getBoundingClientRect(); openPop({ getBoundingClientRect: () => at0 }, () => [el("div", { className: "pophead" }, title), ...kindRow(), ...(value2(which)?.kind ? gradientPanel() : []), ...swatchesPanel(), ...(value2(which) === null ? [] : [picker(value2(which), (q, label) => restyle({ [which]: q }, label))])]); } }, el("i", { style: `background:${showPaint(p) || "none"}` }), ...(short ? [] : [title]));
  return b;
}
const strokeWidth = () => { const nodes = painted(); return field("Weight", nodes.length ? common(nodes, n => n.stroke ? n.width || 1 : 0) : style.stroke ? style.width : 0, v => v > 0 ? restyle({ width: v, ...(value2("stroke") === null ? { stroke: black() } : {}) }) : restyle({ stroke: null }), { min: 0, step: 1, unit: "pt", title: "Stroke Weight" }); };
const paintRows = () => [line(well("fill")), line(well("stroke"), strokeWidth())];
function kindRow() {
  const paint = value2(colorOf), kind = paint === null ? "none" : paint?.kind || "solid", box = el("div", { className: "choice", role: "group", ariaLabel: "Kind of color" });
  for (const [k, name] of Object.entries({ none: "None", solid: "Color", linear: "Linear", radial: "Radial" })) { const b = el("button", { type: "button", textContent: name, onclick: () => setKind(k) }); b.setAttribute("aria-pressed", kind === k); box.append(b); }
  return [box];
}
function setKind(k) {
  const paint = value2(colorOf), first = paint?.kind ? paint.stops[0] : paint || black(); stopNow = 0;
  restyle({ [colorOf]: k === "none" ? null : k === "solid" ? strip(first) : { ...(paint?.kind ? { stops: paint.stops } : { stops: [{ at: 0, ...strip(first) }, { at: 1, rgb: mix(first.rgb, "#ffffff", .15) }] }), kind: k, rgb: first.rgb } });
}
const which2 = () => { const chip = k => { const p = value2(k), b = el("button", { type: "button", className: `chip ${k}${p === null ? " none" : p === undefined ? " mixed" : ""}${colorOf === k ? " on" : ""}`, title: k === "fill" ? "Fill (X)" : "Stroke (X)", ariaLabel: k === "fill" ? "Work on the fill" : "Work on the stroke", onclick: () => { colorOf = k; draw(); } }); b.style.setProperty("--p", showPaint(p) || "#fff"); return b; }; return el("div", { className: "chips" }, chip("fill"), chip("stroke"), el("button", { type: "button", className: "mini swap", title: "Swap Fill and Stroke (Shift+X)", ariaLabel: "Swap", onclick: swapColors }, icon("swap"))); };
const setPaint = (p, label) => restyle({ [colorOf]: p }, label);
function colorPanel() { const p = value2(colorOf); return [el("div", { className: "colors" }, which2(), p === null ? el("div", {}, hint(colorOf === "fill" ? "No fill." : "No stroke."), wordButton("Add a color", () => setKind("solid"))) : picker(p, setPaint))]; }
function gradientPanel() {
  const paint = value2(colorOf); if (!paint?.kind) return [hint("Choose a kind of gradient."), line(wordButton("Linear Gradient", () => setKind("linear")), wordButton("Radial Gradient", () => setKind("radial")))];
  stopNow = clamp(stopNow, 0, paint.stops.length - 1); const change = (stops, label) => setPaint({ ...paint, stops, rgb: stops[0].rgb }, label), bar = el("div", { className: "stops", title: "Click to add a color. Drag a color to move it." }); bar.style.background = showPaint({ ...paint, kind: "linear" });
  bar.onpointerdown = e => { const q = bar.getBoundingClientRect(), spot = ev => r3(clamp((ev.clientX - q.left) / q.width, 0, 1)); let i = e.target.dataset.stop == null ? -1 : +e.target.dataset.stop, stops = paint.stops;
    if (i < 0) { const t = spot(e), next = stops.findIndex(s => s.at > t), a = stops[next < 0 ? stops.length - 1 : Math.max(next - 1, 0)], b = stops[next < 0 ? stops.length - 1 : next], share = b.at > a.at ? (t - a.at) / (b.at - a.at) : 0; i = next < 0 ? stops.length : next; stops = [...stops.slice(0, i), { at: t, rgb: mix(b.rgb, a.rgb, share) }, ...stops.slice(i)]; }
    stopNow = i; change(stops, "stop"); const move = ev => { const low = stops[i - 1]?.at ?? 0, high = stops[i + 1]?.at ?? 1; stops = stops.map((s, k) => k === i ? { ...s, at: clamp(spot(ev), low, high) } : s); change(stops, "stop"); }, up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); }; addEventListener("pointermove", move); addEventListener("pointerup", up); };
  paint.stops.forEach((s, i) => { const d = el("i", { className: i === stopNow ? "on" : "" }); d.dataset.stop = i; d.style.left = s.at * 100 + "%"; d.style.background = s.rgb; bar.append(d); });
  return [line(pickOne({ linear: "Linear", radial: "Radial" }, paint.kind, setKind, "Type of gradient"), field("Location", paint.stops[stopNow].at * 100, v => change(paint.stops.map((s, k) => k === stopNow ? { ...s, at: clamp(v / 100, paint.stops[k - 1]?.at ?? 0, paint.stops[k + 1]?.at ?? 1) } : s)), { unit: "%" })), bar,
    line(wordButton("Reverse", () => change(paint.stops.map(s => ({ ...s, at: r3(1 - s.at) })).reverse())), wordButton("Delete Stop", () => { if (paint.stops.length < 3) return note("A gradient needs two colors."); const i = stopNow; stopNow = 0; change(paint.stops.filter((_, k) => k !== i)); }), wordButton("Edit Gradient", () => setTool("gradient"), "Drag over the shape to place the gradient")), hint("The Color panel changes the marked color.")];
}
function swatchesPanel() {
  const box = el("div", { className: "swatches" }), seen = new Set(), paint = value2(colorOf), use = p => { const q = paint?.kind ? { ...paint, stops: paint.stops.map((s, i) => i === stopNow ? { at: s.at, ...p } : s) } : p; if (q.kind) q.rgb = q.stops[0].rgb; setPaint(q); };
  box.append(el("button", { type: "button", className: "none", title: "None", ariaLabel: "None", onclick: () => setPaint(null) }));
  for (const p of [white(), black(), ...PALETTE.map(rgb => ({ rgb })), ...usedColors()]) { const k = JSON.stringify(p); if (seen.has(k) || !p.cmyk && seen.has(p.rgb)) continue; seen.add(k); seen.add(p.rgb); const b = el("button", { type: "button", title: p.spot ? p.spot.name : p.cmyk ? p.cmyk.map((v, i) => "CMYK"[i] + "=" + Math.round(v * 100)).join(" ") : p.rgb, onclick: () => use(strip(p)) }); b.style.background = p.rgb; box.append(b); }
  return [box];
}
function strokePanel() {
  const nodes = painted(), pick = (list, k, usual, title) => pickOne(list, nodes.length ? common(nodes, n => n[k] || usual) : style[k] || usual, v => restyle({ [k]: v }), title), dash = i => common(nodes, n => n.dash?.[i] ?? n.dash?.[0] ?? 0) ?? 0;
  return [line(strokeWidth(), field("Limit", nodes.length ? common(nodes, n => n.miter || 10) : 10, v => restyle({ miter: v }), { min: 1, title: "Miter Limit" })), line(pick({ butt: "Butt Cap", round: "Round Cap", square: "Projecting Cap" }, "cap", "butt", "Cap"), pick({ miter: "Miter Join", round: "Round Join", bevel: "Bevel Join" }, "join", "miter", "Corner")),
    line(field("Dash", dash(0), v => restyle({ dash: v > 0 ? [v, dash(1) || v] : undefined }), { min: 0, unit: "pt", title: "Length of dashes, 0 for a full line" }), field("Gap", dash(1), v => restyle({ dash: v > 0 ? [dash(0) || v, v] : undefined }), { min: 0, unit: "pt", title: "Space between dashes" }))];
}
function swapColors() { const n = picked().find(x => x.type !== "image"), a = n ? n.fill : style.fill, b = n ? n.stroke : style.stroke; restyle({ fill: b || null, stroke: a || null }); }

/** Choosing one color: free choice, ink values for print, or shades of grey. In a gradient, the marked color. */
let stopNow = 0;
function picker(paint, set) {
  const box = el("div", { className: "picker" }); let current = paint || { rgb: "#000000" }, put = set;
  if (paint?.kind) { stopNow = clamp(stopNow, 0, paint.stops.length - 1); current = paint.stops[stopNow]; put = (p, label) => { const stops = paint.stops.map((s, i) => i === stopNow ? { at: s.at, ...p } : s); set({ ...paint, stops, rgb: stops[0].rgb }, label); }; }
  if (current.spot) box.append(hint(`Special ink: ${current.spot.name}, ${Math.round(current.spot.tint * 100)} %. Choosing another color replaces it.`));
  const mode = doc.mode || "rgb";
  if (mode === "grey") { const v = Math.round((1 - luminanceOf(current.rgb)) * 100); box.append(inkRow("Black", v, 0, 100, x => { const g = 1 - x / 100; put({ rgb: toHex([g * 255, g * 255, g * 255]), gray: r3(g) }, "color"); }, " %")); }
  else {
    box.append(square(current, put));
    if (mode === "cmyk") { const ink = current.cmyk || screenToInk(current.rgb); ["Cyan", "Magenta", "Yellow", "Black"].forEach((name, i) => box.append(inkRow(name, Math.round(ink[i] * 100), 0, 100, v => { ink[i] = v / 100; put({ rgb: inkToScreen(ink), cmyk: [...ink] }, "color"); }, " %"))); if (!current.cmyk) box.append(hint("Estimated inks. Saving uses the print profile, unless you set one here.")); }
    else { const v = parts(current.rgb); ["Red", "Green", "Blue"].forEach((name, i) => box.append(inkRow(name, v[i], 0, 255, x => { v[i] = x; put({ rgb: toHex(v) }, "color"); }))); }
  }
  const hex = el("input", { type: "text", value: current.rgb, ariaLabel: "Color code", spellcheck: false, className: "hex" }); hex.onchange = () => { const v = hex.value.trim().replace(/^#?/, "#").toLowerCase(), full = /^#[0-9a-f]{3}$/.test(v) ? "#" + [...v.slice(1)].map(c => c + c).join("") : v; if (/^#[0-9a-f]{6}$/.test(full)) put({ rgb: full }); else hex.value = current.rgb; };
  box.append(line(hex, ...(window.EyeDropper ? [button("dropper", "Pick a color from the screen", async () => { try { put({ rgb: (await new EyeDropper().open()).sRGBHex }); } catch { /* closed again */ } })] : [])));
  return box;
}
/** One ink or light: its letter, a slider, and the number, which can be typed too. */
function inkRow(name, value, min, max, set, unitText = "") {
  const letter = name === "Black" ? "K" : name[0];
  const i = el("input", { type: "range", min, max, value, ariaLabel: name }), n = el("input", { type: "text", value, ariaLabel: name + " value", className: "num" }); i.dataset.ink = letter;
  i.oninput = () => { n.value = i.value; set(+i.value); }; n.onfocus = () => n.select(); n.onchange = () => { const v = number(n.value); if (v != null) { i.value = clamp(v, min, max); set(+i.value); } }; n.onkeydown = e => { if (e.key === "Enter") n.blur(); };
  return el("label", { className: "ink" }, el("span", { textContent: letter, title: name }), i, n, el("i", { textContent: unitText.trim() }));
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
const textNow = (f, own) => { const nodes = chosenTexts(); return nodes.length ? common(nodes, f) : own; };
const setText = patch => { Object.assign(textStyle, patch); const nodes = chosenTexts(); if (nodes.length) nodes.forEach(n => retype(n.id, patch)); else draw(); };
const setTextSize = v => { textStyle.size = v; const nodes = chosenTexts(); nodes.length ? nodes.forEach(n => retype(n.id, { size: r3(v / scaleOf(n.m)) })) : draw(); };
function fontButtons() {
  const nodes = chosenTexts(), font = textNow(n => n.font, textStyle.font), info = fontList.byKey?.[font ? font.key : !nodes.length && fontList.usual], b = el("button", { type: "button", className: "fontname", title: "Font Family", onclick: () => openFonts(b, k => setText({ font: { key: k } })) }, el("span", { textContent: info ? info.family : font?.name || (font ? "Font" : nodes.length ? "Several fonts" : "Choose a font") }));
  const styles = info ? fontList.families[info.family] : null; return [b, ...(styles?.length > 1 ? [pickOne(Object.fromEntries(styles.map(s => [s.key, s.style])), info.key, k => setText({ font: { key: k } }), "Font Style")] : [])];
}
const sizeField = () => field("Size", textNow(n => r3(n.size * scaleOf(n.m)), textStyle.size), setTextSize, { min: .5, unit: "pt", title: "Font Size" });
function characterRows() {
  const inside2 = textNow(n => n.font, null)?.inside, size = textNow(n => n.size * scaleOf(n.m), textStyle.size), lead = textNow(n => n.leading || 1.2, textStyle.leading);
  return [...fontButtons().map(b => line(b)), ...(inside2 ? [hint("This font came with the file. It holds only the letters that were used in it.")] : []), line(sizeField(), field("Leading", lead && size ? lead * size : undefined, v => setText({ leading: r3(v / (size || textStyle.size)) }), { min: .1, unit: "pt", title: "Leading, the distance between lines" })), line(field("Tracking", textNow(n => n.tracking || 0, textStyle.tracking), v => setText({ tracking: v }), { step: 10, title: "Tracking, the space between letters in thousandths of the size" }))];
}
const paragraphRows = () => { const now = textNow(n => n.align || "left", textStyle.align); return [line(...[["left", "Align Left"], ["center", "Align Center"], ["right", "Align Right"], ["justify", "Justify"]].map(([k, t]) => button("text-" + k, t, () => setText({ align: k }), now === k)))]; };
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
function closePopups() { $("fonts").hidden = $("menu").hidden = $("pop").hidden = true; popMake = null; document.querySelectorAll(".sub").forEach(n => n.remove()); if (menuOpen) { menuOpen = null; for (const b of $("menus").children) b.classList.remove("opened"); } }

/* ---- pictures ---- */
const traceSet = { colors: 6, detail: 50 };
const PRESET_TRACE = { logo: ["6 Colors", 6, 50], bw: ["Black and White Logo", 1, 60], three: ["3 Colors", 3, 50], many: ["16 Colors", 16, 60], fine: ["High Detail", 32, 90] };
function traceRows(n) {
  const now = Object.keys(PRESET_TRACE).find(k => PRESET_TRACE[k][1] === traceSet.colors && PRESET_TRACE[k][2] === traceSet.detail) || "own", again2 = () => { panelsShown = ""; draw(); };
  return [line(el("span", { className: "grow", textContent: "Preset" }), pickOne({ ...Object.fromEntries(Object.entries(PRESET_TRACE).map(([k, v]) => [k, v[0]])), own: "Custom" }, now, k => { if (PRESET_TRACE[k]) [, traceSet.colors, traceSet.detail] = PRESET_TRACE[k]; again2(); }, "Preset")), slider("Colors", traceSet.colors, 1, 32, v => { traceSet.colors = v; }), slider("Paths", traceSet.detail, 0, 100, v => { traceSet.detail = v; }, " %"),
    line(wordButton("Trace", () => n ? traceIt(n) : note("Choose a picture first."))), hint("With 1 color it becomes a black drawing without background. Drawings and logos work better than photos.")];
}
function pictureRows(n) {
  const dpi = n.pixels ? Math.round(n.pixels / (n.w * Math.hypot(n.m[0], n.m[1]) / 72)) : 0;
  return [head("Image"), ...(dpi ? [hint(dpi < 200 ? `${dpi} pixels per inch at this size. Print shops usually ask for 300.` : `${dpi} pixels per inch at this size.`)] : []), head("Image Trace"), ...traceRows(n)];
}
const traceIt = attempt(async n => {
  if (!n) return note("Choose a picture first.");
  note("Finding the shapes.", true);
  const r = await api("trace", { key, src: n.src, ...traceSet }), m = mul([n.w / r.w, 0, 0, n.h / r.h, 0, 0], n.m);
  if (!r.shapes.length) return note("No shapes were found. Try more colors or more detail.");
  const g = { id: newId(), type: "group", name: "Traced picture", opacity: 1, children: r.shapes.map(s => ({ id: newId(), type: "path", shape: moveShape(s.shape, m), fill: { rgb: s.fill }, stroke: null, opacity: 1 })) };
  commit(withLayers(remap(doc.layers, x => x.id === n.id ? [{ ...x, visible: false }, g] : x))); choose([g.id]); note(`${r.shapes.length} shapes. The picture is still there, hidden below them.`);
});

/* ---- the control bar ---- */
const HELP = { select: "Click an object to select it. Double-click goes into a group. Alt and drag makes a copy.", points: "Click a path to see its points. Double-click a line to add a point. Alt moves one handle alone.", pen: "Click for corners, drag for curves. Click the first point to close. Esc ends the path.", addpoint: "Click a selected path to add a point.", delpoint: "Click a point to take it away. The path stays closed.", convert: "Click a point for a corner. Drag it for a curve. Drag a handle to move it alone.",
  scissors: "Click a path to cut it there.", rotate: "Drag to rotate. Click first to set the center. Double-click the tool for an angle.", reflect: "Drag to turn the mirror line. Click first to set the center. Double-click the tool for an axis.", scale: "Drag to scale. Click first to set the center. Double-click the tool for percent.",
  curvature: "Click for points, the curve follows. Double-click a point for a corner, or Alt and click. Esc ends the path.", brush: "Paint a line with the brush from the panel Brushes. Its points and its brush can change later.", blob: "Paint an area. It joins areas of the same color. [ and ] change the size.", smooth: "Drag along a selected path to make it calmer.", patheraser: "Drag along a selected path to take that part away.",
  eraser: "Drag over shapes to cut them away. [ and ] change the size, Alt and drag takes a rectangle. A selection protects all others.", knife: "Drag across shapes to cut them in two. Shift keeps the cut straight.", builder: "Choose shapes first. Drag over areas to put them together, Alt and click takes an area away.",
  free: "Draw with the button held down. End where you started to close the path.", line: "Drag a line. Shift keeps it straight.", rect: "Drag, or click for exact numbers. Shift makes a square, Alt starts from the middle.", round: "Drag, or click for exact numbers. Shift makes a square, Alt starts from the middle.", ellipse: "Drag, or click for exact numbers. Shift makes a circle, Alt starts from the middle.", polygon: "Drag from the center. Arrow up and down change the sides.", star: "Drag from the center. Arrow up and down change the points.",
  text: "Click to write, or drag a frame that breaks the lines by itself.", gradient: "Drag over the selected object to place its gradient.", dropper: "Click an object to take over its look.", page: "Drag an artboard to move it, or its edges to change its size.", hand: "Drag to move the view.", zoom: "Click to come closer. Alt and click goes back." };
const alignRow = () => el("div", { className: "line tight" }, ...[["al-left", "Horizontal Align Left", "left"], ["al-center", "Horizontal Align Center", "center"], ["al-right", "Horizontal Align Right", "right"], ["al-top", "Vertical Align Top", "top"], ["al-middle", "Vertical Align Center", "middle"], ["al-bottom", "Vertical Align Bottom", "bottom"], ["spread-x", "Horizontal Distribute Space", "spreadX"], ["spread-y", "Vertical Distribute Space", "spreadY"]].map(([pic, title, way]) => button(pic, title, () => align(way))));
const pathfinderRow = () => el("div", { className: "line tight" }, ...[["unite", "Unite", "unite"], ["minus", "Minus Front", "minus"], ["intersect", "Intersect", "intersect"], ["exclude", "Exclude", "exclude"]].map(([pic, title, way]) => button(pic, title, () => combine(way))));
const PARTING = [["divide", "Divide", "divide"], ["trim", "Trim", "trim"], ["merge", "Merge", "merge"], ["crop", "Crop", "crop"], ["lines", "Outline", "outline"], ["minus-back", "Minus Back", "minusBack"]], partingRow = () => el("div", { className: "line tight" }, ...PARTING.map(([pic, title, way]) => button(pic, title, () => pathfinder(way))));
function barRow() {
  const nodes = picked(), gap = () => el("hr"), out = [el("b", { className: "kind", textContent: kindOf(nodes) }), gap()], leaves = leavesOf(nodes), texts = chosenTexts();
  if ((tool === "points" || tool === "pen" || tool === "convert") && points.size) out.push(el("span", { textContent: "Convert:" }), wordButton("Corner", () => toggleSmooth("corner"), "Convert Selected Anchor Points to Corner"), wordButton("Smooth", () => toggleSmooth("smooth"), "Convert Selected Anchor Points to Smooth"), button("trash", "Remove Selected Anchor Points", () => removePoints(points)), wordButton("Join", joinEnds, "Close an open path, or connect the ends of two paths (Ctrl+J)"), gap());
  if (!nodes.length || painted().length) out.push(el("span", { textContent: "Fill:" }), well("fill", true), el("span", { textContent: "Stroke:" }), well("stroke", true), strokeWidth(), gap());
  if (texts.length && texts.length === leaves.length || tool === "text") out.push(...fontButtons(), sizeField(), ...paragraphRows()[0].childNodes, gap());
  if (leaves.length === 1 && leaves[0].type === "image") out.push(wordButton("Image Trace", () => traceIt(leaves[0])), gap());
  if (nodes.length) out.push(opacityField(nodes), gap(), ...(nodes.length > 1 || tool === "select" ? [...alignRow().childNodes].slice(0, nodes.length > 2 ? 8 : 6) : []), gap(), ...barPlace());
  else out.push(wordButton("Document Setup", setupDialog, "Ctrl+Alt+P"));
  return out;
}
const barPlace = () => { const rows = placeRows(picked()); return rows.length ? [...rows[0].querySelectorAll(".field")].sort((a, b) => "XYWH".indexOf(a.textContent[0]) - "XYWH".indexOf(b.textContent[0])) : []; };

/* ---- layers ---- */
const openRows = new Set(), NAMES = { path: "<Path>", text: "Type", image: "<Image>", group: "<Group>", layer: "Layer" };
function layerPanel() {
  let layerTint = ""; const rows = [], row = (n, depth) => {
    const kids = n.children, open = openRows.has(n.id), isLayer = n.type === "layer", tint = depth ? layerTint : layerTint = LAYER_COLORS[doc.layers.indexOf(n) % LAYER_COLORS.length];
    const face = el("i", { className: "face" }); if (n.type === "path" || n.type === "text") face.style.background = showPaint(n.fill) || showPaint(n.stroke) || "none"; else if (n.type === "image") face.style.background = `url("/drawings/${key}/${n.src}") center/cover`; else if (kids) face.append(icon(isLayer ? "layers" : "folder"));
    const name = el("span", { className: "grow", textContent: n.name || (n.type === "text" ? n.text : n.rect ? "<Rectangle>" : NAMES[n.type]) });
    const r = el("div", { className: "row1" + (sel.has(n.id) || isLayer && n.id === activeLayer()?.id ? " on" : "") + (n.visible === false ? " off" : ""), draggable: true, tabIndex: 0 },
      small(n.visible === false ? "eye-off" : "eye", n.visible === false ? "Show" : "Hide", () => commit(patched(new Set([n.id]), x => ({ ...x, visible: x.visible === false })))), small(n.locked ? "lock" : "unlock", n.locked ? "Unlock" : "Lock", () => { if (!n.locked) for (const x of walk([n])) sel.delete(x.id); commit(patched(new Set([n.id]), x => ({ ...x, locked: !x.locked }))); }), el("i", { className: "stripe", style: `background:${tint}` }),
      kids ? el("button", { type: "button", className: "fold", title: open ? "Close" : "Open", textContent: open ? "\u25be" : "\u25b8", onclick: e => { e.stopPropagation(); open ? openRows.delete(n.id) : openRows.add(n.id); panelsShown = ""; draw(); } }) : el("b", { className: "fold" }), face, name, el("i", { className: "mark" + (sel.has(n.id) ? " on" : ""), style: `--k:${tint}` }));
    r.style.setProperty("--deep", depth * 14 + "px");
    r.onclick = e => { if (isLayer) { layerId = n.id; panelsShown = ""; if (!n.locked) { choose(e.detail > 1 ? [] : n.children.filter(x => !x.locked).map(x => x.id)); } return draw(); } if (find(n.id).trail.some(x => x.locked) || n.locked) return note("This object is locked."); e.shiftKey || e.ctrlKey ? sel.has(n.id) ? sel.delete(n.id) : sel.add(n.id) : choose([n.id]); draw(); };
    name.ondblclick = e => { e.stopPropagation(); const i = el("input", { type: "text", value: n.name || name.textContent, className: "rename", maxLength: 80 }); name.replaceWith(i); i.focus(); i.select(); i.onblur = () => { panelsShown = ""; const v = i.value.trim(); if (v && v !== n.name) commit(patched(new Set([n.id]), x => ({ ...x, name: v }))); else draw(); }; i.onkeydown = ev => { ev.stopPropagation(); if (ev.key === "Enter") i.blur(); }; };
    r.ondragstart = e => { e.dataTransfer.setData("text/plain", n.id); dragged = n.id; }; r.ondragover = e => { if (!dragged || dragged === n.id) return; e.preventDefault(); const b = r.getBoundingClientRect(), t = (e.clientY - b.top) / b.height; r.dataset.drop = kids && t > .28 && (t < .72 || isLayer && find(dragged).node.type !== "layer") ? "in" : t < .5 ? "above" : "below"; }; r.ondragleave = () => { delete r.dataset.drop; };
    r.ondrop = e => { e.preventDefault(); const where = r.dataset.drop; delete r.dataset.drop; dropRow(dragged, n.id, where); dragged = null; };
    rows.push(r); if (kids && open) for (const k of [...kids].reverse().slice(0, 500)) row(k, depth + 1);
  };
  for (const l of [...doc.layers].reverse()) row(l, 0);
  return [el("div", { className: "rows", title: "Drag to change the order. Double-click a name to change it." }, ...rows), el("div", { className: "line foot" }, el("span", { className: "grow", textContent: doc.layers.length === 1 ? "1 Layer" : `${doc.layers.length} Layers` }), button("plus", "Create New Layer", () => { const l = newLayer("Layer " + (doc.layers.length + 1)); layerId = l.id; commit(withLayers([...doc.layers, l])); }),
    button("trash", "Delete Selection", () => { if (sel.size && ![...sel].every(i => activeLayer()?.children.some(n => n.id === i)) || sel.size && sel.size < activeLayer()?.children.length) return remove(); const l = activeLayer(); if (!l) return; if (doc.layers.length < 2) return note("A drawing needs at least one layer."); choose([]); commit(withLayers(doc.layers.filter(x => x.id !== l.id))); }))];
}
/** Each layer has a color, which the outlines of its selected objects have too. */
const LAYER_COLORS = ["#4f8dff", "#ff4f4f", "#3fbf5f", "#e8b400", "#d45fff", "#19b8c4", "#ff8a3c", "#9a9a9a"];
const layerColor = id => { const trail = find(id)?.trail, l = trail?.[0]?.id || id; return LAYER_COLORS[Math.max(doc.layers.findIndex(x => x.id === l), 0) % LAYER_COLORS.length]; };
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
function artboardsPanel() {
  const b = board();
  const card = (x, i) => { const s = 40 / Math.max(x.w, x.h), p = el("div", { className: "pagecard", role: "button", tabIndex: 0, draggable: true, title: "Drag to change the order. Double-click the name to change it.", onclick: () => showBoard(x) }, el("i"), el("span", { className: "grow", textContent: x.name, ondblclick: () => ask("Name of the artboard", x.name, v => { if (v) commit({ ...doc, artboards: doc.artboards.map(q => q.id === x.id ? { ...q, name: v } : q) }); }) }), el("small", { textContent: i + 1 })); p.dataset.board = x.id; if (thumbs.has(x.id)) p.firstChild.append(thumbs.get(x.id)); p.firstChild.style.cssText = `width:${x.w * s}px;height:${x.h * s}px`; p.setAttribute("aria-pressed", x.id === b.id);
    p.ondragstart = e => e.dataTransfer.setData("page", x.id); p.ondragover = e => { if (e.dataTransfer.types.includes("page")) e.preventDefault(); }; p.ondrop = e => { e.preventDefault(); e.stopPropagation(); const from = doc.artboards.find(q => q.id === e.dataTransfer.getData("page")); if (!from || from.id === x.id) return; const rest = doc.artboards.filter(q => q.id !== from.id); rest.splice(doc.artboards.indexOf(x), 0, from); commit(settle({ ...doc, artboards: rest })); }; return p; };
  thumbDoc = null;
  return [el("div", { className: "pages" + (doc.facing ? " facing" : "") }, ...doc.artboards.map(card)), el("div", { className: "line foot" }, el("span", { className: "grow", textContent: doc.artboards.length === 1 ? "1 Artboard" : `${doc.artboards.length} Artboards` }), button("front", "Duplicate Artboard", () => addPage(true)), button("plus", "New Artboard", () => addPage(false)), button("trash", "Delete Artboard", removePage))];
}
/** Size, margins, and columns of an artboard: in Properties while the Artboard tool is chosen. */
function artboardRows() {
  const b = board(), u = unit.size, sized = (patch, next) => "w" in patch || "h" in patch ? settle(next) : next, sizeName = Object.entries(SIZES).find(([, [w, h]]) => Math.abs(mm(w) - Math.min(b.w, b.h)) < 1.5 && Math.abs(mm(h) - Math.max(b.w, b.h)) < 1.5 || Math.abs(mm(h) - b.h) < 1.5 && Math.abs(mm(w) - b.w) < 1.5)?.[0] || "own";
  const put = (patch, label) => commit(sized(patch, { ...doc, artboards: doc.artboards.map(x => artboardRows.all || x.id === b.id ? { ...x, ...patch } : x) }), label), size = { unit: unit.name };
  return [head("Artboard"), line(pickOne({ ...Object.fromEntries(Object.keys(SIZES).map(k => [k, k])), own: "Custom" }, sizeName, k => { if (SIZES[k]) { const [w, h] = SIZES[k].map(mm), wide = b.w > b.h && w < h; put({ w: wide ? h : w, h: wide ? w : h }); } }, "Preset"), wordButton("Portrait or Landscape", () => put({ w: b.h, h: b.w }), "Swap width and height")),
    line(field("W", b.w / u, v => put({ w: r3(v * u) }), { min: 1, title: "Artboard Width", ...size }), field("H", b.h / u, v => put({ h: r3(v * u) }), { min: 1, title: "Artboard Height", ...size })),
    head("Margins and Bleed"), line(field("Margins", (b.margin || 0) / u, v => put({ margin: r3(v * u) }), { min: 0, ...size }), field("Bleed", (b.bleed || 0) / u, v => put({ bleed: r3(v * u) }), { min: 0, title: "Extra picture around the page that is cut off after printing. 3 mm is usual", ...size })),
    line(field("Columns", b.columns || 1, v => put({ columns: clamp(Math.round(v), 1, 12) }), { min: 1 }), field("Gutter", (b.gap ?? 12) / u, v => put({ gap: r3(v * u) }), { min: 0, title: "Space between columns", ...size })),
    el("label", { className: "tick" }, el("input", { type: "checkbox", checked: !!artboardRows.all, onchange: e => { artboardRows.all = e.target.checked; } }), "Change all artboards together"), el("label", { className: "tick", title: "Pages 2 and 3, 4 and 5, and so on lie side by side, the way an open booklet looks" }, el("input", { type: "checkbox", checked: !!doc.facing, onchange: e => commit(inRow({ ...doc, facing: e.target.checked })) }), "Facing pages")];
}
/** Every panel, with its name and key in the Window menu. */
const DOCK = {
  properties: { title: "Properties", make: propertiesPanel }, layers: { title: "Layers", key: "F7", make: () => layerPanel() }, artboards: { title: "Artboards", make: artboardsPanel },
  color: { title: "Color", key: "F6", make: colorPanel }, swatches: { title: "Swatches", make: swatchesPanel }, gradient: { title: "Gradient", key: "Ctrl+F9", make: () => [el("div", { className: "colors" }, which2(), el("div", { className: "picker" }, ...gradientPanel()))] }, stroke: { title: "Stroke", key: "Ctrl+F10", make: strokePanel }, brushes: { title: "Brushes", key: "F5", make: () => brushesPanel() },
  align: { title: "Align", key: "Shift+F7", make: () => [alignRow(), hint("One object is aligned to its artboard, several to each other.")] }, pathfinder: { title: "Pathfinder", key: "Ctrl+Shift+F9", make: () => [head("Shape Modes"), pathfinderRow(), head("Pathfinders"), partingRow()] }, transform: { title: "Transform", key: "Shift+F8", make: () => sel.size ? placeRows(picked()) : [hint("Nothing is selected.")] },
  character: { title: "Character", key: "Ctrl+T", make: characterRows }, paragraph: { title: "Paragraph", key: "Ctrl+Alt+T", make: paragraphRows }, trace: { title: "Image Trace", make: () => traceRows(chosenLeaves().find(n => n.type === "image")) },
};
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
  const b = board(), i = doc.artboards.indexOf(b), right = Math.max(...doc.artboards.map(x => x.x + x.w)), next = { ...b, id: newId(), name: `Artboard ${doc.artboards.length + 1}`, x: r3(right + 40) }; let layers = doc.layers;
  if (copyIt) { const own = new Set(contentOf(b).map(n => n.id)), m = shift(next.x - b.x, 0); layers = layers.map(l => { const twins = l.children.filter(n => own.has(n.id)).map(n => ({ ...moveNode(fresh(n), m), onPage: next.id })); return twins.length ? { ...l, children: [...l.children, ...twins] } : l; }); }
  boardId = next.id; commit(settle({ ...doc, layers, artboards: [...doc.artboards.slice(0, i + 1), next, ...doc.artboards.slice(i + 1)] })); showBoard(board());
}
function removePage() {
  if (doc.artboards.length < 2) return note("A drawing needs at least one artboard."); const b = board(), i = doc.artboards.indexOf(b), own = new Set(contentOf(b).map(n => n.id)), left = doc.artboards.filter(x => x.id !== b.id);
  boardId = left[Math.min(i, left.length - 1)].id; commit(settle({ ...withLayers(remap(doc.layers, n => own.has(n.id) ? null : n)), artboards: left })); choose([]); showBoard(board());
}
/** Small pictures of the pages, made in quiet moments. */
let thumbTimer = 0, thumbDoc = null; const thumbs = new Map();
function drawThumbs() {
  clearTimeout(thumbTimer); if (thumbDoc === doc || !document.querySelector(".pagecard")) return;
  thumbTimer = setTimeout(() => {
    if (fingers) return drawThumbs(); thumbDoc = doc; const all = [...walk(doc.layers)].length; if (all > 4000) return;
    document.querySelectorAll(".pagecard").forEach(card => { const b = doc.artboards.find(x => x.id === card.dataset.board); if (!b) return; const s = svg("svg", { viewBox: `${b.x} ${b.y} ${b.w} ${b.h}`, "aria-hidden": "true" });
      for (const l of doc.layers) { if (l.visible === false) continue; const g = svg("g"); for (const n of l.children) { const q = boxOf(n), item = made.get(n.id)?.item; if (item && q && n.visible !== false && q[0] < b.x + b.w && q[2] > b.x && q[1] < b.y + b.h && q[3] > b.y) g.append(item.cloneNode(true)); } s.append(g); }
      if (doc.mode === "grey") s.classList.add("grey"); thumbs.set(b.id, s); card.firstChild.replaceChildren(s); });
  }, 500);
}
