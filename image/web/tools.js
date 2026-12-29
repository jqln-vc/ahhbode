/* What the pointer does. Each tool has `down`, `move`, `up` with places in the picture, its own settings, and marks to draw over the picture. */
import { state, active, chosen, commit, changed, copy, own, ownMask, toPixels, place, at, times, twin, listOf, layer, insert, select, selectionFrom, soften, crop, pick, redraw, newCanvas, walk, parentOf, revert, tight } from "./model.js";
import { bounds, picture, touched, NATIVE } from "./render.js";
import { veilOf } from "./smart.js";
import { tipOf, tipEdge, freshTip } from "./tips.js";
import { view, toDoc, toScreen, draw, refresh, pan, zoomTo, fit, march } from "./view.js";
import { tones, blurred } from "./adjust.js";
import { later } from "./background.js";
import { shapePaths, linePaths, ready } from "./letters.js";
import { say, ask } from "./ui.js";
import { pixelsIn, lengthText, unit } from "./units.js";

/* ---------- settings of the tools. [name, least, most, start, step, unit] or a list of choices ----------
   Names, order, and keys are those of Photoshop. `soft` is the opposite of its hardness. */
const SIZE = ["Size", 1, 2500, 40, 1, " px"], SOFT = ["Hardness", 0, 100, 40, 1, "%"], OPACITY = ["Opacity", 1, 100, 100, 1, "%"], FLOW = ["Flow", 1, 100, 100, 1, "%"], SMOOTH = ["Smoothing", 0, 100, 10, 1, "%"], MODE = Object.fromEntries(Object.keys(NATIVE).filter(k => k !== "dissolve").map(k => [k, k.replace(/(^| )./g, c => c.toUpperCase())])), HOW_PATH = { new: "New Layer", combine: "Combine Shapes", subtract: "Subtract Front Shape", intersect: "Intersect Shape Areas", exclude: "Exclude Overlapping Shapes" }, FEATHER = ["Feather", 0, 250, 0, 1, " px"], TOLERANCE = ["Tolerance", 0, 255, 32, 1, ""], ALL = [false, "Sample All Layers"], NEAR = [true, "Contiguous"];
const HOW = { how: { new: ["newSel", "New selection"], more: ["addSel", "Add to selection (Shift)"], less: ["subSel", "Subtract from selection (Alt)"], both: ["bothSel", "Intersect with selection (Shift and Alt)"] } };
export const TOOLS = {
  move: { name: "Move Tool", hint: "Drag to move. Alt and drag makes a copy. Shift keeps it straight.", fields: { auto: [true, "Auto-Select"], box: [false, "Show Transform Controls"] } },
  marquee: { name: "Marquee Tool", hint: "Drag. Shift adds, Alt subtracts. Drag inside a selection to move it.", fields: { ...HOW, feather: FEATHER }, start: { shape: "box", style: "normal", w: 400, h: 400, unit: "px", rw: 1, rh: 1 } },
  wand: { name: "Magic Wand Tool", hint: "Click a color to select it, then press Delete to erase it. Shift adds, Alt subtracts.", fields: { ...HOW, tolerance: TOLERANCE, near: NEAR, all: ALL, feather: FEATHER } },
  crop: { name: "Crop Tool", hint: "Drag the edges, then press Enter.", fields: { ratio: { free: "Ratio", same: "Original Ratio", "1:1": "1 : 1 (Square)", "4:5": "4 : 5 (8 : 10)", "5:7": "5 : 7", "2:3": "2 : 3 (4 : 6)", "3:2": "3 : 2", "16:9": "16 : 9", "9:16": "9 : 16", a4: "A4" }, lose: [false, "Delete Cropped Pixels"] } },
  picker: { name: "Eyedropper Tool", hint: "Click a color in the picture. Alt sets the background color.", fields: {} },
  brush: { name: "Brush Tool", hint: "Alt picks a color. [ and ] change the size, with Shift the hardness.", fields: { size: SIZE, soft: SOFT, mode: MODE, opacity: OPACITY, flow: FLOW, smooth: SMOOTH }, paint: "paint" },
  clone: { name: "Clone Stamp Tool", hint: "Alt and click where to copy from, then paint.", fields: { size: SIZE, soft: SOFT, mode: MODE, opacity: OPACITY, flow: FLOW }, paint: "clone" },
  eraser: { name: "Eraser Tool", hint: "[ and ] change the size, with Shift the hardness.", fields: { size: SIZE, soft: SOFT, opacity: OPACITY, flow: FLOW, smooth: SMOOTH }, paint: "erase" },
  magic: { name: "Magic Eraser Tool", hint: "Click a color to erase it.", fields: { tolerance: TOLERANCE, near: NEAR, all: ALL } },
  fill: { name: "Gradient Tool", hint: "Gradient: drag. Paint bucket: click. Uses the foreground and background colors.", fields: { kind: { linear: "Linear", radial: "Radial" }, tolerance: TOLERANCE, near: NEAR, all: ALL, fade: [false, "Foreground to Transparent"] } },
  blur: { name: "Blur Tool", hint: "Paint over what should become softer.", fields: { size: [...SIZE.slice(0, 3), 80, 1, " px"], soft: [...SOFT.slice(0, 3), 60, 1, "%"], strength: ["Strength", 1, 100, 40, 1, "%"] }, start: { kind: "blur" }, paint: "blur" },
  tone: { name: "Dodge Tool", hint: "Dodge makes lighter, burn makes darker. Alt switches between them.", fields: { size: [...SIZE.slice(0, 3), 90, 1, " px"], soft: [...SOFT.slice(0, 3), 80, 1, "%"], range: { shadows: "Shadows", midtones: "Midtones", highlights: "Highlights" }, strength: ["Exposure", 1, 100, 30, 1, "%"] }, start: { range: "midtones", kind: "dodge" }, paint: "tone" },
  text: { name: "Horizontal Type Tool", hint: "Click to write, or drag a box. Click a text to change it. Ctrl and Enter ends.", fields: {}, start: { font: "Nunito-Regular", size: 0, align: "left", bold: false, italic: false } },
  pen: { name: "Pen Tool", hint: "Click for a corner, drag for a curve. Alt changes a point, Ctrl moves it. Enter ends the path.", fields: { mode: { path: "Path", shape: "Shape" }, how: HOW_PATH, fit: ["Curve Fit", .5, 10, 2, .5, " px"], auto: [true, "Auto Add/Delete"], band: [false, "Rubber Band"] }, start: { face: "pen", how: "combine" } },
  node: { name: "Path Selection Tool", hint: "Click a path or a point. Shift adds, Alt and drag copies a path.", fields: {}, start: { face: "path" } },
  shape: { name: "Shape Tool", hint: "Drag. Shift makes it even.", fields: { mode: { shape: "Shape", path: "Path", pixels: "Pixels" }, how: HOW_PATH, thick: ["Weight", 1, 200, 8, 1, " px"] }, start: { shape: "box", filled: true, lined: false, line: "#000000", width: 3, place: "center" } },
  hand: { name: "Hand Tool", hint: "Drag. The space bar does the same with every tool.", fields: {} },
  zoom: { name: "Zoom Tool", hint: "Click to zoom in, with Alt to zoom out. Drag right or left to zoom freely.", fields: {} },
};
/** The strip at the left, in Photoshop's order. A place may hold several tools: [tool, name, icon, its settings]. null draws a line. */
export const STRIP = [
  { key: "v", faces: [["move", "Move Tool", "move"]] },
  { key: "m", faces: [["marquee", "Rectangular Marquee Tool", "box", { shape: "box" }], ["marquee", "Elliptical Marquee Tool", "oval", { shape: "ellipse" }]] },
  { key: "l", faces: [["marquee", "Lasso Tool", "lasso", { shape: "lasso" }], ["marquee", "Polygonal Lasso Tool", "poly", { shape: "poly" }]] },
  { key: "w", faces: [["wand", "Magic Wand Tool", "wand"]] }, { key: "c", faces: [["crop", "Crop Tool", "crop"]] }, { key: "i", faces: [["picker", "Eyedropper Tool", "picker"]] }, null,
  { key: "b", faces: [["brush", "Brush Tool", "brush"]] }, { key: "s", faces: [["clone", "Clone Stamp Tool", "clone"]] }, { key: "e", faces: [["eraser", "Eraser Tool", "eraser"], ["magic", "Magic Eraser Tool", "magic"]] },
  { key: "g", faces: [["fill", "Gradient Tool", "gradient", { kind: ["linear", "radial"] }], ["fill", "Paint Bucket Tool", "fill", { kind: "bucket" }]] },
  { key: "", faces: [["blur", "Blur Tool", "blur", { kind: "blur" }], ["blur", "Sharpen Tool", "sharpen", { kind: "sharpen" }]] }, { key: "o", faces: [["tone", "Dodge Tool", "dodge", { kind: "dodge" }], ["tone", "Burn Tool", "burn", { kind: "burn" }]] }, null,
  { key: "p", faces: [["pen", "Pen Tool", "pen", { face: "pen" }], ["pen", "Freeform Pen Tool", "freePen", { face: "free" }], ["pen", "Add Anchor Point Tool", "addPoint", { face: "add" }], ["pen", "Delete Anchor Point Tool", "lessPoint", { face: "remove" }], ["pen", "Convert Point Tool", "convert", { face: "convert" }]] },
  { key: "t", faces: [["text", "Horizontal Type Tool", "text"]] }, { key: "a", faces: [["node", "Path Selection Tool", "arrow", { face: "path" }], ["node", "Direct Selection Tool", "direct", { face: "direct" }]] }, { key: "u", faces: [["shape", "Rectangle Tool", "rect", { shape: "box" }], ["shape", "Rounded Rectangle Tool", "roundRect", { shape: "round" }], ["shape", "Ellipse Tool", "ellipse", { shape: "ellipse" }], ["shape", "Line Tool", "line", { shape: "line" }]] }, null,
  { key: "h", faces: [["hand", "Hand Tool", "hand"]] }, { key: "z", faces: [["zoom", "Zoom Tool", "zoom"]] },
];
const fits = ([id, , , set]) => id === tool.id && Object.entries(set || {}).every(([k, v]) => [].concat(v).includes(settings[id][k]));
/** Which of the names in the strip is in use. */
export const faceNow = () => STRIP.flatMap(p => p?.faces || []).find(fits);
export function wear(face) { const [id, , , set] = face; for (const [k, v] of Object.entries(set || {})) if (![].concat(v).includes(settings[id][k])) settings[id][k] = [].concat(v)[0]; use(id); }
export const settings = {};
for (const [id, tool] of Object.entries(TOOLS)) {
  settings[id] = {};
  for (const [key, field] of Object.entries(tool.fields)) settings[id][key] = tool.start?.[key] ?? (!Array.isArray(field) ? Object.keys(field)[0] : typeof field[0] === "boolean" ? field[0] : field[3]);
  Object.assign(settings[id], tool.start);
}
for (const [id, t] of Object.entries(TOOLS)) if (t.paint) Object.assign(settings[id], { tip: freshTip(), bySize: true, byOpacity: false });
export const tool = { id: "move" };
/** Tools that live in files of their own: { down, move, up, hover, key, nudge, cancel }. `overs` draw over the picture. */
export const MORE = {}, overs = [];
const $over = () => document.getElementById("over");
const run = {}; // what is going on between down and up
let mouse = null, source = null; // source: where the clone stamp copies from

export function use(id) {
  if (free) endFree(true);
  if (tool.id === "crop" && id !== "crop") frame = null;
  corners = null; tool.id = id;
  if (id === "crop" && state.doc) frame = whole();
  document.dispatchEvent(new Event("tool")); refresh();
}
const whole = () => ({ x: 0, y: 0, w: state.doc.width, h: state.doc.height });
const now = () => settings[tool.id];

/* ---------- painting ---------- */
/** The layer or mask that a brush may change, or null after saying why not. */
async function target() {
  const node = active();
  if (!node) { say("Choose a layer first."); return null; }
  if (!node.visible) { say("This layer is hidden. Show it first."); return null; }
  if (node.locked) { say("This layer is locked. Open the lock in the Layers panel first."); return null; }
  if (state.onMask === "filter" && node.fmask) return { node: veilOf(node), mask: true };
  if (state.onMask && node.mask) return { node, mask: true };
  if (node.children) { say("This is a group. Choose a layer inside it."); return null; }
  if (node.kind === "adjustment") { if (node.mask) return { node, mask: true }; say("This layer only changes colors. Give it a mask to paint where it works."); return null; }
  if (node.kind !== "pixels") {
    const what = { text: "a text", shape: "a shape", smart: "a placed file", fill: "a fill" }[node.kind];
    if (!await ask(`This layer is ${what}`, "It must be rasterized before it can be changed with this tool. Then it can no longer be edited as before.", "Rasterize")) return null;
    toPixels(node);
  }
  return { node, mask: false };
}
const above = node => { const out = []; for (let p = parentOf(node.id); p; p = parentOf(p.id)) out.push(p); return out; };
class Stroke {
  constructor({ node, mask }, how, options) {
    Object.assign(this, { node, mask, how, options, count: 0 });
    const was = mask ? null : node.canvas, wx = node.x, wy = node.y;
    this.canvas = mask ? ownMask(node) : own(node); this.x = mask ? 0 : node.x; this.y = mask ? 0 : node.y;
    this.base = was && was.width === this.canvas.width && was.height === this.canvas.height && wx === node.x && wy === node.y ? was : copy(this.canvas); this.c = this.canvas.getContext("2d");
    this.sheet = newCanvas(this.canvas.width, this.canvas.height); this.s = this.sheet.getContext("2d"); this.spare = newCanvas(1, 1);
    // on a mask, dark colors hide and light ones show
    if (mask && how === "paint") { const [r, g, b] = [1, 3, 5].map(i => parseInt(options.color.slice(i, i + 2), 16)); if (.3 * r + .59 * g + .11 * b < 128) this.how = "erase"; }
    this.far = [node, ...above(node)].some(n => Object.keys(n.effects || {}).length); // a shadow or an outline reaches further than the brush
    if (how === "blur") this.other = options.kind === "sharpen" ? sharper(this.base) : blurred(this.base, Math.max(1.5, options.size / 14));
  }
  dirty(x, y, r) { const d = this.area ||= [Infinity, Infinity, -Infinity, -Infinity]; d[0] = Math.min(d[0], x - r); d[1] = Math.min(d[1], y - r); d[2] = Math.max(d[2], x + r); d[3] = Math.max(d[3], y + r); }
  /** One touch of the tip, or several with scattering. */
  stamp(x, y, pressure) {
    const { tip } = this.options, o = this.options, turn = Math.random, n = this.count++, way = this.way ?? 0, spin = tip.scatter, many = spin?.on ? Math.max(1, Math.round(spin.count * (1 - turn() * (spin.countJitter || 0)))) : 1;
    const by = d => d?.control === "pen pressure" ? pressure : d?.control === "fade" ? Math.max(0, 1 - n / (d.steps || 25)) : 1, part = d => d ? by(d) * (1 - turn() * (d.jitter || 0)) : 1;
    for (let i = 0; i < many; i++) {
      const d = tip.shape?.on ? tip.shape : null, thin = o.bySize && !(d && d.size.control === "pen pressure") ? .25 + .75 * pressure : 1, size = Math.max(1, o.size * thin * Math.max(d?.least || 0, part(d?.size))), round = Math.max(.02, tip.round * Math.max(d ? d.leastRound || 0 : 0, part(d?.round)));
      const angle = tip.angle * Math.PI / 180 + (d ? (turn() - .5) * 2 * Math.PI * (d.angle.jitter || 0) + (d.angle.control === "direction" ? -way : d.angle.control === "initial direction" ? -(this.first ?? way) : d.angle.control === "fade" ? 2 * Math.PI * by(d.angle) : d.angle.control === "pen pressure" ? 2 * Math.PI * (1 - pressure) : 0) : 0);
      let px = x - this.x, py = y - this.y; if (spin?.on) { const far = (turn() - .5) * 2 * spin.amount * size, along = spin.both ? (turn() - .5) * 2 * spin.amount * size : 0; px += -Math.sin(way) * far + Math.cos(way) * along; py += Math.cos(way) * far + Math.sin(way) * along; }
      const t = tip.transfer, flow = o.flow * (t?.on ? part(t.flow) * part(t.opacity) : 1) * (o.byOpacity ? pressure : 1), sheet = tipOf(tip, size, o.soft, this.how === "paint" ? o.color : "#000000"), k = size / sheet.size, { s } = this;
      if (flow <= .002) continue; s.globalAlpha = flow; const flipX = tip.flipX !== (!!d?.flipX && turn() < .5), flipY = tip.flipY !== (!!d?.flipY && turn() < .5);
      if (round > .995 && !angle && !flipX && !flipY || round > .995 && !tip.sample) s.drawImage(sheet.canvas, px - sheet.canvas.width * k / 2, py - sheet.canvas.height * k / 2, sheet.canvas.width * k, sheet.canvas.height * k);
      else { s.save(); s.translate(px, py); s.rotate(-angle); s.scale(k * (flipX ? -1 : 1), k * round * (flipY ? -1 : 1)); s.drawImage(sheet.canvas, -sheet.canvas.width / 2, -sheet.canvas.height / 2); s.restore(); }
      s.globalAlpha = 1; this.dirty(px, py, Math.hypot(sheet.canvas.width, sheet.canvas.height) * k / 2 + 1);
    }
  }
  /** Smoothing lets the brush follow the pointer on a short string. `end` pulls it to the pointer. */
  to(x, y, pressure = 1, end) {
    const s = this.options.smooth || 0; if (s && this.soft && !end) { x = this.soft[0] + (x - this.soft[0]) * (1 - s * .92); y = this.soft[1] + (y - this.soft[1]) * (1 - s * .92); } this.soft = [x, y]; this.line(x, y, pressure);
  }
  line(x, y, pressure) {
    const from = this.last, thin = this.options.bySize ? .25 + .75 * pressure : 1, gap = Math.max(.5, this.options.size * thin * Math.max(.01, this.options.tip.spacing) * (this.options.tip.sample ? 1 : Math.max(.2, this.options.tip.round)));
    if (!from) { this.press = pressure; this.last = [x, y]; const { tip } = this.options; if (tip.shape?.on && /direction/.test(tip.shape.angle.control) || tip.scatter?.on) this.waits = true; else this.stamp(x, y, pressure); return; }
    const far = Math.hypot(x - from[0], y - from[1]); if (far < gap) return; this.way = Math.atan2(y - from[1], x - from[0]); this.first ??= this.way; if (this.waits) { this.waits = false; this.stamp(...from, this.press); }
    const steps = Math.floor(far / gap); let px, py;
    for (let i = 1; i <= steps; i++) { px = from[0] + (x - from[0]) * i * gap / far; py = from[1] + (y - from[1]) * i * gap / far; this.stamp(px, py, this.press + (pressure - this.press) * i / steps); }
    this.last = [px, py]; this.press = pressure;
  }
  end() { if (this.goal && this.soft) this.line(...this.goal); if (this.waits) { this.waits = false; this.stamp(...this.last, this.press); } this.flush(); }
  lift() { this.last = this.soft = this.goal = null; this.way = this.first = undefined; this.count = 0; }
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
    c.globalCompositeOperation = how === "erase" ? "destination-out" : how === "tone" || how === "blur" && options.kind === "sharpen" ? "source-atop" : !this.mask && NATIVE[options.mode] || "source-over"; c.globalAlpha = options.opacity;
    c.drawImage(this.spare, 0, 0, w, h, x, y, w, h); c.restore(); touched(this.canvas, x, y, w, h);
    this.node.remask?.(); draw(this.far || this.node.remask ? undefined : this.shown);
  }
}
/** A line painted with this brush on an empty canvas, to show how it looks. line: [x, y, pressure]. */
export function sampleStroke(options, line, w, h) {
  const canvas = newCanvas(w, h), s = Object.assign(Object.create(Stroke.prototype), { options: { opacity: 1, ...options }, how: "paint", x: 0, y: 0, count: 0, s: canvas.getContext("2d") });
  for (const p of line) s.line(...p); if (s.waits) s.stamp(...s.last, s.press); return canvas;
}
function sharper(base) {
  const soft = blurred(base, 1.6).getContext("2d").getImageData(0, 0, base.width, base.height).data, p = base.getContext("2d").getImageData(0, 0, base.width, base.height), d = p.data;
  for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) d[i + k] += (d[i + k] - soft[i + k]) * 1.5;
  const c = newCanvas(base.width, base.height); c.getContext("2d").putImageData(p, 0, 0); return c;
}

let held = 0; // a new press while a question is open must not start twice
async function strokeDown(x, y, e) {
  const t = TOOLS[tool.id], s = now(), ticket = ++held;
  if (e.altKey && t.paint === "paint") return pickColor(x, y, false);
  if (t.paint === "clone") {
    if (e.altKey) { source = { x, y, from: null }; say("Now paint where the copy should go."); return; }
    if (!source) return say("First hold Alt and click the place to copy from.");
  }
  const goal = await target(); if (!goal || ticket !== held) return;
  run.stroke = new Stroke(goal, t.paint, optionsOf(tool.id, e.altKey, [x, y])); const p = force(e); run.stroke.goal = [x, y, p]; run.stroke.to(x, y, p); run.stroke.flush();
}
/** Everything a stroke needs, from the settings of a painting tool. */
function optionsOf(id, other, start) {
  const t = TOOLS[id], s = settings[id], options = { size: s.size, soft: s.soft, opacity: (s.opacity ?? s.strength ?? 100) / 100, flow: (s.flow ?? 100) / 100, smooth: (s.smooth ?? 0) / 100, mode: s.mode, color: state.color, kind: s.kind, tip: s.tip, bySize: s.bySize, byOpacity: s.byOpacity };
  if (t.paint === "tone") { const burn = s.kind === "burn" !== !!other; options.table = tones(s.range, burn ? -1 : 1); }
  if (t.paint === "blur") options.opacity = Math.min(1, options.opacity * 1.6);
  if (t.paint === "clone") { source.from ||= picture({ ...state.doc, mode: "rgb" }); source.dx ??= start[0] - source.x; source.dy ??= start[1] - source.y; Object.assign(options, source); }
  return options;
}
/** Paint along lines, for Stroke Path. name: brush, eraser, clone, blur, sharpen, dodge, burn. */
export async function strokeAlong(name, lines, simulate, label) {
  const id = { sharpen: "blur", dodge: "tone", burn: "tone" }[name] || name, s = settings[id], kind = s.kind; if (id === "clone" && !source) return say("First choose the Clone Stamp, hold Alt, and click the place to copy from.");
  const goal = await target(); if (!goal || !lines.length) return; if (["blur", "tone"].includes(id)) s.kind = name;
  const options = { ...optionsOf(id, false, lines[0][0]), smooth: 0, bySize: simulate || s.bySize }; s.kind = kind; const stroke = new Stroke(goal, TOOLS[id].paint, options);
  for (const line of lines) { stroke.lift(); line.forEach((p, i) => { const u = i / (line.length - 1 || 1); stroke.to(...p, simulate ? Math.sin(Math.PI * u) ** .6 : 1); }); stroke.goal = [...line.at(-1), simulate ? 0 : 1]; stroke.end(); }
  if (!goal.mask) tight(goal.node); commit(label);
}
/** Draw on the chosen layer or mask, inside the selection. True when it was possible. */
export async function paintOn(label, work) { const goal = await target(); if (!goal) return refresh(); put(goal, work); if (!goal.mask) tight(goal.node); commit(label); }
const force = e => e.pointerType === "pen" && e.pressure ? e.pressure : 1;

/* ---------- selecting by color ---------- */
export function pixelsOf(all) {
  const { width, height } = state.doc, node = active();
  const c = all || !node?.canvas ? picture({ ...state.doc, mode: "rgb" }) : picture({ ...state.doc, mode: "rgb" }, { nodes: [{ ...node, opacity: 1, fill: 1, blend: "normal", clip: false, effects: null, visible: true }] });
  return c.getContext("2d").getImageData(0, 0, width, height);
}
/** Everything that has nearly the color at this place, as a selection. Large pictures are searched in the background. Null when another picture was opened meanwhile. */
async function similar(x, y, { all, tolerance, near }, feather = 0) {
  const { doc } = state, sheet = pixelsOf(all), at = [Math.floor(x), Math.floor(y)];
  await later((function* () { yield ["similar", sheet, null, ...at, tolerance, near]; })()); if (state.doc !== doc) return null;
  const c = newCanvas(doc.width, doc.height); c.getContext("2d").putImageData(sheet, 0, 0);
  // a little rounder than the pixels, so that the cut does not look like stairs
  return feather ? soften(c, feather) : selectionFrom(d => { d.filter = "blur(.5px)"; d.drawImage(c, 0, 0); });
}
const how = (e, s) => e.shiftKey && e.altKey ? "both" : e.shiftKey ? "more" : e.altKey ? "less" : s.how;
const inPicture = (x, y) => x >= 0 && y >= 0 && x < state.doc.width && y < state.doc.height;

function pickColor(x, y, second) {
  if (!inPicture(x, y)) return;
  const [r, g, b, a] = picture({ ...state.doc, mode: "rgb" }, { x: Math.floor(x), y: Math.floor(y), w: 1, h: 1 }).getContext("2d").getImageData(0, 0, 1, 1).data;
  if (a) { state[second ? "second" : "color"] = "#" + [r, g, b].map(v => v.toString(16).padStart(2, "0")).join(""); document.dispatchEvent(new Event("color")); }
}

/* ---------- move and resize ---------- */
function box() { const all = chosen().map(n => n.kind === "adjustment" ? null : bounds(n)).filter(Boolean); if (!all.length) return null; const x = Math.min(...all.map(b => b.x)), y = Math.min(...all.map(b => b.y)); return { x, y, w: Math.max(...all.map(b => b.x + b.w)) - x, h: Math.max(...all.map(b => b.y + b.h)) - y }; }
const SPOTS = [[0, 0], [.5, 0], [1, 0], [1, .5], [1, 1], [.5, 1], [0, 1], [0, .5]];
const handles = b => SPOTS.map(([u, v]) => [u, v, ...toScreen(b.x + b.w * u, b.y + b.h * v)]);
function grab(b, sx, sy) { const hit = b && handles(b).find(([, , x, y]) => Math.abs(x - sx) < 9 && Math.abs(y - sy) < 9); return hit ? { u: hit[0], v: hit[1] } : null; }
function under(x, y) {
  const seen = (nodes) => { for (const n of [...nodes].reverse()) { if (!n.visible || n.kind === "adjustment") continue; if (n.children) { const hit = seen(n.children); if (hit) return hit; continue; }
    if (n.canvas && x >= n.x && y >= n.y && x < n.x + n.canvas.width && y < n.y + n.canvas.height && n.canvas.getContext("2d").getImageData(Math.floor(x - n.x), Math.floor(y - n.y), 1, 1).data[3] > 20) return n; } return null; };
  return seen(state.doc.layers);
}
const flat = m => { const d = m[0] * m[3] - m[1] * m[2] || 1e-9; return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d]; }; // the way back of a matrix
const SAME = [1, 0, 0, 1, 0, 0], isSame = m => m.every((v, i) => Math.abs(v - SAME[i]) < 1e-6);
function shift(x, y, e) { let dx = Math.round(x - run.x0), dy = Math.round(y - run.y0); if (e.shiftKey) Math.abs(dx) > Math.abs(dy) ? dy = 0 : dx = 0; return [1, 0, 0, 1, dx, dy]; }

/* ---------- selected pixels as a loose piece ---------- */
let float = null; // the piece that was moved last, so that moving it again does not cut a new hole
const loose = () => state.sel && active()?.kind === "pixels" && active().canvas && !state.onMask;
function lift(node, twice) {
  if (!twice && float?.id === node.id && float.canvas === node.canvas && float.after === state.sel) return float;
  const rest = { ...node }; own(rest); const piece = newCanvas(rest.canvas.width, rest.canvas.height), c = piece.getContext("2d");
  c.drawImage(state.sel, -rest.x, -rest.y); c.globalCompositeOperation = "source-in"; c.drawImage(rest.canvas, 0, 0);
  const part = tight({ canvas: piece, x: rest.x, y: rest.y }); if (!part.canvas) { say("The selected area of this layer is empty."); return null; }
  if (!twice) { const d = rest.canvas.getContext("2d"); d.globalCompositeOperation = "destination-out"; d.drawImage(state.sel, -rest.x, -rest.y); d.globalCompositeOperation = "source-over"; }
  return { id: node.id, rest, part, sel: state.sel, M: SAME };
}
function drop(node, f, m) {
  f.M = m; const { rest, part } = f, ends = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([u, v]) => at(m, part.x + part.canvas.width * u, part.y + part.canvas.height * v)), xs = ends.map(p => p[0]), ys = ends.map(p => p[1]);
  const x = Math.floor(Math.min(rest.x, ...xs)), y = Math.floor(Math.min(rest.y, ...ys)), canvas = newCanvas(Math.ceil(Math.max(rest.x + rest.canvas.width, ...xs)) - x, Math.ceil(Math.max(rest.y + rest.canvas.height, ...ys)) - y), c = canvas.getContext("2d");
  c.drawImage(rest.canvas, rest.x - x, rest.y - y); c.imageSmoothingQuality = "high"; c.setTransform(m[0], m[1], m[2], m[3], m[4] - x, m[5] - y); c.drawImage(part.canvas, part.x, part.y);
  Object.assign(node, { canvas, x, y }); delete node.free; state.sel = isSame(m) ? f.sel : selectionFrom(d => { d.setTransform(...m); d.drawImage(f.sel, 0, 0); });
}
/** The same while dragging, without a new picture for each step: what is left of the layer, and the piece as `loose` above it. False when it is turned or sized. */
function carry(node, f, m) {
  if (m[0] !== 1 || m[1] || m[2] || m[3] !== 1 || m[4] % 1 || m[5] % 1) return false;
  Object.assign(node, { canvas: f.rest.canvas, x: f.rest.x, y: f.rest.y, loose: { canvas: f.part.canvas, x: f.part.x + m[4], y: f.part.y + m[5], m } }); delete node.free; return true;
}
function landed(node, f) { tight(node); float = { ...f, canvas: node.canvas, after: state.sel }; }

/* ---------- Free Transform ---------- */
let free = null; // { b: the box at the start, M: what is done to it, kept: the layers as they were, or piece: the selected pixels }
export const transforming = () => free;
const told = () => document.dispatchEvent(new Event("transform"));
export function startFree(job) {
  if (free || !state.doc) return !!free; if (job) { free = { b: job.b, M: SAME, start: SAME, job }; document.dispatchEvent(new Event("tool")); refresh(); return true; } const node = active(); if (!node) { say("Choose a layer first."); return false; }
  if (chosen().some(n => n.locked)) { say("This layer is locked. Open the lock in the Layers panel first."); return false; }
  if (loose()) { const piece = lift(node); if (!piece) return false; const c = piece.part; free = { b: { x: c.x, y: c.y, w: c.canvas.width, h: c.canvas.height }, M: piece.M, start: piece.M, node, piece }; }
  else { const b = box(); if (!b) { say("There is nothing on this layer to transform."); return false; } free = { b, M: SAME, start: SAME, kept: chosen().map(n => [n, keepOf(n)]) }; }
  document.dispatchEvent(new Event("tool")); refresh(); return true;
}
function applyFree(m) { free.M = m; if (free.job) { free.job.put(m); changed("live"); } else if (free.piece) { drop(free.node, free.piece, m); changed("live"); march(); } else { for (const [n, kept] of free.kept) { backTo(n, kept); place(n, m); } changed("live"); } told(); }
export function endFree(yes, label = "Free Transform") {
  if (!free) return; const f = free; free = null; const moved = f.M.some((v, i) => Math.abs(v - f.start[i]) > 1e-6);
  if (yes && moved) { if (f.piece) landed(f.node, f.piece); commit(f.job?.label || label, f.job?.what); } else if (moved) revert();
  document.dispatchEvent(new Event("tool")); refresh();
}
export function freeNumbers() { const { b, M } = free, [x, y] = at(M, b.x + b.w / 2, b.y + b.h / 2), w = Math.hypot(M[0], M[1]); return { x, y, w: w * 100, h: (M[0] * M[3] - M[1] * M[2]) / w * 100, a: Math.atan2(M[1], M[0]) * 180 / Math.PI }; }
export function setFree(change) { const n = { ...freeNumbers(), ...change }, { b } = free, a = n.a * Math.PI / 180, C = Math.cos(a), S = Math.sin(a), w = n.w / 100 || .01, h = n.h / 100 || .01, cx = b.x + b.w / 2, cy = b.y + b.h / 2, m = [C * w, S * w, -S * h, C * h]; applyFree([...m, n.x - m[0] * cx - m[2] * cy, n.y - m[1] * cx - m[3] * cy]); }
/** Edit, Transform: turn or mirror around the middle. */
export function transformBy(m, label, job) { const alone = !free; if (!startFree(job)) return; const { b, M } = free, [cx, cy] = at(M, b.x + b.w / 2, b.y + b.h / 2); applyFree(times([...m, cx - m[0] * cx - m[2] * cy, cy - m[1] * cx - m[3] * cy], M)); if (alone) endFree(true, label); }
function grabFree(e) {
  const r = $over().getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top, { b, M } = free, spot = SPOTS.find(([u, v]) => { const [x, y] = toScreen(...at(M, b.x + b.w * u, b.y + b.h * v)); return Math.abs(x - sx) < 9 && Math.abs(y - sy) < 9; });
  if (spot) return { u: spot[0], v: spot[1] }; const [x, y] = at(flat(M), ...toDoc(e)); return x >= b.x && y >= b.y && x <= b.x + b.w && y <= b.y + b.h ? { inside: true } : { turn: true };
}
/** The lock between W and H, for numbers and for dragging. Shift keeps the proportions either way. */
const forLayers = { kept: true }, forSelection = { kept: false }; // a selection box is mostly pulled into another form
export const lock = () => free?.job?.selection ? forSelection : forLayers;
/** Select, Transform Selection: only the outline changes, never the picture. */
export function transformSelection() {
  if (!state.sel) return; const p = tight({ canvas: state.sel, x: 0, y: 0 }), b = { x: p.x, y: p.y, w: p.canvas.width, h: p.canvas.height }; if (free) endFree(true);
  startFree({ b, label: "Transform Selection", what: "sel", selection: true, put(m) {
    state.sel = selectionFrom(d => {
      if (Math.abs(m[1]) + Math.abs(m[2]) > 1e-6) { d.setTransform(...m); d.drawImage(p.canvas, b.x, b.y); return; }
      const [x, y] = at(m, b.x, b.y), w = Math.round(b.w * m[0]), h = Math.round(b.h * m[3]); // not turned: whole pixels keep the edges sharp
      d.translate(Math.round(Math.min(x, x + w)), Math.round(Math.min(y, y + h))); d.scale(Math.sign(w) || 1, Math.sign(h) || 1); d.drawImage(p.canvas, w < 0 ? w : 0, h < 0 ? h : 0, Math.abs(w) || 1, Math.abs(h) || 1);
    }); march();
  } });
}
function freeTo(x, y, e) {
  const { b } = free, { spot, M0, x0, y0 } = run;
  if (spot.inside) return times(shift(x, y, e), M0);
  if (spot.turn) { const [cx, cy] = at(M0, b.x + b.w / 2, b.y + b.h / 2); let a = Math.atan2(y - cy, x - cx) - Math.atan2(y0 - cy, x0 - cx); if (e.shiftKey) a = Math.round(a / (Math.PI / 12)) * Math.PI / 12; const C = Math.cos(a), S = Math.sin(a); return times([C, S, -S, C, cx - C * cx + S * cy, cy - S * cx - C * cy], M0); }
  const back = flat(M0), [px, py] = at(back, x, y), [qx, qy] = at(back, x0, y0), cx = b.x + b.w / 2, cy = b.y + b.h / 2, fx = e.altKey ? cx : b.x + b.w * (1 - spot.u), fy = e.altKey ? cy : b.y + b.h * (1 - spot.v), gx = b.x + b.w * spot.u, gy = b.y + b.h * spot.v; // f: the point that stays
  let sx = spot.u === .5 ? 1 : (gx + px - qx - fx) / (gx - fx || 1), sy = spot.v === .5 ? 1 : (gy + py - qy - fy) / (gy - fy || 1);
  if (lock().kept || e.shiftKey) { if (spot.u === .5) sx = Math.abs(sy); else if (spot.v === .5) sy = Math.abs(sx); else { const k = Math.max(Math.abs(sx), Math.abs(sy)); sx = Math.sign(sx || 1) * k; sy = Math.sign(sy || 1) * k; } }
  const least = (v, size) => Math.abs(v) * size < 1 ? Math.sign(v || 1) / size : v; sx = least(sx, b.w); sy = least(sy, b.h);
  const mx = spot.u === .5 ? cx : fx, my = spot.v === .5 ? cy : fy; return times(M0, [sx, 0, 0, sy, mx - sx * mx, my - sy * my]);
}
/** Several layers against each other, one layer against the picture or the selection. */
export function align(how) {
  const all = chosen().filter(n => !n.locked && bounds(n)); if (!all.length) return; let area = whole();
  if (all.length > 1) area = box(); else if (state.sel) { const p = tight({ canvas: state.sel, x: 0, y: 0 }); area = { x: p.x, y: p.y, w: p.canvas.width, h: p.canvas.height }; }
  if (how === "spreadH" || how === "spreadV") {
    if (all.length < 3) return say("Choose three layers or more."); const [p, q] = how === "spreadH" ? ["x", "w"] : ["y", "h"], mid = n => { const b = bounds(n); return b[p] + b[q] / 2; }, line = [...all].sort((a, b) => mid(a) - mid(b)), from = mid(line[0]), gap = (mid(line.at(-1)) - from) / (line.length - 1);
    line.forEach((n, i) => { const d = Math.round(from + gap * i - mid(n)); place(n, [1, 0, 0, 1, p === "x" ? d : 0, p === "y" ? d : 0]); }); return commit("Distribute");
  }
  for (const n of all) { const b = bounds(n), dx = { alignL: area.x - b.x, alignC: area.x + area.w / 2 - b.x - b.w / 2, alignR: area.x + area.w - b.x - b.w }[how] || 0, dy = { alignT: area.y - b.y, alignM: area.y + area.h / 2 - b.y - b.h / 2, alignB: area.y + area.h - b.y - b.h }[how] || 0; place(n, [1, 0, 0, 1, Math.round(dx), Math.round(dy)]); }
  commit("Align");
}
export { under };
const keepOf = n => ({ ...n, mask: n.mask && { ...n.mask }, mask2: n.mask2 && { ...n.mask2 }, ...(n.fmask ? { fmask: { ...n.fmask } } : {}), children: n.children?.map(keepOf) });
function backTo(n, kept) { for (const key of Object.keys(n)) if (!(key in kept)) delete n[key]; const { children, ...rest } = kept; Object.assign(n, rest); n.mask = kept.mask && { ...kept.mask }; n.mask2 = kept.mask2 && { ...kept.mask2 }; n.children?.forEach((c, i) => backTo(c, children[i])); }

/* ---------- crop ---------- */
let frame = null;
export const cropping = () => frame;
function ratio() { const { doc } = state, r = settings.crop.ratio; if (r === "free") return 0; if (r === "same") return doc.width / doc.height; if (r === "a4") return doc.width > doc.height ? Math.SQRT2 : 1 / Math.SQRT2; const [a, b] = r.split(":"); return a / b; }
export function frameRatio() { const r = ratio(); if (!frame || !r) return refresh(); const { doc } = state, w = Math.min(doc.width, doc.height * r); frame = { x: (doc.width - w) / 2, y: (doc.height - w / r) / 2, w, h: w / r }; refresh(); }
export function endCrop(yes) {
  if (!frame) return; const f = frame;
  if (yes && f.w >= 1 && f.h >= 1) { crop(f.x, f.y, f.w, f.h); if (settings.crop.lose) for (const [n] of walk()) if (n.kind === "pixels" && n.canvas) { const c = newCanvas(state.doc.width, state.doc.height); c.getContext("2d").drawImage(n.canvas, n.x, n.y); Object.assign(n, { canvas: c, x: 0, y: 0 }); delete n.free; tight(n); } commit("Crop", "doc-size"); fit(); }
  frame = whole(); refresh();
}

/* ---------- text ---------- */
let typeLine = null; export const setTypeLine = work => { typeLine = work; }; // the path under a place, from paths.js
/** A new text: on a path, at a point, or in a box, where the lines break by themselves. */
export async function newText(x, y, w, h) {
  const { newAt, newOn } = await import("./write.js"), line = !w && typeLine?.(x, y), text = line ? newOn(line) : newAt(x, y, w && [0, 0, w, h]);
  const node = layer({ name: `Layer ${[...walk()].length + 1}`, kind: "text", text });
  await ready(node.text.font); insert(node); changed("layers"); document.dispatchEvent(new CustomEvent("write", { detail: { fresh: true } }));
}
const textAt = (x, y) => [...walk()].reverse().map(([n]) => n).find(n => n.kind === "text" && n.visible && (b => b && x > b.x - 6 && y > b.y - 6 && x < b.x + b.w + 6 && y < b.y + b.h + 6)(bounds(n)));

let corners = null; // of the polygonal lasso
function endPoly() { const pts = corners; corners = null; if (pts.length < 3) return refresh(); const { shape, feather, how: h } = settings.marquee, made = selectionFrom(d => { d.beginPath(); pts.forEach((p, i) => d[i ? "lineTo" : "moveTo"](...p)); d.fill(); }); select(soften(made, feather), pts.how || h); commit("Polygonal Lasso", "sel"); }
/** Enter, Backspace. True when there was something to do. */
export function polyKey(key) { if (!corners) return MORE[tool.id]?.key?.(key) || false; if (key === "enter") endPoly(); else { corners.pop(); if (!corners.length) corners = null; refresh(); } return true; }
const picked = (x, y) => state.sel && inPicture(x, y) && state.sel.getContext("2d").getImageData(Math.floor(x), Math.floor(y), 1, 1).data[3] > 127;

/* ---------- the pointer ---------- */
export async function down(e) {
  const [x, y] = toDoc(e), other = (e.ctrlKey || e.metaKey) && !free && !corners && !["move", "crop", "hand", "zoom", "shape", "pen", "node"].includes(tool.id), id = run.hand || e.button === 1 ? "hand" : other ? "move" : tool.id, s = settings[id]; // Ctrl: the Move Tool for a moment
  Object.assign(run, { on: true, id, x0: x, y0: y, sx: e.clientX, sy: e.clientY, moved: false });
  if (TOOLS[id].paint && !free) return strokeDown(x, y, e);
  if (MORE[id]?.down && !free) return MORE[id].down(e, x, y);
  if (free && id !== "hand") { run.id = "free"; run.spot = grabFree(e); run.M0 = free.M; return; }
  if (id === "move") {
    const r = $over().getBoundingClientRect(), auto = s.auto && !e.ctrlKey && !e.metaKey; run.kept = run.float = null;
    if (s.box) { const spot = grab(box(), e.clientX - r.left, e.clientY - r.top); if (spot && startFree()) { run.id = "free"; run.spot = spot; run.M0 = free.M; return; } }
    if (loose()) { if (active().locked) return say("This layer is locked. Open the lock in the Layers panel first."); run.float = lift(active(), e.altKey); run.start = run.float?.M; return; }
    if (auto) { const hit = under(x, y); if (hit && !state.picked.includes(hit.id) && !chosen().some(n => [...walk(n.children || [])].some(([c]) => c === hit))) pick(e.shiftKey ? [...state.picked, hit.id] : hit.id); }
    if (chosen().some(n => n.locked)) return say("This layer is locked. Open the lock in the Layers panel first.");
    run.twice = e.altKey; run.kept = chosen().map(n => [n, keepOf(n)]);
  }
  if (id === "zoom") { run.z = view.zoom; const r = $over().getBoundingClientRect(); run.at = [e.clientX - r.left, e.clientY - r.top]; }
  if (id === "marquee" && s.shape === "poly") { run.on = false; const first = corners?.[0]; if (first && corners.length > 2 && Math.hypot(...[0, 1].map(i => (first[i] - [x, y][i]) * view.zoom)) < 8) return endPoly(); corners ||= Object.assign([], { how: e.shiftKey || e.altKey ? how(e, s) : null }); corners.push([x, y]); return refresh(); }
  if (id === "marquee" && s.how === "new" && !e.shiftKey && !e.altKey && picked(x, y)) run.outline = state.sel; else run.outline = null;
  if (id === "magic" && inPicture(x, y)) { const goal = await target(); if (!goal) return; const area = await similar(x, y, s); if (area) await erase(area, goal, "Magic Eraser"); return; }
  if (id === "marquee") { run.points = [[x, y]]; if (sized()) { if (run.outline) run.points = null; else refresh(); } }
  if (id === "wand" && inPicture(x, y)) { const mode = how(e, s), area = await similar(x, y, s, s.feather); if (!area) return; select(area, mode); commit("Magic Wand", "sel"); }
  if (id === "picker") pickColor(x, y, e.altKey);
  if (id === "crop") { const r = $over().getBoundingClientRect(); run.b = { ...frame }; run.spot = grab(frame, e.clientX - r.left, e.clientY - r.top); run.inside = x > frame.x && y > frame.y && x < frame.x + frame.w && y < frame.y + frame.h; }
  if (id === "text") { const hit = textAt(x, y); if (hit) { run.on = false; pick(hit.id); document.dispatchEvent(new CustomEvent("write", { detail: { x: e.clientX, y: e.clientY } })); } }
  if (id === "fill" && s.kind === "bucket" && inPicture(x, y)) {
    const goal = await target(); if (!goal) return;
    const area = await similar(x, y, s); if (!area) return; area.getContext("2d").globalCompositeOperation = "source-in"; const c = area.getContext("2d"); c.fillStyle = state.color; c.fillRect(0, 0, area.width, area.height);
    put(goal, d => d.drawImage(area, 0, 0)); commit("Paint Bucket");
  }
}
/** Draw on a layer or its mask, inside the selection. */
function put({ node, mask }, work) {
  const canvas = mask ? ownMask(node) : own(node), sheet = selectionFrom(work), c = canvas.getContext("2d");
  if (state.sel) { const s = sheet.getContext("2d"); s.globalCompositeOperation = "destination-in"; s.drawImage(state.sel, 0, 0); }
  c.drawImage(sheet, mask ? 0 : -node.x, mask ? 0 : -node.y);
}
export function fillAll(color, opacity = 1) { return target().then(goal => { if (!goal) return; const { width, height } = state.doc; put(goal, d => { d.globalAlpha = opacity; d.fillStyle = color; d.fillRect(0, 0, width, height); }); commit("Fill"); }); }
/** A line along the edge of the selection. */
export function strokeAll(make) { return target().then(goal => { if (!goal) return; const sel = state.sel, line = make(sel); state.sel = null; put(goal, d => d.drawImage(line, 0, 0)); state.sel = sel; commit("Stroke"); }); }
export async function erase(area = state.sel, goal = null, label = "Clear") {
  goal ||= await target(); if (!goal) return;
  const { node, mask } = goal, c = (mask ? ownMask(node) : own(node)).getContext("2d"), ox = mask ? 0 : node.x, oy = mask ? 0 : node.y;
  if (state.sel && area !== state.sel) { const d = area.getContext("2d"); d.globalCompositeOperation = "destination-in"; d.drawImage(state.sel, 0, 0); }
  c.globalCompositeOperation = "destination-out"; c.drawImage(area, -ox, -oy); if (!mask) tight(node); commit(label);
}

export function move(e) {
  mouse = [e.clientX, e.clientY];
  if (!state.doc) return;
  const [x, y] = toDoc(e), { id } = run;
  if (!run.on) { hover(e); return; }
  if (Math.hypot(e.clientX - run.sx, e.clientY - run.sy) > 3) run.moved = true;
  if (id === "hand") { pan(e.movementX, e.movementY); return; }
  if (run.stroke) { for (const p of e.getCoalescedEvents?.() || [e]) { run.stroke.goal = [...toDoc(p), force(p)]; run.stroke.to(...run.stroke.goal); } run.stroke.flush(); return; }
  if (MORE[id]?.move) return MORE[id].move(e, x, y);
  if (!run.moved) return;
  if (id === "free" && free) return applyFree(freeTo(x, y, e));
  if (id === "zoom") { zoomTo(run.z * Math.exp((e.clientX - run.sx) / 130), ...run.at); return; }
  if (id === "move" && run.float) { const by = shift(x, y, e), m = times(by, run.start), node = active(); if (!carry(node, run.float, m)) { drop(node, run.float, m); march(); } else march(by[4], by[5]); changed("live"); }
  if (id === "move" && run.kept?.length) {
    if (run.twice) { run.twice = false; const made = run.kept.map(([n]) => { const t = twin(n); t.name += " copy"; const l = listOf(n.id); l.splice(l.indexOf(n) + 1, 0, t); return t; }); pick(made.map(n => n.id)); run.kept = made.map(n => [n, keepOf(n)]); }
    const m = shift(x, y, e); for (const [node, kept] of run.kept) { backTo(node, kept); place(node, m); } changed("live");
  }
  if (id === "marquee" && run.outline) { const [, , , , dx, dy] = shift(x, y, e); run.by = [dx, dy]; march(dx, dy); return; }
  if (id === "marquee") { if (settings.marquee.shape === "lasso") run.points.push([x, y]); else run.points[1] = [x, y]; run.even = e.shiftKey && !state.sel; refresh(); }
  if (id === "picker") pickColor(x, y, e.altKey);
  if (id === "crop") {
    const b = run.b, r = ratio(); let f;
    if (run.spot) { const m = matrixOf(b, run.spot, x - run.x0, y - run.y0); f = m; }
    else if (run.inside && (b.w < state.doc.width || b.h < state.doc.height)) f = { ...b, x: b.x + x - run.x0, y: b.y + y - run.y0 };
    else f = { x: Math.min(x, run.x0), y: Math.min(y, run.y0), w: Math.abs(x - run.x0), h: Math.abs(y - run.y0) };
    if (r && (run.spot || !run.inside)) { const side = run.spot && run.spot.u === .5; if (side) { const w = f.h * r; f.x += (f.w - w) / 2; f.w = w; } else { const h = f.w / r; if (run.spot ? run.spot.v === 0 : y < run.y0) f.y += f.h - h; f.h = h; } }
    frame = f; refresh();
  }
  if (id === "text") { run.end = [x, y]; refresh(); }
  if (id === "fill" || id === "shape") { run.end = [x, y]; if (e.shiftKey) { let dx = x - run.x0, dy = y - run.y0; if (id === "fill" || settings.shape.shape === "line") { const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * Math.PI / 4, l = Math.hypot(dx, dy); dx = Math.cos(a) * l; dy = Math.sin(a) * l; } else { const l = Math.max(Math.abs(dx), Math.abs(dy)); dx = Math.sign(dx) * l; dy = Math.sign(dy) * l; } run.end = [run.x0 + dx, run.y0 + dy]; } refresh(); }
}
function matrixOf(b, spot, dx, dy) { let l = b.x, t = b.y, r = b.x + b.w, d = b.y + b.h; if (spot.u === 0) l += dx; if (spot.u === 1) r += dx; if (spot.v === 0) t += dy; if (spot.v === 1) d += dy; return { x: Math.min(l, r), y: Math.min(t, d), w: Math.max(1, Math.abs(r - l)), h: Math.max(1, Math.abs(d - t)) }; }

export async function up(e) {
  held++; if (!run.on) return; run.on = false;
  const { id, x0, y0 } = run, s = settings[id], [x, y] = toDoc(e);
  if (run.stroke) { const { node, mask } = run.stroke; run.stroke.end(); run.stroke = null; if (!mask) tight(node); commit(faceNow()?.[1] || TOOLS[id].name); return; }
  if (id === "free") return; if (MORE[id]?.up) return MORE[id].up(e, x, y);
  if (id === "text") { const far = run.end; run.end = null; const w = Math.abs(x - x0), h = Math.abs(y - y0); await (far && run.moved && Math.min(w, h) * view.zoom > 8 ? newText(Math.min(x, x0), Math.min(y, y0), w, h) : newText(x0, y0)); return; }
  if (id === "zoom" && !run.moved) return zoomStep(e.altKey ? -1 : 1, ...run.at);
  if (id === "move" && run.moved && run.float) { const node = active(), f = run.float; run.float = null; if (node?.loose) { const { m } = node.loose; delete node.loose; drop(node, f, m); } landed(node, f); commit("Move"); }
  if (id === "move" && run.moved && run.kept?.length) { run.kept = null; commit("Move"); }
  if (id === "marquee" && !run.moved) run.outline = null;
  if (id === "marquee" && run.outline && run.moved) { const old = run.outline, by = run.by || [0, 0]; run.outline = run.points = run.by = null; if (!state.sel) return; state.sel = selectionFrom(d => d.drawImage(old, ...by)); commit("Move Selection", "sel"); return; }
  if (id === "marquee") {
    if (!run.moved && sized() && !run.points) run.points = [[x0, y0]];
    if (!run.moved && !sized()) { if (state.sel && s.how === "new" && !e.shiftKey && !e.altKey) { state.sel = null; commit("Deselect", "sel"); } run.points = null; return; }
    const pts = run.points, made = selectionFrom(d => { d.beginPath(); trace(d, pts, (px, py) => [px, py]); d.fill(); }); run.points = null;
    select(soften(made, s.feather), how(e, { how: run.even ? "new" : s.how })); commit(faceNow()?.[1].replace(" Tool", "") || "Select", "sel");
  }
  if (id === "fill" && s.kind !== "bucket" && run.moved) {
    const end = run.end; run.end = null; const goal = await target(); if (!goal) return refresh();
    put(goal, d => { const g = s.kind === "linear" ? d.createLinearGradient(x0, y0, ...end) : d.createRadialGradient(x0, y0, 0, x0, y0, Math.hypot(end[0] - x0, end[1] - y0) || 1); g.addColorStop(0, state.color); g.addColorStop(1, s.fade ? state.color + "00" : state.second); d.fillStyle = g; d.fillRect(0, 0, state.doc.width, state.doc.height); });
    commit("Gradient");
  }
  if (id === "shape" && run.moved && run.end) {
    const [ex, ey] = run.end; run.end = null;
    const w = Math.abs(ex - x0), h = Math.abs(ey - y0); if (s.shape !== "line" && (w < 1 || h < 1)) return refresh();
    return MORE.shape.made(s.shape === "line" ? linePaths(x0, y0, ex, ey, s.thick) : shapePaths(s.shape, Math.round(Math.min(x0, ex)), Math.round(Math.min(y0, ey)), Math.round(w), Math.round(h)), { box: "Rectangle", round: "Rounded Rectangle", ellipse: "Ellipse", line: "Line" }[s.shape]);
  }
  refresh();
}
export function cancel() {
  if (corners) { corners = null; refresh(); return true; }
  if (free) { endFree(false); return true; } if (MORE[tool.id]?.cancel?.()) { run.on = false; return true; }
  if (run.on && run.outline) { state.sel = run.outline; run.outline = null; run.on = false; march(); return true; }
  if (run.stroke || run.on && run.id === "move") { run.stroke = null; run.on = false; revert(); return true; }
  if (run.points || run.end) { run.points = run.end = null; run.on = false; refresh(); return true; }
  return false;
}
/** The next of Photoshop's usual sizes. */
const STEPS = [.02, .03, .04, .05, .0625, .0833, .125, .1667, .25, .3333, .5, .6667, 1, 2, 3, 4, 5, 6, 7, 8, 12, 16, 32];
export function zoomStep(way, ...at) { const z = view.zoom * view.dpr, next = way > 0 ? STEPS.find(s => s > z * 1.01) : STEPS.findLast(s => s < z / 1.01); if (next) zoomTo(next / view.dpr, ...at); }
export const space = on => { run.hand = on; $over().style.cursor = on ? "grab" : cursor(); };

/** Style of the marquee: Fixed Size needs only a click. */
const sized = () => { const s = settings.marquee; return s.style === "size" && ["box", "ellipse"].includes(s.shape); };
export const fixedSize = () => { const s = settings.marquee, k = pixelsIn(s.unit); return [Math.max(1, Math.round(s.w * k)), Math.max(1, Math.round(s.h * k))]; };
/** The box of the marquee in whole pixels: x, y, width, height. */
function span(pts) {
  let [[x0, y0], [x1, y1]] = [pts[0], pts[1] || pts[0]]; const s = settings.marquee, { width, height } = state.doc;
  if (s.style === "size") { const [w, h] = fixedSize(), put = (v, size, all) => size <= all ? Math.max(0, Math.min(all - size, Math.round(v))) : Math.round(v); return [put(x1, w, width), put(y1, h, height), w, h]; }
  let w = Math.abs(x1 - x0), h = Math.abs(y1 - y0); const r = s.style === "ratio" ? s.rw / s.rh : run.even ? 1 : 0;
  if (r) { w = Math.max(w, h * r); if (s.style === "ratio") w = Math.min(w, x1 < x0 ? x0 : width - x0, (y1 < y0 ? y0 : height - y0) * r); if (w < 0) w = 0; h = w / r; }
  const left = Math.round(x1 < x0 ? x0 - w : x0), top = Math.round(y1 < y0 ? y0 - h : y0); return r ? [left, top, Math.round(w), Math.round(h)] : [left, top, Math.round(Math.max(x0, x1)) - left, Math.round(Math.max(y0, y1)) - top];
}
function trace(d, pts, to) {
  const { shape } = settings.marquee;
  if (shape === "lasso") { pts.forEach((p, i) => d[i ? "lineTo" : "moveTo"](...to(...p))); d.closePath(); return; }
  const [x, y, w, h] = span(pts), [ax, ay] = to(x, y), [bx, by] = to(x + w, y + h);
  if (shape === "ellipse") d.ellipse((ax + bx) / 2, (ay + by) / 2, (bx - ax) / 2, (by - ay) / 2, 0, 0, 7); else d.rect(ax, ay, bx - ax, by - ay);
}
const ON_PATH = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><g fill="none" stroke-linecap="round"><path id="a" d="M9 3h6M12 3v13M3 20c4-6 7 3 10-1s5-3 8 0" stroke="#fff" stroke-width="3.4"/><path d="M9 3h6M12 3v13M3 20c4-6 7 3 10-1s5-3 8 0" stroke="#111" stroke-width="1.4"/></g></svg>')}") 12 16, text`;
const cursor = () => TOOLS[tool.id].paint ? "none" : { move: "default", hand: "grab", text: "text", zoom: "zoom-in", node: "default" }[tool.id] || "crosshair";
function hover(e) {
  const canvas = $over(); let c = run.hand ? "grab" : cursor();
  const name = spot => spot.u === .5 ? "ns-resize" : spot.v === .5 ? "ew-resize" : spot.u === spot.v ? "nwse-resize" : "nesw-resize";
  if (run.hand) c = "grab"; else if (free) { const spot = grabFree(e); c = spot.turn ? "alias" : spot.inside ? "move" : name(spot); }
  else if (tool.id === "crop" || tool.id === "move" && settings.move.box) { const r = canvas.getBoundingClientRect(), spot = grab(tool.id === "crop" ? frame : box(), e.clientX - r.left, e.clientY - r.top); if (spot) c = name(spot); }
  else if (tool.id === "text") c = textCursor?.(e) || (!textAt(...toDoc(e)) && typeLine?.(...toDoc(e)) ? ON_PATH : "text"); else if (tool.id === "zoom") c = e.altKey ? "zoom-out" : "zoom-in"; else if (tool.id === "marquee" && settings.marquee.how === "new" && settings.marquee.shape !== "poly" && picked(...toDoc(e))) c = "move";
  else if (MORE[tool.id]?.hover) c = MORE[tool.id].hover(e, ...toDoc(e));
  if (corners) refresh();
  canvas.style.cursor = c; if (TOOLS[tool.id].paint) refresh();
}
let textCursor = null; export const setTextCursor = work => { textCursor = work; };
export function leave() { mouse = null; refresh(); }

/* ---------- marks over the picture ---------- */
/** A few words beside a corner, always inside the window. */
function note(c, words, x, y) {
  c.font = "12px system-ui, sans-serif"; const w = c.measureText(words).width + 12, px = Math.max(4, Math.min(view.W - w - 4, x + 8)), py = Math.max(4, Math.min(view.H - 24, y + 8));
  c.fillStyle = "rgba(20,22,26,.88)"; c.fillRect(px, py, w, 20); c.fillStyle = "#fff"; c.textBaseline = "middle"; c.fillText(words, px + 6, py + 10.5);
}
view.overlay = c => {
  const twice = work => { c.lineWidth = 3; c.strokeStyle = "rgba(0,0,0,.45)"; work(); c.stroke(); c.lineWidth = 1.3; c.strokeStyle = "#fff"; work(); c.stroke(); };
  const dot = (x, y) => { c.fillStyle = "#fff"; c.fillRect(Math.round(x) - 3.5, Math.round(y) - 3.5, 7, 7); c.lineWidth = 1; c.strokeStyle = "#176f74"; c.strokeRect(Math.round(x) - 3.5, Math.round(y) - 3.5, 7, 7); };
  const knobs = (b, m = SAME) => { const go = ([u, v]) => toScreen(...at(m, b.x + b.w * u, b.y + b.h * v)); c.lineWidth = 1; c.strokeStyle = "#2ba7ab"; c.beginPath(); [[0, 0], [1, 0], [1, 1], [0, 1]].forEach((p, i) => c[i ? "lineTo" : "moveTo"](...go(p))); c.closePath(); c.stroke(); for (const s of SPOTS) dot(...go(s)); };
  for (const more of overs) more(c); if (free) { knobs(free.b, free.M); return; }
  if (tool.id === "move" && settings.move.box) { const b = box(); if (b) knobs(b); }
  if (corners) twice(() => { c.beginPath(); corners.forEach((p, i) => c[i ? "lineTo" : "moveTo"](...toScreen(...p))); if (mouse) { const r = $over().getBoundingClientRect(); c.lineTo(mouse[0] - r.left, mouse[1] - r.top); } });
  if (tool.id === "crop" && frame) {
    const [x, y] = toScreen(frame.x, frame.y), w = frame.w * view.zoom, h = frame.h * view.zoom;
    c.fillStyle = "rgba(10,12,16,.62)"; c.beginPath(); c.rect(0, 0, view.W, view.H); c.rect(x, y, w, h); c.fill("evenodd");
    c.lineWidth = 1; c.strokeStyle = "rgba(255,255,255,.45)"; c.beginPath(); for (const t of [1 / 3, 2 / 3]) { c.moveTo(x + w * t, y); c.lineTo(x + w * t, y + h); c.moveTo(x, y + h * t); c.lineTo(x + w, y + h * t); } c.stroke();
    c.lineWidth = 1; c.strokeStyle = "#fff"; c.strokeRect(x, y, w, h); c.lineWidth = 3; const L = Math.min(18, w / 3, h / 3), M = Math.min(12, w / 6, h / 6), X = x + w, Y = y + h; c.beginPath();
    for (const [px, py, dx, dy] of [[x, y, 1, 1], [X, y, -1, 1], [x, Y, 1, -1], [X, Y, -1, -1]]) { c.moveTo(px + dx * L, py); c.lineTo(px, py); c.lineTo(px, py + dy * L); } for (const py of [y, Y]) { c.moveTo(x + w / 2 - M, py); c.lineTo(x + w / 2 + M, py); } for (const px of [x, X]) { c.moveTo(px, y + h / 2 - M); c.lineTo(px, y + h / 2 + M); } c.stroke();
  }
  if (run.points && (run.moved || sized()) && !run.outline) {
    twice(() => { c.beginPath(); trace(c, run.points, toScreen); });
    if (settings.marquee.shape !== "lasso") { const [x, y, w, h] = span(run.points); note(c, unit() === "px" ? `${w} × ${h} px` : `${lengthText(w)} × ${lengthText(h)}`, ...toScreen(x + w, y + h)); }
  }
  if (run.end && run.id === "fill") twice(() => { c.beginPath(); c.moveTo(...toScreen(run.x0, run.y0)); c.lineTo(...toScreen(...run.end)); });
  if (run.end && run.id === "text") twice(() => { const [x, y] = toScreen(run.x0, run.y0), [ex, ey] = toScreen(...run.end); c.beginPath(); c.rect(x, y, ex - x, ey - y); });
  if (run.end && run.id === "shape") {
    const [x, y] = toScreen(run.x0, run.y0), [ex, ey] = toScreen(...run.end); c.fillStyle = state.color + "aa";
    c.beginPath(); if (settings.shape.shape === "ellipse") c.ellipse((x + ex) / 2, (y + ey) / 2, Math.abs(ex - x) / 2, Math.abs(ey - y) / 2, 0, 0, 7); else if (settings.shape.shape === "line") { c.moveTo(x, y); c.lineTo(ex, ey); c.lineWidth = Math.max(1, settings.shape.thick * view.zoom); c.strokeStyle = state.color + "aa"; c.stroke(); } else c.rect(Math.min(x, ex), Math.min(y, ey), Math.abs(ex - x), Math.abs(ey - y));
    if (settings.shape.shape !== "line") c.fill();
  }
  if (TOOLS[tool.id].paint && mouse && !run.hand) {
    const r = $over().getBoundingClientRect(), x = mouse[0] - r.left, y = mouse[1] - r.top, size = Math.max(2, now().size * view.zoom / 2);
    const { tip } = now(); twice(() => { c.beginPath(); tipEdge(c, tip, x, y, size); });
    if (tool.id === "clone" && source) { const [px, py] = source.dx === undefined ? toScreen(source.x, source.y) : [x - source.dx * view.zoom, y - source.dy * view.zoom]; twice(() => { c.beginPath(); c.moveTo(px - 7, py); c.lineTo(px + 7, py); c.moveTo(px, py - 7); c.lineTo(px, py + 7); }); }
  }
};
document.addEventListener("doc-opened", () => { source = null; free = null; corners = null; float = null; frame = tool.id === "crop" && state.doc ? whole() : null; run.on = false; run.stroke = null; });
document.addEventListener("leaving", () => { if (free) endFree(true); if (run.on) cancel(); });
