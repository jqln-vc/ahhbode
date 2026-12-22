/* Draws the layers. Only the visible part, and never more pixels than the screen shows, so large files stay quick.
   An export is the same work for the whole picture at full size. */
import { rgb } from "/shared/files/psd.js";
import { adjust, grey } from "./adjust.js";
import { shade, shadeInk, shadeGrey, shadeBlend } from "./chip.js";

let quickly = false; // while something is drawn for the screen: colors on the graphics chip, if it can

export const NATIVE = { normal: "source-over", dissolve: "source-over", multiply: "multiply", screen: "screen", overlay: "overlay", darken: "darken", lighten: "lighten", "color dodge": "color-dodge", "color burn": "color-burn",
  "hard light": "hard-light", "soft light": "soft-light", difference: "difference", exclusion: "exclusion", hue: "hue", saturation: "saturation", color: "color", luminosity: "luminosity" };
const sum = c => c[0] * .3 + c[1] * .59 + c[2] * .11;
/** What the browser cannot do itself. b is below, s is the layer, both 0 to 1. */
const vivid = (b, s) => s <= .5 ? (s ? Math.max(0, 1 - (1 - b) / (2 * s)) : b >= 1 ? 1 : 0) : s < 1 ? Math.min(1, b / (2 - 2 * s)) : b ? 1 : 0;
const MORE = { "linear burn": (b, s) => b + s - 1, "linear dodge": (b, s) => b + s, "vivid light": vivid, "linear light": (b, s) => b + 2 * s - 1, "pin light": (b, s) => s < .5 ? Math.min(b, 2 * s) : Math.max(b, 2 * s - 1),
  "hard mix": (b, s) => b + s >= .9999 ? 1 : 0, subtract: (b, s) => b - s, divide: (b, s) => s ? b / s : b ? 1 : 0 };
export const BLENDS = [["normal"], ["darken", "multiply", "color burn", "linear burn", "darker color"], ["lighten", "screen", "color dodge", "linear dodge", "lighter color"],
  ["overlay", "soft light", "hard light", "vivid light", "linear light", "pin light", "hard mix"], ["difference", "exclusion", "subtract", "divide"], ["hue", "saturation", "color", "luminosity"]];

const css = (color, alpha = 1) => { const [r, g, b] = rgb(color); return `rgba(${r},${g},${b},${alpha})`; };
const px = (value, scale = 1) => (typeof value === "object" ? value?.value ?? 0 : value ?? 0) * scale;

/* ---------- smaller copies of large layers, for the screen ----------
   Making a large picture small is the slowest part of drawing: the browser does it anew each time. So the screen draws from a copy that is a half,
   a quarter, and so on as large, made once. Exports never use them. Entries without a drawing for a while are dropped. */
const copies = new WeakMap(), kept = new Set(), SMALL = 1 << 18, ROOM = 64e6;
let sweeping = 0;
function sweep() {
  sweeping = 0; const now = performance.now(); let sum = 0; for (const e of kept) sum += e.size;
  for (const e of kept) if (now - e.used > (sum > ROOM ? 5e3 : 60e3)) { sum -= e.size; e.levels = []; e.size = 0; kept.delete(e); }
  if (kept.size) sweeping = setTimeout(sweep, 5e3);
}
/** From the level above, exactly half as large. Every new pixel is the mean of four. Only the box l, t, r, b of the new one is drawn. */
function halve(from, to, l = 0, t = 0, r = to.width, b = to.height) {
  const c = to.getContext("2d"); c.imageSmoothingQuality = "low"; c.save(); c.beginPath(); c.rect(l, t, r - l, b - t); c.clip(); c.clearRect(l, t, r - l, b - t); c.drawImage(from, 0, 0, from.width / 2, from.height / 2); c.restore();
}
/** The smallest copy that is still large enough for this scale, and how large it is: [canvas, scale]. */
export function smaller(canvas, scale) {
  if (scale > .5 || canvas.width * canvas.height < SMALL) return [canvas, 1];
  let e = copies.get(canvas); if (!e) copies.set(canvas, e = { levels: [], size: 0 });
  e.used = performance.now(); kept.add(e); sweeping ||= setTimeout(sweep, 5e3);
  let n = 0, k = 1, shown = canvas;
  while (k / 2 >= scale && shown.width > 1 && shown.height > 1) {
    let next = e.levels[n]; if (!next) { next = document.createElement("canvas"); next.width = Math.ceil(shown.width / 2); next.height = Math.ceil(shown.height / 2); halve(shown, next); e.levels.push(next); e.size += next.width * next.height; }
    shown = next; k /= 2; n++;
  }
  return [shown, k];
}
/** A canvas that is already on the screen was painted on inside this box: its smaller copies follow. */
export function touched(canvas, x, y, w, h) {
  let from = canvas, k = 1;
  for (const to of copies.get(canvas)?.levels || []) { k /= 2; halve(from, to, Math.max(0, Math.floor(x * k) - 1), Math.max(0, Math.floor(y * k) - 1), Math.min(to.width, Math.ceil((x + w) * k) + 1), Math.min(to.height, Math.ceil((y + h) * k) + 1)); from = to; }
}

/** A piece of the picture: x, y, w, h in the picture's pixels, drawn `scale` times as large. `quick`: for the screen, from the smaller copies. */
export class Piece {
  constructor(x, y, w, h, scale, quick = false) { Object.assign(this, { x, y, w, h, scale, quick }); this.W = Math.max(1, Math.round(w * scale)); this.H = Math.max(1, Math.round(h * scale)); }
  sheet(read) { const canvas = document.createElement("canvas"); canvas.width = this.W; canvas.height = this.H; const c = canvas.getContext("2d", read && !this.quick ? { willReadFrequently: true } : undefined); c.imageSmoothingQuality = this.quick ? "low" : "medium"; return c; }
  put(c, canvas, x, y, w = canvas.width, h = canvas.height) {
    if (x >= this.x + this.w || y >= this.y + this.h || x + w <= this.x || y + h <= this.y) return;
    c.imageSmoothingEnabled = this.scale !== 1 || x % 1 !== 0 || y % 1 !== 0;
    if (this.quick && this.scale < 1 && w === canvas.width && h === canvas.height) { const [from, k] = smaller(canvas, this.scale), s = this.scale; c.drawImage(from, (x - this.x) * s, (y - this.y) * s, from.width / k * s, from.height / k * s); return; }
    // a small part of a large picture: cut it out first, otherwise the browser prepares all of it each time
    if (this.scale < 1 && w === canvas.width && h === canvas.height && this.w * this.h * 4 < w * h) {
      const l = Math.max(0, Math.floor(this.x - x) - 4), t = Math.max(0, Math.floor(this.y - y) - 4), r = Math.min(w, Math.ceil(this.x + this.w - x) + 4), b = Math.min(h, Math.ceil(this.y + this.h - y) + 4), cut = document.createElement("canvas");
      cut.width = r - l; cut.height = b - t; cut.getContext("2d").drawImage(canvas, -l, -t); canvas = cut; x += l; y += t; w = cut.width; h = cut.height;
    }
    c.drawImage(canvas, (x - this.x) * this.scale, (y - this.y) * this.scale, w * this.scale, h * this.scale);
  }
  grow(by) { const pad = Math.ceil(by * this.scale) / this.scale; return new Piece(this.x - pad, this.y - pad, this.w + 2 * pad, this.h + 2 * pad, this.scale, this.quick); }
}
const copy = (piece, c, read) => { const out = piece.sheet(read); out.drawImage(c.canvas, 0, 0); return out; };
const cover = (c, how, canvas) => { c.save(); c.globalCompositeOperation = how; c.globalAlpha = 1; c.drawImage(canvas, 0, 0); c.restore(); };

/** Put a sheet on another one with one of Photoshop's blend modes. */
export function blend(c, sheet, mode, alpha = 1) {
  if (alpha <= 0) return;
  const native = NATIVE[mode];
  if (native || !(MORE[mode] || mode === "darker color" || mode === "lighter color")) { c.save(); c.globalAlpha = alpha; c.globalCompositeOperation = native || "source-over"; c.drawImage(sheet, 0, 0); c.restore(); return; }
  const done = quickly && shadeBlend(c.canvas, sheet, mode, alpha); if (done) { c.save(); c.globalAlpha = 1; c.globalCompositeOperation = "copy"; done(c); c.restore(); return; }
  const { width, height } = sheet, below = c.getImageData(0, 0, width, height), b = below.data, s = sheet.getContext("2d").getImageData(0, 0, width, height).data, f = MORE[mode], darker = mode === "darker color";
  for (let i = 0; i < b.length; i += 4) {
    const as = s[i + 3] / 255 * alpha; if (!as) continue;
    const ab = b[i + 3] / 255, a = as + ab - as * ab, B = [b[i] / 255, b[i + 1] / 255, b[i + 2] / 255], S = [s[i] / 255, s[i + 1] / 255, s[i + 2] / 255], pick = f ? null : sum(S) < sum(B) === darker ? S : B;
    for (let k = 0; k < 3; k++) { const mixed = f ? Math.max(0, Math.min(1, f(B[k], S[k]))) : pick[k]; b[i + k] = 255 * (as * (1 - ab) * S[k] + as * ab * mixed + (1 - as) * ab * B[k]) / a; }
    b[i + 3] = a * 255;
  }
  c.putImageData(below, 0, 0);
}

function maskSheet(piece, mask) {
  const m = piece.sheet();
  if (mask.outside) {
    m.fillRect(0, 0, piece.W, piece.H);
    if (mask.canvas) m.clearRect((mask.x - piece.x) * piece.scale, (mask.y - piece.y) * piece.scale, mask.canvas.width * piece.scale, mask.canvas.height * piece.scale);
  }
  if (mask.canvas) piece.put(m, mask.canvas, mask.x, mask.y);
  return m.canvas;
}
/** Every layer but a shape uses its paths as a mask. */
export const vectorMask = node => !!node.paths && node.kind !== "shape" && !node.keep?.vectorMask?.disable && !(node.mask && node.keep?.mask?.fromVectorData);
function vectorSheet(piece, node) {
  const c = piece.sheet(); area(c, node.paths, (x, y) => [(x - piece.x) * piece.scale, (y - piece.y) * piece.scale]);
  return node.keep?.vectorMask?.invert || !node.paths.length ? reverse(piece, c.canvas) : c.canvas;
}
const masks = node => [node.mask, node.mask2].filter(m => m?.on);

function gradient(piece, g, box, angle = g.angle ?? 90, scale = (g.scale ?? 100) / 100) {
  const c = piece.sheet(), S = piece.scale, cx = (box.x + box.w * (.5 + (g.offset?.x || 0) / 100) - piece.x) * S, cy = (box.y + box.h * (.5 + (g.offset?.y || 0) / 100) - piece.y) * S, a = -angle * Math.PI / 180, dx = Math.cos(a), dy = Math.sin(a);
  const kind = g.type && g.type !== "solid" ? g.type : g.style || "linear", stopsOf = g.gradient || g;
  const reach = Math.min(Math.abs(box.w / (2 * dx || 1e-6)), Math.abs(box.h / (2 * dy || 1e-6))) * scale * S;
  const fill = kind === "radial" || kind === "diamond" ? c.createRadialGradient(cx, cy, 0, cx, cy, Math.max(.01, reach)) : kind === "angle" ? c.createConicGradient(a, cx, cy)
    : kind === "reflected" ? c.createLinearGradient(cx, cy, cx + dx * reach, cy + dy * reach) : c.createLinearGradient(cx - dx * reach, cy - dy * reach, cx + dx * reach, cy + dy * reach);
  const place = v => Math.max(0, Math.min(1, v > 1 ? v / 4096 : v)), colors = (stopsOf.colorStops || []).map(s => [place(s.location), rgb(s.color)]).sort((p, q) => p[0] - q[0]), veils = (stopsOf.opacityStops || []).map(s => [place(s.location), s.opacity > 1 ? s.opacity / 100 : s.opacity]).sort((p, q) => p[0] - q[0]);
  if (!colors.length) return null;
  const between = (list, at) => { let k = list.findIndex(s => s[0] >= at); if (k < 0) return list.at(-1)[1]; if (!k) return list[0][1]; const [p, q] = [list[k - 1], list[k]], f = (at - p[0]) / (q[0] - p[0] || 1); return Array.isArray(p[1]) ? p[1].map((v, i) => v + (q[1][i] - v) * f) : p[1] + (q[1] - p[1]) * f; };
  for (const at of new Set([...colors, ...veils].map(s => s[0]))) { const [r, gr, b] = between(colors, at), o = veils.length ? between(veils, at) : 1; fill.addColorStop(g.reverse ? 1 - at : at, `rgba(${r},${gr},${b},${o})`); }
  c.fillStyle = fill; c.fillRect(0, 0, piece.W, piece.H);
  return c.canvas;
}

/** Draws one path into a Path2D or a context. `to` turns places in the picture into places there. */
export function trail(line, path, to) {
  const k = path.knots; if (!k.length) return;
  line.moveTo(...to(k[0].points[2], k[0].points[3]));
  for (let i = 1; i <= k.length - (path.open ? 1 : 0); i++) { const p = k[i - 1].points, q = k[i % k.length].points; line.bezierCurveTo(...to(p[4], p[5]), ...to(q[0], q[1]), ...to(q[2], q[3])); }
  if (!path.open) line.closePath();
}
/** Paths that belong together, like a letter and its hole, are filled in one go. */
export function together(paths) { const out = []; for (const p of paths) if (p.operation || !out.length) out.push([p]); else out.at(-1).push(p); return out; }
/** Shape paths, in the picture's pixels, as one filled area. */
export function area(c, paths, to) {
  for (const [path, ...more] of together(paths)) {
    const line = new Path2D(); for (const p of [path, ...more]) trail(line, p, to);
    c.globalCompositeOperation = { subtract: "destination-out", intersect: "destination-in", exclude: "xor" }[path.operation] || "source-over";
    c.fill(line, path.fillRule === "non-zero" ? "nonzero" : "evenodd");
  }
  c.globalCompositeOperation = "source-over";
}

function extent(effects) {
  if (!effects || effects.disabled) return 0;
  const scale = effects.scale > 0 ? effects.scale : 1, on = list => (Array.isArray(list) ? list : list ? [list] : []).filter(e => e.enabled);
  return Math.max(0, ...on(effects.dropShadow).map(e => px(e.distance) + px(e.size) * 1.6), ...on(effects.outerGlow).map(e => px(e.size) * 1.6), ...on(effects.stroke).map(e => px(e.size)), ...on(effects.innerShadow).map(e => px(e.distance) + px(e.size)), ...on(effects.innerGlow).map(e => px(e.size))) * scale + 2;
}

/** A layer's own pixels with its masks, without opacity. */
function pixels(node, piece, doc) {
  const c = piece.sheet();
  if (node.children) compose(node.children, c, piece, doc);
  else if (node.canvas) { piece.put(c, node.canvas, node.x, node.y); if (node.loose) piece.put(c, node.loose.canvas, node.loose.x, node.loose.y); }
  else if (node.paint && node.kind === "fill") fillWith(c, piece, node.paint, { x: 0, y: 0, w: doc.width, h: doc.height });
  for (const mask of masks(node)) cover(c, "destination-in", maskSheet(piece, mask));
  if (vectorMask(node)) cover(c, "destination-in", vectorSheet(piece, node));
  return c;
}
function fillWith(c, piece, paint, box) {
  if (paint.type === "color") { c.fillStyle = css(paint.color); c.fillRect(0, 0, piece.W, piece.H); }
  else if (paint.type !== "pattern") { const g = gradient(piece, paint, box); if (g) c.drawImage(g, 0, 0); }
}

const inside = (c, sheet, mode, alpha) => { const before = copy({ sheet: () => { const o = document.createElement("canvas"); o.width = c.canvas.width; o.height = c.canvas.height; return o.getContext("2d"); } }, c); blend(c, sheet, mode, alpha); cover(c, "destination-in", before.canvas); };
const silhouette = (piece, sheet, color) => { const c = piece.sheet(); c.drawImage(sheet, 0, 0); c.globalCompositeOperation = "source-in"; c.fillStyle = color; c.fillRect(0, 0, piece.W, piece.H); return c.canvas; };
/** A shape made larger (or, with `less`, smaller) by a radius. */
function thicker(piece, sheet, radius) {
  const c = piece.sheet(), steps = Math.max(12, Math.min(72, Math.ceil(radius * 4)));
  c.drawImage(sheet, 0, 0);
  for (let i = 0; i < steps; i++) { const a = i / steps * 2 * Math.PI; c.drawImage(sheet, Math.cos(a) * radius, Math.sin(a) * radius); }
  if (radius > 6) for (let i = 0; i < steps; i += 2) { const a = i / steps * 2 * Math.PI; c.drawImage(sheet, Math.cos(a) * radius / 2, Math.sin(a) * radius / 2); }
  return c.canvas;
}
const reverse = (piece, sheet) => { const c = piece.sheet(); c.fillRect(0, 0, piece.W, piece.H); c.globalCompositeOperation = "destination-out"; c.drawImage(sheet, 0, 0); return c.canvas; };
function shifted(piece, sheet, dx, dy, blur) { const c = piece.sheet(); if (blur > .1) c.filter = `blur(${blur}px)`; c.drawImage(sheet, dx, dy); return c.canvas; }

/** Returns the layer with everything that belongs inside it. Shadows and glows behind it go straight to `c`. */
function withEffects(node, own, c, piece, doc, alpha, ground) {
  const fx = node.effects, k = (fx.scale > 0 ? fx.scale : 1) * piece.scale, shape = own.canvas, each = (list, work) => { for (const e of [].concat(list || []).reverse()) if (e.enabled) work(e); };
  const turn = e => { const a = (e.useGlobalLight ? doc.angle ?? 120 : e.angle ?? 120) * Math.PI / 180, d = px(e.distance, k); return [-Math.cos(a) * d, Math.sin(a) * d]; };
  const solid = silhouette(piece, shape, "#000");
  const behind = (sheet, e, mode) => { const s = piece.sheet(); s.drawImage(sheet, 0, 0); if (e.layerConceals !== false) cover(s, "destination-out", solid); ground(s.canvas, e.blendMode || mode, (e.opacity ?? 1) * alpha); };
  each(fx.dropShadow, e => { const size = px(e.size, k), spread = size * px(e.choke) / 100, base = spread > .5 ? thicker(piece, solid, spread) : solid; behind(silhouette(piece, shifted(piece, base, ...turn(e), (size - spread) / 2), css(e.color)), e, "multiply"); });
  each(fx.outerGlow, e => { const size = px(e.size, k), spread = size * px(e.choke) / 100, base = spread > .5 ? thicker(piece, solid, spread) : solid; behind(silhouette(piece, shifted(piece, base, 0, 0, (size - spread) / 2), css(e.color || { r: 255, g: 255, b: 190 })), e, "screen"); });
  const body = piece.sheet();
  body.globalAlpha = node.fill ?? 1; body.drawImage(shape, 0, 0); body.globalAlpha = 1;
  const inner = (sheet, e, mode) => { const s = piece.sheet(); s.drawImage(sheet, 0, 0); cover(s, "destination-in", solid); if ((node.fill ?? 1) >= 1) inside(body, s.canvas, e.blendMode || mode, e.opacity ?? 1); else blend(body, s.canvas, e.blendMode || mode, e.opacity ?? 1); };
  const box = bounds(node) || { x: 0, y: 0, w: doc.width, h: doc.height };
  each(fx.gradientOverlay, e => { const g = gradient(piece, e, e.align === false ? { x: 0, y: 0, w: doc.width, h: doc.height } : box); if (g) inner(g, e, "normal"); });
  each(fx.solidFill, e => inner(silhouette(piece, solid, css(e.color)), e, "normal"));
  each(fx.innerGlow, e => { const size = px(e.size, k), soft = shifted(piece, e.source === "center" ? solid : reverse(piece, solid), 0, 0, size / 2); inner(silhouette(piece, soft, css(e.color || { r: 255, g: 255, b: 190 })), e, "screen"); });
  each(fx.innerShadow, e => inner(silhouette(piece, shifted(piece, reverse(piece, solid), ...turn(e), px(e.size, k) / 2), css(e.color)), e, "multiply"));
  each(fx.stroke, e => {
    const size = px(e.size, k), s = piece.sheet(), out = e.position === "outside" ? size : e.position === "center" ? size / 2 : 0, into = size - out;
    s.drawImage(out ? thicker(piece, solid, out) : solid, 0, 0);
    cover(s, "destination-out", into ? reverse(piece, thicker(piece, reverse(piece, solid), into)) : solid);
    const color = e.fillType === "gradient" && e.gradient ? gradient(piece, e.gradient, { x: box.x - px(e.size), y: box.y - px(e.size), w: box.w + 2 * px(e.size), h: box.h + 2 * px(e.size) }) : null;
    if (color) cover(s, "source-in", color);
    blend(body, color ? s.canvas : silhouette(piece, s.canvas, css(e.color)), e.blendMode || "normal", e.opacity ?? 1);
  });
  return body;
}

function adjusted(node, c, piece, alpha) {
  const done = quickly && shade(c.canvas, node.adjustment), s = piece.sheet(!done); if (done) done(s);
  else {
    const whole = c.getImageData(0, 0, piece.W, piece.H), d = whole.data; adjust(d, node.adjustment);
    for (let i = 3; i < d.length; i += 4) d[i] = d[i] ? 255 : 0;
    s.putImageData(whole, 0, 0);
  }
  const before = blendable(node.blend) ? null : copy(piece, c);
  for (const mask of masks(node)) cover(s, "destination-in", maskSheet(piece, mask));
  if (vectorMask(node)) cover(s, "destination-in", vectorSheet(piece, node));
  if (before) { blend(c, s.canvas, node.blend, alpha); cover(c, "destination-in", before.canvas); }
  else { c.save(); c.globalAlpha = alpha; c.globalCompositeOperation = "source-atop"; c.drawImage(s.canvas, 0, 0); c.restore(); }
}
const blendable = mode => mode === "normal" || mode === "pass through";

/** Draw a list of layers, from the bottom to the top, on what is already there. */
export function compose(nodes, c, piece, doc) {
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i], clipped = [];
    while (nodes[i + 1]?.clip) clipped.push(nodes[++i]);
    if (node.visible && node !== doc.hide) one(node, clipped.filter(n => n.visible && n !== doc.hide), c, piece, doc);
  }
}

function one(node, clipped, c, piece, doc) {
  const alpha = node.opacity;
  if (node.kind === "adjustment") return adjusted(node, c, piece, alpha * (node.fill ?? 1));
  const pad = extent(node.effects);
  if (node.children && blendable(node.blend) && node.blend !== "normal" && !clipped.length && !pad) {
    if (alpha >= 1 && !masks(node).length && !vectorMask(node)) return compose(node.children, c, piece, doc);
    const s = copy(piece, c);
    compose(node.children, s, piece, doc);
    for (const mask of masks(node)) cover(s, "destination-in", maskSheet(piece, mask));
    if (vectorMask(node)) cover(s, "destination-in", vectorSheet(piece, node));
    return blend(c, s.canvas, "normal", alpha);
  }
  if (!pad && !node.children && node.canvas && (node.x >= piece.x + piece.w || node.y >= piece.y + piece.h || node.x + node.canvas.width <= piece.x || node.y + node.canvas.height <= piece.y)) return;
  const wide = pad ? piece.grow(pad) : piece, off = [(piece.x - wide.x) * piece.scale, (piece.y - wide.y) * piece.scale].map(Math.round);
  const narrow = sheet => { if (wide === piece) return sheet; const s = piece.sheet(); s.drawImage(sheet, -off[0], -off[1]); return s.canvas; };
  let own = pixels(node, wide, doc), alone = true;
  if (pad) { own = withEffects(node, own, c, wide, doc, alpha, (sheet, mode, a) => blend(c, narrow(sheet), mode, a)); alone = false; }
  if (clipped.length) {
    const shape = copy(wide, own);
    for (const top of clipped) {
      if (top.kind === "adjustment") adjusted(top, own, wide, top.opacity * (top.fill ?? 1));
      else blend(own, (extent(top.effects) ? withEffects(top, pixels(top, wide, doc), own, wide, doc, top.opacity, (sheet, mode, a) => blend(own, sheet, mode, a)) : pixels(top, wide, doc)).canvas, top.blend === "pass through" ? "normal" : top.blend, top.opacity * (extent(top.effects) ? 1 : top.fill ?? 1));
    }
    cover(own, "destination-in", shape.canvas);
  }
  blend(c, narrow(own.canvas), blendable(node.blend) ? "normal" : node.blend, alpha * (alone ? node.fill ?? 1 : 1));
}

/** The box around a layer, or around everything in a group. */
export function bounds(node) {
  if (node.children) {
    const all = node.children.map(bounds).filter(Boolean); if (!all.length) return null;
    const x = Math.min(...all.map(b => b.x)), y = Math.min(...all.map(b => b.y));
    return { x, y, w: Math.max(...all.map(b => b.x + b.w)) - x, h: Math.max(...all.map(b => b.y + b.h)) - y };
  }
  return node.canvas ? { x: node.x, y: node.y, w: node.canvas.width, h: node.canvas.height } : null;
}

/** The finished picture, or a part of it. `ink`: show print colors, from shared/files/color.js. `quick`: only for the screen. */
export function picture(doc, { x = 0, y = 0, w = doc.width, h = doc.height, scale = 1, nodes = doc.layers, ink = null, paper = false, quick = false } = {}) {
  const piece = new Piece(x, y, w, h, scale, quick), special = doc.mode === "grey" || ink, c = piece.sheet(special || nodes.some(function deep(n) { return n.adjustment || n.children?.some(deep); }));
  if (paper) { c.fillStyle = "#fff"; c.fillRect(0, 0, piece.W, piece.H); }
  quickly = quick; try { compose(nodes, c, piece, doc); } finally { quickly = false; }
  const done = quick && special && (doc.mode === "grey" ? shadeGrey(c.canvas) : shadeInk(c.canvas, ink)); if (done) { c.globalCompositeOperation = "copy"; done(c); return c.canvas; }
  if (special) { const all = c.getImageData(0, 0, piece.W, piece.H); if (doc.mode === "grey") grey(all.data); else ink.preview(all.data); c.putImageData(all, 0, 0); }
  return c.canvas;
}
