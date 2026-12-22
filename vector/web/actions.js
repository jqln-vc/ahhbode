"use strict";
/* What can be done with the selected objects. */

const need = (n, text) => { if (picked().length < n) { note(text); return false; } return true; };
function choose(ids) { sel.clear(); for (const i of ids) sel.add(i); points.clear(); }
/** Look of the selected objects: fill, stroke, width, opacity, and so on. Groups pass it on to what is in them. */
function restyle(patch, label) {
  for (const k of ["fill", "stroke", "width", "cap", "join"]) if (k in patch) style[k] = patch[k];
  if (!sel.size) return draw();
  const own = "opacity" in patch || "blend" in patch, dress = n => n.children ? own ? { ...n, ...patch } : { ...n, children: n.children.map(dress) } : n.type === "image" && !own ? n : place({ ...n, ...patch, ...(patch.stroke && !n.width ? { width: style.width, cap: style.cap, join: style.join } : {}) }, patch);
  commit(patched(sel, dress), label);
}
/** A gradient chosen in the panel is laid across each object. */
function place(n, patch) {
  for (const k of ["fill", "stroke"]) { const p = patch[k]; if (p?.kind && !p.placed) { const old = find(n.id)?.node[k]; if (old?.kind === p.kind) n[k] = { ...p, p: old.p, m: old.m }; else { const b = boxOf(n) || [0, 0, 1, 1]; n[k] = { ...gradientOver(b, p.stops[0], p.stops[1] || p.stops[0], p.kind), stops: p.stops, rgb: p.stops[0].rgb }; } } }
  return n;
}
function adoptStyle() { const n = picked().flatMap(x => [...walk([x])]).find(x => x.type === "path" || x.type === "text"); if (n) { style.fill = n.fill || null; style.stroke = n.stroke || null; if (n.width) style.width = n.width; if (n.cap) style.cap = n.cap; if (n.join) style.join = n.join; } }

function remove() {
  if ((tool === "points" || tool === "pen") && points.size) return removePoints(points);
  if (sel.size) { const ids = new Set(sel); commit(withLayers(remap(doc.layers, n => ids.has(n.id) && n.type !== "layer" ? null : n))); choose([]); }
}
function removePoints(ids) {
  const gone = new Map(); for (const k of ids) { const [id, s, i] = k.split(":"); if (!gone.has(id)) gone.set(id, new Set()); gone.get(id).add(`${s}:${i}`); }
  points.clear();
  commit(withLayers(remap(doc.layers, n => { if (!gone.has(n.id)) return n; const shape = n.shape.map((part, s) => ({ ...part, p: part.p.filter((_, i) => !gone.get(n.id).has(`${s}:${i}`)) })).filter(p => p.p.length > 1); return shape.length ? reshape(n, shape) : null; })));
  for (const id of [...sel]) if (!find(id)) sel.delete(id);
}
function toggleSmooth(to) {
  if (!points.size) return note("Choose one or more points first.");
  commit(editPoints((a, part, i) => {
    const smooth = a[2] !== a[0] || a[3] !== a[1] || a[4] !== a[0] || a[5] !== a[1];
    if (to === "corner" || to == null && smooth) return corner(a[0], a[1]);
    const n = part.p.length, b = part.p[part.closed ? (i + n - 1) % n : Math.max(i - 1, 0)], c = part.p[part.closed ? (i + 1) % n : Math.min(i + 1, n - 1)], d = Math.hypot(c[0] - b[0], c[1] - b[1]) || 1, u = [(c[0] - b[0]) / d, (c[1] - b[1]) / d], l = Math.hypot(a[0] - b[0], a[1] - b[1]) / 3, r = Math.hypot(c[0] - a[0], c[1] - a[1]) / 3;
    return [a[0], a[1], a[0] - u[0] * l, a[1] - u[1] * l, a[0] + u[0] * r, a[1] + u[1] * r];
  }));
}
/** Close an open line, or connect two free ends. */
function joinEnds() {
  const open = picked().flatMap(n => n.type === "path" ? n.shape.map((s, i) => ({ n, s, i })).filter(x => !x.s.closed) : []);
  if (!open.length) return note("There is no open line here.");
  if (open.length === 1) return commit(patched(new Set([open[0].n.id]), n => reshape(n, n.shape.map((s, i) => i === open[0].i ? { ...s, closed: true } : s))));
  let [a, b] = open, best = null; const flip = p => [...p].reverse().map(v => [v[0], v[1], v[4], v[5], v[2], v[3]]);
  for (const fa of [0, 1]) for (const fb of [0, 1]) { const p = fa ? flip(a.s.p) : a.s.p, q = fb ? flip(b.s.p) : b.s.p, d = Math.hypot(p[p.length - 1][0] - q[0][0], p[p.length - 1][1] - q[0][1]); if (!best || d < best.d) best = { d, p, q }; }
  const last = best.p[best.p.length - 1], first = best.q[0], line = best.d < .5 ? [...best.p.slice(0, -1), [last[0], last[1], last[2], last[3], first[4], first[5]], ...best.q.slice(1)] : [...best.p, ...best.q];
  const rest = (n, i) => n.shape.filter((_, k) => k !== i);
  commit(withLayers(remap(doc.layers, n => { if (n.id === a.n.id) return reshape(n, [...(b.n.id === n.id ? n.shape.filter((_, k) => k !== a.i && k !== b.i) : rest(n, a.i)), { closed: false, p: line }]); if (n.id === b.n.id) { const left = rest(n, b.i); return left.length ? reshape(n, left) : null; } return n; })));
  choose([a.n.id]);
}

/** Put the selected objects together where the topmost of them is. */
function gather(make) {
  const nodes = picked(), ids = new Set(nodes.map(n => n.id)), top = nodes[nodes.length - 1].id, made = make(nodes);
  commit(withLayers(remap(doc.layers, n => n.id === top ? made : ids.has(n.id) ? null : n))); choose(made.map(n => n.id));
}
/* ---- lock, hide, choose alike ---- */
const everyNode = () => [...walk(doc.layers)].filter(n => n.type !== "layer"), freeNodes = () => doc.layers.filter(l => !l.locked && l.visible !== false).flatMap(l => [...walk(l.children)]).filter(n => !n.locked && n.visible !== false);
function lockThem() { if (!sel.size) return; const ids = new Set(sel); choose([]); commit(patched(ids, n => ({ ...n, locked: true }))); }
function hideThem() { if (!sel.size) return; const ids = new Set(sel); choose([]); commit(patched(ids, n => ({ ...n, visible: false }))); }
function unlockAll() { const ids = new Set(everyNode().filter(n => n.locked).map(n => n.id)); commit(patched(ids, n => ({ ...n, locked: false }))); choose(ids); }
function unhideAll() { const ids = new Set(everyNode().filter(n => n.visible === false).map(n => n.id)); commit(patched(ids, n => ({ ...n, visible: true }))); choose(ids); }
function invert() { const was = new Set(sel); chooseAll(); for (const id of was) sel.delete(id); draw(); }
function selectSame(f) { const first = leavesOf(picked())[0]; if (!first) return; const want = JSON.stringify(f(first) ?? null); choose(freeNodes().filter(n => !n.children && (n.type === "image") === (first.type === "image") && JSON.stringify(f(n) ?? null) === want).map(n => n.id)); inside = null; draw(); }
function selectAll(f) { const ids = freeNodes().filter(f).map(n => n.id); if (!ids.length) return note("There are none in this drawing."); choose(ids); draw(); }
function reverseThem() { commit(patched(new Set(leavesOf(picked()).map(n => n.id)), n => n.type === "path" ? reshape(n, n.shape.map(s => ({ ...s, p: [...s.p].reverse().map(v => [v[0], v[1], v[4], v[5], v[2], v[3]]) }))) : n)); }
/** The line around a shape becomes a shape. The fill stays below it. */
const outlineStroke = attempt(async () => {
  const lines = leavesOf(picked()).filter(n => n.type === "path" && n.stroke && (n.width ?? 1) > 0), made2 = new Map(); if (!lines.length) return note("Choose a path with a stroke first.");
  if (lines.some(n => n.brush)) return expandBrush();
  for (const n of lines) { const { shape } = await api("outline", { shape: n.shape, width: n.width || 1, cap: n.cap, join: n.join, miter: n.miter, dash: n.dash }), edge = reshape({ ...n, id: newId(), fill: n.stroke, stroke: null, fillOpacity: n.strokeOpacity, rule: undefined, name: undefined }, shape); delete edge.dash; made2.set(n.id, n.fill ? { id: newId(), type: "group", name: "Group", opacity: 1, children: [{ ...n, stroke: null }, edge] } : edge); }
  commit(withLayers(remap(doc.layers, n => made2.get(n.id) || n))); choose([...made2.values()].map(n => n.id)); draw();
});
/** The artboard gets the size of the artwork on it, or of the selection. */
function fitBoard(chosen2) { const b = board(), box = chosen2 ? pickedBox() : contentOf(b).reduce((a, n) => join2(a, boxOf(n)), null); if (!box) return note("There is nothing on this artboard."); commit({ ...doc, artboards: doc.artboards.map(x => x.id === b.id ? { ...x, x: r3(box[0]), y: r3(box[1]), w: r3(Math.max(box[2] - box[0], 1)), h: r3(Math.max(box[3] - box[1], 1)) } : x) }); }

const group = () => need(1, "Choose the objects for the group first.") && gather(nodes => [{ id: newId(), type: "group", name: "Group", children: nodes, opacity: 1 }]);
function releaseClip() { if (!picked().some(n => n.clip)) return note("This is not a clipping mask."); ungroup(true); }
function ungroup(masks) {
  const groups = picked().filter(n => n.type === "group" && (masks !== true || n.clip)); if (!groups.length) return note("This is not a group.");
  const ids = new Set(groups.map(n => n.id)), kids = groups.flatMap(g => g.clip ? [...g.children, clipPath(g)] : g.children).map(n => n.id); inside = null;
  const next = withLayers(remap(doc.layers, n => ids.has(n.id) ? [...n.children, ...(n.clip ? [clipPath(n)] : [])] : n)); commit(next); choose(kids);
}
const clipPath = g => ({ id: g.id + "c", type: "path", name: "Clipping shape", shape: g.clip.shape, rule: g.clip.rule, fill: null, stroke: null, opacity: 1 });
/** The topmost shape cuts out what is below it. */
function clip() {
  if (!need(2, "Choose a shape and the objects below it. The shape on top becomes the frame.")) return;
  const top = picked().pop(); if (top.type !== "path") return note("The object on top must be a shape.");
  gather(nodes => [{ id: newId(), type: "group", name: "Clip group", children: nodes.slice(0, -1), clip: { shape: top.shape, rule: top.rule || "nonzero" }, opacity: 1 }]);
}
function order(way) {
  if (!sel.size) return;
  const sort = nodes => { const mine = nodes.filter(n => sel.has(n.id)); if (!mine.length) return nodes.some(n => n.children) ? remapKids(nodes) : nodes;
    if (way === "front") return [...nodes.filter(n => !sel.has(n.id)), ...mine]; if (way === "back") return [...mine, ...nodes.filter(n => !sel.has(n.id))];
    const out = [...nodes]; if (way === "up") { for (let i = out.length - 2; i >= 0; i--) if (sel.has(out[i].id) && !sel.has(out[i + 1].id)) [out[i], out[i + 1]] = [out[i + 1], out[i]]; } else for (let i = 1; i < out.length; i++) if (sel.has(out[i].id) && !sel.has(out[i - 1].id)) [out[i], out[i - 1]] = [out[i - 1], out[i]]; return out; };
  const remapKids = nodes => nodes.map(n => { if (!n.children) return n; const kids = sort(n.children); return kids === n.children ? n : { ...n, children: kids }; });
  commit(withLayers(remapKids(doc.layers)));
}
function align(way) {
  const nodes = picked(); if (!nodes.length) return;
  const all = nodes.length > 1 ? pickedBox() : boardBox(boardUnder(boxOf(nodes[0]))), move = new Map();
  if (way === "spreadX" || way === "spreadY") {
    if (!need(3, "Choose at least three objects to space them evenly.")) return;
    const k = way === "spreadX" ? 0 : 1, line = nodes.map(n => ({ n, b: boxOf(n) })).sort((a, b) => a.b[k] + a.b[k + 2] - b.b[k] - b.b[k + 2]), total = line.reduce((s, x) => s + x.b[k + 2] - x.b[k], 0), gap = (all[k + 2] - all[k] - total) / (line.length - 1); let place = all[k];
    for (const x of line) { move.set(x.n.id, k ? [0, place - x.b[1]] : [place - x.b[0], 0]); place += x.b[k + 2] - x.b[k] + gap; }
  } else for (const n of nodes) { const b = boxOf(n); move.set(n.id, { left: [all[0] - b[0], 0], center: [(all[0] + all[2] - b[0] - b[2]) / 2, 0], right: [all[2] - b[2], 0], top: [0, all[1] - b[1]], middle: [0, (all[1] + all[3] - b[1] - b[3]) / 2], bottom: [0, all[3] - b[3]] }[way]); }
  commit(patched(sel, n => moveNode(n, shift(...move.get(n.id)))));
}
const boardUnder = b => doc.artboards.find(a => (b[0] + b[2]) / 2 >= a.x && (b[0] + b[2]) / 2 <= a.x + a.w && (b[1] + b[3]) / 2 >= a.y && (b[1] + b[3]) / 2 <= a.y + a.h) || board();
function flip(way) { const b = pickedBox(); if (b) commit(transform(around(way === "x" ? [-1, 0, 0, 1, 0, 0] : [1, 0, 0, -1, 0, 0], (b[0] + b[2]) / 2, (b[1] + b[3]) / 2))); }

const combine = attempt(async way => {
  const nodes = picked().flatMap(n => [...walk([n])]).filter(n => n.type === "path");
  if (nodes.length < (way === "unite" ? 1 : 2)) return note("Choose at least two shapes.");
  const { shape } = await api("combine", { way, shapes: nodes.map(n => ({ shape: n.shape, rule: n.rule })) });
  const look = way === "minus" ? nodes[0] : nodes[nodes.length - 1];
  gather(() => [reshape({ ...look, id: newId(), rule: undefined, name: undefined }, shape)]);
});
/** Several shapes in one, with holes where they overlap. And back. */
function compound(make) {
  const nodes = picked().filter(n => n.type === "path");
  if (make === false && !(nodes.length === 1 && nodes[0].shape.length > 1)) return note("This is not a compound path.");
  if (make !== true && nodes.length === 1 && nodes[0].shape.length > 1) return gather(() => letterShapes(nodes[0].shape, true).map(shape => ({ ...reshape(nodes[0], shape), id: newId() })));
  if (nodes.length > 1) gather(() => [{ ...reshape(nodes[0], nodes.flatMap(n => n.shape)), id: newId(), rule: "evenodd" }]); else note("Choose at least two shapes.");
}
/** Outlines sorted into letters: a hole belongs to the outline around it. */
function letterShapes(shape, each) {
  if (each) return shape.map(s => [s]);
  const all = shape.map(s => ({ s, b: shapeBox([s]) })).filter(x => x.b), size = b => (b[2] - b[0]) * (b[3] - b[1]), out = [];
  for (const x of [...all].sort((p, q) => size(q.b) - size(p.b))) { const home = out.find(o => o.b[0] <= x.b[0] && o.b[1] <= x.b[1] && o.b[2] >= x.b[2] && o.b[3] >= x.b[3] && size(o.b) > size(x.b)); home ? home.parts.push(x.s) : out.push({ b: x.b, parts: [x.s] }); }
  return out.sort((p, q) => all.findIndex(x => x.s === p.parts[0]) - all.findIndex(x => x.s === q.parts[0])).map(o => o.parts);
}
const textToShapes = attempt(async () => {
  const texts = picked().flatMap(n => [...walk([n])]).filter(n => n.type === "text"); if (!texts.length) return note("Choose a text first.");
  const made = new Map();
  for (const n of texts) {
    const { parts } = n.codes ? await api("letters", { d: n.d }) : await api("text", { ...n, key });
    const { text, font, size, m, d, box, codes, wrap, align: _, tracking, leading, id, ...look } = n;
    made.set(id, { id: newId(), type: "group", name: text.slice(0, 40), opacity: n.opacity ?? 1, blend: n.blend, children: letterShapes(moveShape(parts, m)).map(shape => ({ ...look, id: newId(), type: "path", opacity: 1, blend: undefined, shape })) });
  }
  commit(withLayers(remap(doc.layers, n => made.get(n.id) || n))); choose([...made.values()].map(n => n.id)); draw(); note("The letters are shapes now. Double-click one to change its points.");
});

let clipboard = [], clipboardFrom = null;
let clipboardText = "Ahhbode Vector";
/** Objects also go to the other apps, as SVG text in points from the top left of the artboard. */
function copyText(nodes) {
  const b = board(), num = v => r3(v), paint2 = (n, k) => n[k] ? (n[k].kind ? n[k].stops[0].rgb : n[k].rgb) || "#000000" : "none", paths = leavesOf(flatNodes(nodes)).filter(n => n.type === "path");
  if (!paths.length) return "Ahhbode Vector"; const root = svg("svg", { xmlns: SVG, width: num(b.w) + "pt", height: num(b.h) + "pt", viewBox: `0 0 ${num(b.w)} ${num(b.h)}`, "data-ahhbode": "vector" }, ...paths.map(n => svg("path", { d: pathData(moveShape(n.shape, shift(-b.x, -b.y)).map(s => ({ ...s, p: s.p.map(a => a.map(r3)) }))), fill: paint2(n, "fill"), "fill-rule": n.rule || "nonzero", stroke: paint2(n, "stroke"), "stroke-width": n.stroke ? n.width || 1 : 0 })));
  return new XMLSerializer().serializeToString(root);
}
function copy() { if (sel.size) { clipboard = picked(); clipboardFrom = key; clipboardText = copyText(clipboard); navigator.clipboard?.writeText(clipboardText).catch(() => {}); } }
/** Paste goes to the middle of the view. "front" and "back" keep the place, next to the selected object. */
const paste = attempt(async (where = "view") => {
  if (!clipboard.length) return;
  if (clipboardFrom !== key) { await settled(); clipboard = (await api("bring", { key, from: clipboardFrom, nodes: clipboard })).nodes; clipboardFrom = key; } const b = clipboard.reduce((a, n) => join2(a, boxOf(n)), null), c = $("canvas"); let m = ONE;
  if (where === "view" && b) { const x = (c.clientWidth / 2 - view.x) / view.z, y = (c.clientHeight / 2 - view.y) / view.z; m = shift(r3(x - (b[0] + b[2]) / 2), r3(y - (b[1] + b[3]) / 2)); }
  const twins = clipboard.map(n => moveNode(fresh(n), m)), near2 = picked().map(n => n.id), spot = (where === "front" ? near2[near2.length - 1] : where === "back" && near2[0]) || null;
  commit(spot ? withLayers(remap(doc.layers, n => n.id === spot ? where === "front" ? [n, ...twins] : [...twins, n] : n)) : where === "back" && activeLayer() ? patched(new Set([activeLayer().id]), n => ({ ...n, children: [...twins, ...n.children] })) : withNew(twins)); choose(twins.map(n => n.id)); draw();
});
function chooseAll() { choose((inside && find(inside) ? find(inside).node.children : doc.layers.filter(l => !l.locked && l.visible !== false).flatMap(l => l.children)).filter(n => !n.locked && n.visible !== false).map(n => n.id)); draw(); }
function nudge(dx, dy, copy) {
  if (copy && sel.size && !points.size) return commit(transform(shift(dx, dy), true));
  if (points.size && tool === "points") return commit(editPoints(a => a.map((v, i) => v + (i % 2 ? dy : dx))), "nudge"); if (sel.size) commit(patched(sel, n => moveNode(n, shift(dx, dy))), "nudge"); }

/* ---- text ---- */
const textStyle = { font: null, size: 12, align: "left", tracking: 0, leading: 1.2 };
let typing = null, turns = new Map(), caretLines = []; // where the writing mark can stand, line by line, in the space of the text
/** Change words, font, or spacing. The helper draws the letters, so the page and the saved file always match. */
const retype = attempt(async (id, patch) => {
  const n = find(id)?.node; if (!n) return;
  const turnNow = (turns.get(id) || 0) + 1; turns.set(id, turnNow);
  const want = { ...n, ...patch }; if (patch.font) delete want.codes;
  pending.set(id, { ...(pending.get(id) || {}), ...patch });
  const r = await api("text", { ...want, ...pending.get(id), key });
  const now = find(id)?.node; if (turns.get(id) !== turnNow || !now) return;
  const all = pending.get(id); pending.delete(id);
  if (typing === id) caretLines = r.lines;
  const next = { ...now, ...all, d: r.d, box: r.box }; delete next.codes; if (r.codes) next.codes = r.codes; else next.font = r.font || next.font;
  commit(patched(new Set([id]), () => next), "text" + id); moveTyping();
  if (r.lost) note(`The font in the file does not have "${r.lost}". This text now uses ${next.font.name}.`); else if (r.missing) note("This font does not have some of these letters.");
});
const pending = new Map();
const newText = attempt(async (x, y, wrap) => {
  if (!textStyle.font) textStyle.font = { key: fontList.usual };
  const node = { id: newId(), type: "text", text: "", size: textStyle.size, font: { ...textStyle.font }, align: textStyle.align, tracking: textStyle.tracking, leading: textStyle.leading, m: shift(r3(x), r3(y)), fill: black(), stroke: null, opacity: 1, d: "", box: [0, -textStyle.size, wrap || 4, textStyle.size * .3], ...(wrap ? { wrap: r3(wrap) } : {}) };
  commit(withNew([node])); choose([node.id]); startTyping(node.id);
});
/** Write in the page itself. A hidden text box takes the keys, and the marks are drawn over the letters. With a place, the mark goes there. */
async function startTyping(id, p) {
  stopTyping(); typing = id; choose([id]); caretLines = [];
  const n = find(id).node, t = $("typing"); t.value = n.text; t.hidden = false; moveTyping(); t.focus(); t.setSelectionRange(n.text.length, n.text.length); draw();
  const r = await api("text", { ...n, key }).catch(() => null); if (typing !== id || !r) return;
  if (!caretLines.length) caretLines = r.lines; if (p) { const i = letterAt(p); t.setSelectionRange(i, i); } drawOver(); moveTyping();
}
/** The line and the place in it of a letter, counted from the start of the text. */
function caretOf(i) {
  let line = 0; while (line < caretLines.length - 1 && i >= caretLines[line].x.length) i -= caretLines[line++].x.length;
  const l = caretLines[line]; return l ? { line, i: Math.min(i, l.x.length - 1), x: l.x[Math.min(i, l.x.length - 1)], y: l.y } : { line: 0, i: 0, x: 0, y: 0 };
}
const lineStart = line => caretLines.slice(0, line).reduce((n, l) => n + l.x.length, 0);
const nearestIn = (line, x) => { const l = caretLines[line].x; return lineStart(line) + l.reduce((best, v, i) => Math.abs(v - x) < Math.abs(l[best] - x) ? i : best, 0); };
function letterAt(p) {
  const n = find(typing)?.node; if (!n || !caretLines.length) return 0; const [x, y] = at(inverse(n.m), ...p), step = n.size * (n.leading || 1.2);
  return nearestIn(clamp(Math.floor((y + step * .75) / step), 0, caretLines.length - 1), x);
}
/** Select from one letter to another. The mark stays at the second. */
function markLetters(a, b) { $("typing").setSelectionRange(Math.min(a, b), Math.max(a, b), b < a ? "backward" : "forward"); drawOver(); moveTyping(); }
function wordAt(i) { const v = $("typing").value; let a = i, b = i; const letter = c => c && /[\p{L}\p{N}\p{M}'’_-]/u.test(c); while (letter(v[a - 1])) a--; while (letter(v[b])) b++; markLetters(a, b === a ? Math.min(b + 1, v.length) : b); }
/** Keys that move by lines: the hidden box does not know where the lines break. */
function lineKey(e) {
  const t = $("typing"), way = t.selectionDirection === "backward", head = way ? t.selectionStart : t.selectionEnd, tail = way ? t.selectionEnd : t.selectionStart, now = caretOf(head); if (!caretLines.length) return false;
  let to; if (e.key === "Home") to = lineStart(now.line); else if (e.key === "End") to = lineStart(now.line) + caretLines[now.line].x.length - 1;
  else { const line = now.line + (e.key === "ArrowUp" ? -1 : 1); to = line < 0 ? 0 : line >= caretLines.length ? t.value.length : nearestIn(line, now.x); }
  markLetters(e.shiftKey ? tail : to, to); return true;
}
function drawCaret() {
  const n = find(typing)?.node, t = $("typing"); if (!n || !caretLines.length) return [];
  const corner = (x, y) => toScreen(...at(n.m, x, y)).map(v => v.toFixed(1)).join(","), up = n.size * .82, low = n.size * .24, a = caretOf(t.selectionStart), b = caretOf(t.selectionEnd);
  if (t.selectionStart === t.selectionEnd) return [svg("path", { d: `M${corner(a.x, a.y - up)}L${corner(a.x, a.y + low)}`, class: "caret" })];
  return caretLines.slice(a.line, b.line + 1).map((l, i) => { const x0 = i ? l.x[0] : a.x, x1 = a.line + i === b.line ? b.x : l.x[l.x.length - 1] + n.size * .15; return svg("path", { d: `M${corner(x0, l.y - up)}L${corner(x1, l.y - up)}L${corner(x1, l.y + low)}L${corner(x0, l.y + low)}Z`, class: "marked" }); });
}
function moveTyping() { if (!typing) return; const n = find(typing)?.node; if (!n) return stopTyping(); const c = caretOf($("typing").selectionEnd), [x, y] = toScreen(...at(n.m, c.x, c.y)), r = $("stage").getBoundingClientRect(), t = $("typing"); t.style.left = clamp(x, 0, r.width - 20) + "px"; t.style.top = clamp(y - 14, 0, r.height - 20) + "px"; }
function stopTyping() {
  if (!typing) return; const id = typing; typing = null; $("typing").hidden = true;
  if (!$("typing").value.trim() && find(id)) { choose([]); commit(withLayers(remap(doc.layers, n => n.id === id ? null : n)), "text" + id); }
}
