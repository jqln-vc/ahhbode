"use strict";
/* Tools and commands that cut, join, and smooth paths: Paintbrush, Blob Brush, Pencil and its helpers, Eraser, Knife, Shape Builder, Curvature, and the menu Path.
   The cutting itself is done by regions.py. */

const tips = { eraser: 10, blob: 10 }; // width of the round tips, in points
const TIP_TOOLS = ["eraser", "blob"];
const asked = n => ({ shape: n.shape, rule: n.rule, fill: n.fill });
/** Paths a tool may change: those of the selection, or every free one that is touched. */
function pathsNear(b) {
  const all = sel.size ? chosenLeaves() : doc.layers.filter(l => !l.locked && l.visible !== false).flatMap(l => { const out = [], into = nodes => { for (const n of nodes) if (!n.locked && n.visible !== false) n.children ? into(n.children) : out.push(n); }; into(l.children); return out; });
  return all.filter(n => n.type === "path" && !n.locked && touches(boxOf(n), b));
}
const swell = (b, v) => [b[0] - v, b[1] - v, b[2] + v, b[3] + v], boxOfPoints = pts => [Math.min(...pts.map(p => p[0])), Math.min(...pts.map(p => p[1])), Math.max(...pts.map(p => p[0])), Math.max(...pts.map(p => p[1]))];
/** Puts the pieces of a path in its place. The first keeps its name in the selection. */
function piecesFor(left) {
  const ids = []; const next = withLayers(remap(doc.layers, n => { if (!left.has(n.id)) return n; const made2 = left.get(n.id).filter(s => s.length).map((shape, i) => reshape({ ...n, id: i ? newId() : n.id, press: undefined }, shape)); if (sel.has(n.id)) ids.push(...made2.map(m => m.id)); return made2.length ? made2 : null; }));
  if (sel.size) { const kept = [...sel].filter(i => !left.has(i)); choose([...kept, ...ids]); } return next;
}
/** A drag that collects the places of the pointer. */
function trail(p, { show, done, step = 1.2 }) {
  const pts = [p]; extra = () => show(pts);
  return { move(q, ev) { if (ev.shiftKey && pts.straight) pts.length = 1; pts.straight = ev.shiftKey; if (ev.shiftKey) pts.splice(1, pts.length, steady(p, q)); else for (const c of ev.getCoalescedEvents?.().length ? ev.getCoalescedEvents() : [ev]) { const w = toWorld(c), l = pts[pts.length - 1]; if (Math.hypot(w[0] - l[0], w[1] - l[1]) * view.z > step) { w.press = c.pointerType === "pen" ? c.pressure : null; pts.push(w); } } drawOver(); }, up(q, moved, ev) { extra = null; done(pts, moved, ev); } };
}
const trailLine = (pts, width, look) => [svg("polyline", { points: (pts.length > 1 ? pts : [pts[0], [pts[0][0] + .01, pts[0][1]]]).map(q => toScreen(...q).join(",")).join(" "), class: "ink", style: `stroke-width:${Math.max(1, width * view.z)};${look}` })];
const tipRing = (p, width) => { const [cx, cy] = toScreen(...p); return svg("circle", { cx, cy, r: Math.max(width * view.z / 2, 1.5), class: "tip" }); };
function hoverTip(p) { extra = () => [tipRing(p, tips[tool])]; drawOver(); }
function changeTip(by) { const v = tips[tool]; tips[tool] = clamp(r3(v + by * (v + by < 10 ? 1 : v + by < 50 ? 2 : 5)), 1, 500); panelsShown = ""; hoverTip(lastPoint); draw(); }

/* ---- lines by hand ---- */
/** A new line, or an end of the selected one redrawn when the line starts on it. */
function handLine(look) {
  return { down(p) {
    return trail(p, { show: pts => trailLine(pts, look().brush ? brushWidth(look()) : style.width, `stroke:${lineStyle().stroke.rgb || "#000"}`), done(pts, moved) {
      if (pts.length < 2) return draw(); const closed = pts.length > 8 && near(pts[0], pts[pts.length - 1], 12); if (closed) pts[pts.length - 1] = pts[0];
      const line2 = pts.length === 2 ? [corner(...pts[0]), corner(...pts[1])] : fitCurve(pts, (.4 + shapeSet.smooth / 14) / view.z); if (closed) { const end = line2.pop(); line2[0][2] = end[2]; line2[0][3] = end[3]; }
      const felt = pts.filter(q => q.press != null), press = look().brush?.kind === "nib" && felt.length > 3 ? Array.from({ length: 24 }, (_, i) => r3(clamp(.15 + 1.3 * felt[Math.round(i / 23 * (felt.length - 1))].press, .1, 1.5))) : undefined;
      const node = { id: newId(), type: "path", shape: [{ closed, p: line2.map(a => a.map(r3)) }], ...look(), ...(press ? { press } : {}) }; choose([node.id]); commit(withNew([node]));
    } });
  } };
}
TOOLS.free = handLine(lineStyle);
TOOLS.brush = handLine(() => ({ ...lineStyle(), ...(brushNow ? { brush: brushNow } : { cap: "round", join: "round" }) }));
TOOLS.blob = { hover: hoverTip, down(p) {
  const paint2 = style.stroke && !style.stroke.kind ? style.stroke : style.fill && !style.fill.kind ? style.fill : black(), width = tips.blob;
  return trail(p, { show: pts => [...trailLine(pts, width, `stroke:${paint2.rgb}`), tipRing(pts[pts.length - 1], width)], done: attempt(async pts => {
    const area = swell(boxOfPoints(pts), width / 2), same = pathsNear(area).filter(n => n.fill && !n.stroke && JSON.stringify(n.fill) === JSON.stringify(paint2)), r = await api("blob", { points: pts.map(q => [q[0], q[1]]), width, shapes: same.map(asked) }), used = new Set(r.used.map(i => same[i].id)), top = [...used].pop();
    const node = { ...(top ? find(top).node : { type: "path", opacity: 1 }), id: newId(), fill: paint2, stroke: null, rule: undefined, name: undefined, shape: r.shape }; delete node.rect;
    commit(top ? withLayers(remap(doc.layers, n => n.id === top ? node : used.has(n.id) ? null : n)) : withNew([node])); if (sel.size) choose([node.id]); draw();
  }) });
} };

/* ---- taking away ---- */
const wipe = attempt(async (nodes, order2) => {
  if (!nodes.length) return note(sel.size ? "The eraser changes only the selected paths. Nothing of them was touched." : "There is no path here. Text and pictures cannot be erased: turn text into outlines first.");
  const { left } = await api("erase", { shapes: nodes.map(asked), ...order2 }), map = new Map(); left.forEach((l, i) => { if (l) map.set(nodes[i].id, l); }); if (map.size) commit(piecesFor(map)); draw();
});
TOOLS.eraser = { hover: hoverTip, down(p, e) {
  if (e.altKey) { const box2 = q => [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[0], q[0]), Math.max(p[1], q[1])]; return { move(q) { extra = () => [outline(boxShape(box2(q), ONE), "wipe")]; drawOver(); }, up(q, moved) { extra = null; draw(); if (moved) wipe(pathsNear(box2(q)), { area: boxShape(box2(q), ONE) }); } }; }
  const width = tips.eraser; return trail(p, { show: pts => [...trailLine(pts, width, "stroke:var(--wipe);stroke-opacity:.55"), tipRing(pts[pts.length - 1], width)], done: pts => { draw(); wipe(pathsNear(swell(boxOfPoints(pts), width / 2)), { points: pts.map(q => [q[0], q[1]]), width }); } });
} };
TOOLS.knife = { down(p) { return trail(p, { show: pts => trailLine(pts, 1 / view.z, "stroke:#ff3bd0"), done: attempt(async pts => {
  draw(); if (pts.length < 2) return; const nodes = pathsNear(boxOfPoints(pts)).filter(n => n.fill || n.shape.every(s => s.closed)); if (!nodes.length) return note("Drag across a shape to cut it.");
  const line2 = pts.length === 2 ? [corner(...pts[0]), corner(...pts[1])] : fitCurve(pts, 1 / view.z), { left } = await api("knife", { shapes: nodes.map(asked), line: [{ closed: false, p: line2 }] }), map = new Map(); left.forEach((l, i) => { if (l) map.set(nodes[i].id, l); });
  if (!map.size) return note("The cut has to go through the whole shape."); if (!sel.size) choose([...map.keys()]); commit(piecesFor(map)); draw();
}) }); } };
/** The part of a selected path that the pointer went along: { n, s, from, to } in pieces and parts of a piece. */
function alongPath(pts) {
  let best = null; for (const n of picked()) if (n.type === "path") { const all = pts.map(q => closest(n.shape, q)).filter(c => c.d * view.z < 14); if (all.length > 1 && (!best || all.length > best.all.length)) best = { n, all }; } if (!best) return null;
  const s = best.all[0].s, places2 = best.all.filter(c => c.s === s).map(c => c.i + c.t), count = best.n.shape[s].p.length, closed = best.n.shape[s].closed; let from = places2[0], to = from, last = from;
  for (const v of places2) { let d = v - last; if (closed) { if (d > count / 2) d -= count; if (d < -count / 2) d += count; } to += d; last = v; } if (to < from) [from, to] = [to, from]; return { n: best.n, s, from, to: closed ? Math.min(to, from + count) : to };
}
const wrapAt = (v, n) => ((v % n) + n) % n;
/** A new anchor at each place. Gives the shape and the numbers of both anchors. */
function splitTwice(n, { s, from, to }) {
  const count = n.shape[s].p.length, one = v => ({ s, i: Math.floor(wrapAt(v, count)), t: clamp(wrapAt(v, count) % 1, 1e-3, 1 - 1e-3) }), a = one(from), b = one(to);
  const [high, low, highIsB] = b.i + b.t >= a.i + a.t ? [b, a, true] : [a, b, false]; let shape = splitAt(n.shape, high), low2 = low.i === high.i ? { ...low, t: Math.min(low.t / high.t, .999) } : low; shape = splitAt(shape, low2); const iLow = low.i + 1, iHigh = high.i + 2; return { shape, a: highIsB ? iLow : iHigh, b: highIsB ? iHigh : iLow };
}
const onSelected = done => ({ down(p, e) {
  if (!picked().some(n => n.type === "path")) { const id = hit(e); if (id && find(id).node.type === "path") { choose([id]); draw(); } else note("Choose a path first, then drag along it."); return; }
  return trail(p, { show: pts => trailLine(pts, 6 / view.z, "stroke:var(--on);stroke-opacity:.5"), done(pts) { draw(); const part = pts.length > 1 && alongPath(pts); part ? done(part) : note("Drag along the line of the selected path."); } });
} });
TOOLS.smooth = onSelected(({ n, s, from, to }) => {
  const { shape, a, b } = splitTwice(n, { s, from, to }), { p, closed } = shape[s], run = b > a ? p.slice(a, b + 1) : [...p.slice(a), ...p.slice(0, b + 1)]; if (run.length < 2) return;
  let pts = placesOf({ closed: false, p: run }, 6).map(q => [q.x, q.y]); const width = clamp(Math.round(pts.length / 12), 2, 12);
  for (let k = 0; k < 3; k++) pts = pts.map((q, i) => { const r = Math.min(width, i, pts.length - 1 - i); let x = 0, y = 0; for (let j = -r; j <= r; j++) { x += pts[i + j][0]; y += pts[i + j][1]; } return [x / (2 * r + 1), y / (2 * r + 1)]; });
  const fit = fitCurve(pts, (1 + shapeSet.smooth / 10) / view.z); fit[0][2] = run[0][2]; fit[0][3] = run[0][3]; fit[fit.length - 1][4] = run[run.length - 1][4]; fit[fit.length - 1][5] = run[run.length - 1][5];
  const next = b > a ? [...p.slice(0, a), ...fit, ...p.slice(b + 1)] : [...fit, ...p.slice(b + 1, a)]; commit(patched(new Set([n.id]), x => reshape(x, shape.map((y, i) => i === s ? { closed, p: next.map(v => v.map(r3)) } : y))));
});
TOOLS.patheraser = onSelected(({ n, s, from, to }) => {
  const count = n.shape[s].p.length, closed = n.shape[s].closed, open = p => p.map((q, i) => (i ? i === p.length - 1 ? [q[0], q[1], q[2], q[3], q[0], q[1]] : q : [q[0], q[1], q[0], q[1], q[4], q[5]]).map(r3));
  if (closed && to - from > count - .05) return remove(); const { shape, a, b } = splitTwice(n, { s, from: closed ? from : Math.max(from, .001), to: closed ? to : Math.min(to, count - 1.001) }), p = shape[s].p, rest = shape.filter((_, i) => i !== s);
  const parts2 = closed ? [b > a ? [...p.slice(b), ...p.slice(0, a + 1)] : p.slice(b, a + 1)] : [...(from > .02 ? [p.slice(0, a + 1)] : []), ...(to < count - 1.02 ? [p.slice(b)] : [])];
  const close = (q, w) => Math.hypot(q[0] - w[0], q[1] - w[1]) < .3, tidy = p => p.filter((q, i) => !(i === p.length - 2 && i && close(q, p[i + 1])) && !(i === 1 && i < p.length - 1 && close(q, p[0]))); // no crumbs where the cut met a point
  const made2 = parts2.map(tidy).filter(x => x.length > 2 || x.length > 1 && !close(x[0], x[1])).map(x => ({ closed: false, p: open(x) })); if (!made2.length && !rest.length) return remove(); commit(piecesFor(new Map([[n.id, [...made2.map(x => [x]), ...(rest.length ? [rest] : [])]]])));
});

/* ---- Shape Builder ---- */
let builder = null, asking = null;
/** The areas of the selected shapes. Asked for again after every change. */
async function buildAreas() {
  const nodes = chosenLeaves().filter(n => n.type === "path"), same = builder && builder.nodes.length === nodes.length && nodes.every((n, i) => n === builder.nodes[i]); if (same) return builder; if (!nodes.length) return builder = null;
  if (asking?.nodes.length === nodes.length && nodes.every((n, i) => n === asking.nodes[i])) return asking.then2; const job = { nodes }; asking = job;
  job.then2 = api("faces", { shapes: nodes.map(asked) }).then(r => { if (asking !== job) return builder; asking = null; return builder = { nodes, faces: r.faces.map(f => ({ ...f, path: new Path2D(pathData(f.shape)) })) }; }, e => { asking = null; note(e.message); return builder = null; }); return job.then2;
}
const testing = document.createElement("canvas").getContext("2d"), areaAt = p => builder?.faces.findIndex(f => testing.isPointInPath(f.path, p[0], p[1])) ?? -1;
const showAreas = (ids, away) => () => [...ids].map(i => outline(builder.faces[i].shape, away ? "area away" : "area"));
TOOLS.builder = {
  hover(p, e) { buildAreas().then(() => { if (tool !== "builder" || fingers) return; const i = areaAt(p); extra = i >= 0 ? showAreas([i], e.altKey) : null; drawOver(); }); },
  down(p, e) {
    if (!chosenLeaves().some(n => n.type === "path")) { const id = hit(e); if (id) { choose([meant(id).id]); draw(); } return note("Choose the shapes first, for example with the Selection tool. Then drag over the areas that belong together."); }
    const ids = new Set(), pts = [p], away = e.altKey, add = q => { const i = areaAt(q); if (i >= 0) ids.add(i); }, show = () => { extra = () => [...(builder ? showAreas(ids, away)() : []), ...trailLine(pts, 1.5 / view.z, "stroke:var(--on)")]; drawOver(); }; const first = buildAreas().then(() => { pts.forEach(add); show(); });
    return { move(q) { const l = pts[pts.length - 1], n = Math.ceil(Math.hypot(q[0] - l[0], q[1] - l[1]) * view.z / 3); for (let i = 1; i <= n; i++) { const w = [l[0] + (q[0] - l[0]) * i / n, l[1] + (q[1] - l[1]) * i / n]; pts.push(w); add(w); } show(); }, up: attempt(async () => { await first; extra = null; if (!builder || !ids.size) return draw(); await buildThem([...ids], away); }) };
  },
};
async function buildThem(ids, away) {
  const { nodes, faces } = builder, chosen2 = ids.map(i => faces[i]), r = await api("build", { shapes: nodes.map(asked), faces: chosen2.map(f => f.shape) });
  const look = nodes[chosen2.find(f => f.of.length)?.of.at(-1)] || { ...nodes[nodes.length - 1], ...fullStyle() }, owners = chosen2.flatMap(f => f.of), over = nodes[owners.length ? Math.max(...owners) : nodes.length - 1].id;
  const node = away ? null : reshape({ ...look, id: newId(), name: undefined, rule: undefined, brush: undefined }, r.shape), left = new Map(nodes.map((n, i) => [n.id, r.left[i]])), kept = [];
  const next = withLayers(remap(doc.layers, n => { if (!left.has(n.id)) return n; const l = left.get(n.id), rest = l === null ? n : l.length ? reshape({ ...n, rule: undefined }, l) : null; if (rest) kept.push(rest.id); return [...(rest ? [rest] : []), ...(node && n.id === over ? [node] : [])]; }));
  choose([...kept, ...(node ? [node.id] : [])]); builder = null; commit(next);
}

/* ---- Curvature: click for points, the curve finds its own way ---- */
const isCorner = a => a[2] === a[0] && a[3] === a[1] && a[4] === a[0] && a[5] === a[1];
/** Handles for a line that goes smoothly through its points. `hard` holds the numbers of the corners. */
function flowing(p, closed, hard = new Set()) {
  const n = p.length; return p.map((a, i) => { const b = p[closed ? (i + n - 1) % n : i - 1], c = p[closed ? (i + 1) % n : i + 1]; if (hard.has(i) || n < 3 || !b && !c) return corner(a[0], a[1]);
    if (!b || !c) { const q = b || c, far = p[b ? i - 2 : i + 2], x = (a[0] - (far[0] - q[0]) * .25 + q[0] * 2) / 3, y = (a[1] - (far[1] - q[1]) * .25 + q[1] * 2) / 3; return b ? [a[0], a[1], x, y, a[0], a[1]] : [a[0], a[1], a[0], a[1], x, y]; }
    const lb = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, lc = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1, ux = (a[0] - b[0]) / lb * lc + (c[0] - a[0]) / lc * lb, uy = (a[1] - b[1]) / lb * lc + (c[1] - a[1]) / lc * lb, d = Math.hypot(ux, uy) || 1; return [a[0], a[1], a[0] - ux / d * lb * .37, a[1] - uy / d * lb * .37, a[0] + ux / d * lc * .37, a[1] + uy / d * lc * .37]; });
}
const hardOnes = (p, more) => new Set(p.flatMap((a, i) => isCorner(a) && p.length > 2 && !(more?.has(i)) ? [i] : []));
function flowPath(n, s, change, soft) { const part = n.shape[s], { p, closed = part.closed, hard } = change(part.p, hardOnes(part.p, soft)); return reshape(n, n.shape.map((x, i) => i === s ? { closed, p: flowing(p, closed, hard).map(a => a.map(r3)) } : x)); }
let bow = null; // the line that is being made: { id, hard }
TOOLS.curvature = {
  down(p, e) {
    const a = e.target.dataset?.point, n = bow && find(bow.id)?.node;
    if (a) { const [id, s, i] = a.split(":").map((v, k) => k ? +v : v), node = find(id).node, last = node.shape[s].p.length - 1;
      if (bow?.id === id && i === 0 && last > 1 && !node.shape[s].closed) { const hard = bow.hard; bow = null; extra = null; return commit(patched(new Set([id]), x => flowPath(x, s, q => ({ p: q, closed: true, hard })))); }
      points.clear(); points.add(a); const before = doc, hard = bow?.id === id ? bow.hard : hardOnes(node.shape[s].p); draw();
      return { move(q) { doc = patched(new Set([id]), x => flowPath(x, s, old => ({ p: old.map((v, k) => k === i ? corner(...q) : v), hard })), before); draw(); }, up(q, moved) { if (moved) commit(doc, "", before); } }; }
    collectMarks(); p = snapPoint(p, e);
    if (n) { if (e.altKey) bow.hard.add(n.shape[0].p.length); return commit(patched(new Set([n.id]), x => flowPath(x, 0, q => ({ p: [...q, corner(...p)], hard: bow.hard })))); }
    for (const x of picked()) if (x.type === "path") { const c = closest(x.shape, p); if (c.d * view.z < 7) return commit(patched(new Set([x.id]), y => { const part = y.shape[c.s], hard = new Set([...hardOnes(part.p)].map(k => k > c.i ? k + 1 : k)); return flowPath(y, c.s, q => ({ p: [...q.slice(0, c.i + 1), corner(...p), ...q.slice(c.i + 1)], hard })); })); }
    const node = { id: newId(), type: "path", shape: [{ closed: false, p: [corner(...p.map(r3))] }], ...lineStyle() }; choose([node.id]); bow = { id: node.id, hard: new Set() }; commit(withNew([node]));
  },
  hover(p, e) { const n = bow && find(bow.id)?.node; if (!n) { extra = null; return; } const q = n.shape[0].p, ends = q.length > 2 && near(p, q[0]); p = ends ? q[0] : snapPoint(p, e); extra = () => [outline([{ closed: ends, p: flowing(ends ? q : [...q, corner(...p)], ends, bow?.hard) }], "soon")]; drawOver(); },
  twice(p, e) {
    const a = e.target.dataset?.point; if (!a) return; const [id, s, i] = a.split(":").map((v, k) => k ? +v : v), n = find(id)?.node; if (!n) return; const hard = bow?.id === id ? bow.hard : hardOnes(n.shape[s].p); hard.has(i) ? hard.delete(i) : hard.add(i);
    commit(patched(new Set([id]), x => flowPath(x, s, q => ({ p: q, hard }))));
  },
};
function endBow() { const n = bow && find(bow.id)?.node; bow = null; extra = null; if (n && n.shape[0].p.length < 2) { choose([]); return commit(withLayers(remap(doc.layers, x => x.id === n.id ? null : x))); } draw(); }

/* ---- the menu Path, and Pathfinder ---- */
const chosenPaths = () => { const p = chosenLeaves().filter(n => n.type === "path"); if (!p.length) note("Choose a path first."); return p; };
const pathfinder = attempt(async way => {
  const nodes = chosenLeaves().filter(n => n.type === "path"); if (nodes.length < 2) return note("Choose at least two shapes.");
  const { made: parts2 } = await api("pathfinder", { way, shapes: nodes.map(asked) }), look = (of, shape) => { const n = reshape({ ...nodes[of], id: newId(), name: undefined, rule: undefined }, shape); if (way === "outline") { const paint2 = n.fill || n.stroke; return { ...n, fill: null, stroke: paint2, width: 1, brush: undefined, dash: undefined }; } return way === "divide" || way === "minusBack" ? n : { ...n, stroke: null }; };
  const kids = parts2.map(p => look(p.of, p.shape)); gather(() => kids.length > 1 ? [{ id: newId(), type: "group", name: "Group", opacity: 1, children: kids }] : kids);
});
function changePaths(change) { const ids = new Set(chosenPaths().map(n => n.id)); if (ids.size) commit(patched(ids, change)); }
const morePoints = () => changePaths(n => reshape(n, n.shape.map(part => { let shape = [part]; for (let i = part.p.length - (part.closed ? 1 : 2); i >= 0; i--) shape = splitAt(shape, { s: 0, i, t: .5 }); return shape[0]; })));
/** Fewer points. Corners stay corners. */
function simpler(n, off, sharpest) {
  return reshape(n, n.shape.map(part => {
    const { p, closed } = part, m = p.length; if (m < 3) return part;
    const kink = p.map((a, i) => { const b = p[(i + m - 1) % m], c = p[(i + 1) % m]; if (!closed && (!i || i === m - 1)) return true; const x = isNear(a, a[2], a[3]) ? isNear(b, b[4], b[5]) ? b : [b[4], b[5]] : [a[2], a[3]], y = isNear(a, a[4], a[5]) ? isNear(c, c[2], c[3]) ? c : [c[2], c[3]] : [a[4], a[5]]; return Math.abs(bend(Math.atan2(a[1] - x[1], a[0] - x[0]), Math.atan2(y[1] - a[1], y[0] - a[0]))) > sharpest * Math.PI / 180; });
    let start = kink.indexOf(true); if (start < 0) start = 0; const line2 = closed ? [...p.slice(start), ...p.slice(0, start + 1)] : p, sharp = i => kink[(i + start) % m] || !i || i === line2.length - 1, out = []; let from = 0;
    for (let i = 1; i < line2.length; i++) if (sharp(i)) { const run = placesOf({ closed: false, p: line2.slice(from, i + 1) }, 8).map(q => [q.x, q.y]), fit = run.length > 2 ? fitCurve(run, off) : [corner(...line2[from]), corner(...line2[i])]; if (out.length) { const last = out[out.length - 1]; last[4] = fit[0][4]; last[5] = fit[0][5]; out.push(...fit.slice(1)); } else out.push(...fit); from = i; }
    if (closed) { const end = out.pop(); out[0][2] = end[2]; out[0][3] = end[3]; } return out.length > 1 && out.length < m ? { closed, p: out.map(a => a.map(r3)) } : part;
  }));
}
const isNear = (a, x, y) => Math.abs(a[0] - x) + Math.abs(a[1] - y) < 1e-3;
const countPoints = nodes => nodes.reduce((n, x) => n + x.shape.reduce((m, s) => m + s.p.length, 0), 0);
function simplifyDialog() {
  const nodes = chosenPaths(), ids = new Set(nodes.map(n => n.id)), before = countPoints(nodes); if (!nodes.length) return;
  formDialog("Simplify", [{ k: "off", label: "May move by", kind: "number", unit: "pt", min: .01, max: 100, value: .5 }, { k: "sharp", label: "Corner from", kind: "number", unit: "°", min: 1, max: 180, value: 30 }], v => { const next = patched(ids, n => simpler(n, v.off, v.sharp)); if (!$("asking").open) note(`${before} points before, ${countPoints(leavesOf(next.layers).filter(n => ids.has(n.id)))} now.`); return next; }, { preview: true });
}
function averageDialog() {
  const many = points.size > 1, nodes = chosenPaths(); if (!nodes.length) return;
  formDialog("Average", [{ k: "way", label: "Axis", kind: "select", options: { h: "Horizontal", v: "Vertical", both: "Both" }, value: "both" }], v => {
    const list = many ? pointList().map(({ id, s, i }) => find(id).node.shape[s].p[i]) : nodes.flatMap(n => n.shape.flatMap(s => s.p)), x = list.reduce((a, q) => a + q[0], 0) / list.length, y = list.reduce((a, q) => a + q[1], 0) / list.length, go = a => { const dx = v.way === "h" ? 0 : x - a[0], dy = v.way === "v" ? 0 : y - a[1]; return a.map((q, k) => r3(q + (k % 2 ? dy : dx))); };
    return many ? editPoints(go) : patched(new Set(nodes.map(n => n.id)), n => reshape(n, n.shape.map(s => ({ ...s, p: s.p.map(go) }))));
  }, { preview: true });
}
function offsetDialog() {
  const nodes = chosenPaths(); if (!nodes.length) return;
  formDialog("Offset Path", [{ k: "d", label: "Offset", kind: "number", unit: "size", value: 10 }, { k: "join", label: "Joins", kind: "select", options: { miter: "Miter", round: "Round", bevel: "Bevel" }, value: "miter" }, { k: "miter", label: "Miter limit", kind: "number", min: 1, value: 4 }], v => { attempt(async () => {
    if (!v.d) return; const { shapes } = await api("offset", { shapes: nodes.map(asked), distance: v.d, join: v.join, miter: v.miter }), twins = new Map(nodes.map((n, i) => [n.id, reshape({ ...n, id: newId(), name: undefined, rule: undefined }, shapes[i])]));
    commit(withLayers(remap(doc.layers, n => twins.has(n.id) ? v.d > 0 ? [twins.get(n.id), n] : [n, twins.get(n.id)] : n))); choose([...twins.values()].map(n => n.id)); draw();
  })(); });
}
/** The selected path cuts everything below it, like a cookie cutter. */
const divideBelow = attempt(async () => {
  const [cutter, more] = chosenPaths(); if (!cutter) return; if (more) return note("Choose only the one path that cuts."); const order2 = [...walk(doc.layers)].filter(n => n.type === "path" && !n.locked && n.visible !== false), below = order2.slice(0, order2.findIndex(n => n.id === cutter.id)).filter(n => touches(boxOf(n), boxOf(cutter)) && (n.fill || n.shape.every(s => s.closed)));
  if (!below.length) return note("There is nothing below this path."); const { left } = await api("knife", { shapes: below.map(asked), line: cutter.shape }), map = new Map([[cutter.id, []]]); left.forEach((l, i) => { if (l) map.set(below[i].id, l); }); if (map.size < 2) return note("This path does not cut through the shapes below it.");
  choose([...map.keys()]); commit(piecesFor(map)); draw();
});
function gridDialog() {
  const nodes = chosenPaths(); if (!nodes.length) return; const b = pickedBox();
  formDialog("Split Into Grid", [{ k: "rows", label: "Rows", kind: "number", whole: true, min: 1, max: 100, value: 2 }, { k: "rowGap", label: "Gutter between rows", kind: "number", unit: "size", min: 0, value: 12 }, { k: "cols", label: "Columns", kind: "number", whole: true, min: 1, max: 100, value: 2 }, { k: "colGap", label: "Gutter between columns", kind: "number", unit: "size", min: 0, value: 12 }], v => {
    const w = (b[2] - b[0] - v.colGap * (v.cols - 1)) / v.cols, h = (b[3] - b[1] - v.rowGap * (v.rows - 1)) / v.rows; if (w <= 0 || h <= 0) return null; const look = nodes[0], kids = Array.from({ length: v.rows * v.cols }, (_, i) => { const x = r3(b[0] + (i % v.cols) * (w + v.colGap)), y = r3(b[1] + Math.floor(i / v.cols) * (h + v.rowGap)); return { ...look, id: newId(), name: undefined, rect: { x, y, w: r3(w), h: r3(h), r: 0 }, shape: rectShape(x, y, r3(w), r3(h)) }; });
    const ids = new Set(nodes.map(n => n.id)); return withLayers(remap(doc.layers, n => n.id === look.id ? kids : ids.has(n.id) ? null : n));
  }, { preview: true });
}
function cleanDialog() {
  formDialog("Clean Up", [{ k: "stray", label: "Single points", kind: "tick", value: true }, { k: "clear", label: "Objects without fill and stroke", kind: "tick", value: true }, { k: "text", label: "Empty texts", kind: "tick", value: true }], v => {
    let count = 0; const gone = n => v.stray && n.type === "path" && n.shape.every(s => s.p.length < 2) || v.clear && n.type === "path" && !n.fill && !n.stroke || v.text && n.type === "text" && !n.text.trim(); const next = withLayers(remap(doc.layers, n => { if (n.children || !gone(n)) return n; count++; return null; })); if (!$("asking").open) { note(count ? `${count} objects are gone.` : "There was nothing to clean up."); for (const i of [...sel]) if (!find(i, next.layers)) sel.delete(i); } return next;
  });
}
/** Brush strokes become shapes that can be changed point by point. */
const expandBrush = attempt(async () => {
  const nodes = chosenLeaves().filter(n => n.brush); if (!nodes.length) return note("Choose a path with a brush first."); const map = new Map();
  for (const n of nodes) { const kids = flatBrush(n), ink = kids[kids.length - 1], clean = await api("combine", { way: "unite", shapes: [{ shape: ink.shape, rule: ink.rule }] }); kids[kids.length - 1] = { ...ink, rule: undefined, shape: clean.shape }; map.set(n.id, asGroup(n, kids.map(k => ({ ...k, id: newId() })))); }
  commit(withLayers(remap(doc.layers, n => map.get(n.id) || n))); choose([...map.values()].map(n => n.id)); draw();
});
function tipDialog() { formDialog(TOOL_NAMES[tool] + " Options", [{ k: "size", label: "Size", kind: "number", unit: "pt", min: .5, max: 500, value: tips[tool] }], v => { tips[tool] = v.size; panelsShown = ""; return null; }); }
