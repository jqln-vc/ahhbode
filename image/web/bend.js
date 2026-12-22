/* Bent text: Photoshop's Warp Text, and text on a path. Both only say where a point of the straight text comes to lie, before `matrix`.
   text.warp  { style, value, perspective, perspectiveOther, rotate } as in a Photoshop file: bend, horizontal and vertical distortion in percent.
   text.path  { knots, open, start, flip }: the line the letters stand on, how far along it x = 0 lies, and whether they stand on its other side.
   Adobe has not published the formulas of the warp styles. These come close, but are not the same. */
import { newCanvas } from "/shared/files/psd.js";

export const WARPS = { arc: "Arc", arcLower: "Arc Lower", arcUpper: "Arc Upper", arch: "Arch", bulge: "Bulge", shellLower: "Shell Lower", shellUpper: "Shell Upper", flag: "Flag", wave: "Wave", fish: "Fish", rise: "Rise", fisheye: "Fisheye", inflate: "Inflate", squeeze: "Squeeze", twist: "Twist" };
const hill = u => 3 * u * (1 - u), inside = v => Math.max(0, Math.min(1, v)), TAU = Math.PI * 2;
/** Each takes a place in the box (u and v from 0 to 1), the bend from -1 to 1, and the size of the box. Each returns pixels from its corner. */
const STYLES = {
  arc(u, v, b, w, h) { if (Math.abs(b) < 1e-4) return [u * w, v * h]; const turn = b * Math.PI, R = w / Math.abs(turn), a = (u - .5) * Math.abs(turn), up = Math.sign(b), r = Math.max(0, R + up * (.5 - v) * h); return [w / 2 + r * Math.sin(a), h / 2 + up * (R - r * Math.cos(a))]; },
  arcLower: (u, v, b, w, h) => [u * w, v * h + v * hill(u) * b * h],
  arcUpper: (u, v, b, w, h) => [u * w, v * h - (1 - v) * hill(u) * b * h],
  arch: (u, v, b, w, h) => [u * w, v * h - hill(u) * b * h],
  bulge: (u, v, b, w, h) => [u * w, v * h + (2 * v - 1) * hill(u) * b * h / 2],
  shellLower: (u, v, b, w, h) => [u * w + (2 * u - 1) * v * b * h / 2, v * h + v * (2 * u - 1) ** 2 * b * h / 2],
  shellUpper: (u, v, b, w, h) => [u * w + (2 * u - 1) * (1 - v) * b * h / 2, v * h - (1 - v) * (2 * u - 1) ** 2 * b * h / 2],
  flag: (u, v, b, w, h) => [u * w, v * h - Math.sin(u * TAU) * b * h / 2],
  wave: (u, v, b, w, h) => [u * w, v * h - Math.sin(u * TAU) * 4 * inside(v) * (1 - inside(v)) * b * h / 2],
  fish: (u, v, b, w, h) => [u * w, (.5 + (v - .5) * (1 + .8 * b * Math.sin(u * TAU))) * h],
  rise: (u, v, b, w, h) => { const s = inside(u); return [u * w, v * h - (s * s * (3 - 2 * s) - .5) * b * h]; },
  fisheye: (u, v, b, w, h) => { const p = 2 * u - 1, q = 2 * v - 1, r = Math.hypot(p, q), k = r < 1 ? 1 + .9 * b * (1 - r) : 1; return [(p * k + 1) / 2 * w, (q * k + 1) / 2 * h]; },
  inflate: (u, v, b, w, h) => { const p = 2 * u - 1, q = 2 * v - 1; return [u * w + p * (1 - q * q) * b * h / 2, v * h + q * (1 - p * p) * b * h / 2]; },
  squeeze: (u, v, b, w, h) => { const p = 2 * u - 1, q = 2 * v - 1; return [u * w - p * (1 - q * q) * b * w / 4, v * h + q * (1 - p * p) * b * h / 2]; },
  twist: (u, v, b, w, h) => { const p = 2 * u - 1, q = 2 * v - 1, r = Math.hypot(p, q), a = r < 1 ? b * Math.PI / 2 * (1 - r) : 0, c = Math.cos(a), s = Math.sin(a); return [((p * c - q * s) + 1) / 2 * w, ((p * s + q * c) + 1) / 2 * h]; },
};
/** Where a point of the straight text goes. `box`: [left, top, right, bottom] of the text. */
export function warping(warp, [l, t, r, b]) {
  const style = STYLES[warp?.style]; if (!style || !(r > l) || !(b > t)) return null; const w = r - l, h = b - t, bend = (warp.value || 0) / 100, side = (warp.perspective || 0) / 100, tall = (warp.perspectiveOther || 0) / 100, turned = warp.rotate === "vertical";
  return (x, y) => { const u = (x - l) / w, v = (y - t) / h; let p, q; if (turned) [q, p] = style(v, u, bend, h, w); else [p, q] = style(u, v, bend, w, h); return [l + w / 2 + (p - w / 2) * Math.max(0, 1 + tall * (2 * v - 1)), t + h / 2 + (q - h / 2) * Math.max(0, 1 + side * (2 * u - 1))]; };
}

/* ---------- a path ---------- */
const flat = new WeakMap();
/** The line as short straight pieces: { points: [[x, y, way so far]], length }. */
function line(path) {
  let out = flat.get(path.knots); if (out) return out; const { knots, open } = path, points = [[knots[0].points[2], knots[0].points[3], 0]]; let way = 0;
  const add = (x, y) => { const [a, b] = points.at(-1), d = Math.hypot(x - a, y - b); if (d > 1e-6) points.push([x, y, way += d]); };
  for (let i = 0; i < knots.length - (open ? 1 : 0); i++) { const [, , ax, ay, bx, by] = knots[i].points, [cx, cy, dx, dy] = knots[(i + 1) % knots.length].points, n = Math.min(200, Math.max(1, Math.ceil((Math.hypot(bx - ax, by - ay) + Math.hypot(cx - bx, cy - by) + Math.hypot(dx - cx, dy - cy)) / 3))), straight = ax === bx && ay === by && cx === dx && cy === dy; for (let k = 1; k <= (straight ? 1 : n); k++) { const t = straight ? 1 : k / n, s = 1 - t, [p, q, r, z] = [s * s * s, 3 * s * s * t, 3 * s * t * t, t * t * t]; add(ax * p + bx * q + cx * r + dx * z, ay * p + by * q + cy * r + dy * z); } }
  out = { points, length: way }; flat.set(path.knots, out); return out;
}
/** The place at a distance along the line, and its direction. Beyond an open end it goes straight on. */
function place(points, s) { let a = 0, b = points.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (points[m][2] <= s) a = m; else b = m; } const [x, y, from] = points[a], [p, q, to] = points[b], k = (s - from) / (to - from); return { x: x + (p - x) * k, y: y + (q - y) * k, angle: Math.atan2(q - y, p - x) }; }
/** `frame(x)`: where x of the straight text stands on the line, its angle, and whether the line is long enough for it. */
export function onLine(path) {
  const { points, length } = line(path); if (!(length > 0)) return null; const { start = 0, flip, open } = path;
  const frame = x => { let s = start + (flip ? -x : x); const on = open ? s >= -.01 && s <= length + .01 : Math.abs(x) <= length; if (!open) s = (s % length + length) % length; const p = place(points, s); return { ...p, angle: p.angle + (flip ? Math.PI : 0), on }; };
  return Object.assign((x, y) => { const f = frame(x); return [f.x - Math.sin(f.angle) * y, f.y + Math.cos(f.angle) * y]; }, { frame });
}
/** The nearest place of a line: { far, s, side }. `side` is below 0 on the left of its direction. */
export function nearLine(path, x, y) { const { points } = line(path); let best = { far: Infinity, s: 0, side: 0 }; for (let i = 1; i < points.length; i++) { const [a, b, from] = points[i - 1], [c, d, to] = points[i], l = to - from, k = Math.max(0, Math.min(1, ((x - a) * (c - a) + (y - b) * (d - b)) / (l * l))), far = Math.hypot(a + (c - a) * k - x, b + (d - b) * k - y); if (far < best.far) best = { far, s: from + l * k, side: ((c - a) * (y - b) - (d - b) * (x - a)) / l }; } return best; }

/* ---------- bent pictures ---------- */
/** Draw a picture through `go`, which says where each of its points comes to lie. Every pixel is written once, so no seams show. */
export function bent(sheet, go) {
  const W = sheet.width, H = sheet.height, nx = Math.min(160, Math.max(24, Math.ceil(W / 12))), ny = Math.min(64, Math.max(12, Math.ceil(H / 12))), net = [];
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { const u = i / nx * W, v = j / ny * H; net.push([...go(u, v), u, v]); }
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity; for (const [x, y] of net) { l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y); } const ox = Math.floor(l) - 1, oy = Math.floor(t) - 1, w = Math.ceil(r) - ox + 1, h = Math.ceil(b) - oy + 1;
  const from = sheet.getContext("2d").getImageData(0, 0, W, H).data, canvas = newCanvas(w, h), c = canvas.getContext("2d"), image = c.createImageData(w, h), to = image.data;
  const read = (u, v, k) => { // between four pixels, weighted by how solid they are
    u -= .5; v -= .5; const x = Math.floor(u), y = Math.floor(v), fx = u - x, fy = v - y; let R = 0, G = 0, B = 0, A = 0;
    for (let q = 0; q < 4; q++) { const px = x + (q & 1), py = y + (q >> 1); if (px < 0 || py < 0 || px >= W || py >= H) continue; const n = (py * W + px) * 4, a = from[n + 3] * (q & 1 ? fx : 1 - fx) * (q >> 1 ? fy : 1 - fy); R += from[n] * a; G += from[n + 1] * a; B += from[n + 2] * a; A += a; }
    if (A > 0) { to[k] = R / A; to[k + 1] = G / A; to[k + 2] = B / A; } to[k + 3] = A;
  };
  const three = (p, q, s) => {
    const det = (q[0] - p[0]) * (s[1] - p[1]) - (s[0] - p[0]) * (q[1] - p[1]); if (Math.abs(det) < 1e-9) return; const x0 = Math.max(0, Math.floor(Math.min(p[0], q[0], s[0]) - ox - .5)), x1 = Math.min(w - 1, Math.ceil(Math.max(p[0], q[0], s[0]) - ox)), y0 = Math.max(0, Math.floor(Math.min(p[1], q[1], s[1]) - oy - .5)), y1 = Math.min(h - 1, Math.ceil(Math.max(p[1], q[1], s[1]) - oy));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const X = x + .5 + ox - p[0], Y = y + .5 + oy - p[1], m = (X * (s[1] - p[1]) - (s[0] - p[0]) * Y) / det, n = ((q[0] - p[0]) * Y - X * (q[1] - p[1])) / det; if (m < -1e-6 || n < -1e-6 || m + n > 1 + 1e-6) continue; read(p[2] + m * (q[2] - p[2]) + n * (s[2] - p[2]), p[3] + m * (q[3] - p[3]) + n * (s[3] - p[3]), (y * w + x) * 4); }
  };
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const k = j * (nx + 1) + i, a = net[k], d = net[k + 1], e = net[k + nx + 1], f = net[k + nx + 2]; three(a, d, e); three(d, f, e); }
  c.putImageData(image, 0, 0); return { canvas, x: ox, y: oy };
}
