"use strict";
/* Dialogs with fields, and the commands that need them: move, rotate, reflect, scale, exact shapes, new document, document setup. */

/** Fields: { k, label, value, kind: "number" | "text" | "select" | "tick", unit, min, options, on(value, set) }.
    `make(values, copy)` gives the changed drawing, or does something itself and gives nothing. */
function formDialog(title, fields, make, { copy, preview, ok = "OK" } = {}) {
  const d = $("asking"), before = doc, values = Object.fromEntries(fields.map(f => [f.k, f.value])), inputs = {};
  const shown = f => f.kind === "number" ? String(Math.round((values[f.k] ?? 0) / (f.unit === "size" ? unit.size : 1) * 1000) / 1000) : values[f.k];
  const show = () => { if (preview && box.checked) { doc = before; doc = make(values, false) || before; draw(); } };
  const set = (k, v) => { values[k] = v; const f = fields.find(x => x.k === k), i = inputs[k]; if (i) f.kind === "tick" ? i.checked = v : i.value = shown(f); };
  const read = f => { const i = inputs[f.k]; let v = f.kind === "tick" ? i.checked : i.value; if (f.kind === "number") { v = number(v); if (v == null) return set(f.k, values[f.k]); if (f.unit === "size") v *= unit.size; if (f.min != null) v = Math.max(f.min, v); if (f.max != null) v = Math.min(f.max, v); if (f.whole) v = Math.round(v); } values[f.k] = v; if (f.kind === "number") i.value = shown(f); f.on?.(v, set, values); show(); };
  const box = el("input", { type: "checkbox", checked: true, onchange: () => { if (box.checked) show(); else { doc = before; draw(); } } });
  const finish = twin => { fields.forEach(f => { if (document.activeElement === inputs[f.k]) read(f); }); d.onclose = d.onkeydown = null; d.close(); doc = before; const next = make(values, twin); if (next) commit(next, "", before); else draw(); };
  const row = f => {
    const id = "f-" + f.k, i = f.kind === "select" ? pickOne(f.options, f.value, () => read(f), f.label) : el("input", { type: f.kind === "tick" ? "checkbox" : "text", ...(f.kind === "tick" ? { checked: f.value } : { value: shown(f), spellcheck: false }), onchange: () => read(f) });
    i.id = id; inputs[f.k] = i; if (f.kind === "number") i.onkeydown = e => { if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); i.value = String((number(i.value) || 0) + (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : 1)); read(f); } };
    return f.kind === "tick" ? el("label", { className: "tick formrow" }, el("span"), el("span", {}, i, " " + f.label)) : el("label", { className: "formrow", htmlFor: id }, el("span", { textContent: f.label + ":" }), el("span", {}, i, f.unit ? el("i", { textContent: f.unit === "size" ? unit.name : f.unit }) : ""));
  };
  d.replaceChildren(el("h2", { textContent: title }), el("div", { className: "form" }, ...fields.map(row)),
    el("div", { className: "row" }, ...(preview ? [el("label", { className: "tick first" }, box, "Preview")] : []), ...(copy ? [el("button", { type: "button", className: "small", textContent: "Copy", onclick: () => finish(true) })] : []), el("button", { type: "button", className: "primary", textContent: ok, onclick: () => finish(false) }), el("button", { type: "button", className: "small", textContent: "Cancel", onclick: () => d.close() })));
  d.onkeydown = e => { if (e.key === "Enter" && e.target.tagName !== "BUTTON") { e.preventDefault(); finish(false); } };
  d.onclose = () => { d.onclose = d.onkeydown = null; doc = before; draw(); };
  d.showModal(); const first = d.querySelector("input,select"); first?.focus(); first?.select?.(); show();
}

/* ---- transform ---- */
/** The last move, turn, or stretch, for "Transform Again". */
let again = null, pivot = null;
const middle = () => { const b = pickedBox(); return pivot || [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]; };
/** The drawing with the selection transformed, or with a transformed copy of it. */
function transformed(m, copy) {
  if (!copy) return patched(sel, n => moveNode(n, m));
  const twins = new Map(picked().map(n => [n.id, moveNode(fresh(n), m)])), next = withLayers(remap(doc.layers, n => twins.has(n.id) ? [n, twins.get(n.id)] : n));
  transformed.twins = [...twins.values()].map(n => n.id); return next;
}
function transform(m, copy) { again = { m, copy }; const next = transformed(m, copy); if (copy) choose(transformed.twins); return next; }
function transformAgain() { if (!sel.size) return note("Choose an object first."); if (!again) return note("Move, rotate, or scale something first. This repeats the last change."); commit(transform(again.m, again.copy)); }
const ready = then => () => sel.size ? then() : note("Choose an object first.");
/** Keeps the matrix of the preview apart from the one that counts. */
const byMatrix = matrixOf => (v, copy) => { if ($("asking").open) return transformed(matrixOf(v), false); return transform(matrixOf(v), copy); };
const moveDialog = ready(() => formDialog("Move", ["Horizontal", "Vertical"].map((label, i) => ({ k: "xy"[i], label, kind: "number", unit: "size", value: again?.m.slice(0, 4).join() === "1,0,0,1" ? again.m[4 + i] : 0 })), byMatrix(v => shift(v.x, v.y)), { copy: true, preview: true }));
const rotateDialog = ready(() => { const [x, y] = middle(); formDialog("Rotate", [{ k: "a", label: "Angle", kind: "number", unit: "°", value: 0 }], byMatrix(v => around(turn(-v.a * Math.PI / 180), x, y)), { copy: true, preview: true }); });
const scaleDialog = ready(() => { const [x, y] = middle(); formDialog("Scale", [{ k: "same", label: "Uniform", kind: "tick", value: true, on: (v, set, all) => { if (v) set("h", all.w); } }, { k: "w", label: "Horizontal", kind: "number", unit: "%", value: 100, on: (v, set, all) => { if (all.same) set("h", v); } }, { k: "h", label: "Vertical", kind: "number", unit: "%", value: 100, on: (v, set, all) => { if (all.same) set("w", v); } }],
  byMatrix(v => around([v.w / 100 || .001, 0, 0, v.h / 100 || .001, 0, 0], x, y)), { copy: true, preview: true }); });
const mirror = a => { const c = Math.cos(2 * a), s = Math.sin(2 * a); return [c, s, s, -c, 0, 0]; };
const reflectDialog = ready(() => { const [x, y] = middle(); formDialog("Reflect", [{ k: "axis", label: "Axis", kind: "select", options: { v: "Vertical", h: "Horizontal", own: "Angle" }, value: "v" }, { k: "a", label: "Angle", kind: "number", unit: "°", value: 90, on: (_, set) => set("axis", "own") }],
  byMatrix(v => around(mirror((v.axis === "v" ? 90 : v.axis === "h" ? 0 : -v.a) * Math.PI / 180), x, y)), { copy: true, preview: true }); });

/** A click with a shape tool asks for exact numbers. */
const lastShape = { w: 100, h: 100, r: 12, radius: 50, inner: 25, sides: 6, points: 5, length: 100, angle: 0 };
function shapeDialog(kind, [x, y]) {
  const size = (k, label) => ({ k, label, kind: "number", unit: "size", min: .01, value: lastShape[k] }), names = { rect: "Rectangle", round: "Rounded Rectangle", ellipse: "Ellipse", polygon: "Polygon", star: "Star", line: "Line Segment" };
  const fields = { rect: [size("w", "Width"), size("h", "Height")], round: [size("w", "Width"), size("h", "Height"), { ...size("r", "Corner Radius"), min: 0 }], ellipse: [size("w", "Width"), size("h", "Height")], polygon: [size("radius", "Radius"), { k: "sides", label: "Sides", kind: "number", whole: true, min: 3, max: 200, value: lastShape.sides }],
    star: [size("radius", "Radius 1"), size("inner", "Radius 2"), { k: "points", label: "Points", kind: "number", whole: true, min: 3, max: 200, value: lastShape.points }], line: [size("length", "Length"), { k: "angle", label: "Angle", kind: "number", unit: "°", value: lastShape.angle }] }[kind];
  formDialog(names[kind], fields, v => {
    Object.assign(lastShape, v); const a = v.angle * Math.PI / 180;
    const shape = kind === "rect" || kind === "round" ? { rect: { x: r3(x), y: r3(y), w: v.w, h: v.h, r: v.r || 0 }, shape: rectShape(r3(x), r3(y), v.w, v.h, v.r || 0) } : kind === "ellipse" ? { shape: ellipseShape(x, y, v.w, v.h) } : kind === "polygon" ? { shape: starShape(x, y, v.radius, v.sides, 1) } : kind === "star" ? { shape: starShape(x, y, v.radius, v.points, Math.min(v.inner / v.radius, .999)) } : { shape: [{ closed: false, p: [corner(x, y), corner(x + Math.cos(a) * v.length, y - Math.sin(a) * v.length)] }] };
    const node = { id: newId(), type: "path", ...(kind === "line" ? lineStyle() : fullStyle()), ...shape }; choose([node.id]); return withNew([node]);
  });
}

/* ---- documents ---- */
const MODES = { rgb: "RGB Color", cmyk: "CMYK Color", grey: "Grayscale" };
const PRESETS = { "A4": [210, 297], "A5": [148, 210], "A6": [105, 148], "A3": [297, 420], "Letter": [215.9, 279.4], "Business card": [85, 55], "Square": [210, 210], "Web, 1920 x 1080 px": [677.333, 381], "Social post, 1080 x 1350 px": [381, 476.25] };
function newDialog() {
  const swap = (v, set, { w, h }) => { if (v === "wide" ? w < h : w > h) { set("w", h); set("h", w); } };
  formDialog("New Document", [
    { k: "name", label: "Name", kind: "text", value: "Untitled" },
    { k: "preset", label: "Preset", kind: "select", options: { ...Object.fromEntries(Object.keys(PRESETS).map(k => [k, k])), own: "Custom" }, value: "A4", on: (v, set) => { if (PRESETS[v]) { const [w, h] = PRESETS[v].map(mm); set("w", w); set("h", h); set("way", w > h ? "wide" : "tall"); if (/px/.test(v)) set("mode", "rgb"); } } },
    { k: "count", label: "Artboards", kind: "number", whole: true, min: 1, max: 100, value: 1 }, { k: "w", label: "Width", kind: "number", unit: "size", min: 1, value: mm(210), on: (_, set) => set("preset", "own") }, { k: "h", label: "Height", kind: "number", unit: "size", min: 1, value: mm(297), on: (_, set) => set("preset", "own") },
    { k: "way", label: "Orientation", kind: "select", options: { tall: "Portrait", wide: "Landscape" }, value: "tall", on: swap }, { k: "bleed", label: "Bleed", kind: "number", unit: "size", min: 0, value: 0 }, { k: "margin", label: "Margins", kind: "number", unit: "size", min: 0, value: 0 }, { k: "columns", label: "Columns", kind: "number", whole: true, min: 1, max: 12, value: 1 },
    { k: "facing", label: "Facing pages, for booklets and zines", kind: "tick", value: false }, { k: "mode", label: "Color Mode", kind: "select", options: MODES, value: "cmyk" },
  ], v => { queueMicrotask(async () => { if (doc && dirty) await save(); startNew(v.name.trim() || "Untitled", Array.from({ length: v.count }, (_, i) => ({ ...newBoard(`Artboard ${i + 1}`, 1, 1, i * (v.w + 40), { bleed: v.bleed, margin: v.margin, columns: v.columns }), w: r3(v.w), h: r3(v.h) })), v.mode); if (v.facing) { doc = inRow({ ...doc, facing: true }); showAll(); draw(); } }); }, { ok: "Create" });
}
function setupDialog() {
  const b = board();
  formDialog("Document Setup", [
    { k: "name", label: "Name", kind: "text", value: doc.name }, { k: "units", label: "Units", kind: "select", options: UNIT_NAMES, value: unit.name, on: v => { $("asking").close(); setUnit(v); setupDialog(); } }, { k: "bleed", label: "Bleed", kind: "number", unit: "size", min: 0, value: b.bleed || 0 }, { k: "margin", label: "Margins", kind: "number", unit: "size", min: 0, value: b.margin || 0 },
    { k: "columns", label: "Columns", kind: "number", whole: true, min: 1, max: 12, value: b.columns || 1 }, { k: "gap", label: "Gutter", kind: "number", unit: "size", min: 0, value: b.gap ?? 12 }, { k: "facing", label: "Facing pages", kind: "tick", value: !!doc.facing }, { k: "mode", label: "Color Mode", kind: "select", options: MODES, value: doc.mode || "rgb" },
  ], v => { const next = { ...doc, name: v.name.trim() || doc.name, mode: v.mode, facing: v.facing, artboards: doc.artboards.map(x => ({ ...x, bleed: r3(v.bleed), margin: r3(v.margin), columns: v.columns, gap: r3(v.gap) })) }; return v.facing !== !!doc.facing ? inRow(next) : next; });
}
/** Shows every key, from the same lists that the menus and the tools use. */
function keysDialog() {
  const d = $("asking"), rows = list => list.map(([n, k]) => el("p", { className: "keyrow" }, el("span", { textContent: n }), el("kbd", { textContent: k })));
  d.replaceChildren(el("h2", { textContent: "Keyboard Shortcuts" }), el("div", { className: "keylist" }, el("h3", { textContent: "Tools" }), ...rows(TOOLBOX.flat().filter(t => t.key).map(t => [t.name, t.key])), ...rows([["Hold for the hand", "Space"], ["Hold for the last selection tool", "Ctrl"], ["Fill or stroke in front", "X"], ["Swap fill and stroke", "Shift+X"], ["Usual fill and stroke", "D"], ["No fill or stroke", "/"], ["Hide all panels", "Tab"], ["Hide the panels at the right", "Shift+Tab"]]),
    ...Object.entries(MENUS()).flatMap(([title, items]) => { const flat = items.flatMap(i => !i ? [] : i.sub ? i.sub.filter(Boolean).map(x => [`${i.name} > ${x.name}`, x.key]) : [[i.name, i.key]]).filter(x => x[1]); return flat.length ? [el("h3", { textContent: title }), ...rows(flat)] : []; })), el("div", { className: "row" }, el("button", { type: "button", className: "primary", textContent: "OK", onclick: () => d.close() })));
  d.onclose = null; d.onkeydown = null; d.showModal();
}
