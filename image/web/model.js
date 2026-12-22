/* The open picture: its layers, what is chosen, and the way back.

   A layer is what shared/files/psd.js describes, plus `id`, and `free`: the untouched picture behind a layer that was made larger,
   smaller, or turned, so that doing it again never makes it worse.
   The rule that makes undo simple: a canvas or an object that is in the history is never changed. Put a new one in its place.
   Before painting, `own(node)` gives the layer its own copy. */
import { newCanvas } from "/shared/files/psd.js";
import { bounds, picture, smaller, Piece } from "./render.js";
import { drawText, drawShape } from "./letters.js";

export { newCanvas, bounds };
export const state = { doc: null, picked: [], onMask: false, sel: null, color: "#1d3557", second: "#ffffff" };
/** What other files hang in here. smart(node): draws a smart object again after it was sized or its filter mask was painted. */
export const hooks = {};
const listeners = new Set();
export const onChange = work => listeners.add(work);
/** what: "layers", "view", "sel", "doc", "tabs", or "live" (while something is being dragged) */
export const changed = (what = "layers") => { for (const work of listeners) work(what); };

let counter = 0;
export function layer(more) {
  return { id: ++counter, name: "Layer", kind: "pixels", x: 0, y: 0, canvas: null, opacity: 1, fill: 1, blend: "normal", visible: true, clip: false, locked: false, mask: null, effects: null, keep: {}, ...more };
}
export function number(nodes) { for (const n of nodes) { n.id ||= ++counter; if (n.children) number(n.children); } return nodes; }

export function* walk(nodes = state.doc?.layers || [], parent = null) { for (const node of nodes) { yield [node, parent]; if (node.children) yield* walk(node.children, node); } }
export const find = id => { for (const [node] of walk()) if (node.id === id) return node; return null; };
export const parentOf = id => { for (const [node, parent] of walk()) if (node.id === id) return parent; return null; };
export const listOf = id => parentOf(id)?.children || state.doc.layers;
export const picked = () => state.picked.map(find).filter(Boolean);
export const active = () => find(state.picked.at(-1));
/** The chosen layers without those inside a chosen group, from the bottom to the top. */
export function chosen() { const out = [], ids = new Set(state.picked); (function go(list) { for (const n of list) if (ids.has(n.id)) out.push(n); else if (n.children) go(n.children); })(state.doc?.layers || []); return out; }
export function pick(ids, onMask = false) { state.picked = [].concat(ids); state.onMask = onMask; changed("layers"); }

/* ---------- several open pictures, each with its own way back ---------- */
export const opened = []; // one entry for each tab: { doc, sel, picked, onMask, history, view, keep }
let current = null, history = { list: [], at: -1 };
export const here = () => current;
export const docOf = entry => entry === current ? state.doc : entry.doc;
const park = () => { if (current) Object.assign(current, { doc: state.doc, sel: state.sel, picked: state.picked, onMask: state.onMask }); };
function unpark(entry) {
  current = entry; history = entry?.history || { list: [], at: -1 };
  Object.assign(state, entry ? { doc: entry.doc, sel: entry.sel, picked: entry.picked, onMask: entry.onMask } : { doc: null, sel: null, picked: [], onMask: false });
  document.dispatchEvent(new Event("doc-opened")); changed("doc");
}
/** Open a picture in a tab of its own. */
export function start(doc, more = {}) {
  document.dispatchEvent(new Event("leaving")); doc.layers = number(doc.layers); doc.paths = number((doc.paths || []).map(p => ({ ...p }))); doc.pathOn = null; park();
  const entry = { doc, sel: null, onMask: false, picked: doc.layers.length ? [doc.layers.at(-1).id] : [], history: { list: [], at: 0 }, ...more };
  opened.push(entry); Object.assign(state, { doc, sel: null, onMask: false, picked: entry.picked }); entry.history.list = [snapshot("Open")];
  unpark(entry); return entry;
}
export function show(entry) { if (entry === current) return; document.dispatchEvent(new Event("leaving")); park(); unpark(entry); }
export function shut(entry) {
  const i = opened.indexOf(entry); if (i < 0) return; opened.splice(i, 1);
  if (entry === current) unpark(opened[Math.min(i, opened.length - 1)] || null); else changed("tabs");
}

const clone = n => ({ ...n, mask: n.mask && { ...n.mask }, mask2: n.mask2 && { ...n.mask2 }, ...(n.fmask ? { fmask: { ...n.fmask } } : {}), ...(n.children ? { children: n.children.map(clone) } : {}) });
const snapshot = label => ({ label, doc: { ...state.doc, layers: state.doc.layers.map(clone) }, sel: state.sel, picked: [...state.picked], onMask: state.onMask });
function weight() {
  const seen = new Set(); let sum = 0;
  const add = c => { if (c && !seen.has(c)) { seen.add(c); sum += c.width * c.height * 4; } };
  for (const entry of history.list) { add(entry.sel); for (const [n] of walk(entry.doc.layers)) { add(n.canvas); add(n.mask?.canvas); add(n.mask2?.canvas); add(n.fmask?.canvas); add(n.free?.canvas); } }
  return sum;
}
/** Remember what was just done. */
export function commit(label, what = "layers") {
  for (const [n] of walk()) if (n.stale) { delete n.stale; hooks.smart?.(n); }
  history.list.length = history.at + 1; history.list.push(snapshot(label)); history.at++;
  while (history.list.length > 2 && (history.list.length > 80 || weight() > 1.6e9 / Math.max(1, opened.length))) { history.list.shift(); history.at--; }
  if (state.sel) current.lastSel = state.sel;
  state.doc.version = (state.doc.version || 0) + 1;
  changed(what);
}
function restore() {
  const entry = history.list[history.at], version = (state.doc.version || 0) + 1;
  Object.assign(state, { doc: { ...entry.doc, project: state.doc.project, name: state.doc.name, version, layers: entry.doc.layers.map(clone) }, sel: entry.sel, picked: [...entry.picked], onMask: entry.onMask });
  changed("doc-size");
}
export const undo = () => { if (history.at > 0) { const { label } = history.list[history.at--]; restore(); return label; } };
export const redo = () => { if (history.at < history.list.length - 1) { history.at++; restore(); return history.list[history.at].label; } };
export const canUndo = () => history.at > 0, canRedo = () => history.at < history.list.length - 1;
export const steps = () => ({ list: history.list.map(h => h.label), at: history.at });
export function goTo(at) { if (at !== history.at && history.list[at]) { history.at = at; restore(); } }
/** Forget changes that were only a preview. */
export const revert = () => restore();

/* ---------- pixels ---------- */
export const copy = canvas => { const c = newCanvas(canvas.width, canvas.height); c.getContext("2d").drawImage(canvas, 0, 0); return c; };
/** Text, shapes, and placed files become plain pixels. */
export function toPixels(node) {
  if (node.kind === "pixels") return node;
  if (node.kind === "fill" || !node.canvas) { const { width, height } = state.doc; node.canvas = node.kind === "fill" ? picture(state.doc, { nodes: [{ ...node, visible: true, clip: false, opacity: 1, fill: 1, blend: "normal", effects: null, mask: null, mask2: null }] }) : newCanvas(width, height); node.x = node.y = 0; }
  const was = node.kind, { vectorMask, ...keep } = node.keep; if (was !== "shape" && vectorMask) keep.vectorMask = vectorMask;
  Object.assign(node, { kind: "pixels", keep }); delete node.text; if (was === "shape") delete node.paths; delete node.paint; delete node.line; delete node.live; delete node.free; delete node.linked; delete node.fmask;
  return node;
}
/** A canvas of its own for this layer, as large as the picture, so that a brush can reach everywhere. */
export function own(node) {
  const { width, height } = state.doc, b = node.canvas ? bounds(node) : { x: 0, y: 0, w: 0, h: 0 };
  const x = Math.floor(Math.min(0, b.x)), y = Math.floor(Math.min(0, b.y)), c = newCanvas(Math.max(width, b.x + b.w) - x, Math.max(height, b.y + b.h) - y);
  if (node.canvas) c.getContext("2d").drawImage(node.canvas, node.x - x, node.y - y);
  Object.assign(node, { canvas: c, x, y }); delete node.free;
  return c;
}
export function ownMask(node) {
  const { width, height } = state.doc, m = node.mask || { x: 0, y: 0, canvas: null, outside: true, on: true, linked: true }, c = newCanvas(width, height), d = c.getContext("2d");
  const full = new Piece(0, 0, width, height, 1);
  if (m.outside) { d.fillRect(0, 0, width, height); if (m.canvas) d.clearRect(m.x, m.y, m.canvas.width, m.canvas.height); }
  if (m.canvas) full.put(d, m.canvas, m.x, m.y);
  node.mask = { ...m, x: 0, y: 0, canvas: c };
  return c;
}
/** Cut off the empty border, so that the frame around a layer fits what is seen. */
export function tight(node) {
  if (!node.canvas) return node;
  const { width: w, height: h } = node.canvas, rows = newCanvas(w, 2), sides = newCanvas(2, h), r = rows.getContext("2d"), s = sides.getContext("2d");
  // mostly something reaches every edge. Then four thin lines tell it, instead of the whole picture
  r.drawImage(node.canvas, 0, 0); r.clearRect(0, 1, w, 1); r.drawImage(node.canvas, 0, h - 1, w, 1, 0, 1, w, 1); s.drawImage(node.canvas, 0, 0); s.clearRect(1, 0, 1, h); s.drawImage(node.canvas, w - 1, 0, 1, h, 1, 0, 1, h);
  const a = r.getImageData(0, 0, w, 2).data, b = s.getImageData(0, 0, 2, h).data, any = (d, from, to, by) => { for (let i = from; i < to; i += by) if (d[i]) return true; return false; };
  if (any(a, 3, w * 4, 4) && any(a, w * 4 + 3, w * 8, 4) && any(b, 3, h * 8, 8) && any(b, 7, h * 8, 8)) return node;
  const dots = new Uint32Array(node.canvas.getContext("2d").getImageData(0, 0, w, h).data.buffer);
  let top = h, bottom = -1, left = w, right = -1;
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) if (dots[i] >>> 24) { if (y < top) top = y; bottom = y; if (x < left) left = x; if (x > right) right = x; }
  if (bottom < 0) { node.canvas = null; return node; }
  if (!top && !left && bottom === h - 1 && right === w - 1) return node;
  const c = newCanvas(right - left + 1, bottom - top + 1); c.getContext("2d").drawImage(node.canvas, -left, -top);
  return Object.assign(node, { canvas: c, x: node.x + left, y: node.y + top });
}

/* ---------- moving, sizing, turning ---------- */
export const times = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
export const at = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const isMove = m => m[0] === 1 && !m[1] && !m[2] && m[3] === 1;

function resample(source, m) {
  const corners = [[0, 0], [source.width, 0], [0, source.height], [source.width, source.height]].map(p => at(m, ...p)), xs = corners.map(p => p[0]), ys = corners.map(p => p[1]);
  const x = Math.floor(Math.min(...xs) + .001), y = Math.floor(Math.min(...ys) + .001), canvas = newCanvas(Math.ceil(Math.max(...xs) - .001) - x, Math.ceil(Math.max(...ys) - .001) - y), c = canvas.getContext("2d");
  c.imageSmoothingQuality = "high"; c.setTransform(m[0], m[1], m[2], m[3], m[4] - x, m[5] - y); c.drawImage(source, 0, 0);
  return { canvas, x, y };
}
function movePart(part, m) {
  if (!part?.canvas) return part;
  if (isMove(m) && !part.free) return { ...part, x: part.x + m[4], y: part.y + m[5] };
  const free = part.free || { canvas: part.canvas, m: [1, 0, 0, 1, part.x, part.y] }, next = { canvas: free.canvas, m: times(m, free.m) };
  return isMove(m) && m[4] % 1 === 0 && m[5] % 1 === 0 ? { ...part, x: part.x + m[4], y: part.y + m[5], free: next } : { ...part, ...resample(next.canvas, next.m), free: next };
}
const moved = (paths, m) => paths.map(p => ({ ...p, knots: p.knots.map(k => ({ ...k, points: [0, 2, 4].flatMap(i => at(m, k.points[i], k.points[i + 1])) })) }));
/** Move, size, turn, or mirror a layer with everything that belongs to it. */
export function place(node, m) {
  for (const child of node.children || []) place(child, m);
  for (const key of ["mask", "mask2", "fmask"]) if (node[key]?.linked !== false) node[key] = movePart(node[key], m);
  if (node.paths) node.paths = moved(node.paths, m);
  if (node.paths && node.keep.vectorOrigination) { const { vectorOrigination, ...keep } = node.keep; node.keep = keep; } // it names the old place
  if (node.text) node.text = { ...node.text, matrix: times(m, node.text.matrix) };
  const { placedLayer, ink } = node.keep;
  if (placedLayer) node.keep = { ...node.keep, placedLayer: { ...placedLayer, ...Object.fromEntries(["transform", "nonAffineTransform"].filter(k => placedLayer[k]).map(k => [k, [0, 2, 4, 6].flatMap(i => at(m, placedLayer[k][i], placedLayer[k][i + 1]))])) } };
  if (ink) node.keep = { ...node.keep, ink: isMove(m) ? { ...ink, x: ink.x + m[4], y: ink.y + m[5] } : undefined };
  if (node.kind === "smart" && !isMove(m)) node.stale = true;
  if (!node.canvas) return;
  if (node.live && !isMove(m)) return redraw(node);
  Object.assign(node, movePart(node, m));
}
/** Draw a text or a shape again from its description. */
export function redraw(node) {
  const made = node.kind === "text" ? drawText(node.text) : drawShape(node);
  delete node.free; node.live = true;
  Object.assign(node, made || { canvas: null });
  if (node.kind === "shape" && node.mask?.canvas && node.keep.mask?.fromVectorData) node.mask = null;
}

/** After a change of its paths, a layer forgets what the file said about their old look. */
export function dropStale(node) {
  if (node.keep.vectorOrigination) { const { vectorOrigination, ...keep } = node.keep; node.keep = keep; }
  if (node.mask && node.keep.mask?.fromVectorData) node.mask = null;
}

/* ---------- layers ---------- */
/** Put a layer above the chosen one, or on top. */
export function insert(node, above = active()) {
  if (!above) state.doc.layers.push(node);
  else if (above.children && above.open) above.children.push(node);
  else { const list = listOf(above.id); let i = list.indexOf(above) + 1; while (!node.clip && list[i]?.clip) i++; list.splice(i, 0, node); }
  state.picked = [node.id]; state.onMask = false;
  return node;
}
export function remove(nodes) {
  for (const n of nodes) { const list = listOf(n.id); list.splice(list.indexOf(n), 1); }
}
export function twin(node) {
  const n = clone(node); (function fresh(x) { x.id = ++counter; if (x.linked && x.keep.placedLayer) { const id = x.fmask ? crypto.randomUUID() : x.linked.id; if (x.fmask) x.linked = { ...x.linked, id }; x.keep = { ...x.keep, placedLayer: { ...x.keep.placedLayer, id, placed: crypto.randomUUID() } }; } x.children?.forEach(fresh); })(n);
  return n;
}
/** Several layers as one. The lowest one decides how the result mixes with what is below. */
export function flatten(nodes, name = nodes[0].name) {
  const { width, height } = state.doc, all = nodes.map(bounds).filter(Boolean), x = Math.floor(Math.min(0, ...all.map(b => b.x))), y = Math.floor(Math.min(0, ...all.map(b => b.y)));
  const w = Math.ceil(Math.max(width, ...all.map(b => b.x + b.w))) - x, h = Math.ceil(Math.max(height, ...all.map(b => b.y + b.h))) - y, [first, ...rest] = nodes, group = first.blend === "pass through";
  const canvas = picture({ ...state.doc, mode: "rgb" }, { x, y, w, h, nodes: [{ ...first, blend: group ? first.blend : "normal", clip: false }, ...rest] });
  return tight(layer({ name, canvas, x, y, blend: group ? "normal" : first.blend, clip: first.clip }));
}

/* ---------- selection: a canvas as large as the picture, opaque where something is selected ---------- */
export function select(canvas, how = "new") {
  const { width, height } = state.doc;
  if (how === "new" || !state.sel) { if (how === "less") return; if (how === "both") canvas = null; state.sel = canvas; }
  else { const c = copy(state.sel), d = c.getContext("2d"); d.globalCompositeOperation = { more: "source-over", less: "destination-out", both: "destination-in" }[how]; d.drawImage(canvas, 0, 0); state.sel = c; }
  // a much smaller copy tells quickly that something is selected. Only when it seems empty, every pixel is looked at
  if (state.sel) { const c = newCanvas(Math.min(200, width), Math.min(200, height)); c.getContext("2d").drawImage(smaller(state.sel, 200 / Math.max(width, height))[0], 0, 0, c.width, c.height); if (new Uint32Array(c.getContext("2d").getImageData(0, 0, c.width, c.height).data.buffer).some(v => v >>> 28)) return; }
  if (state.sel) { const dots = new Uint32Array(state.sel.getContext("2d").getImageData(0, 0, width, height).data.buffer); if (!dots.some(v => v >>> 25)) state.sel = null; }
}
export function selectionFrom(draw) { const c = newCanvas(state.doc.width, state.doc.height); draw(c.getContext("2d")); return c; }
export function invertSelection() {
  if (!state.sel) return;
  const old = state.sel; state.sel = selectionFrom(d => { d.fillRect(0, 0, state.doc.width, state.doc.height); d.globalCompositeOperation = "destination-out"; d.drawImage(old, 0, 0); });
}
export const soften = (canvas, radius) => radius > 0 ? selectionFrom(d => { d.filter = `blur(${radius / 2}px)`; d.drawImage(canvas, 0, 0); }) : canvas;

/** A selection made wider, or narrower with a number below zero. */
export function grown(canvas, by) {
  const wide = (from, r) => selectionFrom(d => { d.drawImage(from, 0, 0); for (let q = r; q > 0; q -= Math.max(1, r / 4)) { const n = Math.max(12, Math.min(72, Math.ceil(q * 4))); for (let i = 0; i < n; i++) { const a = i / n * 2 * Math.PI; d.drawImage(from, Math.cos(a) * q, Math.sin(a) * q); } } });
  const other = from => selectionFrom(d => { d.fillRect(0, 0, state.doc.width, state.doc.height); d.globalCompositeOperation = "destination-out"; d.drawImage(from, 0, 0); });
  return by >= 0 ? wide(canvas, by) : other(wide(other(canvas), -by));
}

/** Paint inside the selection, or everywhere without one. work(context) draws in the picture's own places. */
export function through(node, work, how = "source-over") {
  const c = own(node).getContext("2d"), { width, height } = state.doc, sheet = newCanvas(width, height), s = sheet.getContext("2d");
  work(s);
  if (state.sel) { s.globalCompositeOperation = "destination-in"; s.drawImage(state.sel, 0, 0); }
  c.globalCompositeOperation = how; c.drawImage(sheet, -node.x, -node.y);
}

/* ---------- the whole picture ---------- */
const bring = (doc, m) => { for (const node of doc.layers) place(node, m); if (doc.paths) doc.paths = doc.paths.map(p => ({ ...p, paths: moved(p.paths, m) })); };
export function crop(x, y, w, h) {
  const { doc } = state; x = Math.round(x); y = Math.round(y);
  bring(doc, [1, 0, 0, 1, -x, -y]);
  Object.assign(doc, { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) }); state.sel = null;
}
export function resize(width, height) {
  const { doc } = state, m = [width / doc.width, 0, 0, height / doc.height, 0, 0], k = Math.sqrt(m[0] * m[3]);
  bring(doc, m);
  for (const [node] of walk()) if (node.effects) node.effects = { ...node.effects, scale: (node.effects.scale > 0 ? node.effects.scale : 1) * k };
  for (const [node] of walk()) if (node.kind === "shape" && node.line?.lineWidth) { node.line = { ...node.line, lineWidth: { ...node.line.lineWidth, value: node.line.lineWidth.value * k } }; if (node.live) redraw(node); }
  Object.assign(doc, { width, height }); state.sel = null;
}
export function turn(quarter) {
  const { doc } = state, { width: w, height: h } = doc;
  bring(doc, quarter > 0 ? [0, 1, -1, 0, h, 0] : [0, -1, 1, 0, 0, w]);
  Object.assign(doc, { width: h, height: w }); state.sel = null;
}
/** The whole picture mirrored or turned halfway. */
export function flip(m) { const { doc } = state, { width: w, height: h } = doc; bring(doc, { across: [-1, 0, 0, 1, w, 0], down: [1, 0, 0, -1, 0, h], half: [-1, 0, 0, -1, w, h] }[m]); state.sel = null; }
