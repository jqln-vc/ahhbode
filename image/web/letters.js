/* Text and shapes, drawn from their description. */
import { newCanvas, rgb } from "/shared/files/psd.js";
import { area } from "./render.js";

/** Family name, what Photoshop calls it, and whether it comes with the app. */
export const FONTS = [["Comfortaa", "Comfortaa-Regular", true], ["Nunito", "Nunito-Regular", true], ["Arial", "ArialMT"], ["Segoe UI", "SegoeUI"], ["Calibri", "Calibri"], ["Verdana", "Verdana"], ["Trebuchet MS", "TrebuchetMS"],
  ["Georgia", "Georgia"], ["Times New Roman", "TimesNewRomanPSMT"], ["Garamond", "Garamond"], ["Impact", "Impact"], ["Courier New", "CourierNewPSMT"], ["Comic Sans MS", "ComicSansMS"]].map(([family, name, ours]) => ({ family, name, ours: !!ours }));
const known = new Map(FONTS.filter(f => f.ours).map(f => [f.name, f.family]));

/** Makes a font ready under the name a Photoshop file uses. False when this computer does not have it. */
export async function ready(name) {
  if (known.has(name)) { await document.fonts.load(`20px "${known.get(name)}"`, "aЯ"); return true; }
  const alias = "font " + name.replace(/["\\]/g, "");
  for (const source of new Set([name, FONTS.find(f => f.name === name)?.family, name.replace(/-(Regular|Roman)$/, "")].filter(Boolean))) {
    try { document.fonts.add(await new FontFace(alias, `local("${source.replace(/["\\]/g, "")}")`).load()); known.set(name, alias); return true; } catch { /* the next name */ }
  }
  return false;
}
/** The name the browser knows a font by. */
export const familyOf = name => `"${known.get(name) || name}", Nunito, sans-serif`;
/** Every font on this computer, after the person allowed it. */
export async function allFonts() {
  if (!window.queryLocalFonts) return [];
  return (await queryLocalFonts()).map(f => ({ family: f.fullName, name: f.postscriptName }));
}

function lines(c, text) {
  const rows = text.text.split("\n");
  if (!text.box) return rows;
  const width = text.box[2] - text.box[0], out = []; // [left, top, right, bottom]
  for (const row of rows) {
    let line = "";
    for (const word of row.split(/(?<= )/)) { if (line && c.measureText((line + word).trimEnd()).width > width) { out.push(line.trimEnd()); line = ""; } line += word; }
    out.push(line);
  }
  return out;
}
export function drawText(text) {
  if (!text.text.trim()) return null;
  const c = newCanvas(1, 1).getContext("2d"), family = known.get(text.font);
  const font = `${text.italic ? "italic " : ""}${text.bold ? "700 " : ""}${text.size}px "${family || text.font}", Nunito, sans-serif`, set = d => { d.font = font; d.letterSpacing = text.tracking / 1000 * text.size + "px"; d.textAlign = text.align === "center" || text.align === "right" ? text.align : "left"; d.fillStyle = `rgb(${text.color})`; };
  set(c);
  const rows = lines(c, text), left = text.box ? text.box[0] : 0, right = text.box ? text.box[2] : 0, x = text.align === "center" ? (left + right) / 2 : text.align === "right" ? right : left;
  const first = text.box ? text.box[1] + c.measureText("Hg").fontBoundingBoxAscent * .92 : 0;
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
  rows.forEach((row, i) => { const m = c.measureText(row), y = first + i * text.leading; l = Math.min(l, x - m.actualBoundingBoxLeft); r = Math.max(r, x + m.actualBoundingBoxRight); t = Math.min(t, y - m.actualBoundingBoxAscent); b = Math.max(b, y + m.actualBoundingBoxDescent); });
  const [A, B, C, D, E, F] = text.matrix, corners = [[l, t], [r, t], [l, b], [r, b]].map(([p, q]) => [A * p + C * q + E, B * p + D * q + F]), ox = Math.floor(Math.min(...corners.map(p => p[0]))) - 2, oy = Math.floor(Math.min(...corners.map(p => p[1]))) - 2;
  const canvas = newCanvas(Math.max(...corners.map(p => p[0])) - ox + 3, Math.max(...corners.map(p => p[1])) - oy + 3), d = canvas.getContext("2d");
  d.setTransform(A, B, C, D, E - ox, F - oy); set(d);
  rows.forEach((row, i) => d.fillText(row, x, first + i * text.leading));
  return { canvas, x: ox, y: oy };
}

export function drawShape(node) {
  const all = node.paths.flatMap(p => p.knots.flatMap(k => [[k.points[0], k.points[1]], [k.points[2], k.points[3]], [k.points[4], k.points[5]]]));
  if (!all.length) return null;
  const xs = all.map(p => p[0]), ys = all.map(p => p[1]), x = Math.floor(Math.min(...xs)) - 1, y = Math.floor(Math.min(...ys)) - 1, canvas = newCanvas(Math.max(...xs) - x + 2, Math.max(...ys) - y + 2), c = canvas.getContext("2d");
  c.fillStyle = `rgb(${rgb(node.paint?.color)})`;
  area(c, node.paths, (px, py) => [px - x, py - y]);
  return { canvas, x, y };
}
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
