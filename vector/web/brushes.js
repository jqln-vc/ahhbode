"use strict";
/* Brushes. A path with `brush` stays a path: its points, weight, and color can change, and the painted shape is worked out again.
   Kinds: "nib", the tip of a pen with an angle; "art", a drawing stretched along the path; "scatter", a drawing repeated along it.
   A drawing for a brush is one point long in the direction of the path, and lies around the line y = 0. `size` is its height in points at a weight of 1. */

const BRUSHES = (() => {
  let seed = 7; const chance = () => { seed = seed * 16807 % 2147483647; return seed / 2147483647; }, ring = p => ({ closed: true, p: p.map(q => corner(...q)) });
  /** A band with torn edges, and holes where the paper shows through. */
  const rough = (n, tear, holes, ends) => {
    const edge = side => Array.from({ length: n + 1 }, (_, i) => { const x = i / n, fade = Math.min(1, x / ends, (1 - x) / ends) ** .5; return [x, side * (.5 - chance() * tear) * Math.max(fade, .04)]; });
    return [ring([...edge(-1), ...edge(1).reverse()]), ...Array.from({ length: holes }, () => { const x = .04 + chance() * .92, y = (chance() - .5) * .8, w = .004 + chance() * .022, h = .015 + chance() * .06; return ring([[x, y], [x + w * .4, y + h * chance()], [x + w, y + h * .3], [x + w * .7, y - h * .6 * chance()], [x + w * .2, y - h * .5]]); })];
  };
  const leaf = [{ closed: true, p: [[-.5, 0, -.5, 0, -.2, -.42], [.5, 0, .2, -.34, .2, .34], [-.5, 0, -.2, .42, -.5, 0]] }];
  return [
    { name: "5 pt Round", kind: "nib", size: 5, angle: 0, round: 1 }, { name: "10 pt Flat", kind: "nib", size: 10, angle: 0, round: .12 }, { name: "8 pt Calligraphic", kind: "nib", size: 8, angle: 45, round: .15 }, { name: "12 pt Oval", kind: "nib", size: 12, angle: 30, round: .5 },
    { name: "Tapered Stroke", kind: "nib", size: 6, angle: 0, round: 1, taper: [.5, .5] }, { name: "Tapered End", kind: "nib", size: 6, angle: 0, round: 1, taper: [.03, .8] }, { name: "Ink Pen", kind: "nib", size: 4, angle: 40, round: .45, taper: [.12, .3] },
    { name: "Charcoal", kind: "art", size: 9, shape: rough(150, .34, 60, .03) }, { name: "Dry Brush", kind: "art", size: 16, shape: rough(110, .2, 120, .08) }, { name: "Chalk", kind: "art", size: 12, shape: rough(220, .16, 200, .015) },
    { name: "Arrow", kind: "art", size: 10, shape: [ring([[0, -.12], [.86, -.12], [.84, -.5], [1, 0], [.84, .5], [.86, .12], [0, .12]])] },
    { name: "Dots", kind: "scatter", size: 5, gap: 1.8, turn: false, shape: ellipseShape(-.5, -.5, 1, 1) }, { name: "Diamonds", kind: "scatter", size: 7, gap: 1.5, turn: true, shape: [ring([[-.5, 0], [0, -.3], [.5, 0], [0, .3]])] }, { name: "Leaves", kind: "scatter", size: 14, gap: .9, turn: true, sway: 35, shape: leaf },
  ];
})();
let brushNow = BRUSHES[0]; // the brush for new lines, or none
const sameBrush = (a, b) => JSON.stringify(a || null) === JSON.stringify(b || null), brushWidth = n => (n.width || 1) * (n.brush?.size || 1);

/** Places along a line: { x, y, a: the direction, s: the way so far }. A corner is there twice, once with each direction. */
function placesOf(part, least = 1) {
  const out = []; let s = 0, before = null;
  for (const [, , a, b] of pieces([part])) {
    const flat = straight(a, b), far = Math.hypot(b[0] - a[0], b[1] - a[1]), n = flat ? Math.max(least, 1) : clamp(Math.ceil((far + Math.hypot(a[4] - a[0], a[5] - a[1]) + Math.hypot(b[2] - b[0], b[3] - b[1])) / 9), Math.max(6, least), 48);
    if (flat && far < 1e-6) continue;
    for (let i = 0; i <= n; i++) {
      const t = i / n, x = flat ? a[0] + (b[0] - a[0]) * t : bez(a[0], a[4], b[2], b[0], t), y = flat ? a[1] + (b[1] - a[1]) * t : bez(a[1], a[5], b[3], b[1], t), e = clamp(t, .002, .998), d = k => (bez(a[k], a[4 + k], b[2 + k], b[k], e + .002) - bez(a[k], a[4 + k], b[2 + k], b[k], e - .002));
      const angle = flat ? Math.atan2(b[1] - a[1], b[0] - a[0]) : Math.atan2(d(1), d(0)); if (before) s += Math.hypot(x - before.x, y - before.y);
      const here = { x, y, a: angle, s }; if (i || !before || Math.abs(bend(before.a, angle)) > .12) out.push(here); before = here;
    }
  }
  return out;
}
const bend = (a, b) => { const d = (b - a) % (2 * Math.PI); return d > Math.PI ? d - 2 * Math.PI : d < -Math.PI ? d + 2 * Math.PI : d; };
/** Corners become a smooth outline, except where `hard` says so. */
function smoothRing(q) {
  const n = q.length;
  return { closed: true, p: q.map((c, i) => { const a = q[(i + n - 1) % n], b = q[(i + 1) % n], la = Math.hypot(c.x - a.x, c.y - a.y), lb = Math.hypot(b.x - c.x, b.y - c.y), d = Math.hypot(b.x - a.x, b.y - a.y); if (c.hard || d < 1e-6 || la < 1e-6 || lb < 1e-6) return corner(c.x, c.y); const u = (b.x - a.x) / d, v = (b.y - a.y) / d; return [c.x, c.y, c.x - u * la / 3, c.y - v * la / 3, c.x + u * lb / 3, c.y + v * lb / 3]; }) };
}
/** The tip of a pen drawn along a line. */
function nibShape(part, brush, width, press) {
  const turnBy = -(brush.angle || 0) * Math.PI / 180, c = Math.cos(turnBy), s = Math.sin(turnBy), A = width / 2, B = Math.max(A * (brush.round ?? 1), .05), uneven = brush.taper || press;
  const places = placesOf(part, uneven ? 14 : 1); if (!places.length) { const q = part.p[0]; return [moveShape(ellipseShape(-A, -B, 2 * A, 2 * B), mul(turn(turnBy), shift(q[0], q[1])))[0]]; }
  const long = places[places.length - 1].s, thick = at0 => { const u = long ? at0 / long : 0; let v = 1; if (brush.taper && !part.closed) { const [i, o] = brush.taper; if (i && u < i) v *= Math.sin(u / i * Math.PI / 2); if (o && u > 1 - o) v *= Math.sin((1 - u) / o * Math.PI / 2); } if (press) { const k = u * (press.length - 1), j = Math.min(Math.floor(k), press.length - 2); v *= press[j] + (press[j + 1] - press[j]) * (k - j); } return Math.max(v, .02); };
  /** The farthest point of the tip in a direction. */
  const reach = (p, angle, hard) => { const nx = Math.cos(angle), ny = Math.sin(angle), x = c * nx + s * ny, y = -s * nx + c * ny, d = Math.hypot(A * x, B * y) || 1, u = A * A * x / d, v = B * B * y / d, w = thick(p.s); return { x: p.x + (c * u - s * v) * w, y: p.y + (s * u + c * v) * w, hard }; };
  const side = way => places.flatMap((p, i) => { const q = places[i - 1], here = reach(p, p.a + way * Math.PI / 2); if (!q || Math.abs(bend(q.a, p.a)) < .12 || Math.hypot(p.x - q.x, p.y - q.y) > 1e-6) return [here]; const d = bend(q.a, p.a), k = Math.ceil(Math.abs(d) / .4); return [...Array.from({ length: k - 1 }, (_, j) => reach(p, q.a + d * (j + 1) / k + way * Math.PI / 2)), here]; });
  const left = side(-1), right = side(1).reverse(); if (part.closed) return [smoothRing(left), smoothRing(right)];
  const cap = (p, from) => Array.from({ length: 7 }, (_, i) => reach(p, from + Math.PI * (i + 1) / 8)); const first = places[0], last = places[places.length - 1];
  return [smoothRing([...left, ...cap(last, last.a - Math.PI / 2), ...right, ...cap(first, first.a + Math.PI / 2)])];
}
/** A drawing bent along a line, or repeated on it. */
function artShape(part, brush, width) {
  const places = placesOf(part), long = places.length ? places[places.length - 1].s : 0; if (!long) return []; let k = 0;
  const spot = d => { while (k > 0 && places[k].s > d) k--; while (k < places.length - 2 && places[k + 1].s < d) k++; const a = places[k], b = places[k + 1], t = b.s > a.s ? clamp((d - a.s) / (b.s - a.s), 0, 1) : 0; return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, a: a.a + bend(a.a, b.a) * t }; };
  if (brush.kind === "scatter") {
    const count = clamp(Math.round(long / Math.max(width * (brush.gap || 1), .5)), 1, 600), out = [];
    for (let i = 0; i < count + (part.closed ? 0 : 1); i++) { const p = spot(long * i / count), sway = (brush.sway || 0) * (i % 2 ? 1 : -1) * Math.PI / 180; out.push(...moveShape(brush.shape, mul(mul([width, 0, 0, width, 0, 0], turn((brush.turn ? p.a : 0) + sway)), shift(p.x, p.y)))); }
    return out;
  }
  const fine = Math.max(long / 400, 2);
  return brush.shape.map(ring => { const p = []; for (const [, , a, b] of pieces([ring])) { const flat = straight(a, b), n = clamp(Math.ceil(Math.abs(b[0] - a[0]) * long / fine), flat ? 1 : 6, 400); for (let i = 0; i < n; i++) { const t = i / n, u = flat ? a[0] + (b[0] - a[0]) * t : bez(a[0], a[4], b[2], b[0], t), v = flat ? a[1] + (b[1] - a[1]) * t : bez(a[1], a[5], b[3], b[1], t), q = spot(clamp(u, 0, 1) * long); p.push(corner(q.x - Math.sin(q.a) * v * width, q.y + Math.cos(q.a) * v * width)); } } return { closed: true, p }; });
}
const inks = new WeakMap();
/** The painted shape of a path with a brush. */
function inkOf(n) {
  if (!inks.has(n)) inks.set(n, n.shape.filter(s => s.p.length).flatMap(s => n.brush.kind === "nib" ? nibShape(s, n.brush, brushWidth(n), n.press) : artShape(s, n.brush, brushWidth(n))));
  return inks.get(n);
}
/** What other programs and the finished file get: the painted shape instead of the path with its brush. */
function flatBrush(n) {
  const { brush, press, dash, ...plain } = n; if (!n.stroke) return [plain];
  const ink = { ...plain, id: n.id + "i", fill: n.stroke, stroke: null, fillOpacity: n.strokeOpacity, rule: brush.kind === "art" ? "evenodd" : "nonzero", shape: inkOf(n).map(s => ({ ...s, p: s.p.map(a => a.map(r3)) })) }; delete ink.rect; delete ink.strokeOpacity;
  return n.fill ? [{ ...plain, stroke: null }, ink] : [ink];
}
const asGroup = (n, kids) => kids.length > 1 ? { id: n.id + "g", type: "group", name: n.name, opacity: n.opacity ?? 1, blend: n.blend, visible: n.visible, children: kids.map(k => ({ ...k, opacity: 1, blend: undefined })) } : kids[0];
const flatNodes = nodes => remap(nodes, n => n.brush ? asGroup(n, flatBrush(n)) : n);
/** The drawing as it is saved in a finished file. */
const finished = d => ({ ...d, layers: flatNodes(d.layers) });

/* ---- the panel ---- */
const brushPictures = new Map();
function brushPicture(b) {
  const k = JSON.stringify(b); if (!brushPictures.has(k)) { const n = { brush: b, width: b ? Math.min(12, b.size) / b.size : 1, shape: [{ closed: false, p: [[8, 12, 8, 12, 50, 2], [132, 12, 90, 22, 132, 12]] }] }; brushPictures.set(k, b ? pathData(inkOf(n)) : null); }
  return svg("svg", { viewBox: "0 0 140 24" }, svg("path", brushPictures.get(k) ? { d: brushPictures.get(k), fill: "currentColor", "fill-rule": b.kind === "art" ? "evenodd" : "nonzero" } : { d: "M8 12C50 2 90 22 132 12", stroke: "currentColor", fill: "none" }));
}
const allBrushes = () => [...BRUSHES, ...(doc?.brushes || [])], brushOf = () => { const p = chosenLeaves().filter(n => n.type === "path"); return p.length ? common(p, n => n.brush || null) : brushNow; };
function useBrush(b) {
  brushNow = b; if (chosenLeaves().some(n => n.type === "path")) commit(patched(new Set(chosenLeaves().filter(n => n.type === "path").map(n => n.id)), n => { const { brush, ...rest } = n; return b ? { ...rest, brush: b, stroke: n.stroke || lineStyle().stroke, width: brush && n.stroke ? n.width : 1 } : { ...rest, press: undefined }; })); if (b) style.width = 1; panelsShown = ""; draw();
}
function brushesPanel() {
  const now = brushOf(), row = (b, own) => { const r = el("div", { className: "brush", role: "button", tabIndex: 0, title: b ? b.name : "Basic, no brush", onclick: () => useBrush(b), onkeydown: e => { if (e.key === "Enter") useBrush(b); } }, brushPicture(b), el("small", { textContent: b ? b.name : "Basic" }), ...(own ? [button("trash", "Delete Brush", e => { e?.stopPropagation?.(); commit({ ...doc, brushes: doc.brushes.filter(x => x !== b) }); })] : [])); r.setAttribute("aria-pressed", now !== undefined && sameBrush(now, b)); return r; };
  const change = patch => { const b = { ...now, ...patch }; b.name = now.name.replace(/( changed)?$/, " changed"); useBrush(b); };
  const options = !now ? [] : [head("Options of Selected Object"), line(field("Size", now.size, v => change({ size: clamp(v, .1, 500) }), { min: .1, unit: "pt" }), ...(now.kind === "scatter" ? [field("Spacing", Math.round(now.gap * 100), v => change({ gap: clamp(v / 100, .1, 50) }), { min: 10, unit: "%" })] : [])),
    ...(now.kind === "nib" ? [line(field("Angle", now.angle, v => change({ angle: v }), { unit: "°" }), field("Roundness", Math.round(now.round * 100), v => change({ round: clamp(v / 100, .02, 1) }), { min: 2, max: 100, unit: "%" })), line(field("Taper start", Math.round((now.taper?.[0] || 0) * 100), v => change({ taper: [clamp(v / 100, 0, 1), now.taper?.[1] || 0] }), { min: 0, unit: "%" }), field("end", Math.round((now.taper?.[1] || 0) * 100), v => change({ taper: [now.taper?.[0] || 0, clamp(v / 100, 0, 1)] }), { min: 0, unit: "%" }))] : [])];
  return [el("div", { className: "brushes" }, row(null), ...BRUSHES.map(b => row(b)), ...(doc.brushes || []).map(b => row(b, true))), line(wordButton("New Brush", newBrush, "Makes a brush from the selected shapes")), ...options];
}
const newBrush = ready(() => {
  const own = leavesOf(picked()).filter(n => n.type === "path"); if (!own.length) return note("Choose one or more shapes first. They become the brush.");
  formDialog("New Brush", [{ k: "name", label: "Name", kind: "text", value: "My brush" }, { k: "kind", label: "Type", kind: "select", options: { art: "Art Brush, stretched along the path", scatter: "Scatter Brush, repeated along the path" }, value: "art" }, { k: "turn", label: "Turns with the path", kind: "tick", value: true }], v => {
    const shape = own.flatMap(n => n.fill || !n.brush ? n.shape : inkOf(n)).map(s => ({ ...s, closed: true })), b = shapeBox(shape), w = Math.max(b[2] - b[0], .1), h = Math.max(b[3] - b[1], .1), art = v.kind === "art", big = Math.max(w, h);
    const m = art ? [1 / w, 0, 0, 1 / h, -b[0] / w, -(b[1] + b[3]) / 2 / h] : [1 / big, 0, 0, 1 / big, -(b[0] + b[2]) / 2 / big, -(b[1] + b[3]) / 2 / big], small = shape.map(s => ({ closed: true, p: s.p.map(a => [...at(m, a[0], a[1]), ...at(m, a[2], a[3]), ...at(m, a[4], a[5])].map(q => Math.round(q * 1e5) / 1e5)) }));
    const made2 = { name: v.name.trim() || "My brush", kind: v.kind, size: r3(art ? h : big), shape: small, ...(art ? {} : { gap: 1.2, turn: v.turn }) }; brushNow = made2; return { ...doc, brushes: [...(doc.brushes || []), made2] };
  });
});
