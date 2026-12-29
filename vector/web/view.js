"use strict";
/* Shows the drawing. Only objects that changed are drawn again. */

const SVG = "http://www.w3.org/2000/svg";
const svg = (tag, attrs = {}, ...kids) => { const n = document.createElementNS(SVG, tag); for (const k in attrs) if (attrs[k] != null) n.setAttribute(k, attrs[k]); n.append(...kids); return n; };
const view = { x: 0, y: 0, z: 1 };
const made = new Map(); // id -> { node, item }
const points = new Set(); // selected anchors, "id:part:index"
let extra = null; // what a tool shows while it works: () => [elements]
let guides = [];
let plain2 = false; // a tool wants no outlines of the selection while it works
let frame = 0;

function draw() { if (!frame) frame = requestAnimationFrame(() => { frame = 0; paint(); }); }
function paint() {
  if (!doc) return;
  const seen = new Set();
  arrange($("art"), doc.layers, seen);
  for (const [id, m] of made) if (!seen.has(id)) { m.item.remove(); dropDefs(id); made.delete(id); }
  $("art").classList.toggle("grey", doc.mode === "grey");
  drawBoards(); placeView(); drawOver(); drawPanels(); drawFrame();
}
function placeView() {
  $("world").setAttribute("transform", `matrix(${view.z} 0 0 ${view.z} ${view.x} ${view.y})`);
  $("zoom").textContent = Math.round(view.z * 100) + " %"; if (current) { drawDocs(); drawRulers(); }
}

function arrange(parent, nodes, seen) {
  let spot = parent.firstChild; const inner = [];
  for (const node of nodes) {
    seen.add(node.id);
    let m = made.get(node.id); if (m && node.type === "path" && !node.brush !== (m.item.tagName === "path")) { if (spot === m.item) spot = spot.nextSibling; m.item.remove(); m = null; }
    if (!m) { m = { node: null, item: svg({ path: node.brush ? "g" : "path", image: "image" }[node.type] || "g", { "data-id": node.id }) }; made.set(node.id, m); }
    if (m.node !== node) { dress(m.item, node); m.node = node; if (node.children) inner.push([m.item, node.children]); }
    else if (node.children) for (const n of walk(node.children)) seen.add(n.id);
    if (m.item !== spot) parent.insertBefore(m.item, spot); else spot = spot.nextSibling;
  }
  while (spot) { const next = spot.nextSibling; if (!seen.has(spot.dataset.id)) spot.remove(); spot = next; }
  for (const [item, kids] of inner) arrange(item, kids, seen); // last, because it may take objects out of this row
}

function dropDefs(id) { for (const part of ["fill", "stroke", "clip"]) document.getElementById(`${part}-${id}`)?.remove(); }
function put(item, attrs) { for (const k in attrs) attrs[k] == null ? item.removeAttribute(k) : item.setAttribute(k, attrs[k]); }
const matrix = m => m && `matrix(${m.map(v => +v.toFixed(6)).join(" ")})`;
function color(node, which, back) {
  const p = node[which];
  document.getElementById(`${which}-${node.id}`)?.remove();
  if (!p) return "none";
  if (!p.kind) return p.rgb;
  const where = p.kind === "linear" ? { x1: p.p[0], y1: p.p[1], x2: p.p[2], y2: p.p[3] } : { cx: p.p[0], cy: p.p[1], r: p.p[2], fx: p.p[3], fy: p.p[4] };
  $("defs").append(svg(p.kind + "Gradient", { id: `${which}-${node.id}`, gradientUnits: "userSpaceOnUse", gradientTransform: matrix(back ? mul(p.m, inverse(back)) : p.m), ...where }, ...p.stops.map(s => svg("stop", { offset: s.at, "stop-color": s.rgb }))));
  return `url(#${which}-${node.id})`;
}
function dress(item, n) {
  item.style.mixBlendMode = n.blend && n.blend !== "normal" ? n.blend : "";
  put(item, { opacity: (n.opacity ?? 1) < 1 ? n.opacity : null, display: n.visible === false ? "none" : null, "pointer-events": n.locked ? "none" : null });
  if (n.children) {
    document.getElementById(`clip-${n.id}`)?.remove();
    if (n.clip) $("defs").append(svg("clipPath", { id: `clip-${n.id}` }, svg("path", { d: pathData(n.clip.shape), "clip-rule": n.clip.rule || "nonzero" })));
    return put(item, { "clip-path": n.clip ? `url(#clip-${n.id})` : null });
  }
  if (n.type === "image") return put(item, { href: `/drawings/${key}/${n.src}`, width: n.w, height: n.h, preserveAspectRatio: "none", transform: matrix(n.m) });
  if (n.brush) {
    if (!item.firstChild) item.append(svg("path"), svg("path")); const [body, ink] = item.childNodes, paint2 = n.stroke ? color(n, "stroke") : "none";
    put(body, { d: pathData(n.shape), fill: color(n, "fill"), "fill-rule": n.rule || null, "fill-opacity": n.fillOpacity ?? null }); return put(ink, { d: n.stroke ? pathData(inkOf(n)) : "M0 0", fill: paint2, "fill-rule": n.brush.kind === "art" ? "evenodd" : "nonzero", "fill-opacity": n.strokeOpacity ?? null });
  }
  if (n.type === "text") dressText(item, n);
  put(item, { d: n.type === "text" ? null : pathData(n.shape), transform: n.type === "text" ? matrix(n.m) : null, fill: color(n, "fill", n.type === "text" && n.m), stroke: color(n, "stroke", n.type === "text" && n.m),
    "fill-rule": n.rule || null, "fill-opacity": n.fillOpacity ?? null, "stroke-opacity": n.strokeOpacity ?? null, "stroke-width": n.stroke ? n.width || 1 : null, "stroke-linecap": n.cap || null, "stroke-linejoin": n.join || null,
    "stroke-miterlimit": n.stroke ? n.miter || 10 : null, "stroke-dasharray": n.stroke && n.dash?.length ? n.dash.join(" ") : null });
  if (n.type === "text" && !n.locked) item.setAttribute("pointer-events", "bounding-box");
}

/* ---- pages under the drawing, and help lines on them ---- */
let boardId = null;
const board = () => doc.artboards.find(b => b.id === boardId) || doc.artboards[0];
let boardsShown = "";
function drawBoards() {
  const now = JSON.stringify([doc.artboards, boardId, showLines]);
  if (now === boardsShown) return;
  boardsShown = now;
  $("boards").replaceChildren(...doc.artboards.map(b => svg("rect", { x: b.x, y: b.y, width: b.w, height: b.h, class: "page" })));
  $("lines").replaceChildren(...doc.artboards.flatMap(b => {
    const out = [];
    if (doc.artboards.length > 1) out.push(svg("rect", { x: b.x, y: b.y, width: b.w, height: b.h, class: "edge" + (b === board() ? " on" : "") }));
    if (!showLines) return out;
    if (b.bleed) out.push(svg("rect", { x: b.x - b.bleed, y: b.y - b.bleed, width: b.w + 2 * b.bleed, height: b.h + 2 * b.bleed, class: "bleed" }));
    for (const [x, w] of columnsOf(b)) out.push(svg("rect", { x, y: b.y + (b.margin || 0), width: w, height: Math.max(b.h - 2 * (b.margin || 0), 0), class: "margin" }));
    return out;
  }));
}
/** Text columns of a page: [[x, width]]. */
function columnsOf(b) {
  const n = b.columns || 1, m = b.margin || 0, gap = n > 1 ? b.gap ?? 12 : 0, w = (b.w - 2 * m - gap * (n - 1)) / n;
  return (m || n > 1) && w > 0 ? Array.from({ length: n }, (_, i) => [b.x + m + i * (w + gap), w]) : [];
}
let showLines = true;

/* ---- selection, points, and guides over the drawing ---- */
const toScreen = (x, y) => [x * view.z + view.x, y * view.z + view.y];
const outline = (shape, cls, m) => svg("path", { d: pathData(moveShape(shape, m ? mul(m, [view.z, 0, 0, view.z, view.x, view.y]) : [view.z, 0, 0, view.z, view.x, view.y])), class: cls });
function shapesIn(node) { return node.children ? [...(node.clip ? [node.clip.shape] : []), ...node.children.slice(0, 200).flatMap(shapesIn)] : [node.type === "path" ? node.shape : node.area ? moveShape(node.area, node.m) : node.along ? moveShape(node.along.path, node.m) : boxShape(node.type === "image" ? [0, 0, node.w, node.h] : node.box || [0, 0, 1, 1], node.m)]; }
const GRIPS = [[0, 0], [.5, 0], [1, 0], [1, .5], [1, 1], [.5, 1], [0, 1], [0, .5]];
function drawOver() {
  const out = [], nodes = picked(), kept = bandNow();
  if (inside && find(inside)) { const b = boxOf(find(inside).node); if (b) out.push(outline(boxShape([b[0] - 6 / view.z, b[1] - 6 / view.z, b[2] + 6 / view.z, b[3] + 6 / view.z], ONE), "inside")); }
  if (guidesShown) (doc.guides || []).forEach(([way, v], i) => { const p = toScreen(v, v), at0 = way === "x" ? { x1: p[0], x2: p[0], y1: 0, y2: 9999 } : { x1: 0, x2: 9999, y1: p[1], y2: p[1] }; out.push(svg("line", { ...at0, class: "pulled" })); if (!guidesLocked && ["select", "points"].includes(tool)) out.push(svg("line", { ...at0, class: "pull " + way, "data-guide": i })); });
  if (edges && !plain2) for (const n of nodes) { const k = layerColor(n.id); for (const s of n.trace ? [] : shapesIn(n).slice(0, 300)) { const o = outline(s, "picked"); o.style.stroke = k; out.push(o); } }
  if (edges && !kept && (tool === "select" && nodes.length)) {
    const b = pickedBox();
    if (b && !boundingBox) {} else if (b) {
      const [x0, y0] = toScreen(b[0], b[1]), [x1, y1] = toScreen(b[2], b[3]), small = Math.max(x1 - x0, y1 - y0) < 26, room = [x1 - x0 > 34, y1 - y0 > 34];
      out.push(svg("rect", { x: x0, y: y0, width: x1 - x0, height: y1 - y0, class: "frame" }));
      if (!nodes.some(n => n.locked)) {
        for (const [gx, gy] of [[0, 0], [1, 0], [1, 1], [0, 1]]) out.push(svg("circle", { cx: x0 + (x1 - x0) * gx + (gx ? 9 : -9), cy: y0 + (y1 - y0) * gy + (gy ? 9 : -9), r: 11, class: "turnzone", "data-grip": "turn" }));
        for (const [gx, gy] of GRIPS) if (small ? gx === 1 && gy === 1 : (gx !== .5 || room[0]) && (gy !== .5 || room[1])) out.push(svg("rect", { x: x0 + (x1 - x0) * gx - 3.5, y: y0 + (y1 - y0) * gy - 3.5, width: 7, height: 7, class: "grip", "data-grip": `${gx},${gy}` }));
      }
    }
  }
  if (edges && !kept && ["select", "points"].includes(tool) && nodes.length === 1 && nodes[0].rect && !nodes[0].locked) { // drag a small ring to round the corners
    const { x, y, w, h, r } = nodes[0].rect, [x0, y0] = toScreen(x, y), [x1, y1] = toScreen(x + w, y + h), d = Math.max(r * view.z, 15);
    if (Math.min(x1 - x0, y1 - y0) > 60) for (const [cx, cy] of [[x0 + d, y0 + d], [x1 - d, y0 + d], [x1 - d, y1 - d], [x0 + d, y1 - d]]) out.push(svg("circle", { cx, cy, r: 4, class: "cornergrip", "data-round": `${cx < (x0 + x1) / 2 ? 0 : 1},${cy < (y0 + y1) / 2 ? 0 : 1}` }));
  }
  if (["rotate", "scale", "reflect"].includes(tool) && nodes.length) { const [x, y] = toScreen(...middle()); out.push(svg("circle", { cx: x, cy: y, r: 5, class: "pivot" }), svg("path", { d: `M${x - 9} ${y}H${x + 9}M${x} ${y - 9}V${y + 9}`, class: "pivot" })); }
  if (POINT_TOOLS.includes(tool)) for (const n of nodes) if (n.type === "path") out.push(...drawPoints(n));
  if (tool === "gradient" && nodes.length === 1 && nodes[0].fill?.kind) {
    const f = nodes[0].fill, a = toScreen(...at(f.m, f.p[0], f.p[1])), b = toScreen(...(f.kind === "linear" ? at(f.m, f.p[2], f.p[3]) : at(f.m, f.p[0] + f.p[2], f.p[1])));
    out.push(svg("line", { x1: a[0], y1: a[1], x2: b[0], y2: b[1], class: "gline" }), svg("circle", { cx: a[0], cy: a[1], r: 6, class: "grip" }), svg("rect", { x: b[0] - 5, y: b[1] - 5, width: 10, height: 10, class: "grip" }));
  }
  if (tool === "page") { const b = board(), [x, y] = toScreen(b.x, b.y), w = b.w * view.z, h = b.h * view.z;
    out.push(svg("rect", { x, y, width: w, height: h, class: "pageframe" }), ...[[1, .5], [1, 1], [.5, 1]].map(([gx, gy]) => svg("rect", { x: x + w * gx - 6, y: y + h * gy - 6, width: 12, height: 12, rx: 3, class: "grip", "data-page": `${gx},${gy}` }))); }
  for (const [way, v] of guides) { const p = toScreen(v, v); out.push(svg("line", way === "x" ? { x1: p[0], x2: p[0], y1: 0, y2: 9999, class: "guide" } : { x1: 0, x2: 9999, y1: p[1], y2: p[1], class: "guide" })); }
  out.push(...typeOver(nodes)); if (typing) out.push(...drawCaret());
  if (kept && !extra) out.push(...bandLook(kept.b, true)); if (extra) out.push(...extra());
  $("over").replaceChildren(...out);
}
function drawPoints(node) {
  const tint = layerColor(node.id), out = [], total = node.shape.reduce((n, s) => n + s.p.length, 0);
  node.shape.forEach((s, si) => s.p.forEach((a, i) => {
    const id = `${node.id}:${si}:${i}`, on = points.has(id), [x, y] = toScreen(a[0], a[1]);
    const count = s.p.length, near = [i - 1, i + 1].some(j => points.has(`${node.id}:${si}:${s.closed ? (j + count) % count : j}`));
    if (on || near) for (const h of [2, 4]) if (a[h] !== a[0] || a[h + 1] !== a[1]) { const [hx, hy] = toScreen(a[h], a[h + 1]); out.push(svg("line", { x1: x, y1: y, x2: hx, y2: hy, class: "arm", style: `--k:${tint}` }), svg("circle", { cx: hx, cy: hy, r: 3.5, class: "handle", "data-handle": `${id}:${h}`, style: `--k:${tint}` })); }
    if (total < 3000) out.push(svg("rect", { x: x - 3.5, y: y - 3.5, width: 7, height: 7, class: "point" + (on ? " on" : ""), "data-point": id, style: `--k:${tint}` }));
  }));
  return out;
}

/** Tools that show the points of a path. */
const POINT_TOOLS = ["points", "pen", "curvature", "smooth", "patheraser", "addpoint", "delpoint", "convert", "scissors"];

/* ---- moving around ---- */
function zoomTo(z, x = $("canvas").clientWidth / 2, y = $("canvas").clientHeight / 2) {
  z = clamp(z, .02, 64); const k = z / view.z;
  view.x = x - (x - view.x) * k; view.y = y - (y - view.y) * k; view.z = z; placeView(); drawOver(); moveTyping();
}
function showBox(b, room = 60) {
  const w = $("canvas").clientWidth, h = $("canvas").clientHeight, z = clamp(Math.min((w - 2 * room) / (b[2] - b[0] || 1), (h - 2 * room) / (b[3] - b[1] || 1)), .02, 24);
  Object.assign(view, { z, x: w / 2 - (b[0] + b[2]) / 2 * z, y: h / 2 - (b[1] + b[3]) / 2 * z }); placeView(); drawOver(); moveTyping();
}
const boardBox = b => [b.x, b.y, b.x + b.w, b.y + b.h];
const showBoard = (b = board()) => { boardId = b.id; showBox(boardBox(b)); draw(); };
const showAll = () => showBox(doc.artboards.map(boardBox).reduce(join2));
