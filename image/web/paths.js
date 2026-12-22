/* Paths: the pen tools, Path Selection and Direct Selection, the Paths panel, and what can be made of a path.
   A path belongs to the picture (state.doc.paths, saved or the one Work Path) or to a layer (the outline of a shape, or a vector mask).
   As everywhere, a list of paths that is in the history is never changed. `put` sets a new one in its place. */
import { state, onChange, changed, commit, active, layer, insert, walk, redraw, pick, select, selectionFrom, soften, newCanvas, number, dropStale } from "./model.js";
import { area, trail, together, vectorMask } from "./render.js";
import { view, toScreen, refresh } from "./view.js";
import { setTypeLine, TOOLS, MORE, overs, settings, tool, strokeAlong, paintOn } from "./tools.js";
import { corner, move, piece, isLine, nearest, split, backwards, along, extent, fit, outlines, toD, fromD } from "./curves.js";
import { pathNear, pullText } from "./write.js";
import { $, el, button, slider, check, pull, choice, dialog, oks, menu, unhex, hex, say } from "./ui.js";

/* ---------- which path is meant ---------- */
/** The path that is shown and changed: the one chosen in the panel, otherwise the outline of the chosen layer. */
export function current() {
  const { doc } = state; if (!doc) return null; const p = doc.paths.find(q => q.id === doc.pathOn);
  if (p) return { id: p.id, name: p.name, work: p.work, paths: p.paths, put: paths => { doc.paths = doc.paths.map(q => q.id === p.id ? { ...q, paths } : q); } };
  const node = active(); if (!node?.paths || doc.pathOn === 0) return null;
  return { id: `layer ${node.id}`, node, name: `${node.name} ${node.kind === "shape" ? "Shape Path" : "Vector Mask"}`, paths: node.paths, put: paths => { node.paths = paths; dropStale(node); if (node.kind === "shape") redraw(node); } };
}
const live = (c, paths) => { c.put(paths); changed("live"); };
let knots = new Set(), going = null, from = null; // knots: the chosen ones as "path:knot". going: the path that is being drawn
const key = (i, j) => `${i}:${j}`, has = (i, j) => knots.has(key(i, j)), whole = (c, i) => c.paths[i].knots.map((_, j) => key(i, j));
const drop = () => { knots = new Set(); going = null; };
/** Look again whether the numbers still fit, for example after Undo. */
function steady() { const c = current(), id = c?.id ?? null; if (id !== from) { drop(); from = id; } if (going !== null && !c?.paths[going]?.open) going = null; for (const k of knots) { const [i, j] = k.split(":"); if (!c.paths[i]?.knots[j]) knots.delete(k); } return c; }
const kind = () => tool.id === "node" ? settings.node.face : settings.pen.face;
const doing = () => tool.id === "pen" || tool.id === "node";

/** A new Work Path takes the place of the old one, as in Photoshop. */
function work(paths, label = "New Work Path") { const p = { name: "Work Path", work: true, paths }; number([p]); state.doc.paths = [...state.doc.paths.filter(q => !q.work), p]; state.doc.pathOn = p.id; steady(); if (label) commit(label); return current(); }
const ink = () => ({ type: "color", color: unhex(state.color) });
/** The stroke of a shape as Photoshop writes it. */
export const lineOf = (color, width, place = "center") => ({ strokeEnabled: true, fillEnabled: true, lineWidth: { value: width, units: "Pixels" }, lineDashOffset: { value: 0, units: "Points" }, miterLimit: 100, lineCapType: "butt", lineJoinType: "miter", lineAlignment: place, scaleLock: false, strokeAdjust: false, lineDashSet: [], blendMode: "normal", opacity: 1, content: { type: "color", color }, resolution: 72 });
const outlineNow = () => { const s = settings.shape; return s.lined ? { line: { ...lineOf(unhex(s.line), s.width, s.place), fillEnabled: s.filled } } : s.filled ? {} : { line: { ...lineOf(unhex(s.line), s.width, s.place), strokeEnabled: false, fillEnabled: false } }; };
export function shapeLayer(paths, name) { const node = layer({ name: `${name} ${[...walk()].filter(([n]) => n.kind === "shape").length + 1}`, kind: "shape", paint: ink(), ...outlineNow(), paths }); redraw(node); insert(node); state.doc.pathOn = null; return node; }
/** Paths that were just drawn go where the options bar says. */
function add(paths, name, mode, how) {
  const c = current(); paths = paths.map((p, i) => i && !p.operation ? p : { ...p, operation: how === "new" ? "combine" : how });
  if (mode === "pixels") return paintOn(name, d => { d.fillStyle = state.color; area(d, paths, (x, y) => [x, y]); });
  if (mode === "shape") { if (how !== "new" && c?.node?.kind === "shape") c.put([...c.paths, ...paths]); else shapeLayer(paths, name); } else if (c && !(c.node?.kind === "shape")) c.put([...c.paths, ...paths]); else work(paths, null);
  steady(); return true;
}
MORE.shape = { async made(paths, name) { if (await add(paths, name, settings.shape.mode, settings.shape.how) === true) commit(`${name} Tool`); } };

/* ---------- finding what is under the pointer ---------- */
const close = (px, py, sx, sy, by = 7) => { const [x, y] = toScreen(px, py); return Math.hypot(x - sx, y - sy) <= by; };
const spot = e => { const r = $("over").getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
function hitKnot(c, sx, sy) { for (let i = c.paths.length - 1; i >= 0; i--) for (let j = c.paths[i].knots.length - 1; j >= 0; j--) { const p = c.paths[i].knots[j].points; if (close(p[2], p[3], sx, sy)) return { i, j }; } return null; }
/** The handles that are seen: those of chosen knots, and the ones that face them. */
function* shown(c) {
  for (const [i, path] of c.paths.entries()) { const n = path.knots.length; for (const [j, k] of path.knots.entries()) for (const [side, next] of [[0, j - 1], [4, j + 1]]) {
    const other = path.open && (next < 0 || next >= n) ? -1 : (next + n) % n, p = k.points; if (!(has(i, j) || other >= 0 && has(i, other)) && !(going === i && j === n - 1)) continue; if (Math.hypot(p[side] - p[2], p[side + 1] - p[3]) > 1e-6) yield { i, j, side, points: p };
  } }
}
function hitHandle(c, sx, sy) { for (const h of shown(c)) if (close(h.points[h.side], h.points[h.side + 1], sx, sy)) return h; return null; }
function hitLine(c, x, y, by = 6) { let best = null; c.paths.forEach((p, i) => { const f = nearest(p, x, y); if (f.far * view.zoom <= by && f.far < (best?.far ?? Infinity)) best = { ...f, i }; }); return best; }
let pen2 = null; const within = (path, x, y) => { pen2 ||= newCanvas(1, 1).getContext("2d"); const l = new Path2D(); trail(l, path, (a, b) => [a, b]); return pen2.isPointInPath(l, x, y, "evenodd"); };
const hitArea = (c, x, y) => { for (let i = c.paths.length - 1; i >= 0; i--) if (within(c.paths[i], x, y)) return i; return -1; };

/* ---------- changing single knots ---------- */
const edit = (c, i, work) => c.paths.map((p, k) => k === i ? work({ ...p, knots: p.knots.map(q => ({ ...q, points: [...q.points] })) }) : p);
const setKnot = (c, i, j, points, linked) => edit(c, i, p => { p.knots[j] = { linked, points }; return p; });
const straight = (x0, y0, x, y) => { const a = Math.round(Math.atan2(y - y0, x - x0) / (Math.PI / 4)) * Math.PI / 4, l = Math.hypot(x - x0, y - y0); return [x0 + Math.cos(a) * l, y0 + Math.sin(a) * l]; };
function without(paths, gone) { return paths.flatMap((p, i) => { const left = p.knots.filter((_, j) => !gone.has(key(i, j))); return left.length === p.knots.length ? [p] : left.length > (p.open ? 0 : 1) ? [{ ...p, knots: left }] : []; }); }
/** Delete chosen points. A closed line opens there, as with Photoshop's Delete key. */
function cut(c) {
  return c.paths.flatMap((p, i) => {
    const n = p.knots.length, gone = p.knots.map((_, j) => has(i, j)); if (!gone.includes(true)) return [p]; if (!gone.includes(false)) return [];
    const start = p.open ? 0 : gone.indexOf(true) + 1, runs = [[]]; for (let q = 0; q < n; q++) { const j = (start + q) % n; if (gone[j]) runs.push([]); else runs.at(-1).push(p.knots[j]); } return runs.filter(r => r.length > 1).map((ks, q) => ({ ...p, operation: q ? "combine" : p.operation, open: true, knots: ks }));
  });
}

/* ---------- the pen ---------- */
let job = null, mouse = null, sign = "";
function penAt(c, x, y, e) { // what a click here would do
  const [sx, sy] = spot(e), f = kind(), s = settings.pen;
  if (!c) return { do: ["pen", "free"].includes(f) ? "start" : "none" };
  const h = f === "convert" || e.altKey ? hitHandle(c, sx, sy) : null; if (h) return { do: "handle", ...h };
  const k = hitKnot(c, sx, sy);
  if (going !== null && f === "pen") { const p = c.paths[going]; if (k?.i === going && !k.j && p.knots.length > 1) return { do: "close" }; if (k?.i === going && k.j === p.knots.length - 1) return { do: "last", ...k }; if (k && k.i !== going && c.paths[k.i].open && (!k.j || k.j === c.paths[k.i].knots.length - 1)) return { do: "join", ...k }; }
  if (f === "convert" || k && e.altKey && f === "pen") return k ? { do: "convert", ...k } : { do: "none" };
  if (f === "remove") return k ? { do: "remove", ...k } : { do: "none" };
  if (k && f !== "free" && going === null) { const p = c.paths[k.i]; if (p.open && (!k.j || k.j === p.knots.length - 1) && f === "pen") return { do: "continue", ...k }; if (s.auto && f === "pen") return { do: "remove", ...k }; if (f === "add") return { do: "none" }; }
  if (f === "add" || s.auto && f === "pen" && !k) { const l = hitLine(c, x, y); if (l && !(l.i === going)) return { do: "add", ...l }; if (f === "add") return { do: "none" }; }
  return { do: going === null ? "start" : "next" };
}
MORE.pen = {
  down(e, x, y) {
    if (e.ctrlKey || e.metaKey) return MORE.node.down(e, x, y, "direct"); let c = steady(); const w = penAt(c, x, y, e), f = kind(), s = settings.pen; job = null;
    if (f === "free") { job = { free: [[x, y]] }; return; }
    if (w.do === "none") return;
    if (w.do === "handle") { job = { handle: w, alone: true, label: "Convert Point" }; return; }
    if (w.do === "convert") { const p = c.paths[w.i].knots[w.j].points, [px, py] = p.slice(2, 4); knots = new Set([key(w.i, w.j)]); live(c, setKnot(c, w.i, w.j, [px, py, px, py, px, py], false)); job = { ...w, pull: "both", label: "Convert Point" }; return; }
    if (w.do === "remove") { c.put(without(c.paths, new Set([key(w.i, w.j)]))); drop(); commit("Delete Anchor Point"); return; }
    if (w.do === "add") { c.put(c.paths.map((p, i) => i === w.i ? split(p, w.piece, w.t) : p)); knots = new Set([key(w.i, w.piece[0] + 1)]); job = { i: w.i, j: w.piece[0] + 1, drag: true, x, y, label: "Add Anchor Point", kept: current().paths }; changed("live"); return; }
    if (w.do === "last") { const p = c.paths[w.i].knots[w.j].points; if (e.altKey) { live(c, setKnot(c, w.i, w.j, [p[0], p[1], p[2], p[3], p[2], p[3]], false)); job = { ...w, pull: "out", label: "Convert Point" }; } return; }
    if (w.do === "continue") { if (!w.j && c.paths[w.i].knots.length > 1) c.put(c.paths.map((p, i) => i === w.i ? backwards(p) : p)); going = w.i; const j = current().paths[w.i].knots.length - 1; knots = new Set([key(w.i, j)]); job = { i: w.i, j, pull: "out", label: "Drag Handle", quiet: true }; changed("live"); return; }
    if (w.do === "close") { const i = going; live(c, edit(c, i, p => ({ ...p, open: false }))); knots = new Set([key(i, 0)]); going = null; job = { i, j: 0, pull: "in", label: "Close Path" }; return; }
    if (w.do === "join") { const a = c.paths[going], b = w.j ? backwards(c.paths[w.i]) : c.paths[w.i], both = { ...a, knots: [...a.knots, ...b.knots] }, at = a.knots.length; c.put(c.paths.filter((_, i) => i !== w.i && i !== going).concat(both)); going = null; knots = new Set([key(current().paths.length - 1, at)]); commit("Join Paths"); return; }
    if (w.do === "start") {
      const path = { open: true, operation: s.how === "new" ? "combine" : s.how, fillRule: "non-zero", knots: [corner(x, y)] }, fresh = s.mode === "shape" ? s.how === "new" || c?.node?.kind !== "shape" : !c || c.node?.kind === "shape";
      if (fresh && s.mode === "shape") shapeLayer([path], "Shape"); else if (fresh) work([path], null); else c.put([...c.paths, path]);
      c = steady(); going = c.paths.length - 1; knots = new Set([key(going, 0)]); job = { i: going, j: 0, pull: "both", label: fresh ? s.mode === "shape" ? "New Shape Layer" : "New Work Path" : "New Anchor Point" }; changed(fresh ? "layers" : "live"); return;
    }
    const last = c.paths[going].knots.at(-1).points; if (e.shiftKey) [x, y] = straight(last[2], last[3], x, y); live(c, edit(c, going, p => ({ ...p, knots: [...p.knots, corner(x, y)] }))); const j = c.paths[going].knots.length; knots = new Set([key(going, j)]); job = { i: going, j, pull: "both", label: "New Anchor Point" };
  },
  move(e, x, y) {
    if (job?.rubber || job?.kept && !job.drag) return MORE.node.move(e, x, y); if (!job) return;
    if (job.free) { const q = job.free.at(-1); if (Math.hypot(q[0] - x, q[1] - y) * view.zoom > 1.5) job.free.push([x, y]); return refresh(); }
    const c = current(); if (job.handle) return pullHandle(c, x, y, e);
    if (job.drag) return live(c, setKnot({ paths: job.kept }, job.i, job.j, job.kept[job.i].knots[job.j].points.map((v, i) => v + (i % 2 ? y - job.y : x - job.x)), job.kept[job.i].knots[job.j].linked));
    const p = c.paths[job.i].knots[job.j].points, [px, py] = p.slice(2, 4); if (e.shiftKey) [x, y] = straight(px, py, x, y);
    if (job.pull === "in") live(c, setKnot(c, job.i, job.j, e.altKey ? [2 * px - x, 2 * py - y, px, py, p[4], p[5]] : [2 * px - x, 2 * py - y, px, py, p[4] === px && p[5] === py && c.paths[job.i].knots.length > 2 ? x : p[4], p[4] === px && p[5] === py && c.paths[job.i].knots.length > 2 ? y : p[5]], false));
    else if (job.pull === "out" || e.altKey) live(c, setKnot(c, job.i, job.j, [p[0], p[1], px, py, x, y], false)); else live(c, setKnot(c, job.i, job.j, [2 * px - x, 2 * py - y, px, py, x, y], true));
    job.pulled = true;
  },
  async up(e, x, y) {
    if (job?.rubber || job?.kept && !job.drag) return MORE.node.up(e, x, y); const j = job; job = null; if (!j) return refresh();
    if (j.free) {
      const pts = j.free; if (pts.length < 3) return refresh(); const near = Math.hypot(pts[0][0] - pts.at(-1)[0], pts[0][1] - pts.at(-1)[1]) * view.zoom < 9; if (near) pts[pts.length - 1] = pts[0];
      const s = settings.pen; if (await add([{ open: !near, operation: "combine", fillRule: "non-zero", knots: fit(pts, s.fit, near) }], "Shape", s.mode, s.how) === true) commit("Freeform Pen"); return;
    }
    if (j.quiet && !j.pulled) return changed("layers"); if (j.pull === "in") { const c = current(); if (c) c.put(edit(c, j.i, p => p)); } commit(j.label);
  },
  hover(e, x, y) { mouse = [x, y]; const w = penAt(steady(), x, y, e); sign = e.ctrlKey ? "" : { start: "*", add: "+", remove: "−", close: "○", join: "○", continue: "/", convert: "^", handle: "^" }[w.do] || ""; refresh(); return "crosshair"; },
  key: name => keys(name), nudge: (dx, dy) => nudge(dx, dy), cancel: stop,
};
function pullHandle(c, x, y, e) { const { i, j, side } = job.handle, k = c.paths[i].knots[j], p = [...k.points], [px, py] = p.slice(2, 4), far = 4 - side; if (e.shiftKey) [x, y] = straight(px, py, x, y); const linked = k.linked && !job.alone && !e.altKey, l = Math.hypot(p[far] - px, p[far + 1] - py), d = Math.hypot(x - px, y - py) || 1; p[side] = x; p[side + 1] = y; if (linked) { p[far] = px - (x - px) / d * l; p[far + 1] = py - (y - py) / d * l; } job.pulled = true; live(c, setKnot(c, i, j, p, linked)); }

/* ---------- Path Selection and Direct Selection ---------- */
setTypeLine((x, y) => pathNear(current()?.paths, x, y));
/** The text on a path whose letters are at a place. */
const textOn = (x, y) => [...walk()].reverse().map(([n]) => n).find(n => n.kind === "text" && n.text.path && n.visible && !n.locked && n.canvas && x >= n.x && y >= n.y && x < n.x + n.canvas.width && y < n.y + n.canvas.height && n.canvas.getContext("2d").getImageData(Math.max(0, x - n.x - 5), Math.max(0, y - n.y - 5), 10, 10).data.some((v, i) => i % 4 === 3 && v));
MORE.node = {
  down(e, x, y, f = kind()) {
    let c = steady(); const [sx, sy] = spot(e), direct = f === "direct"; job = null; going = null;
    if (c && direct) { const h = hitHandle(c, sx, sy); if (h) { job = { handle: h, label: "Drag Handle" }; return; } }
    let hit = find(c, x, y, sx, sy, direct); const words = !hit && !direct && textOn(x, y);
    if (words) { if (active() !== words) { state.doc.pathOn = null; pick(words.id); } const mine = job = { x, y, words, label: "Move Text on Path" }; pullText(words, x, y).then(go => { mine.go = go; }); return refresh(); }
    if (!hit && (!c || c.node)) { const n = [...walk()].reverse().map(([q]) => q).find(q => q.visible && q.kind === "shape" && find({ paths: q.paths }, x, y, sx, sy, direct)); if (n) { state.doc.pathOn = null; pick(n.id); c = steady(); hit = find(c, x, y, sx, sy, direct); } }
    if (!hit) { job = { rubber: [[x, y], [x, y]], more: e.shiftKey, direct }; if (!e.shiftKey) knots = new Set(); return refresh(); }
    const mine = hit.j !== undefined ? [key(hit.i, hit.j)] : direct && hit.piece ? hit.piece.map(j => key(hit.i, j)) : whole(c, hit.i), on = mine.every(k => knots.has(k));
    if (e.shiftKey && on) for (const k of mine) knots.delete(k); else if (e.shiftKey) mine.forEach(k => knots.add(k)); else if (!on) knots = new Set(direct && hit.piece && !isLine(piece(c.paths[hit.i], hit.piece)) ? [] : mine);
    const bend = direct && hit.piece && !isLine(piece(c.paths[hit.i], hit.piece)) && !on; if (bend) mine.forEach(k => knots.add(k));
    job = { x, y, kept: c.paths, twice: e.altKey && !direct, bend: bend ? hit : null, label: direct ? bend ? "Drag Segment" : "Drag Anchor Points" : "Drag Path" }; refresh();
  },
  move(e, x, y) {
    if (!job) return; if (job.words) { if (job.go && (job.pulled || Math.hypot(x - job.x, y - job.y) * view.zoom >= 3)) { job.pulled = true; job.go(x, y); } return; } if (job.rubber) { job.rubber[1] = [x, y]; return refresh(); } const c = current(); if (job.handle) return pullHandle(c, x, y, e);
    let dx = x - job.x, dy = y - job.y; if (e.shiftKey) Math.abs(dx) > Math.abs(dy) ? dy = 0 : dx = 0; if (!job.pulled && Math.hypot(dx, dy) * view.zoom < 3) return; job.pulled = true;
    if (job.bend) { const { i, piece: [a, b], t } = job.bend, k = 1 / Math.max(.12, 3 * t * (1 - t)); return live(c, edit({ paths: job.kept }, i, p => { const q = p.knots[a], r = p.knots[b]; q.points[4] += dx * k * (1 - t); q.points[5] += dy * k * (1 - t); r.points[0] += dx * k * t; r.points[1] += dy * k * t; for (const [n, from, to] of [[q, 4, 0], [r, 0, 4]]) if (n.linked) { const [, , px, py] = n.points, l = Math.hypot(n.points[to] - px, n.points[to + 1] - py), d = Math.hypot(n.points[from] - px, n.points[from + 1] - py) || 1; n.points[to] = px - (n.points[from] - px) / d * l; n.points[to + 1] = py - (n.points[from + 1] - py) / d * l; } return p; })); }
    if (job.twice) { job.twice = false; const at = new Set([...knots].map(k => +k.split(":")[0])), made = job.kept.filter((_, i) => at.has(i)), n = job.kept.length; job.kept = [...job.kept, ...made]; knots = new Set(made.flatMap((p, i) => p.knots.map((_, j) => key(n + i, j)))); }
    live(c, shifted(job.kept, dx, dy));
  },
  up() {
    const j = job; job = null; if (!j) return;
    if (j.rubber) { const c = current(), [[a, b], [p, q]] = j.rubber, l = Math.min(a, p), r = Math.max(a, p), t = Math.min(b, q), d = Math.max(b, q); if ((r - l) * view.zoom < 3 && (d - t) * view.zoom < 3) return refresh(); c?.paths.forEach((path, i) => { const all = path.knots.map((k, n) => [n, k.points[2] >= l && k.points[2] <= r && k.points[3] >= t && k.points[3] <= d]); if (!j.direct && all.some(v => v[1])) whole(c, i).forEach(k => knots.add(k)); if (j.direct) for (const [n, on] of all) if (on) knots.add(key(i, n)); }); return refresh(); }
    if (j.pulled) commit(j.label); else refresh();
  },
  hover(e, x, y) { sign = ""; const c = steady(), [sx, sy] = spot(e); return c && (find(c, x, y, sx, sy, kind() === "direct") || kind() === "direct" && hitHandle(c, sx, sy)) ? "move" : "default"; },
  key: name => keys(name), nudge: (dx, dy) => nudge(dx, dy), cancel: stop,
};
const find = (c, x, y, sx, sy, direct) => { if (!c) return null; const k = hitKnot(c, sx, sy); if (k) return direct ? k : { i: k.i }; const l = hitLine(c, x, y); if (l) return direct ? l : { i: l.i }; const i = hitArea(c, x, y); return i < 0 ? null : { i }; };
const shifted = (paths, dx, dy) => paths.map((p, i) => ({ ...p, knots: p.knots.map((k, j) => has(i, j) ? { ...k, points: k.points.map((v, n) => v + (n % 2 ? dy : dx)) } : k) }));
let later = null;
function nudge(dx, dy) { const c = steady(); if (!c || !knots.size) return false; live(c, shifted(c.paths, dx, dy)); clearTimeout(later); later = setTimeout(() => commit("Nudge Path"), 350); return true; }
function stop() { if (job) { const drawn = job.free || job.rubber; job = null; if (!drawn) import("./model.js").then(m => m.revert()); refresh(); return true; } return false; }
/** Enter, Escape, Delete. True when there was something to do. */
function keys(name) {
  const c = steady(); if (!c) return false;
  if (name === "enter" || name === "escape") { if (going !== null) { going = null; knots = new Set(); } else if (knots.size) knots = new Set(); else { state.doc.pathOn = 0; panel(); } refresh(); return true; }
  if (name !== "delete" && name !== "backspace") return false;
  if (going !== null) { const p = c.paths[going], rest = p.knots.slice(0, -1); c.put(rest.length ? c.paths.map((q, i) => i === going ? { ...p, knots: rest } : q) : c.paths.filter((_, i) => i !== going)); if (rest.length) knots = new Set([key(going, rest.length - 1)]); else drop(); tidy(); commit("Delete Anchor Point"); return true; }
  c.put(knots.size ? cut(c) : []); drop(); tidy(); commit(c.node && !knots.size ? "Delete Path" : "Delete Anchor Point"); return true;
}
/** An empty shape or work path is nothing anymore. */
function tidy() { const c = current(); if (!c || c.paths.length) return; if (c.node?.kind === "shape") { const { node } = c; import("./model.js").then(m => { if (!node.paths.length) { m.remove([node]); state.picked = []; changed("layers"); } }); } else if (c.node) delete c.node.paths; else if (c.work) { state.doc.paths = state.doc.paths.filter(p => p.id !== c.id); state.doc.pathOn = null; } }

/** Free Transform for a path: the chosen points, or all of it. Null when a layer is meant. */
export function transformJob(quiet) {
  const c = doing() ? steady() : null; if (!c?.paths.length) return null; const kept = c.paths, all = !knots.size, chosen = kept.map((p, i) => ({ ...p, knots: p.knots.filter((_, j) => all || has(i, j)) })).filter(p => p.knots.length), b = extent(all || chosen.every((p, i) => p.knots.length === kept[i]?.knots.length) ? chosen : chosen.map(p => ({ ...p, open: true })));
  if (!b || b.w < .01 && b.h < .01) { if (!quiet) say("Choose more than one point."); return null; } b.w ||= .01; b.h ||= .01;
  return { b, label: all ? "Free Transform Path" : "Free Transform Points", put: m => c.put(kept.map((p, i) => { const moved = move(p, m); return { ...p, knots: p.knots.map((k, j) => all || has(i, j) ? moved.knots[j] : k) }; })) };
}

/* ---------- over the picture ---------- */
overs.push(c => {
  const t = state.doc && steady(); if (!t || view.quiet) { if (job?.free) free(c); return; } if (t.node && !doing() && tool.id !== "shape") return;
  const line = (width, color) => { c.beginPath(); for (const p of t.paths) trail(c, p, toScreen); c.lineWidth = width; c.strokeStyle = color; c.stroke(); }; line(2.6, "rgba(255,255,255,.55)"); line(1.2, "#1c8f95");
  if (doing()) {
    const s = settings.pen; if (tool.id === "pen" && s.band && going !== null && mouse && !job) { const p = t.paths[going].knots.at(-1).points; c.beginPath(); c.moveTo(...toScreen(p[2], p[3])); c.bezierCurveTo(...toScreen(p[4], p[5]), ...toScreen(...mouse), ...toScreen(...mouse)); c.lineWidth = 1; c.strokeStyle = "#1c8f95"; c.stroke(); }
    c.lineWidth = 1; for (const h of shown(t)) { const [x, y] = toScreen(h.points[h.side], h.points[h.side + 1]); c.strokeStyle = "#1c8f95"; c.beginPath(); c.moveTo(...toScreen(h.points[2], h.points[3])); c.lineTo(x, y); c.stroke(); c.beginPath(); c.arc(x, y, 3.2, 0, 7); c.fillStyle = "#fff"; c.fill(); c.stroke(); }
    t.paths.forEach((p, i) => p.knots.forEach((k, j) => { const [x, y] = toScreen(k.points[2], k.points[3]).map(Math.round), on = has(i, j); c.fillStyle = on ? "#176f74" : "#fff"; c.strokeStyle = "#176f74"; c.fillRect(x - 3, y - 3, 6, 6); c.strokeRect(x - 3, y - 3, 6, 6); }));
  }
  if (job?.rubber) { const [a, b] = job.rubber.map(p => toScreen(...p)); c.setLineDash([4, 3]); c.lineWidth = 1; c.strokeStyle = "#fff"; c.strokeRect(a[0], a[1], b[0] - a[0], b[1] - a[1]); c.strokeStyle = "#111"; c.lineDashOffset = 3; c.strokeRect(a[0], a[1], b[0] - a[0], b[1] - a[1]); c.setLineDash([]); c.lineDashOffset = 0; }
  if (job?.free) free(c); if (tool.id === "pen" && sign && mouse && !job) badge(c);
});
const free = c => { c.beginPath(); job.free.forEach((p, i) => c[i ? "lineTo" : "moveTo"](...toScreen(...p))); c.lineWidth = 2.6; c.strokeStyle = "rgba(255,255,255,.55)"; c.stroke(); c.lineWidth = 1.2; c.strokeStyle = "#1c8f95"; c.stroke(); };
function badge(c) { const [x, y] = toScreen(...mouse); c.font = "600 13px sans-serif"; c.textAlign = "left"; c.lineWidth = 3; c.strokeStyle = "#fff"; c.strokeText(sign, x + 9, y + 16); c.fillStyle = "#111"; c.fillText(sign, x + 9, y + 16); }
document.addEventListener("doc-opened", () => { job = null; drop(); from = undefined; }); document.addEventListener("tool", () => { going = null; sign = ""; });
let lastTop = null; onChange(what => { const { doc } = state; if (doc && active() !== lastTop && state.picked[0] !== lastTop?.id) { const node = active(); if (node?.paths || doc.pathOn === 0) doc.pathOn = null; } lastTop = active(); if (!["live", "view", "tabs"].includes(what)) panel(); });

/* ---------- what can be made of a path ---------- */
const usable = () => { const c = steady(); if (c?.paths.length) return c; say("Choose a path first, in the Paths panel or with the Pen Tool."); return null; };
/** The chosen paths, or all of them. */
const meant = c => { const some = new Set([...knots].map(k => +k.split(":")[0])); return tool.id === "node" && some.size ? c.paths.filter((_, i) => some.has(i)).map((p, i) => i ? p : { ...p, operation: "combine" }) : c.paths; };
const filled = paths => selectionFrom(d => area(d, paths, (x, y) => [x, y]));
export function toSelection(how = "new", feather = 0) { const c = usable(); if (!c) return; const sel = filled(meant(c)); select(feather ? soften(sel, feather) : sel, how); going = null; if (!c.node) state.doc.pathOn = 0; commit("Selection from Path", "sel"); }
export async function selectionDialog() {
  if (!usable()) return; const s = { feather: 0, how: "new" }, had = !!state.sel;
  if (await dialog("Make Selection", close => [slider("Feather Radius", [0, 250, 0, .5, " px"], 0, v => { s.feather = v; }), el("label", { class: "line" }, "Operation", pull([["new", "New Selection"], ...(had ? [["more", "Add to Selection"], ["less", "Subtract from Selection"], ["both", "Intersect with Selection"]] : [])], "new", v => { s.how = v; }, "Operation")), oks(close)], { class: "short" })) toSelection(s.how, s.feather);
}
export async function workFrom(tolerance) {
  if (!state.sel) return say("Select an area first."); if (!tolerance) { tolerance = 2; if (!await dialog("Make Work Path", close => [slider("Tolerance", [.5, 10, 2, .5, " px"], 2, v => { tolerance = v; }), el("small", {}, "A small number follows every pixel. A large one makes a smoother line with fewer points."), oks(close)], { class: "short" })) return; }
  const { width: w, height: h } = state.doc, d = state.sel.getContext("2d").getImageData(0, 0, w, h).data, paths = outlines((x, y) => d[(y * w + x) * 4 + 3] > 127, w, h, tolerance); if (!paths.length) return say("The selected area is too small for a path."); state.sel = null; work(paths, "Make Work Path"); showPaths();
}
const showPaths = () => import("./panels.js").then(p => p.showPanel("paths"));
export function toShape() { const c = usable(); if (!c) return; shapeLayer(meant(c), "Shape"); commit("New Shape Layer"); }
export async function fillPath() {
  const c = usable(); if (!c) return; const s = { what: state.color, opacity: 100, feather: 0 }, paths = meant(c);
  if (!await dialog("Fill Path", close => [el("label", { class: "line" }, "Contents", pull([[state.color, "Foreground Color"], [state.second, "Background Color"], ["#000000", "Black"], ["#808080", "50% Gray"], ["#ffffff", "White"]], state.color, v => { s.what = v; }, "Contents")), slider("Opacity", [1, 100, 100, 1, "%"], 100, v => { s.opacity = v; }), slider("Feather Radius", [0, 250, 0, .5, " px"], 0, v => { s.feather = v; }), oks(close)], { class: "short" })) return; await fillNow(paths, s);
}
const fillNow = (paths, { what = state.color, opacity = 100, feather = 0 } = {}) => paintOn("Fill Path", d => { let sheet = filled(paths); if (feather) sheet = soften(sheet, feather); const s = sheet.getContext("2d"); s.globalCompositeOperation = "source-in"; s.fillStyle = what; s.fillRect(0, 0, sheet.width, sheet.height); d.globalAlpha = opacity / 100; d.drawImage(sheet, 0, 0); });
export const BRUSHES = { brush: "Brush", eraser: "Eraser", clone: "Clone Stamp", blur: "Blur", sharpen: "Sharpen", dodge: "Dodge", burn: "Burn" };
let strokeWith = { tool: "brush", simulate: false };
export async function strokePath() {
  const c = usable(); if (!c) return; const paths = meant(c), s = { ...strokeWith, tool: TOOLS[tool.id].paint ? { tone: settings.tone.kind, blur: settings.blur.kind }[tool.id] || tool.id : strokeWith.tool };
  if (!await dialog("Stroke Path", close => [el("label", { class: "line" }, "Tool", pull(Object.entries(BRUSHES), s.tool, v => { s.tool = v; }, "Tool")), check("Simulate Pressure", s.simulate, v => { s.simulate = v; }, "The line starts and ends thin, as with a pen"), el("small", {}, "It uses the size and the settings that this tool has now."), oks(close)], { class: "short" })) return; strokeWith = s; await strokeNow(paths, s);
}
const strokeNow = (paths, { tool: t, simulate }) => strokeAlong(t, paths.filter(p => p.knots.length > 1).map(p => along(p, 1)), simulate, "Stroke Path");
export function maskFrom() { const c = usable(), node = active(); if (!c) return; if (!node) return say("Choose a layer first."); if (node.paths) return say("This layer has a path of its own already."); node.paths = meant(c); dropStale(node); state.doc.pathOn = null; commit("Add Vector Mask"); }
/** Layer, Vector Mask. */
export function vectorMaskWith(how) { const node = active(); if (!node || node.paths) return; if (how === "path") return maskFrom(); const { width: w, height: h } = state.doc, box = [{ open: false, operation: "combine", fillRule: "non-zero", knots: [corner(0, 0), corner(w, 0), corner(w, h), corner(0, h)] }]; node.paths = how === "all" ? [] : box.map(p => ({ ...p, operation: "subtract" })); dropStale(node); state.doc.pathOn = null; commit("Add Vector Mask"); }
export function dropVector() { const node = active(); if (!node?.paths || node.kind === "shape") return; delete node.paths; const { vectorMask: gone, ...keep } = node.keep; node.keep = keep; commit("Delete Vector Mask"); }
export function switchVector(node = active()) { if (!node?.paths) return; const off = node.keep.vectorMask?.disable; node.keep = { ...node.keep, vectorMask: { ...node.keep.vectorMask, disable: !off } }; commit(off ? "Enable Vector Mask" : "Disable Vector Mask"); }
export function rasterizeVector() { const node = active(); if (!vectorMask(node || {})) return; const { width: w, height: h } = state.doc, sheet = newCanvas(w, h), d = sheet.getContext("2d"), hidden = node.paths.length && node.paths[0].operation === "subtract"; if (!node.paths.length || hidden) d.fillRect(0, 0, w, h); area(d, node.paths, (x, y) => [x, y]); if (node.mask) { const old = newCanvas(w, h), o = old.getContext("2d"); if (node.mask.outside) { o.fillRect(0, 0, w, h); if (node.mask.canvas) o.clearRect(node.mask.x, node.mask.y, node.mask.canvas.width, node.mask.canvas.height); } if (node.mask.canvas) o.drawImage(node.mask.canvas, node.mask.x, node.mask.y); d.globalCompositeOperation = "destination-in"; d.drawImage(old, 0, 0); } delete node.paths; const { vectorMask: gone, ...keep } = node.keep; node.keep = keep; node.mask = { canvas: sheet, x: 0, y: 0, outside: false, on: true, linked: true }; commit("Rasterize Vector Mask"); }
/** Path operations for the chosen parts of a path. */
export function operate(how) { const c = steady(); if (!c || !knots.size) return false; const at = new Set([...knots].map(k => +k.split(":")[0])); c.put(c.paths.map((p, i) => at.has(i) ? { ...p, operation: how } : p)); commit("Path Operation"); return true; }
/** Forward, back, to the front, or to the back within the path. */
export function arrangePath(way) { const c = steady(); if (!c || !knots.size) return; const at = new Set([...knots].map(k => +k.split(":")[0])), mine = c.paths.filter((_, i) => at.has(i)), rest = c.paths.filter((_, i) => !at.has(i)), first = Math.min(...at), n = { front: rest.length, back: 0, up: Math.min(rest.length, first + 1), down: Math.max(0, first - 1) }[way]; c.put([...rest.slice(0, n), ...mine, ...rest.slice(n)]); knots = new Set(mine.flatMap((p, i) => p.knots.map((_, j) => key(n + i, j)))); commit("Arrange Path"); }

/* ---------- to and from the other apps: SVG in points, see image/CLAUDE.md ---------- */
const NS = "http://www.w3.org/2000/svg";
export function toSvg(parts) {
  const { width, height, dpi } = state.doc, k = 72 / (dpi || 72), n = v => Math.round(v * 1000) / 1000, svg = document.implementation.createDocument(NS, "svg", null), root = svg.documentElement;
  for (const [a, v] of Object.entries({ "data-ahhbode": "image", width: `${n(width * k)}pt`, height: `${n(height * k)}pt`, viewBox: `0 0 ${n(width * k)} ${n(height * k)}` })) root.setAttribute(a, v);
  for (const { paths, fill, stroke, width: w } of parts) for (const some of joined(paths)) { const p = svg.createElementNS(NS, "path"), rule = some[0].fillRule === "non-zero" && some.length === 1 ? "nonzero" : "evenodd"; for (const [a, v] of Object.entries({ d: toD(some.map(q => move(q, [k, 0, 0, k, 0, 0]))), fill: fill || "none", "fill-rule": rule, stroke: stroke || (fill ? "none" : "#000000"), "stroke-width": n(stroke ? w * k : 1) })) p.setAttribute(a, v); root.append(p); }
  return new XMLSerializer().serializeToString(svg);
}
/** Paths that cut holes into each other must stay one element. */
const joined = paths => paths.some(p => ["subtract", "exclude", "intersect"].includes(p.operation)) ? [paths] : together(paths);
export const partOf = node => ({ paths: node.paths, fill: node.line?.fillEnabled === false ? null : hex(node.paint?.color || { r: 0, g: 0, b: 0 }), ...(node.line?.strokeEnabled ? { stroke: hex(node.line.content?.color || { r: 0, g: 0, b: 0 }), width: node.line.lineWidth?.value || 1 } : {}) });
/** Copy the chosen path. True when a path was meant. */
export function copyPath(cutting) { if (!doing()) return false; const c = steady(); if (!c?.paths.length) return false; const paths = meant(c); hand(toSvg([c.node?.kind === "shape" ? { ...partOf(c.node), paths } : { paths }])); if (cutting) { c.put(c.paths.filter(p => !paths.includes(p) && !paths.some(q => q.knots === p.knots))); drop(); tidy(); commit("Cut Path"); } return true; }
/** The chosen shape layers as SVG, or nothing. */
export function shapeText() { const all = [...walk()].map(([n]) => n).filter(n => state.picked.includes(n.id) && n.kind === "shape"); if (!all.length || all.length < state.picked.length) return ""; lastAs = "shape"; return lastText = toSvg(all.map(partOf)); }
let lastText = "", lastAs = null; const hand = (text, words = "Path copied.") => { lastText = text; lastAs = "path"; navigator.clipboard?.writeText(text).then(() => say(words)).catch(() => say("The browser did not allow it. The path can only be pasted in this app.")); };
/** What was copied here goes back in as what it was, without a question. */
export const heldAs = text => text.trim() === lastText.trim() ? lastAs : undefined;
export const isSvg = text => /^\s*(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*|<!DOCTYPE[^>]*>\s*)*<svg[\s>]/i.test(text || "");
const matrix = text => { let m = [1, 0, 0, 1, 0, 0]; const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]], R = Math.PI / 180; for (const [, name, list] of (text || "").matchAll(/(\w+)\s*\(([^)]*)\)/g)) { const v = list.split(/[\s,]+/).filter(Boolean).map(Number), c = Math.cos(v[0] * R), s = Math.sin(v[0] * R); m = mul(m, { matrix: v, translate: [1, 0, 0, 1, v[0], v[1] || 0], scale: [v[0], 0, 0, v[1] ?? v[0], 0, 0], rotate: v.length > 2 ? mul(mul([1, 0, 0, 1, v[1], v[2]], [c, s, -s, c, 0, 0]), [1, 0, 0, 1, -v[1], -v[2]]) : [c, s, -s, c, 0, 0], skewX: [1, 0, Math.tan(v[0] * R), 1, 0, 0], skewY: [1, Math.tan(v[0] * R), 0, 1, 0, 0] }[name] || [1, 0, 0, 1, 0, 0]); } return [m, mul]; };
/** Reads an SVG: { width, height, parts: [{ paths, fill, stroke, width }] } in the pixels of this picture. Null when there are no paths. */
export function fromSvg(text) {
  const root = new DOMParser().parseFromString(text, "image/svg+xml").documentElement; if (root.localName !== "svg") return null; const [, mul] = matrix(""), dpi = state.doc?.dpi || 72;
  const UNIT = { pt: 1, px: .75, "": .75, in: 72, cm: 72 / 2.54, mm: 72 / 25.4, pc: 12 }, long = v => { const m = /^\s*([\d.eE+-]+)\s*([a-z]*)\s*$/.exec(v || ""); return m && m[2] in UNIT ? +m[1] * UNIT[m[2]] : null; }, vb = (root.getAttribute("viewBox") || "").split(/[\s,]+/).map(Number), box = vb.length === 4 && vb[2] > 0 && vb[3] > 0 ? vb : null, W = long(root.getAttribute("width")) ?? (box ? box[2] * .75 : 300), H = long(root.getAttribute("height")) ?? (box ? box[3] * W / box[2] : 150), k = dpi / 72;
  const fitIn = box ? Math.min(W / box[2], H / box[3]) : .75, start = mul([k, 0, 0, k, 0, 0], box ? [fitIn, 0, 0, fitIn, (W - box[2] * fitIn) / 2 - box[0] * fitIn, (H - box[3] * fitIn) / 2 - box[1] * fitIn] : [fitIn, 0, 0, fitIn, 0, 0]), parts = [], paper = newCanvas(1, 1).getContext("2d");
  const color = v => { if (!v || v === "none" || v.startsWith("url")) return null; paper.fillStyle = "#000001"; paper.fillStyle = v; const got = paper.fillStyle; return /^#/.test(got) ? got : "#000000"; };
  (function go(node, m, look) {
    for (const n of node.children) {
      if (["defs", "clipPath", "mask", "symbol", "pattern", "marker", "style", "title", "desc", "metadata"].includes(n.localName)) continue; const css = Object.fromEntries((n.getAttribute("style") || "").split(";").map(p => p.split(":").map(q => q.trim())).filter(p => p.length === 2)), now = { ...look }; for (const a of ["fill", "stroke", "stroke-width", "fill-rule", "display"]) { const v = css[a] ?? n.getAttribute(a); if (v && v !== "inherit") now[a] = v; } if (now.display === "none") continue;
      const M = mul(m, matrix(n.getAttribute("transform"))[0]), g = (a, or = 0) => parseFloat(n.getAttribute(a)) || or; let d = null;
      if (n.localName === "path") d = n.getAttribute("d"); else if (n.localName === "rect") { const x = g("x"), y = g("y"), w = g("width"), h = g("height"), rx = Math.min(w / 2, g("rx", g("ry"))), ry = Math.min(h / 2, g("ry", g("rx"))); if (w && h) d = rx && ry ? `M${x + rx} ${y}H${x + w - rx}A${rx} ${ry} 0 0 1 ${x + w} ${y + ry}V${y + h - ry}A${rx} ${ry} 0 0 1 ${x + w - rx} ${y + h}H${x + rx}A${rx} ${ry} 0 0 1 ${x} ${y + h - ry}V${y + ry}A${rx} ${ry} 0 0 1 ${x + rx} ${y}Z` : `M${x} ${y}H${x + w}V${y + h}H${x}Z`; }
      else if (n.localName === "circle" || n.localName === "ellipse") { const rx = g("rx", g("r")), ry = g("ry", g("r")), x = g("cx"), y = g("cy"); if (rx && ry) d = `M${x} ${y - ry}A${rx} ${ry} 0 0 1 ${x + rx} ${y}A${rx} ${ry} 0 0 1 ${x} ${y + ry}A${rx} ${ry} 0 0 1 ${x - rx} ${y}A${rx} ${ry} 0 0 1 ${x} ${y - ry}Z`; }
      else if (n.localName === "line") d = `M${g("x1")} ${g("y1")}L${g("x2")} ${g("y2")}`; else if (n.localName === "polyline" || n.localName === "polygon") d = `M${n.getAttribute("points") || ""}${n.localName === "polygon" ? "Z" : ""}`;
      if (d) { const paths = fromD(d).map((p, i) => { const q = move(p, M); q.fillRule = now["fill-rule"] === "evenodd" ? "even-odd" : "non-zero"; if (i) delete q.operation; return q; }); if (paths.length) parts.push({ paths, fill: color(now.fill ?? "#000000"), stroke: color(now.stroke), width: (parseFloat(now["stroke-width"]) || 1) * Math.sqrt(Math.abs(M[0] * M[3] - M[1] * M[2])) }); } go(n, M, now);
    }
  })(root, start, {});
  return parts.length ? { width: W * k, height: H * k, parts } : null;
}
let kindOf = "shape";
/** Paste an SVG: as a Shape Layer, a Path, or Pixels. */
export async function pasteSvg(text, as) {
  let got; try { got = fromSvg(text); } catch (error) { console.warn(error); } if (!got) { say("There is no path in what was copied."); return; } const s = { as: as || kindOf };
  if (!as && !await dialog("Paste", close => [el("small", {}, "The clipboard holds paths."), el("label", { class: "line" }, "Paste As", choice({ pixels: "Pixels", path: "Path", shape: "Shape Layer" }, s.as, v => { s.as = v; }, "Paste As")), oks(close)], { class: "short" })) return; kindOf = s.as;
  const b = extent(got.parts.flatMap(p => p.paths)); if (!b) return say("There is no path in what was copied."); const { width, height } = state.doc, M = [1, 0, 0, 1, width / 2 - b.x - b.w / 2, height / 2 - b.y - b.h / 2], parts = got.parts.map(p => ({ ...p, paths: p.paths.map(q => move(q, M)) }));
  if (s.as === "path") { const c = current(), paths = parts.flatMap(p => p.paths); if (c && c.node?.kind !== "shape") { c.put([...c.paths, ...paths]); commit("Paste Path"); } else work(paths, "Paste Path"); showPaths(); return; }
  const made = parts.map((p, i) => { const node = layer({ name: `Shape ${[...walk()].filter(([n]) => n.kind === "shape").length + i + 1}`, kind: "shape", paint: { type: "color", color: unhex(p.fill || "#000000") }, paths: p.paths, ...(p.stroke || !p.fill ? { line: { ...lineOf(unhex(p.stroke || "#000000"), Math.max(.1, p.width)), strokeEnabled: !!p.stroke, fillEnabled: !!p.fill } } : {}) }); redraw(node); return node; });
  if (s.as === "pixels") { const { flatten, tight } = await import("./model.js"), one = tight(flatten(made, `Layer ${[...walk()].length + 1}`)); insert(one); return commit("Paste"); }
  const node = made.length === 1 ? made[0] : layer({ name: "Pasted Paths", kind: "group", blend: "pass through", open: true, children: made }); insert(node); state.doc.pathOn = null; commit("Paste Shape Layer");
}
export async function exportPaths() {
  const { doc } = state, own = [...walk()].map(([n]) => n).filter(n => n.paths?.length), list = [...doc.paths.map(p => [String(p.id), p.name, [{ paths: p.paths }]]), ...own.map(n => [`l${n.id}`, `${n.name} ${n.kind === "shape" ? "Shape Path" : "Vector Mask"}`, [n.kind === "shape" ? partOf(n) : { paths: n.paths }]])]; if (!list.length) return say("There is no path in this picture.");
  let which = "all"; if (!await dialog("Export Paths", close => [el("label", { class: "line" }, "Paths", pull([["all", "All Paths"], ...list.map(([id, name]) => [id, name])], "all", v => { which = v; }, "Paths")), el("small", {}, "Makes an SVG file for Ahhbode Vector, Illustrator, and other drawing programs."), oks(close, "Export")], { class: "short" })) return;
  const text = toSvg(which === "all" ? list.flatMap(l => l[2]) : list.find(l => l[0] === which)[2]), { post } = await import("./files.js"); try { const answer = await post(`/api/finished/${encodeURIComponent(doc.name + ".svg")}`, new Blob([text], { type: "image/svg+xml" })); say(`Saved as ${answer.name}.`, "Show it", () => post("/api/folder")); } catch (error) { say(error.message); }
}

/* ---------- the Paths panel ---------- */
const choose = id => { state.doc.pathOn = id; drop(); steady(); refresh(); panel(); };
export function newPath() { const { doc } = state; let n = 1; while (doc.paths.some(p => p.name === `Path ${n}`)) n++; const p = { name: `Path ${n}`, work: false, paths: [] }; number([p]); const at = doc.paths.findIndex(q => q.work); doc.paths = at < 0 ? [...doc.paths, p] : doc.paths.toSpliced(at, 0, p); doc.pathOn = p.id; drop(); commit("New Path"); }
async function nameFor(p, title) { const input = el("input", { value: p.work ? `Path ${state.doc.paths.filter(q => !q.work).length + 1}` : p.name, "aria-label": "Name", class: "long", autofocus: true }); return await dialog(title, close => [input, oks(close)], { class: "short" }) ? input.value.trim() : ""; }
/** Save Path for the Work Path, Rename for the others. */
async function save(p) { const name = await nameFor(p, p.work ? "Save Path" : "Rename Path"); if (!name) return; const { doc } = state; let made = name, n = 2; while (doc.paths.some(q => q !== p && q.name === made)) made = `${name} ${n++}`; doc.paths = doc.paths.map(q => q.id === p.id ? { ...q, name: made, work: false } : q); commit(p.work ? "Save Path" : "Rename Path"); }
function twin(p) { const { doc } = state, q = { ...p, id: undefined, name: `${p.name} copy`, work: false }; number([q]); const i = doc.paths.indexOf(p); doc.paths = doc.paths.toSpliced(i + 1, 0, q); doc.pathOn = q.id; commit("Duplicate Path"); }
export function dropPath() { const c = current(); if (!c) return; if (c.node) { if (c.node.kind === "shape") return say("This is the outline of a shape layer. Delete the layer instead."); return dropVector(); } const { doc } = state; doc.paths = doc.paths.filter(p => p.id !== c.id); doc.pathOn = null; drop(); commit("Delete Path"); }
function small(paths) { const { width: w, height: h } = state.doc, k = 68 / Math.max(w, h), c = newCanvas(Math.max(1, w * k), Math.max(1, h * k)), d = c.getContext("2d"); area(d, paths, (x, y) => [x * k, y * k]); d.globalCompositeOperation = "destination-over"; d.fillStyle = "#808080"; d.fillRect(0, 0, 99, 99); d.globalCompositeOperation = "source-over"; const s = newCanvas(c.width, c.height).getContext("2d"); area(s, paths, (x, y) => [x * k, y * k]); s.globalCompositeOperation = "source-in"; s.fillStyle = "#fff"; s.fillRect(0, 0, 99, 99); d.fillStyle = "#808080"; d.fillRect(0, 0, 99, 99); d.drawImage(s.canvas, 0, 0); d.strokeStyle = "#1b1b1b"; d.lineWidth = 1; d.beginPath(); for (const p of paths) trail(d, p, (x, y) => [x * k, y * k]); d.stroke(); c.className = "thumb plainThumb"; return c; }
export { small as pathThumb };
export const pathMenu = () => { const c = current(), p = state.doc?.paths.find(q => q.id === c?.id), any = !!c?.paths.length; return [["New Path...", newPath], ["Duplicate Path...", () => twin(p), "", !!p], [p?.work ? "Save Path..." : "Rename Path...", () => save(p), "", !!p], ["Delete Path", dropPath, "", !!p], null, ["Make Work Path...", () => workFrom(), "", !!state.sel], ["Make Selection...", selectionDialog, "", any], ["Fill Path...", fillPath, "", any], ["Stroke Path...", strokePath, "", any], null, ["New Shape Layer from Path", toShape, "", any], ["Vector Mask from Path", maskFrom, "", any && !!active() && !active().paths], ["Copy Path", () => { const paths = c.paths; hand(toSvg([c.node?.kind === "shape" ? partOf(c.node) : { paths }])); }, "", any], ["Export Paths...", exportPaths, "", !!state.doc]]; };
export function panel() {
  const box = $("paths"); if (!box || box.hidden) return; if (!state.doc) return box.replaceChildren(); const c = steady(), { doc } = state, node = active(), rows = doc.paths.map(p => [p.id, p.name, p.paths, p]); if (node?.paths) rows.push([null, `${node.name} ${node.kind === "shape" ? "Shape Path" : "Vector Mask"}`, node.paths, null]);
  const list = el("ul", { role: "listbox", "aria-label": "Paths" }, rows.map(([id, name, paths, p]) => { const on = c && (p ? c.id === id : !!c.node), r = el("li", { class: "layer path" + (on ? " on" : "") + (p?.work ? " work" : ""), role: "option", tabindex: 0, "aria-selected": String(!!on) }, small(paths), el("span", { class: "title" }, name)); r.addEventListener("click", e => { choose(id); if (e.ctrlKey || e.metaKey) { if (current()?.paths.length) toSelection(e.shiftKey && e.altKey ? "both" : e.shiftKey ? "more" : e.altKey ? "less" : "new"); } }); r.addEventListener("dblclick", () => { if (p) save(p); }); r.addEventListener("keydown", e => { if (e.key === "Enter") { choose(id); e.preventDefault(); } if (e.key === "F2" && p) { e.stopPropagation(); save(p); } }); r.addEventListener("contextmenu", e => { e.preventDefault(); choose(id); menu({ x: e.clientX, y: e.clientY }, pathMenu()); }); return r; }));
  list.addEventListener("click", e => { if (e.target === list) choose(0); }); const alt = (now, asks) => e => e.altKey ? asks() : now();
  const f = [button("circle", "Fill path with foreground color (Alt: options)", alt(() => { const q = usable(); if (q) fillNow(meant(q)); }, fillPath), {}, "Fill"), button("ring", "Stroke path with brush (Alt: options)", alt(() => { const q = usable(); if (q) strokeNow(meant(q), { tool: TOOLS[tool.id].paint ? { tone: settings.tone.kind, blur: settings.blur.kind }[tool.id] || tool.id : strokeWith.tool, simulate: strokeWith.simulate }); }, strokePath), {}, "Stroke"), button("select", "Load path as a selection (Ctrl Enter, Alt: options)", alt(() => toSelection(), selectionDialog), {}, "Select"), button("toPath", "Make work path from selection (Alt: options)", alt(() => workFrom(2), () => workFrom()), {}, "Path"), button("mask", "Add a mask", () => { if (c?.paths.length && node && !node.paths) maskFrom(); else import("./commands.js").then(m => m.addMask()); }, {}, "Mask"), button("plus", "Create new path", newPath, {}, "New"), button("trash", "Delete current path", dropPath, {}, "Delete")];
  box.replaceChildren(rows.length ? list : el("ul", {}, el("li", { class: "none" }, "Draw with the Pen Tool, or make a path from a selection.")), el("div", { class: "row foot" }, f));
}
