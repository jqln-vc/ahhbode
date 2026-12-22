/* The mathematics of paths. A path is { open, operation, fillRule, knots: [{ linked, points: [in x, in y, x, y, out x, out y] }] } as in a Photoshop file. */

export const corner = (x, y) => ({ linked: false, points: [x, y, x, y, x, y] });
export const move = (path, m) => ({ ...path, knots: path.knots.map(k => ({ ...k, points: [0, 2, 4].flatMap(i => [m[0] * k.points[i] + m[2] * k.points[i + 1] + m[4], m[1] * k.points[i] + m[3] * k.points[i + 1] + m[5]]) })) });
/** The pieces between the knots: [from, to] as numbers. */
export const pieces = path => path.knots.slice(0, path.open ? -1 : undefined).map((_, i) => [i, (i + 1) % path.knots.length]).filter(([a, b]) => a !== b);
export const piece = (path, [a, b]) => { const p = path.knots[a].points, q = path.knots[b].points; return [[p[2], p[3]], [p[4], p[5]], [q[0], q[1]], [q[2], q[3]]]; };
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const isLine = ([a, b, c, d]) => apart(a, b) < 1e-6 && apart(c, d) < 1e-6;
export function pointAt([a, b, c, d], t) { const u = 1 - t, w = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t]; return [0, 1].map(i => w[0] * a[i] + w[1] * b[i] + w[2] * c[i] + w[3] * d[i]); }

/** The nearest place on a path: { piece, t, at, far }. */
export function nearest(path, x, y) {
  let best = { far: Infinity };
  for (const ends of pieces(path)) {
    const c = piece(path, ends), far = t => apart(pointAt(c, t), [x, y]); let t = 0, least = Infinity;
    for (let i = 0; i <= 30; i++) { const f = far(i / 30); if (f < least) { least = f; t = i / 30; } }
    for (let step = 1 / 60; step > 1e-5; step /= 2) for (const s of [t - step, t + step]) if (s >= 0 && s <= 1 && far(s) < least) { least = far(s); t = s; }
    if (least < best.far) best = { piece: ends, t, at: pointAt(c, t), far: least };
  }
  return best;
}
/** A new knot on a piece, without changing the line. */
export function split(path, ends, t) {
  const c = piece(path, ends), knots = path.knots.map(k => ({ ...k, points: [...k.points] })), [i, j] = ends; let made;
  if (isLine(c)) made = corner(...pointAt(c, t));
  else { const a = mix(c[0], c[1], t), b = mix(c[1], c[2], t), d = mix(c[2], c[3], t), e = mix(a, b, t), f = mix(b, d, t); knots[i].points.splice(4, 2, ...a); knots[j].points.splice(0, 2, ...d); made = { linked: true, points: [...e, ...mix(e, f, t), ...f] }; }
  knots.splice(i + 1, 0, made); return { ...path, knots };
}
export const backwards = path => ({ ...path, knots: path.knots.map(k => ({ ...k, points: [4, 5, 2, 3, 0, 1].map(i => k.points[i]) })).reverse() });

/** Points along a path, about `gap` apart. */
export function along(path, gap = 1) {
  const out = path.knots.length ? [path.knots[0].points.slice(2, 4)] : [];
  for (const ends of pieces(path)) { const c = piece(path, ends), n = Math.max(1, Math.ceil((apart(c[0], c[1]) + apart(c[1], c[2]) + apart(c[2], c[3])) / gap)); for (let i = 1; i <= n; i++) out.push(pointAt(c, isLine(c) ? smooth(i / n) : i / n)); }
  return out;
}
const smooth = t => { let a = 0, b = 1; for (let i = 0; i < 24; i++) { const m = (a + b) / 2; if (3 * m * m - 2 * m * m * m < t) a = m; else b = m; } return (a + b) / 2; }; // a straight piece moves unevenly with t
export function extent(paths) {
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
  for (const p of paths) for (const [x, y] of along(p, 4)) { l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y); }
  return r < l ? null : { x: l, y: t, w: r - l, h: b - t };
}

/* ---------- a smooth curve through drawn points (P. J. Schneider, "An Algorithm for Automatically Fitting Digitized Curves", Graphics Gems, 1990) ---------- */
const minus = (a, b) => [a[0] - b[0], a[1] - b[1]], plus = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k], dot = (a, b) => a[0] * b[0] + a[1] * b[1], unit = a => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l]; };
/** The direction at an end, over a few points, because a single step of drawn points says little. */
const heading = (pts, from, step) => { let i = from + step; while (pts[i + step] && apart(pts[i], pts[from]) < 3) i += step; return unit(minus(pts[i], pts[from])); };
function bezier(pts, first, last, u, t1, t2) {
  const C = [0, 0, 0, 0], X = [0, 0], p0 = pts[first], p3 = pts[last];
  for (let i = first; i <= last; i++) { const t = u[i - first], v = 1 - t, b0 = v * v * v, b1 = 3 * t * v * v, b2 = 3 * t * t * v, b3 = t * t * t, a1 = [t1[0] * b1, t1[1] * b1], a2 = [t2[0] * b2, t2[1] * b2], s = minus(pts[i], plus([p0[0] * (b0 + b1), p0[1] * (b0 + b1)], p3, b2 + b3)); C[0] += dot(a1, a1); C[1] += dot(a1, a2); C[3] += dot(a2, a2); X[0] += dot(a1, s); X[1] += dot(a2, s); }
  const det = C[0] * C[3] - C[1] * C[1], long = apart(p0, p3); let l = det ? (X[0] * C[3] - X[1] * C[1]) / det : 0, r = det ? (C[0] * X[1] - C[1] * X[0]) / det : 0;
  if (l < long * 1e-3 || r < long * 1e-3 || l > long * 6 || r > long * 6) l = r = long / 3;
  return [p0, plus(p0, t1, l), plus(p3, t2, r), p3];
}
function better(c, p, t) { const d1 = [0, 1, 2].map(i => minus(c[i + 1], c[i]).map(v => v * 3)), d2 = [0, 1].map(i => minus(d1[i + 1], d1[i]).map(v => v * 2)), v = 1 - t, q = minus(pointAt(c, t), p), q1 = [0, 1].map(i => v * v * d1[0][i] + 2 * v * t * d1[1][i] + t * t * d1[2][i]), q2 = [0, 1].map(i => v * d2[0][i] + t * d2[1][i]), below = dot(q1, q1) + dot(q, q2); return below ? Math.max(0, Math.min(1, t - dot(q, q1) / below)) : t; }
function fitPart(pts, first, last, t1, t2, error, out) {
  if (last - first < 2) { const d = apart(pts[first], pts[last]) / 3; out.push([pts[first], plus(pts[first], t1, d), plus(pts[last], t2, d), pts[last]]); return; }
  let u = [0]; for (let i = first + 1; i <= last; i++) u.push(u.at(-1) + apart(pts[i], pts[i - 1])); const all = u.at(-1) || 1; u = u.map(v => v / all); let c, worst, where;
  for (let round = 0; round < 5; round++) {
    c = bezier(pts, first, last, u, t1, t2); worst = 0; where = first + last >> 1; for (let i = first + 1; i < last; i++) { const d = apart(pointAt(c, u[i - first]), pts[i]); if (d > worst) { worst = d; where = i; } }
    if (worst <= error) { out.push(c); return; } if (worst > error * 4) break; u = u.map((t, i) => better(c, pts[first + i], t));
  }
  let across = minus(pts[Math.max(first, where - 2)], pts[Math.min(last, where + 2)]); if (!Math.hypot(...across)) across = minus(pts[where - 1], pts[where]); across = unit(across);
  fitPart(pts, first, where, t1, across, error, out); fitPart(pts, where, last, across.map(v => -v), t2, error, out);
}
/** points to knots. `sharp`: numbers of the points where the line has a corner. */
export function fit(points, error = 2, closed = false, sharp = []) {
  const pts = points.filter((p, i) => !i || apart(p, points[i - 1]) > 1e-3), curves = []; if (pts.length < 2) return pts.map(p => corner(...p));
  const marks = [...new Set([0, ...sharp.map(i => pts.indexOf(points[i])).filter(i => i > 0), pts.length - 1])].sort((a, b) => a - b), round = closed && !sharp.includes(0) && pts.length > 6;
  marks.slice(1).forEach((to, i) => {
    const from = marks[i]; let t1 = heading(pts, from, 1), t2 = heading(pts, to, -1);
    if (round && !i) t1 = unit(minus(pts[Math.min(3, pts.length - 1)], pts.at(-3))); if (round && to === pts.length - 1) t2 = unit(minus(pts.at(-3), pts[Math.min(3, pts.length - 1)]));
    // a straight part stays straight
    const a = pts[from], n = unit(minus(pts[to], a)); if (apart(a, pts[to]) > 1 && pts.slice(from + 1, to).every(p => Math.abs((p[0] - a[0]) * n[1] - (p[1] - a[1]) * n[0]) < Math.min(.75, error)) && to > from) curves.push([a, a, pts[to], pts[to]]); else fitPart(pts, from, to, t1, t2, error, curves);
  });
  const knots = [corner(...curves[0][0])]; for (const c of curves) { knots.at(-1).points.splice(4, 2, ...c[1]); knots.push({ linked: false, points: [...c[2], ...c[3], ...c[3]] }); }
  if (closed && apart(pts[0], pts.at(-1)) < 1e-3) { const end = knots.pop(); knots[0].points.splice(0, 2, end.points[0], end.points[1]); }
  for (const k of knots) { const [a, b, x, y, c, d] = k.points, p = [x - a, y - b], q = [c - x, d - y], l = Math.hypot(...p) * Math.hypot(...q); k.linked = l > 0 && dot(p, q) / l > .995; }
  return knots;
}

/** The outlines of what is opaque: a list of paths. `alpha(x, y)` is asked for every pixel. */
export function outlines(inside, w, h, tolerance = 2) {
  const seen = new Uint8Array(w * h), is = (x, y) => x >= 0 && y >= 0 && x < w && y < h && inside(x, y), right = [[0, 0], [-1, 0], [-1, -1], [0, -1]], left = [[0, -1], [0, 0], [-1, 0], [-1, -1]], step = [[1, 0], [0, 1], [-1, 0], [0, -1]], out = [];
  for (let y0 = 0; y0 < h; y0++) for (let x0 = 0; x0 < w; x0++) {
    if (seen[y0 * w + x0] || !inside(x0, y0) || is(x0, y0 - 1)) continue;
    const turns = []; let x = x0, y = y0, dir = 0, area = 0; // walk around it, with the inside on the right
    do {
      if (!dir) seen[y * w + x] = 1; const px = x, py = y; x += step[dir][0]; y += step[dir][1]; area += px * y - x * py; const before = dir;
      if (!is(x + right[dir][0], y + right[dir][1])) dir = dir + 1 & 3; else if (is(x + left[dir][0], y + left[dir][1])) dir = dir + 3 & 3;
      if (dir !== before) turns.push([x, y]);
    } while (x !== x0 || y !== y0 || dir);
    const size = Math.abs(area) / 2; if (size < Math.max(1, tolerance * tolerance)) continue;
    out.push({ size, path: { open: false, operation: area > 0 ? "combine" : "subtract", fillRule: "non-zero", knots: rounded(turns, tolerance) } });
  }
  return out.sort((a, b) => b.size - a.size).map(o => o.path);
}
/** From the steps along the pixels to a line without steps. Long straight edges and real corners stay. */
function rounded(turns, tolerance) {
  const n = turns.length, long = turns.map((p, i) => apart(p, turns[(i + 1) % n])), pts = [], sharp = [];
  turns.forEach((p, i) => { if (long[i] >= 5 && long[(i + n - 1) % n] >= 5) { sharp.push(pts.length); pts.push(p); } const q = turns[(i + 1) % n], many = Math.min(400, Math.floor(long[i] / 6)); if (many > 1) for (let k = 1; k < many; k++) pts.push(mix(p, q, k / many)); else pts.push(mix(p, q, .5)); });
  if (pts.length < 3) return turns.map(p => corner(...p));
  // other sharp turns, seen over a few pixels
  const N = pts.length, turnAt = i => { const p = pts[i]; let a = i, b = i, c = 0; do a = (a + N - 1) % N; while (apart(pts[a], p) < 5 && ++c < N); do b = (b + 1) % N; while (apart(pts[b], p) < 5 && ++c < 2 * N); return Math.acos(Math.max(-1, Math.min(1, dot(unit(minus(p, pts[a])), unit(minus(pts[b], p)))))); };
  if (N > 12) { const all = pts.map((_, i) => turnAt(i)); for (let i = 0; i < N; i++) if (all[i] > 1.15 && !sharp.some(s => apart(pts[s], pts[i]) < 6) && [-3, -2, -1, 1, 2, 3].every(d => all[(i + d + N) % N] <= all[i])) sharp.push(i); }
  const start = sharp.length ? Math.min(...sharp) : 0, turned = [...pts.slice(start), ...pts.slice(0, start)]; turned.push([...turned[0]]);
  return fit(turned, Math.max(.4, tolerance * .75), true, sharp.map(i => (i - start + N) % N).sort((a, b) => a - b));
}

/* ---------- SVG, the language between the apps ---------- */
const short = v => String(Math.round(v * 1000) / 1000);
/** The `d` of paths. Only M, L, C, Z. */
export const toD = paths => paths.filter(p => p.knots.length).map(p => { const f = (...n) => n.map(short).join(" "); return `M${f(...p.knots[0].points.slice(2, 4))}` + pieces(p).map(e => { const c = piece(p, e); return isLine(c) ? `L${f(...c[3])}` : `C${f(...c[1], ...c[2], ...c[3])}`; }).join("") + (p.open ? "" : "Z"); }).join("");
/** Every command of an SVG path, to knots. */
export function fromD(text) {
  const words = text.match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) || [], out = []; let i = 0, cmd = "", x = 0, y = 0, sx = 0, sy = 0, path = null, last = null;
  const n = () => +words[i++], flag = () => { const w = words[i]; if (w.length > 1) { words[i] = w.slice(1); return +w[0]; } i++; return +w; }; // the two flags of an arc may be written without a space
  const go = (px, py) => { path = { open: true, operation: "combine", fillRule: "non-zero", knots: [corner(px, py)] }; out.push(path); }, line = (px, py) => { path || go(x, y); path.knots.push(corner(px, py)); }, bend = (a, b, c, d, px, py) => { path || go(x, y); path.knots.at(-1).points.splice(4, 2, a, b); path.knots.push({ linked: false, points: [c, d, px, py, px, py] }); };
  while (i < words.length) {
    if (/[a-zA-Z]/.test(words[i])) cmd = words[i++]; else if (!cmd) break; const C = cmd.toUpperCase(), r = cmd !== C, ox = r ? x : 0, oy = r ? y : 0;
    if (C === "Z") { if (path) { const k = path.knots; path.open = false; if (k.length > 1 && apart(k[0].points.slice(2, 4), k.at(-1).points.slice(2, 4)) < 1e-4) { const e = k.pop(); k[0].points.splice(0, 2, e.points[0], e.points[1]); } } x = sx; y = sy; path = null; last = null; continue; }
    if (C === "M") { x = ox + n(); y = oy + n(); sx = x; sy = y; go(x, y); cmd = r ? "l" : "L"; last = null; }
    else if (C === "L") { x = ox + n(); y = oy + n(); line(x, y); last = null; } else if (C === "H") { x = ox + n(); line(x, y); last = null; } else if (C === "V") { y = oy + n(); line(x, y); last = null; }
    else if (C === "C" || C === "S") { const a = C === "C" ? [ox + n(), oy + n()] : last?.kind === "C" ? [2 * x - last.at[0], 2 * y - last.at[1]] : [x, y], b = [ox + n(), oy + n()], e = [ox + n(), oy + n()]; bend(...a, ...b, ...e); [x, y] = e; last = { kind: "C", at: b }; }
    else if (C === "Q" || C === "T") { const q = C === "Q" ? [ox + n(), oy + n()] : last?.kind === "Q" ? [2 * x - last.at[0], 2 * y - last.at[1]] : [x, y], e = [ox + n(), oy + n()]; bend(...mix([x, y], q, 2 / 3), ...mix(e, q, 2 / 3), ...e); [x, y] = e; last = { kind: "Q", at: q }; }
    else if (C === "A") { const rx = Math.abs(n()), ry = Math.abs(n()), turn = n() * Math.PI / 180, large = flag(), sweep = flag(), e = [ox + n(), oy + n()]; for (const c of arc([x, y], rx, ry, turn, large, sweep, e)) c.length === 2 ? line(...c) : bend(...c); [x, y] = e; last = null; }
    else break;
    if (![x, y].every(Number.isFinite)) throw new Error("This path could not be read.");
  }
  for (const p of out) for (const k of p.knots) { const [a, b, px, py, c, d] = k.points, l = Math.hypot(px - a, py - b) * Math.hypot(c - px, d - py); k.linked = l > 1e-9 && ((px - a) * (c - px) + (py - b) * (d - py)) / l > .9999; }
  return out.filter(p => p.knots.length > 1);
}
/** Part of an ellipse as curves, after the notes in the SVG standard (https://www.w3.org/TR/SVG11/implnote.html#ArcImplementationNotes). */
function arc(a, rx, ry, turn, large, sweep, b) {
  if (!rx || !ry || apart(a, b) < 1e-9) return [b]; const C = Math.cos(turn), S = Math.sin(turn), hx = (a[0] - b[0]) / 2, hy = (a[1] - b[1]) / 2, x1 = C * hx + S * hy, y1 = -S * hx + C * hy, grow = Math.sqrt(Math.max(1, x1 * x1 / (rx * rx) + y1 * y1 / (ry * ry))); rx *= grow; ry *= grow;
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1) / (rx * rx * y1 * y1 + ry * ry * x1 * x1))), cx = k * rx * y1 / ry, cy = -k * ry * x1 / rx, mx = C * cx - S * cy + (a[0] + b[0]) / 2, my = S * cx + C * cy + (a[1] + b[1]) / 2;
  const from = Math.atan2((y1 - cy) / ry, (x1 - cx) / rx); let by = Math.atan2((-y1 - cy) / ry, (-x1 - cx) / rx) - from; if (sweep && by < 0) by += 2 * Math.PI; if (!sweep && by > 0) by -= 2 * Math.PI;
  const parts = Math.ceil(Math.abs(by) / (Math.PI / 2) - 1e-6) || 1, d = by / parts, h = 4 / 3 * Math.tan(d / 4), at = (u, v) => [mx + C * rx * u - S * ry * v, my + S * rx * u + C * ry * v];
  return Array.from({ length: parts }, (_, i) => { const p = from + i * d, q = p + d; return [...at(Math.cos(p) - h * Math.sin(p), Math.sin(p) + h * Math.cos(p)), ...at(Math.cos(q) + h * Math.sin(q), Math.sin(q) - h * Math.cos(q)), ...(i === parts - 1 ? b : at(Math.cos(q), Math.sin(q)))]; });
}
