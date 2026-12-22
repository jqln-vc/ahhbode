"use strict";
/* Colors: { rgb: "#rrggbb" }, with cmyk: [c, m, y, k] from 0 to 1 when the inks were chosen exactly, spot for special inks,
   or a gradient { kind: "linear" | "radial", p, m, stops: [{ at, rgb, cmyk? }], rgb }. */

let GRID = null;
fetch("cmyk.json").then(r => r.json()).then(g => { GRID = g; });
/** Screen color of four inks. colors.py does the same with the same table. */
function inkToScreen(ink) {
  const out = [0, 0, 0], place = ink.map(v => clamp(v, 0, 1) * 4), low = place.map(v => Math.min(Math.floor(v), 3));
  for (let c = 0; c < 16; c++) {
    let share = 1, index = 0;
    for (let i = 0; i < 4; i++) { const up = c >> i & 1, part = place[i] - low[i]; share *= up ? part : 1 - part; index = index * 5 + low[i] + up; }
    if (share) for (let i = 0; i < 3; i++) out[i] += (GRID ? GRID[index * 3 + i] : 0) * share;
  }
  return "#" + out.map(v => Math.round(v).toString(16).padStart(2, "0")).join("");
}
const parts = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const toHex = v => "#" + v.map(x => clamp(Math.round(x), 0, 255).toString(16).padStart(2, "0")).join("");
/** A first guess for the ink sliders. Saving uses the real print profile instead, as long as the sliders are not touched. */
function screenToInk(hex) { const [r, g, b] = parts(hex).map(v => v / 255), k = 1 - Math.max(r, g, b); return k >= 1 ? [0, 0, 0, 1] : [r, g, b].map(v => r3((1 - v - k) / (1 - k))).concat(r3(k)); }
function toHsv(hex) { const [r, g, b] = parts(hex).map(v => v / 255), hi = Math.max(r, g, b), d = hi - Math.min(r, g, b); return [d ? 60 * (hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4) : 0, hi ? d / hi : 0, hi]; }
function fromHsv(h, s, v) { const f = n => { const k = (n + h / 60) % 6; return 255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))); }; return toHex([f(5), f(3), f(1)]); }
const PALETTE = ["#6e1a2d", "#66733f", "#b5573a", "#1d3557", "#c98a4b", "#4a2f23", "#2a2a2b", "#3f6b6a", "#fbf7f2", "#ffffff", "#8a8a8a", "#000000"];
const samePaint = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const showPaint = p => !p ? "" : p.kind ? `${p.kind}-gradient(${p.kind === "linear" ? "90deg," : ""}${p.stops.map(s => `${s.rgb} ${s.at * 100}%`).join(",")})` : p.rgb;
/** A gradient across the box of an object. */
function gradientOver(box, from, to, kind = "linear") {
  const [x0, y0, x1, y1] = box, cy = (y0 + y1) / 2, cx = (x0 + x1) / 2, stops = [{ at: 0, ...from }, { at: 1, ...to }];
  return { kind, p: kind === "linear" ? [x0, cy, x1 === x0 ? x0 + 1 : x1, cy] : [cx, cy, Math.max(x1 - x0, y1 - y0) / 2 || 1, cx, cy], m: ONE, stops, rgb: from.rgb };
}
/** Colors that are in the drawing already. */
function usedColors() { const out = new Map(); for (const n of walk(doc.layers)) for (const p of [n.fill, n.stroke]) if (p && !p.kind) { const k = JSON.stringify(p); out.set(k, (out.get(k) || 0) + 1); } return [...out].sort((a, b) => b[1] - a[1]).slice(0, 16).map(([k]) => JSON.parse(k)); }
