/* Text and shapes, drawn from their description. */
import { newCanvas, rgb } from "/shared/files/psd.js";
import { area, trail } from "./render.js";
import { tight } from "./model.js";
import { runs, paragraphs, leadingOf } from "./type.js";
import { warping, onLine, bent } from "./bend.js";

const WEIGHTS = { Thin: 100, ExtraLight: 200, Light: 300, Regular: 400, Medium: 500, SemiBold: 600, Bold: 700, ExtraBold: 800, Black: 900 }, four = (family, a, b, c, d) => [[family, a, "Regular"], [family, c, "Italic"], [family, b, "Bold"], [family, d, "Bold Italic"]].filter(f => f[1]);
/** Family, what Photoshop calls the font, its style, and whether it comes with the app. */
export const FONTS = [...["Light", "Regular", "Medium", "SemiBold", "Bold"].map(w => ["Comfortaa", `Comfortaa-${w}`, w, true]), ...Object.keys(WEIGHTS).slice(1).map(w => ["Nunito", `Nunito-${w}`, w, true]), ...four("Arial", "ArialMT", "Arial-BoldMT", "Arial-ItalicMT", "Arial-BoldItalicMT"), ["Segoe UI", "SegoeUI-Light", "Light"], ...four("Segoe UI", "SegoeUI", "SegoeUI-Bold", "SegoeUI-Italic", "SegoeUI-BoldItalic"), ...four("Calibri", "Calibri", "Calibri-Bold", "Calibri-Italic", "Calibri-BoldItalic"), ...four("Verdana", "Verdana", "Verdana-Bold", "Verdana-Italic", "Verdana-BoldItalic"), ...four("Trebuchet MS", "TrebuchetMS", "TrebuchetMS-Bold", "TrebuchetMS-Italic", "Trebuchet-BoldItalic"),
  ...four("Georgia", "Georgia", "Georgia-Bold", "Georgia-Italic", "Georgia-BoldItalic"), ...four("Times New Roman", "TimesNewRomanPSMT", "TimesNewRomanPS-BoldMT", "TimesNewRomanPS-ItalicMT", "TimesNewRomanPS-BoldItalicMT"), ...four("Garamond", "Garamond", "Garamond-Bold", "Garamond-Italic"), ["Impact", "Impact", "Regular"], ...four("Courier New", "CourierNewPSMT", "CourierNewPS-BoldMT", "CourierNewPS-ItalicMT", "CourierNewPS-BoldItalicMT"), ...four("Comic Sans MS", "ComicSansMS", "ComicSansMS-Bold")].map(([family, name, style, ours]) => ({ family, name, style, ours: !!ours }));
const known = new Map(FONTS.filter(f => f.ours).map(f => [f.name, { family: f.family, weight: WEIGHTS[f.style] }]));

/** Makes a font ready under the name a Photoshop file uses. False when this computer does not have it. */
export async function ready(name) {
  const have = known.get(name); if (have) { if (have.weight) await document.fonts.load(`${have.weight} 20px "${have.family}"`, "aЯ"); return true; }
  const alias = "font " + name.replace(/["\\]/g, ""), listed = FONTS.find(f => f.name === name);
  for (const source of new Set([name, listed && `${listed.family}${listed.style === "Regular" ? "" : " " + listed.style}`, name.replace(/-(Regular|Roman)$/, "")].filter(Boolean))) {
    try { document.fonts.add(await new FontFace(alias, `local("${source.replace(/["\\]/g, "")}")`).load()); known.set(name, { family: alias }); measured.clear(); return true; } catch { /* the next name */ }
  }
  return false;
}
/** All fonts of a text. The names of those that are missing. */
export async function readyFor(text) { const names = [...new Set(runs(text).map(r => r.style.font?.name).filter(Boolean))], good = await Promise.all(names.map(ready)); return names.filter((_, i) => !good[i]); }
/** Every font on this computer, after the person allowed it. */
export async function allFonts() {
  if (!window.queryLocalFonts) return [];
  return (await queryLocalFonts()).map(f => ({ family: f.family, name: f.postscriptName, style: f.style }));
}

/* ---------- text: where every letter stands ---------- */
const SMALL = .583, UP = .333, pen = newCanvas(1, 1).getContext("2d"), measured = new Map();
const css = (s, size) => { const f = known.get(s.font?.name), w = f?.weight || 400; return `${s.fauxItalic ? "italic " : ""}${s.fauxBold ? Math.min(900, w + 300) : w} ${size}px "${f?.family || s.font?.name || "Nunito"}", Nunito, sans-serif`; };
const sizeOf = s => s.fontSize * (s.fontBaseline ? SMALL : 1), riseOf = s => s.baselineShift + (s.fontBaseline === 1 ? UP * s.fontSize : s.fontBaseline === 2 ? -UP * s.fontSize : 0);
function wear(c, s) { const size = sizeOf(s); c.font = css(s, size); c.fontKerning = s.autoKerning ? "normal" : "none"; c.fontVariantCaps = s.fontCaps === 1 ? "small-caps" : "normal"; c.letterSpacing = (s.tracking / 1000 * size || (s.ligatures ? 0 : .001)) + "px"; c.textAlign = "left"; } // any spacing keeps letters from melting together
const seen = (words, s) => s.fontCaps === 2 ? [...words].map(c => { const u = c.toUpperCase(); return u.length === c.length ? u : c; }).join("") : words;
function measure(words, s) { const key = JSON.stringify([words, s.font?.name, s.fontSize, s.autoKerning, s.fontCaps, s.fontBaseline, s.tracking, s.ligatures, s.fauxBold, s.fauxItalic]); let m = measured.get(key); if (!m) { if (measured.size > 8000) measured.clear(); wear(pen, s); m = pen.measureText(seen(words, s)); measured.set(key, m); } return m; }

/** Lines with their pieces and with the place of the cursor before every letter: { lines: [{ from, to, y, up, down, xs, pieces }], style }. */
export function layout(t) {
  const list = runs(t), paras = paragraphs(t), { text, box } = t, styles = [], lines = []; for (const r of list) for (let i = 0; i < r.length; i++) styles.push(r.style); const last = list.at(-1).style; let y = null;
  for (let start = 0, k = 0, q = 0; start <= text.length;) {
    let end = text.indexOf("\n", start); if (end < 0) end = text.length; while (start >= q + paras[k].length && k < paras.length - 1) q += paras[k++].length; const p = paras[k].style;
    const L = (box ? box[0] : 0) + p.startIndent, R = (box ? box[2] : 0) - p.endIndent, parts = []; // pieces of one style, cut at every kerned letter and after every space
    for (let i = start; i < end;) { const s = styles[i]; let j = i; do j++; while (j < end && styles[j] === s && !(!s.autoKerning && s.kerning) && !(box && text[j - 1] === " " && text[j] !== " ")); parts.push({ from: i, to: j, style: s, text: text.slice(i, j), width: (measure(text.slice(i, j), s).width + (s.autoKerning ? 0 : s.kerning / 1000 * sizeOf(s))) * s.horizontalScale }); i = j; }
    const rows = [[]]; let wide = 0, first = true;
    if (box) { // break between words, and inside a word only when it is longer than the line
      const words = []; for (const a of parts) { const prev = words.at(-1); if (prev && !prev.at(-1).text.endsWith(" ")) prev.push(a); else words.push([a]); }
      for (const word of words) { const room = () => R - L - (first ? p.firstLineIndent : 0), bare = word.reduce((w, a) => w + a.width, 0) - spaces(word); if (rows.at(-1).length && wide + bare > room() + .01) { rows.push([]); wide = 0; first = false; }
        for (const a of word) { if (a.width > room() && bare > room()) for (let i = a.from; i < a.to; i++) { const w = widthOf(a, a.from, i + 1) - widthOf(a, a.from, i); if (wide + w > room() && rows.at(-1).length) { rows.push([]); wide = 0; first = false; } const row = rows.at(-1), b = row.at(-1); if (b && b.word === a) { b.to = i + 1; b.text = text.slice(b.from, b.to); b.width += w; } else row.push({ ...a, from: i, to: i + 1, text: text.slice(i, i + 1), width: w, word: a }); wide += w; } else { rows.at(-1).push(a); wide += a.width; } } }
    } else rows[0] = parts;
    rows.forEach((row, n) => {
      const from = row[0]?.from ?? start, to = row.at(-1)?.to ?? start, used = row.length ? row.map(a => a.style) : [styles[start] || styles[start - 1] || last], lead = Math.max(...used.map(s => leadingOf(s, p))), rise = Math.max(...used.map(s => { const m = measure("Hg", s); return m.fontBoundingBoxAscent * s.verticalScale; })), fall = Math.max(...used.map(s => measure("Hg", s).fontBoundingBoxDescent * s.verticalScale));
      y = y === null ? box ? box[1] + rise * .92 + p.spaceBefore : 0 : y + lead + (n ? 0 : p.spaceBefore + (lines.after || 0)); lines.after = 0;
      const inset = n ? 0 : p.firstLineIndent, total = row.reduce((w, a) => w + a.width, 0) - spaces(row), kind = p.justification, end = n === rows.length - 1, full = box && /^justify/.test(kind) && (!end || kind === "justify-all"), align = /^justify/.test(kind) ? kind === "justify-center" ? "center" : kind === "justify-right" ? "right" : "left" : kind, gaps = full ? row.reduce((g, a, i) => g + (i < row.length - 1 || !a.text.endsWith(" ") ? count(a.text) : 0), 0) : 0, room = R - L - inset, extra = gaps && total < room ? (room - total) / gaps : 0;
      let x = full ? L + inset : align === "center" ? (L + inset + R) / 2 - total / 2 : align === "right" ? R - total : L + inset; const xs = [], pieces = [];
      for (const a of row) { const wideSpace = extra && !(a === row.at(-1) && a.text.endsWith(" ")) ? count(a.text) * extra : 0; let sofar = 0; for (let i = a.from; i < a.to; i++) { xs.push(x + widthOf(a, a.from, i) + sofar); if (wideSpace && text[i] === " ") sofar += extra; } pieces.push({ ...a, x, y: y - riseOf(a.style), spread: wideSpace ? extra : 0, width: a.width + wideSpace }); x += a.width + wideSpace; } xs.push(x);
      lines.push({ from, to, y, up: rise, down: fall, xs, pieces, soft: !end });
    });
    lines.after = p.spaceAfter; start = end + 1;
  }
  return { lines, style: last };
}
const count = words => words.split(" ").length - 1, widthOf = (a, from, to) => to <= from ? 0 : to >= a.to && !a.word ? a.width : measure(a.text.slice(from - a.from, to - a.from), a.style).width * a.style.horizontalScale;
/** Spaces at the end of a line need no room. */
const spaces = row => { let w = 0; for (const a of [...row].reverse()) { const bare = a.text.trimEnd(); if (bare.length === a.text.length) break; w += a.width - (bare ? measure(bare, a.style).width * a.style.horizontalScale : 0); if (bare) break; } return w; };

/** The size of a text: its box, or as far as its letters go. */
export const extentOf = (t, lines = layout(t).lines) => t.box || [Math.min(...lines.map(l => l.xs[0])), Math.min(...lines.map(l => l.y - l.up)), Math.max(...lines.map(l => l.xs.at(-1))), Math.max(...lines.map(l => l.y + l.down))];
/** Where a point of the straight text comes to lie, or null when the text is straight. */
export const bendOf = (t, lines) => t.path ? onLine(t.path) : t.warp ? warping(t.warp, extentOf(t, lines)) : null;
const letters = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** The picture of a text. Lines below its box are not seen, as in Photoshop. */
export function drawText(text) {
  if (!text.text.trim()) return null;
  const { lines } = layout(text), bend = bendOf(text, lines); let pieces = lines.filter(l => !text.box || l.y <= text.box[3] + .5).flatMap(l => l.pieces.map(p => ({ ...p, line: l }))).filter(p => p.text.trim() || p.style.underline || p.style.strikethrough);
  if (bend?.frame) pieces = pieces.flatMap(p => [...letters.segment(p.text)].map(({ segment, index }) => { const at = p.from - p.line.from + index, x = p.line.xs[at], width = p.line.xs[at + segment.length] - x; return { ...p, text: segment, x, width, spread: 0, frame: bend.frame(x + width / 2) }; })).filter(p => p.frame.on); // letter by letter, each one straight
  const [A, B, C, D, E, F] = text.matrix, corners = []; let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
  for (const p of pieces) {
    const m = measure(p.text, p.style), X = p.style.horizontalScale, Y = p.style.verticalScale, line = p.style.underline ? sizeOf(p.style) * .2 : 0, box = [p.x - m.actualBoundingBoxLeft * X, p.y - m.actualBoundingBoxAscent * Y, p.x + Math.max(p.width, m.actualBoundingBoxRight * X), p.y + Math.max(line, m.actualBoundingBoxDescent) * Y];
    if (p.frame) { const { x, y, angle } = p.frame, c = Math.cos(angle), s = Math.sin(angle), half = p.x + p.width / 2; for (const u of [box[0], box[2]]) for (const v of [box[1], box[3]]) corners.push([x + (u - half) * c - v * s, y + (u - half) * s + v * c]); }
    l = Math.min(l, box[0]); t = Math.min(t, box[1]); r = Math.max(r, box[2]); b = Math.max(b, box[3]);
  }
  if (!(r > l)) return null;
  const paint = (canvas, base) => {
    const d = canvas.getContext("2d");
    for (const p of pieces) {
      const s = p.style, size = sizeOf(s); d.setTransform(...base); if (p.frame) { d.translate(p.frame.x, p.frame.y); d.rotate(p.frame.angle); d.translate(-p.width / 2, p.y); } else d.translate(p.x, p.y);
      d.scale(s.horizontalScale, s.verticalScale); wear(d, s); d.wordSpacing = p.spread / s.horizontalScale + "px"; d.fillStyle = `rgb(${rgb(s.fillColor)})`; d.fillText(seen(p.text, s), 0, 0);
      const width = p.width / s.horizontalScale; if (s.underline) d.fillRect(0, size * .1, width, size * .055); if (s.strikethrough) d.fillRect(0, -size * .28, width, size * .055);
    }
    return canvas;
  };
  if (bend && !bend.frame) { // drawn straight in twice the size, then bent
    const k = Math.min(2 * Math.max(Math.hypot(A, B), Math.hypot(C, D)), 8000 / (r - l + 4), 8000 / (b - t + 4)), sheet = paint(newCanvas((r - l + 4) * k, (b - t + 4) * k), [k, 0, 0, k, (2 - l) * k, (2 - t) * k]);
    return tight(bent(sheet, (u, v) => { const [p, q] = bend(u / k + l - 2, v / k + t - 2); return [A * p + C * q + E, B * p + D * q + F]; }));
  }
  const seenAt = (corners.length ? corners : [[l, t], [r, t], [l, b], [r, b]]).map(([p, q]) => [A * p + C * q + E, B * p + D * q + F]), ox = Math.floor(Math.min(...seenAt.map(p => p[0]))) - 2, oy = Math.floor(Math.min(...seenAt.map(p => p[1]))) - 2;
  const made = { canvas: paint(newCanvas(Math.max(...seenAt.map(p => p[0])) - ox + 3, Math.max(...seenAt.map(p => p[1])) - oy + 3), [A, B, C, D, E - ox, F - oy]), x: ox, y: oy };
  return bend ? tight(made) : made;
}

/** The picture of a shape: its fill, and its stroke inside, on, or outside of the line. */
export function drawShape(node) {
  const all = node.paths.flatMap(p => p.knots.flatMap(k => [[k.points[0], k.points[1]], [k.points[2], k.points[3]], [k.points[4], k.points[5]]])), { line } = node, wide = line?.strokeEnabled ? line.lineWidth?.value * (UNIT[line.lineWidth?.units] || 1) : 0;
  if (!all.length) return null;
  const xs = all.map(p => p[0]), ys = all.map(p => p[1]), pad = Math.ceil(wide * 1.5) + 1, x = Math.floor(Math.min(...xs)) - pad, y = Math.floor(Math.min(...ys)) - pad, canvas = newCanvas(Math.max(...xs) - x + pad + 1, Math.max(...ys) - y + pad + 1), c = canvas.getContext("2d"), to = (px, py) => [px - x, py - y];
  c.fillStyle = `rgb(${rgb(node.paint?.color)})`; const filled = line?.fillEnabled !== false; if (filled) area(c, node.paths, to);
  if (wide > 0) {
    const place = line.lineAlignment || "center", s = newCanvas(canvas.width, canvas.height), d = s.getContext("2d"), out = new Path2D(); for (const p of node.paths) trail(out, p, to);
    Object.assign(d, { strokeStyle: `rgb(${rgb(line.content?.color)})`, lineWidth: place === "center" ? wide : wide * 2, lineCap: line.lineCapType || "butt", lineJoin: line.lineJoinType || "miter", miterLimit: line.miterLimit || 100 }); if (line.lineDashSet?.length) { d.setLineDash(line.lineDashSet.map(v => Math.max(.01, (v.value ?? v) * wide))); d.lineDashOffset = (line.lineDashOffset?.value || 0) * wide; } d.stroke(out);
    if (place !== "center") { const inner = newCanvas(canvas.width, canvas.height); area(inner.getContext("2d"), node.paths, to); d.globalCompositeOperation = place === "inside" ? "destination-in" : "destination-out"; d.drawImage(inner, 0, 0); }
    c.globalAlpha = line.opacity ?? 1; c.drawImage(s, 0, 0); c.globalAlpha = 1;
  }
  return tight({ canvas, x, y });
}
const UNIT = { Pixels: 1, Points: 1, None: 1 };
const corner = (x, y) => ({ linked: false, points: [x, y, x, y, x, y] });
export function shapePaths(kind, x, y, w, h) {
  const path = knots => [{ open: false, operation: "combine", fillRule: "non-zero", knots }];
  if (kind === "ellipse") {
    const k = .5522847, rx = w / 2, ry = h / 2, cx = x + rx, cy = y + ry, knot = (px, py, dx, dy) => ({ linked: true, points: [px - dx, py - dy, px, py, px + dx, py + dy] });
    return path([knot(cx, y, rx * k, 0), knot(x + w, cy, 0, ry * k), knot(cx, y + h, -rx * k, 0), knot(x, cy, 0, -ry * k)]);
  }
  if (kind === "round") {
    const r = Math.min(w, h) * .18, k = r * .5522847, one = (px, py, ix, iy, ox, oy) => ({ linked: false, points: [px + ix, py + iy, px, py, px + ox, py + oy] });
    return path([one(x + r, y, -k, 0, 0, 0), one(x + w - r, y, 0, 0, k, 0), one(x + w, y + r, 0, -k, 0, 0), one(x + w, y + h - r, 0, 0, 0, k), one(x + w - r, y + h, k, 0, 0, 0), one(x + r, y + h, 0, 0, -k, 0), one(x, y + h - r, 0, k, 0, 0), one(x, y + r, 0, 0, 0, -k)]);
  }
  return path([corner(x, y), corner(x + w, y), corner(x + w, y + h), corner(x, y + h)]);
}
export function linePaths(x1, y1, x2, y2, thick) {
  const l = Math.hypot(x2 - x1, y2 - y1) || 1, dx = -(y2 - y1) / l * thick / 2, dy = (x2 - x1) / l * thick / 2;
  return [{ open: false, operation: "combine", fillRule: "non-zero", knots: [corner(x1 + dx, y1 + dy), corner(x2 + dx, y2 + dy), corner(x2 - dx, y2 - dy), corner(x1 - dx, y1 - dy)] }];
}
