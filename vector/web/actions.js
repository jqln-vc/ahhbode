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
  if (sel.size) { const ids = new Set(sel); choose([]); commit(withLayers(remap(doc.layers, n => ids.has(n.id) && n.type !== "layer" ? null : n))); }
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
  choose(made.map(n => n.id));
  commit(withLayers(remap(doc.layers, n => n.id === top ? made : ids.has(n.id) ? null : n)));
}
const group = () => need(1, "Choose the objects for the group first.") && gather(nodes => [{ id: newId(), type: "group", name: "Group", children: nodes, opacity: 1 }]);
function ungroup() {
  const groups = picked().filter(n => n.type === "group"); if (!groups.length) return note("This is not a group.");
  const ids = new Set(groups.map(n => n.id)), kids = groups.flatMap(g => g.clip ? [...g.children, clipPath(g)] : g.children).map(n => n.id); inside = null;
  const next = withLayers(remap(doc.layers, n => ids.has(n.id) ? [...n.children, ...(n.clip ? [clipPath(n)] : [])] : n)); choose(kids); commit(next);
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
function flip(way) { const b = pickedBox(); if (b) commit(patched(sel, n => moveNode(n, around(way === "x" ? [-1, 0, 0, 1, 0, 0] : [1, 0, 0, -1, 0, 0], (b[0] + b[2]) / 2, (b[1] + b[3]) / 2)))); }

const combine = attempt(async way => {
  const nodes = picked().flatMap(n => [...walk([n])]).filter(n => n.type === "path");
  if (nodes.length < (way === "unite" ? 1 : 2)) return note("Choose at least two shapes.");
  const { shape } = await api("combine", { way, shapes: nodes.map(n => ({ shape: n.shape, rule: n.rule })) });
  const look = way === "minus" ? nodes[0] : nodes[nodes.length - 1];
  gather(() => [reshape({ ...look, id: newId(), rule: undefined, name: undefined }, shape)]);
});
/** Several shapes in one, with holes where they overlap. And back. */
function compound() {
  const nodes = picked().filter(n => n.type === "path");
  if (nodes.length === 1 && nodes[0].shape.length > 1) return gather(() => letterShapes(nodes[0].shape, true).map(shape => ({ ...reshape(nodes[0], shape), id: newId() })));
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

let clipboard = [];
function copy() { if (sel.size) { clipboard = picked(); navigator.clipboard?.writeText("Ahhbode Vector").catch(() => {}); } }
function paste(offset = 12) { if (!clipboard.length) return; const twins = clipboard.map(n => moveNode(fresh(n), shift(offset, offset))); clipboard = twins; choose(twins.map(n => n.id)); commit(withNew(twins)); }
function duplicate() { if (!sel.size) return; const twins = new Map(picked().map(n => [n.id, moveNode(fresh(n), shift(12, 12))])); const next = withLayers(remap(doc.layers, n => twins.has(n.id) ? [n, twins.get(n.id)] : n)); choose([...twins.values()].map(n => n.id)); commit(next); }
function chooseAll() { choose((inside && find(inside) ? find(inside).node.children : doc.layers.filter(l => !l.locked && l.visible !== false).flatMap(l => l.children)).filter(n => !n.locked && n.visible !== false).map(n => n.id)); draw(); }
function nudge(dx, dy) { if (points.size && tool === "points") return commit(editPoints(a => a.map((v, i) => v + (i % 2 ? dy : dx))), "nudge"); if (sel.size) commit(patched(sel, n => moveNode(n, shift(dx, dy))), "nudge"); }

/* ---- text ---- */
const textStyle = { font: null, size: 24, align: "left", tracking: 0, leading: 1.2 };
let typing = null, turns = new Map();
/** Change words, font, or spacing. The helper draws the letters, so the page and the saved file always match. */
const retype = attempt(async (id, patch) => {
  const n = find(id)?.node; if (!n) return;
  const turnNow = (turns.get(id) || 0) + 1; turns.set(id, turnNow);
  const want = { ...n, ...patch }; if (patch.font) delete want.codes;
  pending.set(id, { ...(pending.get(id) || {}), ...patch });
  const r = await api("text", { ...want, ...pending.get(id), key });
  const now = find(id)?.node; if (turns.get(id) !== turnNow || !now) return;
  const all = pending.get(id); pending.delete(id);
  const next = { ...now, ...all, d: r.d, box: r.box }; delete next.codes; if (r.codes) next.codes = r.codes; else next.font = r.font || next.font;
  commit(patched(new Set([id]), () => next), "text" + id); moveTyping();
  if (r.lost) note(`The font in the file does not have "${r.lost}". This text now uses ${next.font.name}.`); else if (r.missing) note("This font does not have some of these letters.");
});
const pending = new Map();
const newText = attempt(async (x, y, wrap) => {
  if (!textStyle.font) textStyle.font = { key: fontList.usual };
  const node = { id: newId(), type: "text", text: "", size: textStyle.size, font: { ...textStyle.font }, align: textStyle.align, tracking: textStyle.tracking, leading: textStyle.leading, m: shift(r3(x), r3(y)), fill: style.fill && !style.fill.kind ? style.fill : style.stroke && !style.stroke.kind ? style.stroke : { rgb: "#000000" }, stroke: null, opacity: 1, d: "", box: [0, -textStyle.size, wrap || 4, textStyle.size * .3], ...(wrap ? { wrap: r3(wrap) } : {}) };
  choose([node.id]); commit(withNew([node])); startTyping(node.id);
});
function startTyping(id) {
  stopTyping(); typing = id; choose([id]);
  const n = find(id).node, t = $("typing"); t.value = n.text; t.hidden = false; moveTyping(); t.focus(); if (n.text) t.select(); draw();
}
function moveTyping() { if (!typing) return; const n = find(typing)?.node; if (!n) return stopTyping(); const b = boxOf(n), [x, y] = toScreen(b[0], b[3]), r = $("stage").getBoundingClientRect(), t = $("typing"); t.style.left = clamp(x, 8, r.width - 330) + "px"; t.style.top = clamp(y + 12, 8, r.height - 110) + "px"; }
function stopTyping() {
  if (!typing) return; const id = typing; typing = null; $("typing").hidden = true;
  if (!$("typing").value.trim() && find(id)) { choose([]); commit(withLayers(remap(doc.layers, n => n.id === id ? null : n)), "text" + id); }
}
