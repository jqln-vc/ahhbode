"use strict";
/* The tools. Each one gets { down, move, up, hover, key }, with the pointer in points of the drawing. */

let tool = "select", snap = true, pen = null, work = null, lastPoint = [0, 0];
/** How new shapes look. Follows the last color that was chosen. */
const style = { fill: { rgb: "#ffffff" }, stroke: { rgb: "#000000" }, width: 1, cap: "butt", join: "miter" };
const shapeSet = { sides: 5, inner: .45, smooth: 40 };
const lineStyle = () => ({ fill: null, stroke: style.stroke || (style.fill && !style.fill.kind ? style.fill : { rgb: "#000000" }), width: style.width, cap: style.cap, join: style.join, miter: 10, opacity: 1 });
const fullStyle = () => ({ fill: style.fill || (style.stroke ? null : { rgb: "#000000" }), stroke: style.stroke, width: style.width, cap: style.cap, join: style.join, miter: 10, opacity: 1 });

/** The selection tool used last. Holding Ctrl brings it back for a moment. */
let lastPick = "select";
function setTool(name) {
  if (name !== "pen") pen = null;
  if (!POINT_TOOLS.includes(name)) points.clear(); if (name !== tool) pivot = null; if (name === "select" || name === "points") lastPick = name;
  stopTyping(); extra = null; guides = []; tool = name;
  if (POINT_TOOLS.includes(name)) { const only = [...sel].flatMap(id => [...walk([find(id).node])].filter(n => n.type === "path").map(n => n.id)); if (only.length && only.length < 60) { sel.clear(); only.forEach(id => sel.add(id)); } }
  $("canvas").dataset.tool = name; draw();
}

/* ---- finding things under the pointer ---- */
function hit(e) {
  for (const [dx, dy] of [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3], [3, 3], [-3, -3], [3, -3], [-3, 3]]) { const t = document.elementFromPoint(e.clientX + dx, e.clientY + dy)?.closest?.("#art [data-id]"); if (t) return t.dataset.id; }
  return null;
}
/** The object that a click means: the whole group, or its part when the group is open. */
function meant(id) {
  const { node, trail } = find(id), line = [...trail, node], open = line.findIndex(n => n.id === inside);
  return open >= 0 ? line[open + 1] || line[open] : line[1] || line[0];
}
const near = (a, b, px = 8) => Math.hypot(a[0] - b[0], a[1] - b[1]) * view.z < px;
/** The closest place on a path: { s, i, t, d }. */
function closest(shape, p) {
  let best = { d: Infinity };
  for (const [s, i, a, b] of pieces(shape)) {
    const far = t => Math.hypot(bez(a[0], a[4], b[2], b[0], t) - p[0], bez(a[1], a[5], b[3], b[1], t) - p[1]);
    let t = 0, d = Infinity;
    for (let k = 0; k <= 20; k++) { const v = far(k / 20); if (v < d) { d = v; t = k / 20; } }
    for (let w = .05; w > .0005; w /= 2) for (const q of [t - w, t + w]) if (q >= 0 && q <= 1 && far(q) < d) { d = far(q); t = q; }
    if (d < best.d) best = { s, i, t, d };
  }
  return best;
}
/** A new anchor in the middle of a piece. The curve stays as it is. */
function splitAt(shape, { s, i, t }) {
  const p = shape[s].p.map(a => [...a]), a = p[i], b = p[(i + 1) % p.length], mid = (u, v) => [u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t];
  let c;
  if (straight(a, b)) c = corner(...mid(a, b));
  else { const p0 = [a[0], a[1]], p1 = [a[4], a[5]], p2 = [b[2], b[3]], p3 = [b[0], b[1]], q0 = mid(p0, p1), q1 = mid(p1, p2), q2 = mid(p2, p3), u = mid(q0, q1), v = mid(q1, q2), m = mid(u, v); a[4] = q0[0]; a[5] = q0[1]; b[2] = q2[0]; b[3] = q2[1]; c = [...m, ...u, ...v]; }
  p.splice(i + 1, 0, c.map(r3));
  return shape.map((x, n) => n === s ? { ...x, p } : x);
}
const reshape = (n, shape) => { const out = { ...n, shape }; delete out.rect; return out; };

/* ---- snapping ---- */
let marks = { x: [], y: [] };
function collectMarks(skip = new Set()) {
  const xs = [], ys = [], add = b => { if (b) { xs.push(b[0], (b[0] + b[2]) / 2, b[2]); ys.push(b[1], (b[1] + b[3]) / 2, b[3]); } };
  for (const b of doc.artboards) { add(boardBox(b)); if (showLines) for (const [x, w] of columnsOf(b)) { xs.push(x, x + w); ys.push(b.y + b.margin, b.y + b.h - b.margin); } }
  if (guidesShown) for (const [way, v] of doc.guides || []) (way === "x" ? xs : ys).push(v);
  for (const l of doc.layers) if (l.visible !== false) for (const n of l.children.slice(-400)) if (!skip.has(n.id) && n.visible !== false) add(boxOf(n));
  marks = { x: xs, y: ys };
}
function snapOne(way, values) {
  let best = null;
  if (snap) for (const v of values) for (const m of marks[way]) { const d = m - v; if (Math.abs(d) * view.z < 6 && (!best || Math.abs(d) < Math.abs(best[0]))) best = [d, m]; }
  if (best) guides.push([way, best[1]]);
  return best ? best[0] : 0;
}
function snapPoint(p, e) { guides = []; return e?.ctrlKey ? p : [p[0] + snapOne("x", [p[0]]), p[1] + snapOne("y", [p[1]])]; }
/** With Shift, lines go in steps of 45 degrees. */
function steady(from, p) { const a = Math.round(Math.atan2(p[1] - from[1], p[0] - from[0]) / (Math.PI / 4)) * Math.PI / 4, d = Math.hypot(p[0] - from[0], p[1] - from[1]); return [from[0] + Math.cos(a) * d, from[1] + Math.sin(a) * d]; }

function marquee(from, e, choose) {
  const box = p => [Math.min(from[0], p[0]), Math.min(from[1], p[1]), Math.max(from[0], p[0]), Math.max(from[1], p[1])], before = new Set(e.shiftKey ? [...sel] : []), pts = new Set(e.shiftKey ? [...points] : []);
  extra = null;
  return { move(p) { const b = box(p); extra = () => [outline(boxShape(b, ONE), "marquee")]; choose(b, before, pts); drawOver(); }, up(p, moved) { if (!moved) choose([...from, ...from], before, pts); extra = null; draw(); } };
}
const touches = (a, b) => a && a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];

/** Rotate, reflect, and scale: a click sets the center, dragging does the work, Alt makes a copy. */
function byPivot(matrixOf) {
  return { down(p, e) {
    if (!sel.size) { const id = hit(e); if (!id) return; choose([meant(id).id]); adoptStyle(); return draw(); }
    const before = doc, center = middle(), was = [...sel]; let m = null, twin = false;
    return { move(q, ev) { m = matrixOf(q, p, center, ev); twin = ev.altKey; doc = before; choose(was); doc = transformed(m, twin); if (twin) choose(transformed.twins); draw(); }, up(q, moved) { if (moved && m) { again = { m, copy: twin }; if (pivot && !twin) pivot = center; commit(doc, "", before); } else { pivot = snapPoint(p, e); guides = []; draw(); } } };
  } };
}
/** Cuts a path open. An open path becomes two. */
function cutPath(n, c) {
  let shape = n.shape, i = c.t < .02 ? c.i : c.t > .98 ? (c.i + 1) % shape[c.s].p.length : -1; if (i < 0) { shape = splitAt(shape, c); i = c.i + 1; }
  const { p, closed } = shape[c.s], rest = shape.filter((_, k) => k !== c.s), end = a => [a[0], a[1], a[2], a[3], a[0], a[1]], start = a => [a[0], a[1], a[0], a[1], a[4], a[5]];
  if (closed) { const line = [...p.slice(i), ...p.slice(0, i)]; commit(patched(new Set([n.id]), x => reshape(x, [{ closed: false, p: [start(line[0]), ...line.slice(1), end(line[0])] }, ...rest]))); choose([n.id]); points.add(`${n.id}:0:0`); return draw(); }
  if (!i || i === p.length - 1) return note("This is the end of the path."); const twin = { ...n, id: newId(), shape: [{ closed: false, p: [start(p[i]), ...p.slice(i + 1)] }] }; delete twin.rect;
  commit(withLayers(remap(doc.layers, x => x.id === n.id ? [reshape(x, [{ closed: false, p: [...p.slice(0, i), end(p[i])] }, ...rest]), twin] : x))); choose([twin.id]); draw();
}
/** Drag one of the rings in a rectangle: all its corners become round. */
function rounding([rx, ry]) {
  const before = doc, id = [...sel][0], { x, y, w, h } = find(id).node.rect;
  return { move(p) { const d = Math.min(rx ? x + w - p[0] : p[0] - x, ry ? y + h - p[1] : p[1] - y); doc = patched(new Set([id]), n => withCorner(n, d * view.z < 6 ? 0 : d), before); draw(); }, up(p, moved) { if (moved) commit(doc, "", before); } };
}
const TOOLS = {
  select: {
    down(p, e) {
      const grip = e.target.dataset?.grip, round = e.target.dataset?.round, pulled = e.target.dataset?.guide;
      if (pulled != null) return pullGuide(doc.guides[pulled][0], +pulled, e); if (round) return rounding(round.split(",").map(Number));
      if (grip) return grip === "turn" ? turning(p) : stretching(p, grip.split(",").map(Number));
      const id = hit(e);
      if (!id) { if (!e.shiftKey) sel.clear(); inside = null; return marquee(p, e, (b, before) => { sel.clear(); before.forEach(i => sel.add(i)); if (b[0] !== b[2]) for (const l of doc.layers) if (!l.locked && l.visible !== false) for (const n of l.children) if (!n.locked && n.visible !== false && touches(boxOf(n), b)) sel.add(n.id); }); }
      if (inside && !find(id).trail.some(n => n.id === inside)) inside = null;
      const what = meant(id);
      if (e.shiftKey) { sel.has(what.id) ? sel.delete(what.id) : sel.add(what.id); if (!sel.has(what.id)) return draw(); }
      else if (!sel.has(what.id)) { sel.clear(); sel.add(what.id); }
      adoptStyle(); draw();
      return moving(p, e.altKey);
    },
    twice(p, e) { const id = hit(e); if (!id) return; const what = meant(id); if (what.type === "text") { setTool("text"); return startTyping(what.id, p); } if (what.children) { inside = what.id; sel.clear(); sel.add(meant(id).id); draw(); } else if (what.type === "path") setTool("points"); },
  },
  points: {
    down(p, e) {
      const h = e.target.dataset?.handle, a = e.target.dataset?.point, round = e.target.dataset?.round, pulled = e.target.dataset?.guide;
      if (pulled != null) return pullGuide(doc.guides[pulled][0], +pulled, e); if (round) return rounding(round.split(",").map(Number));
      if (h) return bending(h, e.altKey);
      if (a) { if (e.shiftKey && points.has(a)) { points.delete(a); return drawOver(); } if (!points.has(a) && !e.shiftKey) points.clear(); points.add(a); draw(); return movingPoints(p); }
      const id = hit(e), node = id && find(id).node;
      if (node?.type === "path") {
        const c = closest(node.shape, p), n = node.shape[c.s].p.length;
        if (!sel.has(id) && !e.shiftKey) { sel.clear(); points.clear(); }
        const was = sel.has(id); sel.add(id); adoptStyle();
        if (c.d * view.z < 7 && was) { if (!e.shiftKey) points.clear(); points.add(`${id}:${c.s}:${c.i}`); points.add(`${id}:${c.s}:${(c.i + 1) % n}`); }
        else { points.clear(); node.shape.forEach((s, si) => s.p.forEach((_, i) => points.add(`${id}:${si}:${i}`))); }
        draw(); return movingPoints(p);
      }
      if (node) { sel.clear(); points.clear(); sel.add(id); draw(); return moving(p); }
      return marquee(p, e, (b, before, pts) => { points.clear(); pts.forEach(i => points.add(i)); if (b[0] === b[2] && !e.shiftKey) sel.clear(); for (const n of picked()) if (n.type === "path") n.shape.forEach((s, si) => s.p.forEach((a, i) => { if (touches([a[0], a[1], a[0], a[1]], b)) points.add(`${n.id}:${si}:${i}`); })); });
    },
    twice(p, e) {
      const a = e.target.dataset?.point; if (a) { points.clear(); points.add(a); return toggleSmooth(); }
      const id = hit(e), node = id && find(id).node; if (node?.type === "text") { setTool("text"); return startTyping(id, p); } if (node?.type !== "path") return;
      const c = closest(node.shape, p); if (c.d * view.z > 9) return;
      points.clear(); points.add(`${id}:${c.s}:${c.i + 1}`); commit(patched(new Set([id]), n => reshape(n, splitAt(n.shape, c))));
    },
  },
  pen: {
    down(p, e) {
      const a = e.target.dataset?.point;
      if (pen && find(pen.id)) {
        const n = find(pen.id).node, part = n.shape[pen.s], first = part.p[0], last = part.p[part.p.length - 1];
        if (part.p.length > 1 && near(p, first)) { commit(patched(new Set([n.id]), x => reshape(x, x.shape.map((s, i) => i === pen.s ? { ...s, closed: true } : s)))); return pulling(n.id, pen.s, 0, () => { pen = null; extra = null; }); }
        p = e.shiftKey ? steady(last, p) : snapPoint(p, e);
        commit(patched(new Set([n.id]), x => reshape(x, x.shape.map((s, i) => i === pen.s ? { ...s, p: [...s.p, corner(...p.map(r3))] } : s))));
        return pulling(n.id, pen.s, part.p.length);
      }
      for (const n of picked()) if (n.type === "path") {
        for (let s = 0; s < n.shape.length; s++) { const { p: q, closed } = n.shape[s]; if (closed) continue; for (const end of [0, q.length - 1]) if (near(p, q[end])) { // go on drawing at a free end
          if (!end && q.length > 1) commit(patched(new Set([n.id]), x => reshape(x, x.shape.map((y, i) => i === s ? { ...y, p: [...y.p].reverse().map(v => [v[0], v[1], v[4], v[5], v[2], v[3]]) } : y))));
          pen = { id: n.id, s }; return draw(); } }
        if (a) return removePoints(new Set([a]));
        const c = closest(n.shape, p); if (c.d * view.z < 6) return commit(patched(new Set([n.id]), x => reshape(x, splitAt(x.shape, c))));
      }
      collectMarks(); p = snapPoint(p, e);
      const node = { id: newId(), type: "path", shape: [{ closed: false, p: [corner(...p.map(r3))] }], ...lineStyle() };
      sel.clear(); sel.add(node.id); points.clear(); commit(withNew([node])); pen = { id: node.id, s: 0 };
      return pulling(node.id, 0, 0);
    },
    hover(p, e) {
      if (!pen || !find(pen.id)) { extra = null; return; }
      const q = find(pen.id).node.shape[pen.s].p, a = q[q.length - 1], ends = q.length > 1 && near(p, q[0]);
      p = ends ? q[0] : e.shiftKey ? steady(a, p) : snapPoint(p, e);
      extra = () => [outline([{ closed: false, p: [[...a], corner(p[0], p[1])] }], "soon"), ...(ends ? [svg("circle", { cx: toScreen(...p)[0], cy: toScreen(...p)[1], r: 9, class: "soon" })] : [])]; drawOver();
    },
  },
  free: {
    down(p, e) {
      const pts = [p];
      extra = () => [svg("polyline", { points: pts.map(q => toScreen(...q).join(",")).join(" "), class: "ink", style: `stroke:${lineStyle().stroke.rgb || "#000"};stroke-width:${Math.max(1, style.width * view.z)}` })];
      return { move(q, ev) { for (const c of ev.getCoalescedEvents?.() || [ev]) { const w = toWorld(c); if (Math.hypot(w[0] - pts[pts.length - 1][0], w[1] - pts[pts.length - 1][1]) * view.z > 1.5) pts.push(w); } drawOver(); },
        up() { extra = null; if (pts.length < 3) return draw(); const closed = pts.length > 8 && near(pts[0], pts[pts.length - 1], 12); if (closed) pts[pts.length - 1] = pts[0];
          const line = fitCurve(pts, (.4 + shapeSet.smooth / 14) / view.z); if (closed) { const end = line.pop(); line[0][2] = end[2]; line[0][3] = end[3]; }
          const node = { id: newId(), type: "path", shape: [{ closed, p: line.map(a => a.map(r3)) }], ...lineStyle() }; sel.clear(); sel.add(node.id); commit(withNew([node])); } };
    },
  },
  text: {
    twice(p) { if (typing) wordAt(letterAt(p)); },
    down(p, e) {
      const id = hit(e); if (id && find(id).node.type === "text") { sel.clear(); sel.add(id); draw();
        if (typing === id) { const a = letterAt(p); $("typing").focus(); markLetters(a, a); return { move(q) { markLetters(a, letterAt(q)); } }; }
        startTyping(id, p); return; }
      if (typing) return stopTyping();
      collectMarks(); const from = snapPoint(p, e);
      return { move(q) { const b = [Math.min(from[0], q[0]), Math.min(from[1], q[1]), Math.max(from[0], q[0]), Math.max(from[1], q[1])]; extra = () => [outline(boxShape(b, ONE), "marquee")]; drawOver(); },
        up(q, moved) { extra = null; guides = []; const wide = Math.abs(q[0] - from[0]), size = textStyle.size; moved && wide > 10 ? newText(Math.min(from[0], q[0]), Math.min(from[1], q[1]) + size, wide) : newText(from[0], from[1]); } };
    },
  },
  gradient: {
    down(p) {
      const before = doc, ids = new Set(picked().filter(n => n.type === "path" || n.type === "text").map(n => n.id));
      if (!ids.size) return note("Choose a shape first, then drag over it to place the gradient.");
      return { move(q, e) { if (e.shiftKey) q = steady(p, q); doc = patched(ids, n => { const old = n.fill?.kind ? n.fill : gradientOver([0, 0, 1, 1], n.fill || { rgb: "#ffffff" }, { rgb: mix((n.fill || { rgb: "#ffffff" }).rgb, "#ffffff", .15) });
        return { ...n, fill: { ...old, m: ONE, p: old.kind === "linear" ? [...p, ...q] : [...p, Math.max(Math.hypot(q[0] - p[0], q[1] - p[1]), .1), ...p] } }; }, before); draw(); }, up() { commit(doc, "", before); } };
    },
  },
  dropper: {
    down(p, e) { const id = hit(e), n = id && find(id).node; if (!n || n.type === "image") return; const look = { fill: n.fill, stroke: n.stroke, width: n.width || 1, cap: n.cap, join: n.join, dash: n.dash };
      Object.assign(style, { fill: n.fill, stroke: n.stroke, width: n.width || style.width }); if (sel.size) restyle(look); else draw(); },
  },
  addpoint: { down(p, e) { for (const n of picked()) if (n.type === "path") { const c = closest(n.shape, p); if (c.d * view.z < 8) { points.clear(); points.add(`${n.id}:${c.s}:${c.i + 1}`); return commit(patched(new Set([n.id]), x => reshape(x, splitAt(x.shape, c)))); } } const id = hit(e), n = id && find(id).node; if (n?.type === "path") { choose([id]); adoptStyle(); draw(); } } },
  delpoint: { down(p, e) { const a = e.target.dataset?.point; if (a) return removePoints(new Set([a])); const id = hit(e), n = id && find(id).node; if (n?.type === "path") { choose([id]); adoptStyle(); draw(); } } },
  convert: {
    down(p, e) {
      const h = e.target.dataset?.handle, a = e.target.dataset?.point; if (h) return bending(h, true);
      if (!a) { const id = hit(e), n = id && find(id).node; if (n?.type === "path") { choose([id]); adoptStyle(); draw(); } return; }
      const [id, s, i] = a.split(":"); points.clear(); points.add(a); commit(editPoints(q => corner(q[0], q[1]))); return pulling(id, +s, +i);
    },
  },
  scissors: {
    down(p, e) {
      const id = hit(e), nodes = [...(id && find(id).node.type === "path" ? [find(id).node] : []), ...picked().filter(n => n.type === "path")];
      for (const n of nodes) { const c = closest(n.shape, p); if (c.d * view.z < 8) return cutPath(n, c); } if (nodes[0] && !sel.has(nodes[0].id)) { choose([nodes[0].id]); return draw(); } note("Click on the line of a path.");
    },
  },
  rotate: byPivot((p, from, [x, y], e) => { let a = Math.atan2(p[1] - y, p[0] - x) - Math.atan2(from[1] - y, from[0] - x); if (e.shiftKey) a = Math.round(a / (Math.PI / 4)) * Math.PI / 4; return around(turn(a), x, y); }),
  reflect: byPivot((p, from, [x, y], e) => { let a = Math.atan2(p[1] - y, p[0] - x); if (e.shiftKey) a = Math.round(a / (Math.PI / 4)) * Math.PI / 4; return around(mirror(a), x, y); }),
  scale: byPivot((p, from, [x, y], e) => { const part = i => { const a = from[i] - [x, y][i], v = Math.abs(a) * view.z < 4 ? 1 : (p[i] - [x, y][i]) / a; return Math.abs(v) < .002 ? .002 : v; }; let [sx, sy] = [part(0), part(1)]; if (e.shiftKey) sx = sy = Math.abs(sx) > Math.abs(sy) ? sx : sy; return around([sx, 0, 0, sy, 0, 0], x, y); }),
  page: {
    down(p, e) {
      const grip = e.target.dataset?.page?.split(",").map(Number), before = doc;
      if (!grip) { const b = [...doc.artboards].reverse().find(b => p[0] >= b.x && p[0] <= b.x + b.w && p[1] >= b.y && p[1] <= b.y + b.h); if (!b) return; boardId = b.id; draw(); }
      const b = board(), own = new Set(); // what lies on the page moves with it
      if (!grip) for (const l of doc.layers) for (const n of l.children) { const q = boxOf(n); if (q && (q[0] + q[2]) / 2 >= b.x && (q[0] + q[2]) / 2 <= b.x + b.w && (q[1] + q[3]) / 2 >= b.y && (q[1] + q[3]) / 2 <= b.y + b.h) own.add(n.id); }
      return { move(q) { const dx = q[0] - p[0], dy = q[1] - p[1], next = grip ? { ...b, w: Math.max(10, Math.round(b.w + (grip[0] === 1 ? dx : 0))), h: Math.max(10, Math.round(b.h + (grip[1] === 1 ? dy : 0))) } : { ...b, x: Math.round(b.x + dx), y: Math.round(b.y + dy) };
        const m = shift(next.x - b.x, next.y - b.y); doc = { ...patched(own, n => moveNode(n, m), before), artboards: before.artboards.map(x => x.id === b.id ? next : x) }; draw(); }, up() { commit(doc, "", before); } };
    },
  },
};
/** Shapes that are drawn by dragging. */
const dragShape = make => ({ down(p, e) {
  collectMarks(); const from = snapPoint(p, e), id = newId(), before = doc; let some = false;
  const build = (a, b, ev) => { let w = b[0] - a[0], h = b[1] - a[1]; if (ev?.shiftKey) { const s = Math.max(Math.abs(w), Math.abs(h)); w = s * (Math.sign(w) || 1); h = s * (Math.sign(h) || 1); } let x = a[0], y = a[1]; if (ev?.altKey) { x -= w; y -= h; w *= 2; h *= 2; } return make(Math.min(x, x + w), Math.min(y, y + h), Math.abs(w), Math.abs(h), a, ev); };
  const show = shape => { doc = before; const node = { id, type: "path", ...(tool === "line" ? lineStyle() : fullStyle()), ...shape }; sel.clear(); sel.add(id); doc = withNew([node]); };
  return { move(q, ev) { q = snapPoint(q, ev); show(tool === "line" ? { shape: [{ closed: false, p: [corner(...from), corner(...(ev.shiftKey ? steady(from, q) : q))] }] } : build(from, q, ev)); some = true; draw(); },
    up(q, moved) { guides = []; if (!moved && !some) return shapeDialog(tool, from); commit(doc, "", before); } };
} });
TOOLS.rect = dragShape((x, y, w, h) => ({ rect: { x: r3(x), y: r3(y), w: r3(w), h: r3(h), r: 0 }, shape: rectShape(r3(x), r3(y), r3(w), r3(h)) }));
TOOLS.ellipse = dragShape((x, y, w, h) => ({ shape: ellipseShape(x, y, w, h) }));
TOOLS.round = dragShape((x, y, w, h) => { const r = r3(Math.min(lastShape.r, w / 2, h / 2)); return { rect: { x: r3(x), y: r3(y), w: r3(w), h: r3(h), r }, shape: rectShape(r3(x), r3(y), r3(w), r3(h), r) }; });
/** Polygon and star grow from their center and turn with the pointer. */
const dragStar = { down(p, e) {
  collectMarks(); const from = snapPoint(p, e), id = newId(), before = doc; guides = []; let some = false, last = null;
  const show = (q, ev) => { last = [q, ev]; const r = Math.max(Math.hypot(q[0] - from[0], q[1] - from[1]), .1), a = ev.shiftKey ? -Math.PI / 2 : Math.atan2(q[1] - from[1], q[0] - from[0]); doc = before; choose([id]); doc = withNew([{ id, type: "path", ...fullStyle(), shape: starShape(from[0], from[1], r, shapeSet.sides, tool === "star" ? shapeSet.inner : 1, a).map(s => ({ ...s, p: s.p.map(v => v.map(r3)) })) }]); some = true; draw(); };
  return { move: show, key(k) { if (last && (k === "ArrowUp" || k === "ArrowDown")) { shapeSet.sides = clamp(shapeSet.sides + (k === "ArrowUp" ? 1 : -1), 3, 60); show(...last); } }, up(q, moved) { if (!moved && !some) return shapeDialog(tool, from); commit(doc, "", before); } };
} };
TOOLS.polygon = TOOLS.star = dragStar;
TOOLS.line = dragShape(() => ({}));

/* ---- what dragging does ---- */
function moving(from, copy) {
  const origin = doc; let before = doc, ids = new Set(sel), start = pickedBox(), copied = false;
  if (picked().some(n => n.locked)) return;
  collectMarks(ids);
  return { move(p, e) {
    if (!start) return;
    if (copy && !copied) { copied = true; const names = new Map(), twins = picked().map(n => { const c = fresh(n); names.set(n.id, c); return c; }); before = { ...before, layers: remap(before.layers, n => names.has(n.id) ? [n, names.get(n.id)] : n) }; ids = new Set(twins.map(n => n.id)); sel.clear(); ids.forEach(i => sel.add(i)); }
    if (e.shiftKey) p = steady(from, p);
    let dx = p[0] - from[0], dy = p[1] - from[1]; guides = [];
    if (!e.ctrlKey) { dx += snapOne("x", [start[0] + dx, (start[0] + start[2]) / 2 + dx, start[2] + dx]); dy += snapOne("y", [start[1] + dy, (start[1] + start[3]) / 2 + dy, start[3] + dy]); }
    doc = patched(ids, n => moveNode(n, shift(r3(dx), r3(dy))), before); draw();
    again = { m: shift(r3(dx), r3(dy)), copy };
  }, up(p, moved) { guides = []; if (moved) commit(doc, "", origin); else draw(); } };
}
function stretching(from, [gx, gy]) {
  const before = doc, ids = new Set(sel), b = pickedBox(), nodes = picked(), keepShape = nodes.every(n => n.type === "text" || n.type === "image"), frameText = nodes.length === 1 && nodes[0].type === "text" && gy === .5 && !nodes[0].m[1] ? nodes[0] : null;
  collectMarks(ids);
  return { move(p, e) {
    p = snapPoint(p, e);
    if (frameText) { const w = Math.max(20, (gx === 1 ? p[0] - b[0] : b[2] - p[0]) / scaleOf(frameText.m)); extra = () => [outline(boxShape(gx === 1 ? [b[0], b[1], p[0], b[3]] : [p[0], b[1], b[2], b[3]], ONE), "marquee")]; frameText.next = w; return drawOver(); }
    const w = b[2] - b[0], h = b[3] - b[1], mid = e.altKey, ox = mid ? (b[0] + b[2]) / 2 : gx === 0 ? b[2] : b[0], oy = mid ? (b[1] + b[3]) / 2 : gy === 0 ? b[3] : b[1];
    let sx = gx === .5 || !w ? 1 : (p[0] - ox) / ((gx === 0 ? b[0] : b[2]) - ox), sy = gy === .5 || !h ? 1 : (p[1] - oy) / ((gy === 0 ? b[1] : b[3]) - oy);
    if (gx !== .5 && gy !== .5 && e.shiftKey !== keepShape) { const s = Math.max(Math.abs(sx), Math.abs(sy)); sx = s * Math.sign(sx || 1); sy = s * Math.sign(sy || 1); }
    if (Math.abs(sx) < .002) sx = .002; if (Math.abs(sy) < .002) sy = .002;
    const m = around([sx, 0, 0, sy, 0, 0], ox, oy); doc = patched(ids, n => moveNode(n, m), before); again = { m }; draw();
  }, up(p, moved) { guides = []; extra = null; if (frameText) { const w = frameText.next; delete frameText.next; if (w) retype(frameText.id, { wrap: r3(w), ...(gx === 0 ? { m: [...frameText.m.slice(0, 4), p[0], frameText.m[5]] } : !frameText.wrap ? { m: [...frameText.m.slice(0, 4), b[0], frameText.m[5]] } : {}) }); return draw(); } if (moved) commit(doc, "", before); } };
}
function turning(from) {
  const before = doc, ids = new Set(sel), b = pickedBox(), cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2, start = Math.atan2(from[1] - cy, from[0] - cx);
  return { move(p, e) { let a = Math.atan2(p[1] - cy, p[0] - cx) - start; if (e.shiftKey) a = Math.round(a / (Math.PI / 12)) * Math.PI / 12; const m = around(turn(a), cx, cy); again = { m }; doc = patched(ids, n => moveNode(n, m), before); draw(); }, up(p, moved) { if (moved) commit(doc, "", before); } };
}
const pointList = () => [...points].map(k => { const [id, s, i] = k.split(":"); return { id, s: +s, i: +i }; });
/** Change selected anchors: change(anchor, part, index) gives the new anchor. */
function editPoints(change, from = doc) {
  const want = new Map(); for (const { id, s, i } of pointList()) { if (!want.has(id)) want.set(id, new Map()); const m = want.get(id); if (!m.has(s)) m.set(s, new Set()); m.get(s).add(i); }
  return patched(new Set(want.keys()), n => reshape(n, n.shape.map((part, s) => want.get(n.id).has(s) ? { ...part, p: part.p.map((a, i) => want.get(n.id).get(s).has(i) ? change(a, part, i).map(r3) : a) } : part)), from);
}
function movingPoints(from) {
  const before = doc; collectMarks(sel);
  const { id, s, i } = pointList()[0] || {}, a = points.size === 1 ? find(id).node.shape[s].p[i] : null;
  return { move(p, e) { if (e.shiftKey) p = steady(from, p); let dx = p[0] - from[0], dy = p[1] - from[1]; guides = []; if (a && !e.ctrlKey) { dx += snapOne("x", [a[0] + dx]); dy += snapOne("y", [a[1] + dy]); }
    doc = editPoints(q => q.map((v, k) => v + (k % 2 ? dy : dx)), before); draw(); }, up(p, moved) { guides = []; if (moved) commit(doc, "", before); else draw(); } };
}
/** Drag a handle. The other one stays in line, unless Alt is held or it stood at an angle already. */
function bending(name, alone) {
  const [id, s, i, h] = name.split(":").map((v, n) => n ? +v : v), before = doc, a = find(id).node.shape[s].p[i], o = h === 2 ? 4 : 2;
  const la = Math.hypot(a[h] - a[0], a[h + 1] - a[1]), lb = Math.hypot(a[o] - a[0], a[o + 1] - a[1]), line = lb > .01 && Math.abs((a[h] - a[0]) * (a[o + 1] - a[1]) - (a[h + 1] - a[1]) * (a[o] - a[0])) < .02 * la * lb;
  return { move(p, e) { if (e.shiftKey) p = steady(a, p); const q = [...a]; q[h] = p[0]; q[h + 1] = p[1]; if (line && !alone && !e.altKey) { const d = Math.hypot(p[0] - a[0], p[1] - a[1]) || 1; q[o] = a[0] - (p[0] - a[0]) / d * lb; q[o + 1] = a[1] - (p[1] - a[1]) / d * lb; }
    doc = patched(new Set([id]), n => reshape(n, n.shape.map((part, k) => k === s ? { ...part, p: part.p.map((v, j) => j === i ? q.map(r3) : v) } : part)), before); draw(); }, up(p, moved) { if (moved) commit(doc, "", before); } };
}
/** After placing an anchor with the pen, dragging pulls its handles out. */
function pulling(id, s, i, done) {
  const base = doc;
  return { move(p, e) { const a = base && find(id, base.layers).node.shape[s].p[i]; if (e.shiftKey) p = steady(a, p);
    doc = patched(new Set([id]), n => reshape(n, n.shape.map((part, k) => k === s ? { ...part, p: part.p.map((v, j) => j === i ? [a[0], a[1], e.altKey ? a[2] : 2 * a[0] - p[0], e.altKey ? a[3] : 2 * a[1] - p[1], done ? a[4] : p[0], done ? a[5] : p[1]].map(r3) : v) } : part)), base); draw(); },
    up() { done?.(); guides = []; changed(); draw(); } };
}

/* ---- freehand lines become smooth curves ----
   Philip J. Schneider, "An Algorithm for Automatically Fitting Digitized Curves", Graphics Gems, 1990. */
function fitCurve(pts, error) {
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1]], unit = v => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l]; }, dot = (a, b) => a[0] * b[0] + a[1] * b[1];
  const out = [corner(...pts[0])];
  const reach = (i, dir) => { let j = i + dir; while (pts[j + dir] && Math.hypot(...sub(pts[j], pts[i])) < error * 2 && Math.abs(j - i) < 4) j += dir; return unit(sub(pts[j], pts[i])); };
  function fit(first, last, t1, t2) {
    const p0 = pts[first], p3 = pts[last], n = last - first + 1, put = (a, b) => { const prev = out[out.length - 1]; prev[4] = a[0]; prev[5] = a[1]; out.push([p3[0], p3[1], b[0], b[1], p3[0], p3[1]]); };
    if (n === 2) { const d = Math.hypot(...sub(p3, p0)) / 3; return put([p0[0] + t1[0] * d, p0[1] + t1[1] * d], [p3[0] + t2[0] * d, p3[1] + t2[1] * d]); }
    let u = [0]; for (let i = first + 1; i <= last; i++) u.push(u[u.length - 1] + Math.hypot(...sub(pts[i], pts[i - 1]))); u = u.map(v => v / u[u.length - 1]);
    let worst, split, c1, c2;
    for (let round = 0; round < 5; round++) {
      let c00 = 0, c01 = 0, c11 = 0, x0 = 0, x1 = 0;
      for (let i = 0; i < n; i++) { const t = u[i], s = 1 - t, b0 = s * s * s, b1 = 3 * s * s * t, b2 = 3 * s * t * t, b3 = t * t * t, a1 = [t1[0] * b1, t1[1] * b1], a2 = [t2[0] * b2, t2[1] * b2], q = pts[first + i], rest = [q[0] - p0[0] * (b0 + b1) - p3[0] * (b2 + b3), q[1] - p0[1] * (b0 + b1) - p3[1] * (b2 + b3)];
        c00 += dot(a1, a1); c01 += dot(a1, a2); c11 += dot(a2, a2); x0 += dot(a1, rest); x1 += dot(a2, rest); }
      const det = c00 * c11 - c01 * c01, len = Math.hypot(...sub(p3, p0)); let l1 = det ? (x0 * c11 - x1 * c01) / det : 0, l2 = det ? (c00 * x1 - c01 * x0) / det : 0;
      if (l1 < 1e-6 * len || l2 < 1e-6 * len) l1 = l2 = len / 3;
      c1 = [p0[0] + t1[0] * l1, p0[1] + t1[1] * l1]; c2 = [p3[0] + t2[0] * l2, p3[1] + t2[1] * l2];
      worst = 0; split = first + (n >> 1);
      for (let i = 1; i < n - 1; i++) { const q = pts[first + i], d = (bez(p0[0], c1[0], c2[0], p3[0], u[i]) - q[0]) ** 2 + (bez(p0[1], c1[1], c2[1], p3[1], u[i]) - q[1]) ** 2; if (d > worst) { worst = d; split = first + i; } }
      if (worst < error * error) return put(c1, c2);
      if (worst > error * error * 16) break;
      u = u.map((t, i) => { const q = pts[first + i], f = k => bez(p0[k], c1[k], c2[k], p3[k], t) - q[k], s = 1 - t, d = k => 3 * (s * s * (c1[k] - p0[k]) + 2 * s * t * (c2[k] - c1[k]) + t * t * (p3[k] - c2[k])), dd = k => 6 * (s * (c2[k] - 2 * c1[k] + p0[k]) + t * (p3[k] - 2 * c2[k] + c1[k])); const top = f(0) * d(0) + f(1) * d(1), low = d(0) ** 2 + d(1) ** 2 + f(0) * dd(0) + f(1) * dd(1); return low ? clamp(t - top / low, 0, 1) : t; });
    }
    const mid = unit(sub(pts[Math.max(split - 2, first)], pts[Math.min(split + 2, last)]));
    fit(first, split, t1, mid); fit(split, last, [-mid[0], -mid[1]], t2);
  }
  fit(0, pts.length - 1, reach(0, 1), reach(pts.length - 1, -1));
  return out;
}

/* ---- the pointer ---- */
const toWorld = e => { const r = $("canvas").getBoundingClientRect(); return [(e.clientX - r.left - view.x) / view.z, (e.clientY - r.top - view.y) / view.z]; };
let space = false, fingers = null;
function startPointer() {
  const c = $("canvas");
  c.addEventListener("pointerdown", e => {
    if (e.button === 2) return;
    document.activeElement?.blur?.(); closePopups(); c.setPointerCapture(e.pointerId);
    const start = [e.clientX, e.clientY];
    if (space || e.button === 1 || tool === "hand") { const v = { ...view }; fingers = { pan: true, start, v }; return e.preventDefault(); }
    if (tool === "zoom") { const r = c.getBoundingClientRect(); return zoomTo(view.z * (e.altKey ? .5 : 2), e.clientX - r.left, e.clientY - r.top); }
    if (typing && tool !== "text") stopTyping();
    let now = tool; if ((e.ctrlKey || e.metaKey) && !["select", "points"].includes(tool)) { now = lastPick; pen = null; extra = null; } fingers = { start, moved: false, now };
    const act = TOOLS[now].down?.(toWorld(e), e); if (fingers) fingers.act = act;
  });
  c.addEventListener("pointermove", e => {
    lastPoint = toWorld(e);
    if (fingers?.pan) { view.x = fingers.v.x + e.clientX - fingers.start[0]; view.y = fingers.v.y + e.clientY - fingers.start[1]; placeView(); drawOver(); return moveTyping(); }
    if (fingers) { if (!fingers.moved && Math.hypot(e.clientX - fingers.start[0], e.clientY - fingers.start[1]) < 3) return; fingers.moved = true; return fingers.act?.move?.(lastPoint, e); }
    if (rulers) markRulers(e); TOOLS[tool]?.hover?.(lastPoint, e);
  });
  const end = e => { const f = fingers; fingers = null; if (f && !f.pan) f.act?.up?.(toWorld(e), f.moved, e); };
  c.addEventListener("pointerup", end); c.addEventListener("pointercancel", end);
  c.addEventListener("dblclick", e => TOOLS[tool]?.twice?.(toWorld(e), e));
  c.addEventListener("wheel", e => { e.preventDefault(); if (e.ctrlKey || e.metaKey || e.altKey) { const r = c.getBoundingClientRect(); zoomTo(view.z * Math.exp(-e.deltaY * .0022), e.clientX - r.left, e.clientY - r.top); } else { view.x -= e.shiftKey ? e.deltaY : e.deltaX; view.y -= e.shiftKey ? 0 : e.deltaY; placeView(); drawOver(); moveTyping(); } }, { passive: false });
}
