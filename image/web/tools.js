/* What the pointer does. Each tool has `down`, `move`, `up` with places in the picture, its own settings, and marks to draw over the picture. */
import { state, active, chosen, commit, changed, copy, own, ownMask, toPixels, place, layer, insert, select, selectionFrom, soften, crop, pick, redraw, newCanvas, walk, parentOf, revert, tight } from "./model.js";
import { bounds, picture } from "./render.js";
import { view, toDoc, toScreen, draw, refresh, pan, zoomTo, fit } from "./view.js";
import { tones, blurred } from "./adjust.js";
import { shapePaths, linePaths, ready } from "./letters.js";
import { say, ask } from "./ui.js";

/* ---------- settings of the tools. [name, least, most, start, step, unit] or a list of choices ---------- */
const SIZE = ["Size", 1, 600, 40, 1, " px"], SOFT = ["Soft edge", 0, 100, 40, 1, "%"], OPACITY = ["Opacity", 1, 100, 100, 1, "%"], FEATHER = ["Soft edge", 0, 100, 0, 1, " px"];
const HOW = { how: { new: "New", more: "Add", less: "Take away", both: "Overlap" } };
export const TOOLS = {
  move: { word: "Move", name: "Move and resize", key: "v", hint: "Drag to move. Corners resize, the round handle turns. Shift keeps it straight.", fields: { auto: [true, "Pick the layer under the pointer"] } },
  marquee: { word: "Select", name: "Select an area", key: "m", hint: "Drag. Shift adds, Alt takes away.", fields: { shape: { box: "Box", ellipse: "Ellipse", lasso: "Freehand" }, ...HOW, feather: FEATHER } },
  wand: { word: "Wand", name: "Magic wand", key: "w", hint: "Click a color to select it, then press Delete to erase it. Shift adds, Alt takes away.", fields: { ...HOW, tolerance: ["Tolerance", 0, 255, 32, 1, ""], feather: FEATHER, near: [true, "Only connected"], all: [false, "All layers"] } },
  crop: { word: "Crop", name: "Crop", key: "c", hint: "Drag the edges, then press Enter. Nothing outside is lost: it stays in the layers.", fields: { ratio: { free: "Free", "1:1": "1:1", "4:5": "4:5", "3:2": "3:2", "16:9": "16:9", "9:16": "9:16", a4: "A4" } } },
  brush: { word: "Brush", name: "Brush", key: "b", hint: "Alt picks a color. [ and ] change the size.", fields: { size: SIZE, soft: SOFT, opacity: OPACITY }, paint: "paint" },
  eraser: { word: "Eraser", name: "Eraser", key: "e", hint: "[ and ] change the size.", fields: { size: SIZE, soft: SOFT, opacity: OPACITY }, paint: "erase" },
  blur: { word: "Blur", name: "Blur brush", key: "r", hint: "Paint over what should become softer.", fields: { size: [...SIZE.slice(0, 3), 80, 1, " px"], soft: [...SOFT.slice(0, 3), 60, 1, "%"], strength: ["Strength", 1, 100, 40, 1, "%"], kind: { blur: "Blur", sharpen: "Sharpen" } }, paint: "blur" },
  tone: { word: "Dodge, burn", name: "Dodge and burn", key: "o", hint: "Dodge makes lighter, burn makes darker. Alt switches between them.", fields: { kind: { dodge: "Dodge", burn: "Burn" }, range: { shadows: "Shadows", midtones: "Midtones", highlights: "Highlights" }, size: [...SIZE.slice(0, 3), 90, 1, " px"], soft: [...SOFT.slice(0, 3), 80, 1, "%"], strength: ["Strength", 1, 100, 30, 1, "%"] }, start: { range: "midtones" }, paint: "tone" },
  clone: { word: "Clone", name: "Clone stamp", key: "s", hint: "Alt and click where to copy from, then paint.", fields: { size: SIZE, soft: SOFT, opacity: OPACITY }, paint: "clone" },
  fill: { word: "Fill", name: "Fill and gradient", key: "g", hint: "Fill: click. Gradient: drag. Uses the two colors on the left.", fields: { kind: { bucket: "Fill", linear: "Gradient", radial: "Round gradient" }, tolerance: ["Tolerance", 0, 255, 32, 1, ""], fade: [false, "Fade to nothing"] } },
  text: { word: "Text", name: "Text", key: "t", hint: "Click to write. Click a text to change it.", fields: {} },
  shape: { word: "Shape", name: "Shape", key: "u", hint: "Drag. Shift makes it even.", fields: { shape: { box: "Box", round: "Round corners", ellipse: "Ellipse", line: "Line" }, thick: ["Line", 1, 200, 8, 1, " px"] } },
  picker: { word: "Pick color", name: "Pick a color", key: "i", hint: "Click a color in the picture.", fields: {} },
  hand: { word: "Hand", name: "Move the view", key: "h", hint: "Drag. The space bar does the same with every tool. Ctrl and wheel changes the size.", fields: {} },
};
export const settings = {};
for (const [id, tool] of Object.entries(TOOLS)) {
  settings[id] = {};
  for (const [key, field] of Object.entries(tool.fields)) settings[id][key] = tool.start?.[key] ?? (!Array.isArray(field) ? Object.keys(field)[0] : typeof field[0] === "boolean" ? field[0] : field[3]);
}
export const tool = { id: "move" };
const run = {}; // what is going on between down and up
let mouse = null, source = null; // source: where the clone stamp copies from

export function use(id) {
  if (tool.id === "crop" && id !== "crop") frame = null;
  tool.id = id;
  if (id === "crop" && state.doc) frame = { x: 0, y: 0, w: state.doc.width, h: state.doc.height };
  document.dispatchEvent(new Event("tool")); refresh();
}
const now = () => settings[tool.id];

/* ---------- painting ---------- */
/** The layer or mask that a brush may change, or null after saying why not. */
async function target() {
  const node = active();
  if (!node) { say("Choose a layer first."); return null; }
  if (!node.visible) { say("This layer is hidden. Show it first."); return null; }
  if (node.locked) { say("This layer is locked. Open the lock in the layer list first."); return null; }
  if (state.onMask && node.mask) return { node, mask: true };
  if (node.children) { say("This is a group. Choose a layer inside it."); return null; }
  if (node.kind === "adjustment") { if (node.mask) return { node, mask: true }; say("This layer only changes colors. Give it a mask to paint where it works."); return null; }
  if (node.kind !== "pixels") {
    const what = { text: "a text", shape: "a shape", smart: "a placed file", fill: "a fill" }[node.kind];
    if (!await ask(`This layer is ${what}`, "To paint on it, it has to become plain pixels. Then it can no longer be edited as before.", "Make pixels")) return null;
    toPixels(node);
  }
  return { node, mask: false };
}
const dabs = new Map();
function dab(size, soft, color) {
  const key = `${size}|${soft}|${color}`;
  if (!dabs.has(key)) {
    if (dabs.size > 30) dabs.clear();
    const s = Math.ceil(size) + 2, c = newCanvas(s, s).getContext("2d"), r = size / 2, g = c.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, Math.max(.5, r)), hard = Math.min(.98, 1 - soft / 100), [R, G, B] = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
    g.addColorStop(0, `rgba(${R},${G},${B},1)`); g.addColorStop(hard, `rgba(${R},${G},${B},1)`);
    for (let i = 1; i <= 8; i++) { const t = i / 8; g.addColorStop(hard + (1 - hard) * t, `rgba(${R},${G},${B},${(1 - t * t * (3 - 2 * t)) ** 1.3})`); }
    c.fillStyle = g; c.fillRect(0, 0, s, s); dabs.set(key, c.canvas);
  }
  return dabs.get(key);
}

const above = node => { const out = []; for (let p = parentOf(node.id); p; p = parentOf(p.id)) out.push(p); return out; };
class Stroke {
  constructor({ node, mask }, how, options) {
    Object.assign(this, { node, mask, how, options });
    this.canvas = mask ? ownMask(node) : own(node); this.x = mask ? 0 : node.x; this.y = mask ? 0 : node.y;
    this.base = copy(this.canvas); this.c = this.canvas.getContext("2d");
    this.sheet = newCanvas(this.canvas.width, this.canvas.height); this.s = this.sheet.getContext("2d"); this.spare = newCanvas(1, 1);
    // on a mask, dark colors hide and light ones show
    if (mask && how === "paint") { const [r, g, b] = [1, 3, 5].map(i => parseInt(options.color.slice(i, i + 2), 16)); if (.3 * r + .59 * g + .11 * b < 128) this.how = "erase"; }
    this.far = [node, ...above(node)].some(n => Object.keys(n.effects || {}).length); // a shadow or an outline reaches further than the brush
    if (how === "blur") this.other = options.kind === "sharpen" ? sharper(this.base) : blurred(this.base, Math.max(1.5, options.size / 14));
  }
  dirty(x, y, r) { const d = this.area ||= [Infinity, Infinity, -Infinity, -Infinity]; d[0] = Math.min(d[0], x - r); d[1] = Math.min(d[1], y - r); d[2] = Math.max(d[2], x + r); d[3] = Math.max(d[3], y + r); }
  stamp(x, y, pressure) { const size = Math.max(1, this.options.size * pressure), d = dab(size, this.options.soft, this.how === "paint" ? this.options.color : "#000000"); x -= this.x; y -= this.y; this.s.drawImage(d, x - d.width / 2, y - d.height / 2); this.dirty(x, y, d.width / 2 + 1); }
  to(x, y, pressure = 1) {
    const from = this.last, gap = Math.max(.5, this.options.size * pressure * (this.options.soft > 50 ? .1 : .06));
    if (!from) { this.stamp(x, y, pressure); this.last = [x, y]; return; }
    const far = Math.hypot(x - from[0], y - from[1]); if (far < gap) return;
    const steps = Math.floor(far / gap); let px, py;
    for (let i = 1; i <= steps; i++) { px = from[0] + (x - from[0]) * i * gap / far; py = from[1] + (y - from[1]) * i * gap / far; this.stamp(px, py, pressure); }
    this.last = [px, py];
  }
  flush() {
    if (!this.area) return;
    const x = Math.max(0, Math.floor(this.area[0])), y = Math.max(0, Math.floor(this.area[1])), w = Math.min(this.canvas.width, Math.ceil(this.area[2])) - x, h = Math.min(this.canvas.height, Math.ceil(this.area[3])) - y;
    this.area = null; if (w <= 0 || h <= 0) return;
    this.shown = [x + this.x, y + this.y, x + this.x + w, y + this.y + h];
    if (this.spare.width < w || this.spare.height < h) this.spare = newCanvas(w + 60, h + 60);
    const t = this.spare.getContext("2d"), { how, options, c } = this;
    t.globalCompositeOperation = "copy"; t.drawImage(this.sheet, x, y, w, h, 0, 0, w, h); t.globalCompositeOperation = "destination-in";
    if (state.sel) t.drawImage(state.sel, -x - this.x, -y - this.y);
    t.globalCompositeOperation = "source-in";
    if (how === "blur") t.drawImage(this.other, x, y, w, h, 0, 0, w, h);
    if (how === "clone") t.drawImage(options.from, x + this.x - options.dx, y + this.y - options.dy, w, h, 0, 0, w, h);
    if (how === "tone") {
      const p = this.base.getContext("2d").getImageData(x, y, w, h), d = p.data, table = this.mask ? null : options.table;
      if (table) for (let i = 0; i < d.length; i += 4) { d[i] = table[d[i]]; d[i + 1] = table[d[i + 1]]; d[i + 2] = table[d[i + 2]]; }
      const q = newCanvas(w, h); q.getContext("2d").putImageData(p, 0, 0); t.drawImage(q, 0, 0);
    }
    t.globalCompositeOperation = "source-over";
    c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip(); c.globalCompositeOperation = "copy"; c.drawImage(this.base, 0, 0);
    c.globalCompositeOperation = how === "erase" ? "destination-out" : how === "tone" || how === "blur" && options.kind === "sharpen" ? "source-atop" : "source-over"; c.globalAlpha = options.opacity;
    c.drawImage(this.spare, 0, 0, w, h, x, y, w, h); c.restore();
    draw(this.far ? undefined : this.shown);
  }
}
function sharper(base) {
  const soft = blurred(base, 1.6).getContext("2d").getImageData(0, 0, base.width, base.height).data, p = base.getContext("2d").getImageData(0, 0, base.width, base.height), d = p.data;
  for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) d[i + k] += (d[i + k] - soft[i + k]) * 1.5;
  const c = newCanvas(base.width, base.height); c.getContext("2d").putImageData(p, 0, 0); return c;
}

let held = 0; // a new press while a question is open must not start twice
async function strokeDown(x, y, e) {
  const t = TOOLS[tool.id], s = now(), ticket = ++held;
  if (e.altKey && t.paint === "paint") return pickColor(x, y);
  if (t.paint === "clone") {
    if (e.altKey) { source = { x, y, from: null }; say("Now paint where the copy should go."); return; }
    if (!source) return say("First hold Alt and click the place to copy from.");
  }
  const goal = await target(); if (!goal || ticket !== held) return;
  const options = { size: s.size, soft: s.soft, opacity: (s.opacity ?? s.strength ?? 100) / 100, color: state.color, kind: s.kind };
  if (t.paint === "tone") { const burn = s.kind === "burn" !== e.altKey; options.table = tones(s.range, burn ? -1 : 1); }
  if (t.paint === "blur") options.opacity = Math.min(1, options.opacity * 1.6);
  if (t.paint === "clone") { source.from ||= picture({ ...state.doc, mode: "rgb" }); source.dx ??= x - source.x; source.dy ??= y - source.y; Object.assign(options, source); }
  run.stroke = new Stroke(goal, t.paint, options); run.stroke.to(x, y, force(e)); run.stroke.flush();
}
const force = e => e.pointerType === "pen" && e.pressure ? .25 + .75 * e.pressure : 1;

/* ---------- selecting by color ---------- */
export function pixelsOf(all) {
  const { width, height } = state.doc, node = active();
  const c = all || !node?.canvas ? picture({ ...state.doc, mode: "rgb" }) : picture({ ...state.doc, mode: "rgb" }, { nodes: [{ ...node, opacity: 1, fill: 1, blend: "normal", clip: false, effects: null, visible: true }] });
  return c.getContext("2d").getImageData(0, 0, width, height).data;
}
/** Everything that has nearly the color at this place. */
export function similar(d, x, y, tolerance, near) {
  const { width: w, height: h } = state.doc, at = (y * w + x) * 4, [r, g, b, a] = d.subarray(at, at + 4), out = new Uint8Array(w * h);
  const like = i => { i *= 4; return a < 8 ? d[i + 3] < 8 + tolerance : d[i + 3] > 8 && Math.abs(d[i] - r) <= tolerance && Math.abs(d[i + 1] - g) <= tolerance && Math.abs(d[i + 2] - b) <= tolerance && Math.abs(d[i + 3] - a) <= Math.max(tolerance, 8); };
  if (!near) { for (let i = 0; i < out.length; i++) if (like(i)) out[i] = 1; return out; }
  const stack = [y * w + x];
  while (stack.length) {
    let i = stack.pop(); if (out[i] || !like(i)) continue;
    const row = i - i % w; while (i > row && !out[i - 1] && like(i - 1)) i--;
    let up = false, down = false;
    for (; i < row + w && !out[i] && like(i); i++) {
      out[i] = 1;
      if (i >= w) { const v = !out[i - w] && like(i - w); if (v && !up) stack.push(i - w); up = v; }
      if (i < w * (h - 1)) { const v = !out[i + w] && like(i + w); if (v && !down) stack.push(i + w); down = v; }
    }
  }
  return out;
}
function toSelection(flags, feather) {
  const { width: w, height: h } = state.doc, p = new ImageData(w, h), dots = new Uint32Array(p.data.buffer);
  for (let i = 0; i < flags.length; i++) if (flags[i]) dots[i] = 0xff000000;
  const c = newCanvas(w, h); c.getContext("2d").putImageData(p, 0, 0);
  // a little rounder than the pixels, so that the cut does not look like stairs
  return feather ? soften(c, feather) : selectionFrom(d => { d.filter = "blur(.5px)"; d.drawImage(c, 0, 0); });
}
const how = (e, s) => e.shiftKey && e.altKey ? "both" : e.shiftKey ? "more" : e.altKey ? "less" : s.how;
const inPicture = (x, y) => x >= 0 && y >= 0 && x < state.doc.width && y < state.doc.height;

function pickColor(x, y) {
  if (!inPicture(x, y)) return;
  const [r, g, b, a] = picture({ ...state.doc, mode: "rgb" }, { x: Math.floor(x), y: Math.floor(y), w: 1, h: 1 }).getContext("2d").getImageData(0, 0, 1, 1).data;
  if (a) { state.color = "#" + [r, g, b].map(v => v.toString(16).padStart(2, "0")).join(""); document.dispatchEvent(new Event("color")); }
}

/* ---------- move and resize ---------- */
function box() { const all = chosen().map(n => n.kind === "adjustment" ? null : bounds(n)).filter(Boolean); if (!all.length) return null; const x = Math.min(...all.map(b => b.x)), y = Math.min(...all.map(b => b.y)); return { x, y, w: Math.max(...all.map(b => b.x + b.w)) - x, h: Math.max(...all.map(b => b.y + b.h)) - y }; }
const SPOTS = [[0, 0], [.5, 0], [1, 0], [1, .5], [1, 1], [.5, 1], [0, 1], [0, .5]];
function handles(b) { const list = SPOTS.map(([u, v]) => [u, v, ...toScreen(b.x + b.w * u, b.y + b.h * v)]), [tx, ty] = toScreen(b.x + b.w / 2, b.y); return { list, turn: [tx, ty - 28] }; }
function grab(b, sx, sy) {
  if (!b) return null; const { list, turn } = handles(b);
  if (Math.hypot(sx - turn[0], sy - turn[1]) < 11) return { turn: true };
  const hit = list.find(([, , x, y]) => Math.abs(x - sx) < 9 && Math.abs(y - sy) < 9); return hit ? { u: hit[0], v: hit[1] } : null;
}
function under(x, y) {
  const seen = (nodes) => { for (const n of [...nodes].reverse()) { if (!n.visible || n.kind === "adjustment") continue; if (n.children) { const hit = seen(n.children); if (hit) return hit; continue; }
    if (n.canvas && x >= n.x && y >= n.y && x < n.x + n.canvas.width && y < n.y + n.canvas.height && n.canvas.getContext("2d").getImageData(Math.floor(x - n.x), Math.floor(y - n.y), 1, 1).data[3] > 20) return n; } return null; };
  return seen(state.doc.layers);
}
/** What to do to the layers for this place of the pointer. */
function matrix(x, y, e) {
  const { b, x0, y0, spot } = run;
  if (!spot) { let dx = Math.round(x - x0), dy = Math.round(y - y0); if (e.shiftKey) Math.abs(dx) > Math.abs(dy) ? dy = 0 : dx = 0; return [1, 0, 0, 1, dx, dy]; }
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  if (spot.turn) { let a = Math.atan2(y - cy, x - cx) - Math.atan2(y0 - cy, x0 - cx); if (e.shiftKey) a = Math.round(a / (Math.PI / 12)) * Math.PI / 12; const C = Math.cos(a), S = Math.sin(a); return [C, S, -S, C, cx - C * cx + S * cy, cy - S * cx - C * cy]; }
  const fx = e.altKey ? cx : b.x + b.w * (1 - spot.u), fy = e.altKey ? cy : b.y + b.h * (1 - spot.v), gx = b.x + b.w * spot.u, gy = b.y + b.h * spot.v; // the point that stays
  let sx = spot.u === .5 ? 1 : (gx + x - x0 - fx) / (gx - fx || 1), sy = spot.v === .5 ? 1 : (gy + y - y0 - fy) / (gy - fy || 1);
  if (spot.u !== .5 && spot.v !== .5 && !e.shiftKey) { const k = Math.abs(sx) > Math.abs(sy) ? Math.abs(sx) : Math.abs(sy); sx = Math.sign(sx || 1) * k; sy = Math.sign(sy || 1) * k; }
  const least = (v, size) => Math.abs(v) * size < 1 ? Math.sign(v || 1) / size : v; sx = least(sx, b.w); sy = least(sy, b.h);
  return [sx, 0, 0, sy, fx - sx * fx, fy - sy * fy];
}
const keepOf = n => ({ ...n, mask: n.mask && { ...n.mask }, mask2: n.mask2 && { ...n.mask2 }, children: n.children?.map(keepOf) });
function backTo(n, kept) { for (const key of Object.keys(n)) if (!(key in kept)) delete n[key]; const { children, ...rest } = kept; Object.assign(n, rest); n.mask = kept.mask && { ...kept.mask }; n.mask2 = kept.mask2 && { ...kept.mask2 }; n.children?.forEach((c, i) => backTo(c, children[i])); }

/* ---------- crop ---------- */
let frame = null;
export const cropping = () => frame;
function ratio() { const { doc } = state, r = settings.crop.ratio; if (r === "free") return 0; if (r === "a4") return doc.width > doc.height ? Math.SQRT2 : 1 / Math.SQRT2; const [a, b] = r.split(":"); return a / b; }
export function frameRatio() { const r = ratio(); if (!frame || !r) return refresh(); const { doc } = state, w = Math.min(doc.width, doc.height * r); frame = { x: (doc.width - w) / 2, y: (doc.height - w / r) / 2, w, h: w / r }; refresh(); }
export function endCrop(yes) {
  if (!frame) return; const f = frame;
  if (yes && f.w >= 1 && f.h >= 1) { crop(f.x, f.y, f.w, f.h); frame = null; commit("Crop", "doc-size"); fit(); }
  use("move");
}

/* ---------- text ---------- */
export function newText(x, y, text = "Text") {
  const size = Math.max(12, Math.round(state.doc.height / 14)), [r, g, b] = [1, 3, 5].map(i => parseInt(state.color.slice(i, i + 2), 16));
  const node = layer({ name: text, kind: "text", text: { text, font: "Comfortaa-Regular", size, color: [r, g, b], align: "left", bold: false, italic: false, leading: Math.round(size * 1.2), tracking: 0, matrix: [1, 0, 0, 1, Math.round(x), Math.round(y)], box: null } });
  return ready(node.text.font).then(() => { redraw(node); insert(node); commit("Text"); document.dispatchEvent(new CustomEvent("write")); });
}

/* ---------- the pointer ---------- */
export async function down(e) {
  const [x, y] = toDoc(e), id = run.hand || e.button === 1 ? "hand" : tool.id, s = settings[id];
  Object.assign(run, { on: true, id, x0: x, y0: y, sx: e.clientX, sy: e.clientY, moved: false });
  if (TOOLS[id].paint) return strokeDown(x, y, e);
  if (id === "move") {
    const r = $over().getBoundingClientRect(); run.b = box(); run.spot = grab(run.b, e.clientX - r.left, e.clientY - r.top);
    if (!run.spot && s.auto) { const hit = under(x, y); if (hit && !state.picked.includes(hit.id) && !chosen().some(n => [...walk(n.children || [])].some(([c]) => c === hit))) { pick(e.shiftKey ? [...state.picked, hit.id] : hit.id); run.b = box(); } }
    run.kept = chosen().filter(n => !n.locked).map(n => [n, keepOf(n)]);
    if (!run.kept.length && active()?.locked) say("This layer is locked. Open the lock in the layer list first.");
  }
  if (id === "marquee") run.points = [[x, y]];
  if (id === "wand" && inPicture(x, y)) { select(toSelection(similar(pixelsOf(s.all), Math.floor(x), Math.floor(y), s.tolerance, s.near), s.feather), how(e, s)); commit("Magic wand", "sel"); }
  if (id === "picker") pickColor(x, y);
  if (id === "crop") { const r = $over().getBoundingClientRect(); run.b = { ...frame }; run.spot = grab(frame, e.clientX - r.left, e.clientY - r.top); if (run.spot?.turn) run.spot = null; run.inside = x > frame.x && y > frame.y && x < frame.x + frame.w && y < frame.y + frame.h; }
  if (id === "text") { run.on = false; const hit = [...walk()].reverse().map(([n]) => n).find(n => n.kind === "text" && n.visible && (b => b && x > b.x - 6 && y > b.y - 6 && x < b.x + b.w + 6 && y < b.y + b.h + 6)(bounds(n))); if (hit) { pick(hit.id); document.dispatchEvent(new CustomEvent("write")); } else await newText(x, y); }
  if (id === "fill" && s.kind === "bucket" && inPicture(x, y)) {
    const goal = await target(); if (!goal) return;
    const area = toSelection(similar(pixelsOf(false), Math.floor(x), Math.floor(y), s.tolerance, true), 0); area.getContext("2d").globalCompositeOperation = "source-in"; const c = area.getContext("2d"); c.fillStyle = state.color; c.fillRect(0, 0, area.width, area.height);
    put(goal, d => d.drawImage(area, 0, 0)); commit("Fill");
  }
}
const $over = () => document.getElementById("over");
/** Draw on a layer or its mask, inside the selection. */
function put({ node, mask }, work) {
  const canvas = mask ? ownMask(node) : own(node), sheet = selectionFrom(work), c = canvas.getContext("2d");
  if (state.sel) { const s = sheet.getContext("2d"); s.globalCompositeOperation = "destination-in"; s.drawImage(state.sel, 0, 0); }
  c.drawImage(sheet, mask ? 0 : -node.x, mask ? 0 : -node.y);
}
export function fillAll(color) { return target().then(goal => { if (!goal) return; const { width, height } = state.doc; put(goal, d => { d.fillStyle = color; d.fillRect(0, 0, width, height); }); commit("Fill"); }); }
export async function erase() {
  const goal = await target(); if (!goal) return;
  const { node, mask } = goal, c = (mask ? ownMask(node) : own(node)).getContext("2d"), ox = mask ? 0 : node.x, oy = mask ? 0 : node.y;
  c.globalCompositeOperation = "destination-out"; c.drawImage(state.sel, -ox, -oy); if (!mask) tight(node); commit("Erase");
}

export function move(e) {
  mouse = [e.clientX, e.clientY];
  if (!state.doc) return;
  const [x, y] = toDoc(e), { id } = run;
  if (!run.on) { hover(e); return; }
  if (Math.hypot(e.clientX - run.sx, e.clientY - run.sy) > 3) run.moved = true;
  if (id === "hand") { pan(e.movementX, e.movementY); return; }
  if (run.stroke) { for (const p of e.getCoalescedEvents?.() || [e]) run.stroke.to(...toDoc(p), force(p)); run.stroke.flush(); return; }
  if (!run.moved) return;
  if (id === "move" && run.kept?.length) { const m = matrix(x, y, e); for (const [node, kept] of run.kept) { backTo(node, kept); place(node, m); } changed("live"); }
  if (id === "marquee") { if (settings.marquee.shape === "lasso") run.points.push([x, y]); else run.points[1] = [x, y]; run.even = e.shiftKey && !state.sel; refresh(); }
  if (id === "picker") pickColor(x, y);
  if (id === "crop") {
    const b = run.b, r = ratio(); let f;
    if (run.spot) { const m = matrixOf(b, run.spot, x - run.x0, y - run.y0); f = m; }
    else if (run.inside && (b.w < state.doc.width || b.h < state.doc.height)) f = { ...b, x: b.x + x - run.x0, y: b.y + y - run.y0 };
    else f = { x: Math.min(x, run.x0), y: Math.min(y, run.y0), w: Math.abs(x - run.x0), h: Math.abs(y - run.y0) };
    if (r && (run.spot || !run.inside)) { const side = run.spot && run.spot.u === .5; if (side) { const w = f.h * r; f.x += (f.w - w) / 2; f.w = w; } else { const h = f.w / r; if (run.spot ? run.spot.v === 0 : y < run.y0) f.y += f.h - h; f.h = h; } }
    frame = f; refresh();
  }
  if (id === "fill" || id === "shape") { run.end = [x, y]; if (e.shiftKey) { let dx = x - run.x0, dy = y - run.y0; if (id === "fill" || settings.shape.shape === "line") { const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * Math.PI / 4, l = Math.hypot(dx, dy); dx = Math.cos(a) * l; dy = Math.sin(a) * l; } else { const l = Math.max(Math.abs(dx), Math.abs(dy)); dx = Math.sign(dx) * l; dy = Math.sign(dy) * l; } run.end = [run.x0 + dx, run.y0 + dy]; } refresh(); }
}
function matrixOf(b, spot, dx, dy) { let l = b.x, t = b.y, r = b.x + b.w, d = b.y + b.h; if (spot.u === 0) l += dx; if (spot.u === 1) r += dx; if (spot.v === 0) t += dy; if (spot.v === 1) d += dy; return { x: Math.min(l, r), y: Math.min(t, d), w: Math.max(1, Math.abs(r - l)), h: Math.max(1, Math.abs(d - t)) }; }

export async function up(e) {
  held++; if (!run.on) return; run.on = false;
  const { id, x0, y0 } = run, s = settings[id], [x, y] = toDoc(e);
  if (run.stroke) { const { node, mask, how: kind } = run.stroke; run.stroke = null; if (!mask) tight(node); commit(mask ? "Mask" : TOOLS[id].name); return; }
  if (id === "move" && run.moved && run.kept?.length) { run.kept = null; commit("Move"); }
  if (id === "marquee") {
    if (!run.moved) { if (state.sel && s.how === "new" && !e.shiftKey && !e.altKey) { state.sel = null; commit("Select nothing", "sel"); } run.points = null; return; }
    const pts = run.points, made = selectionFrom(d => { d.beginPath(); trace(d, pts, (px, py) => [px, py]); d.fill(); }); run.points = null;
    select(soften(made, s.feather), how(e, { how: run.even ? "new" : s.how })); commit("Select", "sel");
  }
  if (id === "fill" && s.kind !== "bucket" && run.moved) {
    const end = run.end; run.end = null; const goal = await target(); if (!goal) return refresh();
    put(goal, d => { const g = s.kind === "linear" ? d.createLinearGradient(x0, y0, ...end) : d.createRadialGradient(x0, y0, 0, x0, y0, Math.hypot(end[0] - x0, end[1] - y0) || 1); g.addColorStop(0, state.color); g.addColorStop(1, s.fade ? state.color + "00" : state.second); d.fillStyle = g; d.fillRect(0, 0, state.doc.width, state.doc.height); });
    commit("Gradient");
  }
  if (id === "shape" && run.moved && run.end) {
    const [ex, ey] = run.end; run.end = null;
    const [r, g, b] = [1, 3, 5].map(i => parseInt(state.color.slice(i, i + 2), 16)), w = Math.abs(ex - x0), h = Math.abs(ey - y0);
    if (s.shape !== "line" && (w < 1 || h < 1)) return refresh();
    const node = layer({ name: TOOLS.shape.fields.shape[s.shape], kind: "shape", paint: { type: "color", color: { r, g, b } }, paths: s.shape === "line" ? linePaths(x0, y0, ex, ey, s.thick) : shapePaths(s.shape, Math.round(Math.min(x0, ex)), Math.round(Math.min(y0, ey)), Math.round(w), Math.round(h)) });
    redraw(node); insert(node); commit("Shape");
  }
  refresh();
}
export function cancel() {
  if (run.stroke || run.on && run.id === "move") { run.stroke = null; run.on = false; revert(); return true; }
  if (run.points || run.end) { run.points = run.end = null; run.on = false; refresh(); return true; }
  return false;
}
export const space = on => { run.hand = on; $over().style.cursor = on ? "grab" : cursor(); };

function trace(d, pts, to) {
  const { shape } = settings.marquee;
  if (shape === "lasso") { pts.forEach((p, i) => d[i ? "lineTo" : "moveTo"](...to(...p))); d.closePath(); return; }
  let [[x0, y0], [x1, y1]] = [pts[0], pts[1] || pts[0]]; if (run.even) { const l = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)); x1 = x0 + Math.sign(x1 - x0) * l; y1 = y0 + Math.sign(y1 - y0) * l; }
  const [ax, ay] = to(Math.round(Math.min(x0, x1)), Math.round(Math.min(y0, y1))), [bx, by] = to(Math.round(Math.max(x0, x1)), Math.round(Math.max(y0, y1)));
  if (shape === "ellipse") d.ellipse((ax + bx) / 2, (ay + by) / 2, (bx - ax) / 2, (by - ay) / 2, 0, 0, 7); else d.rect(ax, ay, bx - ax, by - ay);
}
const cursor = () => TOOLS[tool.id].paint ? "none" : { move: "default", hand: "grab", text: "text" }[tool.id] || "crosshair";
function hover(e) {
  const canvas = $over(); let c = run.hand ? "grab" : cursor();
  if (tool.id === "move" || tool.id === "crop") { const r = canvas.getBoundingClientRect(), spot = grab(tool.id === "crop" ? frame : box(), e.clientX - r.left, e.clientY - r.top); if (spot) c = spot.turn ? "alias" : spot.u === .5 ? "ns-resize" : spot.v === .5 ? "ew-resize" : spot.u === spot.v ? "nwse-resize" : "nesw-resize"; }
  canvas.style.cursor = c; if (TOOLS[tool.id].paint) refresh();
}
export function leave() { mouse = null; refresh(); }

/* ---------- marks over the picture ---------- */
view.overlay = c => {
  const twice = work => { c.lineWidth = 3; c.strokeStyle = "rgba(0,0,0,.45)"; work(); c.stroke(); c.lineWidth = 1.3; c.strokeStyle = "#fff"; work(); c.stroke(); };
  const knobs = (b, turning) => { const { list, turn } = handles(b), [x, y] = toScreen(b.x, b.y); twice(() => { c.beginPath(); c.rect(x, y, b.w * view.zoom, b.h * view.zoom); if (turning) { c.moveTo(turn[0], y); c.lineTo(turn[0], turn[1] + 6); } });
    for (const [, , hx, hy] of list) { c.beginPath(); c.roundRect(hx - 4.5, hy - 4.5, 9, 9, 2.5); c.fillStyle = "#fff"; c.fill(); c.lineWidth = 1.5; c.strokeStyle = "#176f74"; c.stroke(); }
    if (turning) { c.beginPath(); c.arc(...turn, 5.5, 0, 7); c.fillStyle = "#fff"; c.fill(); c.strokeStyle = "#176f74"; c.stroke(); } };
  if (tool.id === "move") { const b = box(); if (b) knobs(b, true); }
  if (tool.id === "crop" && frame) {
    const [x, y] = toScreen(frame.x, frame.y), w = frame.w * view.zoom, h = frame.h * view.zoom;
    c.fillStyle = "rgba(10,12,16,.62)"; c.beginPath(); c.rect(0, 0, view.W, view.H); c.rect(x, y, w, h); c.fill("evenodd");
    c.lineWidth = 1; c.strokeStyle = "rgba(255,255,255,.45)"; c.beginPath(); for (const t of [1 / 3, 2 / 3]) { c.moveTo(x + w * t, y); c.lineTo(x + w * t, y + h); c.moveTo(x, y + h * t); c.lineTo(x + w, y + h * t); } c.stroke();
    knobs(frame, false);
    const label = `${Math.round(frame.w)} × ${Math.round(frame.h)}`; c.font = "700 12px Nunito"; const tw = c.measureText(label).width + 16; c.fillStyle = "rgba(16,24,40,.85)"; c.beginPath(); c.roundRect(x + w / 2 - tw / 2, y + h - 32, tw, 22, 11); c.fill(); c.fillStyle = "#fff"; c.fillText(label, x + w / 2 - tw / 2 + 8, y + h - 17);
  }
  if (run.points && run.moved) twice(() => { c.beginPath(); trace(c, run.points, toScreen); });
  if (run.end && run.id === "fill") twice(() => { c.beginPath(); c.moveTo(...toScreen(run.x0, run.y0)); c.lineTo(...toScreen(...run.end)); });
  if (run.end && run.id === "shape") {
    const [x, y] = toScreen(run.x0, run.y0), [ex, ey] = toScreen(...run.end); c.fillStyle = state.color + "aa";
    c.beginPath(); if (settings.shape.shape === "ellipse") c.ellipse((x + ex) / 2, (y + ey) / 2, Math.abs(ex - x) / 2, Math.abs(ey - y) / 2, 0, 0, 7); else if (settings.shape.shape === "line") { c.moveTo(x, y); c.lineTo(ex, ey); c.lineWidth = Math.max(1, settings.shape.thick * view.zoom); c.strokeStyle = state.color + "aa"; c.stroke(); } else c.rect(Math.min(x, ex), Math.min(y, ey), Math.abs(ex - x), Math.abs(ey - y));
    if (settings.shape.shape !== "line") c.fill();
  }
  if (TOOLS[tool.id].paint && mouse && !run.hand) {
    const r = $over().getBoundingClientRect(), x = mouse[0] - r.left, y = mouse[1] - r.top, size = Math.max(2, now().size * view.zoom / 2);
    twice(() => { c.beginPath(); c.arc(x, y, size, 0, 7); });
    if (tool.id === "clone" && source) { const [px, py] = source.dx === undefined ? toScreen(source.x, source.y) : [x - source.dx * view.zoom, y - source.dy * view.zoom]; twice(() => { c.beginPath(); c.moveTo(px - 7, py); c.lineTo(px + 7, py); c.moveTo(px, py - 7); c.lineTo(px, py + 7); }); }
  }
};
document.addEventListener("doc-opened", () => { source = null; frame = null; run.on = false; run.stroke = null; });
