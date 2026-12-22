"use strict";
/* The drawing and its geometry.

   doc = { name, mode, artboards: [{ id, name, x, y, w, h, bleed, margin, columns }], layers: [node] }, layers from the bottom to the top.
   A node is a layer, group, path, text, or image. pdf_read.py makes the same kind, and pdf_write.py saves it.
   Nodes are never changed in place. Every edit makes new ones, so undo only has to remember the drawing before. */

const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const icon = name => { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"), u = document.createElementNS("http://www.w3.org/2000/svg", "use"); u.setAttribute("href", "#i-" + name); s.append(u); return s; };
const clamp = (v, low, high) => Math.min(Math.max(v, low), high);
const r3 = v => Math.round(v * 1000) / 1000;
const newId = () => "n" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

async function api(what, data, raw) {
  const answer = await fetch("/api/" + what, { method: "POST", headers: { "Content-Type": raw ? "application/octet-stream" : "application/json" }, body: raw || JSON.stringify(data || {}) }).catch(() => null);
  if (!answer) throw new Error("The app is not running any more. Open it again. Your last saved state is kept.");
  if (answer.headers.get("Content-Type") === "application/octet-stream") return { bytes: await answer.arrayBuffer(), notes: JSON.parse(answer.headers.get("X-Notes") || "[]") };
  const out = await answer.json();
  if (!answer.ok) throw new Error(out.error);
  return out;
}

/* ---- matrices and shapes ---- */
const ONE = [1, 0, 0, 1, 0, 0];
const mul = (m, n) => [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3], m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]];
const at = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const scaleOf = m => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
function inverse(m) { const d = m[0] * m[3] - m[1] * m[2] || 1e-9; return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d]; }
const shift = (x, y) => [1, 0, 0, 1, x, y];
/** Stretch or turn around a point. */
const around = (m, x, y) => mul(mul(shift(-x, -y), m), shift(x, y));
const turn = a => [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0];

const movePart = (s, m) => ({ closed: s.closed, p: s.p.map(a => [...at(m, a[0], a[1]), ...at(m, a[2], a[3]), ...at(m, a[4], a[5])].map(r3)) });
const moveShape = (shape, m) => shape.map(s => movePart(s, m));
const corner = (x, y) => [x, y, x, y, x, y];
const rectShape = (x, y, w, h, r = 0) => {
  if (!r) return [{ closed: true, p: [corner(x, y), corner(x + w, y), corner(x + w, y + h), corner(x, y + h)] }];
  r = Math.min(r, w / 2, h / 2); const k = r * .4477;
  return [{ closed: true, p: [[x + r, y, x + k, y, x + r, y], [x + w - r, y, x + w - r, y, x + w - k, y], [x + w, y + r, x + w, y + k, x + w, y + r], [x + w, y + h - r, x + w, y + h - r, x + w, y + h - k],
    [x + w - r, y + h, x + w - k, y + h, x + w - r, y + h], [x + r, y + h, x + r, y + h, x + k, y + h], [x, y + h - r, x, y + h - k, x, y + h - r], [x, y + r, x, y + r, x, y + k]] }];
};
const ellipseShape = (x, y, w, h) => { const a = w / 2, b = h / 2, cx = x + a, cy = y + b, k = .5523;
  return [{ closed: true, p: [[cx, y, cx - a * k, y, cx + a * k, y], [x + w, cy, x + w, cy - b * k, x + w, cy + b * k], [cx, y + h, cx + a * k, y + h, cx - a * k, y + h], [x, cy, x, cy + b * k, x, cy - b * k]] }]; };
const starShape = (cx, cy, r, n, inner, angle = -Math.PI / 2) => { const count = inner < 1 ? n * 2 : n;
  return [{ closed: true, p: Array.from({ length: count }, (_, i) => { const a = angle + i * 2 * Math.PI / count, d = inner < 1 && i % 2 ? r * inner : r; return corner(cx + Math.cos(a) * d, cy + Math.sin(a) * d); }) }]; };

const straight = (a, b) => a[4] === a[0] && a[5] === a[1] && b[2] === b[0] && b[3] === b[1];
function pathData(shape) {
  let out = "";
  for (const { p, closed } of shape) {
    if (!p.length) continue;
    out += `M${r3(p[0][0])} ${r3(p[0][1])}`;
    for (let i = 1; i <= p.length - (closed ? 0 : 1); i++) {
      const a = p[i - 1], b = p[i % p.length];
      if (straight(a, b)) { if (i < p.length) out += `L${r3(b[0])} ${r3(b[1])}`; }
      else out += `C${r3(a[4])} ${r3(a[5])} ${r3(b[2])} ${r3(b[3])} ${r3(b[0])} ${r3(b[1])}`;
    }
    if (closed) out += "Z";
  }
  return out;
}
const bez = (a, b, c, d, t) => { const u = 1 - t; return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d; };
/** Every piece between two anchors: [part, index, from, to]. */
function* pieces(shape) { for (let s = 0; s < shape.length; s++) { const { p, closed } = shape[s]; for (let i = 0; i < p.length - (closed ? 0 : 1); i++) yield [s, i, p[i], p[(i + 1) % p.length]]; } }
const join2 = (a, b) => !a ? b : !b ? a : [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
function shapeBox(shape) {
  let box = null;
  const add = (x, y) => { box = join2(box, [x, y, x, y]); };
  for (const { p } of shape) for (const a of p) add(a[0], a[1]);
  for (const [, , a, b] of pieces(shape)) {
    if (straight(a, b)) continue;
    for (const i of [0, 1]) { // where the curve turns back
      const [p0, p1, p2, p3] = [a[i], a[4 + i], b[2 + i], b[i]], A = -p0 + 3 * p1 - 3 * p2 + p3, B = 2 * (p0 - 2 * p1 + p2), C = p1 - p0, d = B * B - 4 * A * C;
      for (const t of Math.abs(A) < 1e-9 ? [-C / B] : d < 0 ? [] : [(-B + Math.sqrt(d)) / (2 * A), (-B - Math.sqrt(d)) / (2 * A)]) if (t > 0 && t < 1) add(bez(a[0], a[4], b[2], b[0], t), bez(a[1], a[5], b[3], b[1], t));
    }
  }
  return box;
}
const boxShape = (b, m) => moveShape(rectShape(b[0], b[1], b[2] - b[0], b[3] - b[1]), m);
const boxes = new WeakMap();
/** The box around an object, without the width of its line. */
function boxOf(node) {
  if (boxes.has(node)) return boxes.get(node);
  let b = null;
  if (node.children) { b = node.clip ? shapeBox(node.clip.shape) : node.children.reduce((all, n) => join2(all, boxOf(n)), null); }
  else if (node.type === "path") b = shapeBox(node.shape);
  else if (node.type === "image") b = shapeBox(boxShape([0, 0, node.w, node.h], node.m));
  else b = shapeBox(boxShape(node.box || [0, -node.size, node.size, node.size * .3], node.m));
  boxes.set(node, b);
  return b;
}
const movePaint = (paint, m) => paint?.kind ? { ...paint, m: mul(paint.m, m) } : paint;
/** An object moved, stretched, or turned. Lines and dashes grow with it. */
function moveNode(node, m) {
  const grow = scaleOf(m), out = { ...node };
  if (node.children) { out.children = node.children.map(n => moveNode(n, m)); if (node.trace) out.trace = { ...node.trace, picture: moveNode(node.trace.picture, m) }; if (node.clip) out.clip = { ...node.clip, shape: moveShape(node.clip.shape, m) }; return out; }
  out.fill = movePaint(node.fill, m); out.stroke = movePaint(node.stroke, m);
  if (node.width && Math.abs(grow - 1) > 1e-6) { out.width = r3(node.width * grow); if (node.dash) out.dash = node.dash.map(v => r3(v * grow)); }
  if (node.type !== "path") out.m = mul(node.m, m);
  else if (node.rect && !m[1] && !m[2] && m[0] > 0 && m[3] > 0) { // a rectangle keeps the radius of its corners
    const { x, y, w, h, r } = node.rect; out.rect = { x: m[0] * x + m[4], y: m[3] * y + m[5], w: w * m[0], h: h * m[3], r }; out.shape = rectShape(out.rect.x, out.rect.y, out.rect.w, out.rect.h, r);
  } else { out.shape = moveShape(node.shape, m); delete out.rect; }
  return out;
}

/* ---- the tree ---- */
let doc = null, key = null;
const sel = new Set(); // ids of the selected objects
let inside = null; // the group that was opened with a double-click

function find(id, nodes = doc.layers, trail = []) {
  for (const node of nodes) { if (node.id === id) return { node, trail, nodes }; if (node.children) { const hit = find(id, node.children, [...trail, node]); if (hit) return hit; } }
  return null;
}
function* walk(nodes) { for (const n of nodes) { yield n; if (n.children) yield* walk(n.children); } }
/** New list where `change(node)` replaces each node it gives something else for: another node, a list, or null to take it out. */
function remap(nodes, change) {
  let same = true; const out = [];
  for (const n of nodes) {
    let r = change(n);
    if (r === n && n.children) { const kids = remap(n.children, change); if (kids !== n.children) r = { ...n, children: kids }; }
    if (r !== n) same = false;
    if (Array.isArray(r)) out.push(...r); else if (r) out.push(r);
  }
  return same ? nodes : out;
}
const withLayers = layers => ({ ...doc, layers });
/** The drawing with some objects changed. */
const patched = (ids, change, from = doc) => ({ ...from, layers: remap(from.layers, n => ids.has(n.id) ? change(n) : n) });
const picked = () => { const out = []; for (const n of walk(doc.layers)) if (sel.has(n.id)) out.push(n); return out; };
const pickedBox = () => picked().reduce((b, n) => join2(b, boxOf(n)), null);
/** Copies need their own names. */
const fresh = node => ({ ...node, id: newId(), ...(node.children ? { children: node.children.map(fresh) } : {}) });

let layerId = null; // where new objects go
function activeLayer() { let l = doc.layers.find(l => l.id === layerId && !l.locked && l.visible !== false); if (!l) { l = [...doc.layers].reverse().find(l => !l.locked && l.visible !== false); layerId = l?.id || null; } return l; }
/** The drawing with new objects on top of the active layer, or inside the open group. */
function withNew(nodes) {
  const into = inside && find(inside)?.node.children ? inside : activeLayer()?.id;
  if (!into) { const layer = newLayer("Layer " + (doc.layers.length + 1), nodes); layerId = layer.id; return withLayers([...doc.layers, layer]); }
  return patched(new Set([into]), n => ({ ...n, children: [...n.children, ...nodes] }));
}
const newLayer = (name, children = []) => ({ id: newId(), type: "layer", name, visible: true, locked: false, children });

/* ---- undo and saving ---- */
let past = [], future = [], saveTimer = 0, saving = null, dirty = false, lastLabel = "", lastTime = 0;
/** Take over a changed drawing. Changes with the same label within a moment count as one step. */
function commit(next, label = "", before = doc) {
  next = mendThreads(next, before);
  if (next === before) { doc = next; return draw(); }
  if (!(label && label === lastLabel && Date.now() - lastTime < 900 && past.length)) { past.push({ doc: before, sel: [...sel] }); if (past.length > 200) past.shift(); }
  lastLabel = label; lastTime = Date.now(); future = []; doc = next; changed(); draw();
}
function step(from, to) {
  if (!from.length) return;
  const last = from.pop(); to.push({ doc, sel: [...sel] }); doc = last.doc; lastLabel = "";
  sel.clear(); for (const id of last.sel) if (find(id)) sel.add(id);
  if (inside && !find(inside)) inside = null;
  points.clear(); changed(); draw();
}
const undo = () => step(past, future), redo = () => step(future, past);
function changed() { dirty = true; $("savedText").textContent = "Saving"; clearTimeout(saveTimer); saveTimer = setTimeout(save, 700); }
async function save() {
  clearTimeout(saveTimer);
  if (saving) { await saving; if (!dirty) return; }
  dirty = false;
  saving = api("keep", { key, drawing: doc }).then(r => { key = r.key; localStorage.last = key; if (!dirty) $("savedText").textContent = "Saved"; $("saved").classList.remove("bad"); },
    e => { dirty = true; $("savedText").textContent = "Not saved"; $("saved").classList.add("bad"); saveTimer = setTimeout(save, 4000); console.warn(e.message); });
  await saving; saving = null;
}
addEventListener("beforeunload", e => { if (dirty) { save(); e.preventDefault(); } });

let noteTimer = 0;
function note(text, stay) { $("note").textContent = text; $("note").hidden = !text; clearTimeout(noteTimer); if (!stay) noteTimer = setTimeout(() => { $("note").hidden = true; }, 3500 + text.length * 45); }
/** Run something that may fail, and say what went wrong. */
const attempt = fn => async (...a) => { try { return await fn(...a); } catch (e) { console.warn(e); note(e.message); } };
