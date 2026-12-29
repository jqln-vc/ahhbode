/* The part of the picture on the screen: size, place, and what is drawn over it. */
import { state, onChange, here } from "./model.js";
import { picture, smaller } from "./render.js";

const $ = id => document.getElementById(id);
export const view = { zoom: 1, x: 0, y: 0, ink: null, overlay: null, fitted: true, W: 1, H: 1, dpr: 1 };
const main = () => $("picture"), over = () => $("over");

/** From the window to the picture, and back. */
export const toDoc = e => { const r = over().getBoundingClientRect(); return [(e.clientX - r.left - view.x) / view.zoom, (e.clientY - r.top - view.y) / view.zoom]; };
export const toScreen = (x, y) => [x * view.zoom + view.x, y * view.zoom + view.y];

/** Show all of it. `large`: a small picture may also be made larger. */
export function fit(large) {
  const { doc } = state; if (!doc) return; large = large === true;
  view.zoom = Math.min((view.W - 40) / doc.width, (view.H - 40) / doc.height, large ? 32 : 1); view.fitted = large ? "large" : true; center();
}
export function center() { const { doc } = state; view.x = (view.W - doc.width * view.zoom) / 2; view.y = (view.H - doc.height * view.zoom) / 2; look(); }
export function zoomTo(zoom, px = view.W / 2, py = view.H / 2) {
  view.fitted = false; zoom = Math.max(.02, Math.min(32, zoom)); const k = zoom / view.zoom;
  view.x = px - (px - view.x) * k; view.y = py - (py - view.y) * k; view.zoom = zoom; look();
}
export function pan(dx, dy) { view.fitted = false; view.x += dx; view.y += dy; look(); }
function look() {
  const { doc } = state, keep = 60; // a corner always stays in sight
  if (doc) { view.x = Math.max(keep - doc.width * view.zoom, Math.min(view.W - keep, view.x)); view.y = Math.max(keep - doc.height * view.zoom, Math.min(view.H - keep, view.y)); }
  const now = here(); if (now) now.view = { zoom: view.zoom, x: view.x, y: view.y, fitted: view.fitted };
  document.dispatchEvent(new Event("zoom")); draw(); ants(true);
}

/** A tab comes back as it was left. */
function back() { const kept = here()?.view; if (!kept || kept.fitted) return state.doc ? fit(kept?.fitted === "large") : look(); Object.assign(view, kept); look(); }

let waiting = false, dirty = null;
/** Draw soon. `part`: only this box of the picture changed, as [left, top, right, bottom], which keeps a brush quick on large photos. */
export function draw(part) {
  if (!part) dirty = "all"; else if (dirty !== "all") dirty = dirty ? [Math.min(dirty[0], part[0]), Math.min(dirty[1], part[1]), Math.max(dirty[2], part[2]), Math.max(dirty[3], part[3])] : part;
  if (!waiting) { waiting = true; requestAnimationFrame(() => { const what = dirty; waiting = false; dirty = null; paint(what === "all" ? null : what); }); }
}
let board = null;
export function squares(c) {
  if (!board) { const b = document.createElement("canvas"); b.width = b.height = 16; const d = b.getContext("2d"); d.fillStyle = "#fff"; d.fillRect(0, 0, 16, 16); d.fillStyle = "#d9d9d9"; d.fillRect(0, 0, 8, 8); d.fillRect(8, 8, 8, 8); board = b; }
  return c.createPattern(board, "repeat");
}
function paint(part) {
  const canvas = main(), c = canvas.getContext("2d"), { doc } = state, S = view.dpr;
  c.setTransform(1, 0, 0, 1, 0, 0);
  if (!part) c.clearRect(0, 0, canvas.width, canvas.height);
  if (doc) {
    const z = view.zoom, room = 2 / Math.min(1, z), box = part ? [part[0] - room, part[1] - room, part[2] + room, part[3] + room] : [0, 0, doc.width, doc.height];
    const x0 = Math.max(0, box[0], -view.x / z) | 0, y0 = Math.max(0, box[1], -view.y / z) | 0, x1 = Math.min(doc.width, Math.ceil(box[2]), Math.ceil((view.W - view.x) / z)), y1 = Math.min(doc.height, Math.ceil(box[3]), Math.ceil((view.H - view.y) / z));
    if (x1 > x0 && y1 > y0) {
      const sheet = picture(doc, { x: x0, y: y0, w: x1 - x0, h: y1 - y0, scale: Math.min(1, z * S), quick: true, ink: (doc.mode === "cmyk" ? doc.proof !== false : doc.mode === "rgb" && doc.proof === true) ? view.ink : null });
      const [px, py] = toScreen(x0, y0), w = (x1 - x0) * z * S, h = (y1 - y0) * z * S;
      c.save(); c.beginPath();
      if (part) { const [ax, ay] = toScreen(Math.max(0, part[0]), Math.max(0, part[1])), [bx, by] = toScreen(Math.min(doc.width, part[2]), Math.min(doc.height, part[3])); c.rect(Math.floor(ax * S), Math.floor(ay * S), Math.ceil((bx - ax) * S) + 1, Math.ceil((by - ay) * S) + 1); c.clip(); }
      else { c.shadowColor = "rgba(0,0,0,.3)"; c.shadowBlur = 6 * S; c.fillStyle = "#fff"; c.fillRect(px * S, py * S, w, h); c.shadowColor = "transparent"; }
      c.save(); c.translate(Math.round(view.x * S), Math.round(view.y * S)); c.fillStyle = squares(c); c.fillRect(px * S - Math.round(view.x * S), py * S - Math.round(view.y * S), w, h); c.restore();
      c.imageSmoothingEnabled = z * S < 2; c.drawImage(sheet, px * S, py * S, w, h); c.restore();
    }
  }
  drawOver();
}

/* ---------- the moving line around a selection, and the marks of the tools ---------- */
let edge = null, phase = 0;
/** dx, dy: how far the selection is being dragged at the moment. */
function ants(again, dx = 0, dy = 0) {
  if (!again) return;
  edge = null;
  if (!state.sel || !state.doc) return drawOver();
  const w = Math.round(view.W), h = Math.round(view.H), a = document.createElement("canvas"); a.width = w; a.height = h;
  const c = a.getContext("2d"), z = view.zoom, [from, k] = smaller(state.sel, z);
  c.imageSmoothingEnabled = z < 1; c.drawImage(from, view.x + dx * z, view.y + dy * z, from.width / k * z, from.height / k * z);
  const d = new Uint32Array(c.getImageData(0, 0, w, h).data.buffer), list = [], out = 0x80000000; // selected: more than half opaque
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) if (d[i] >= out && (!x || !y || x === w - 1 || y === h - 1 || d[i - 1] < out || d[i + 1] < out || d[i - w] < out || d[i + w] < out)) list.push(x, y);
  edge = new Int16Array(list); drawOver();
}
function drawOver() {
  const canvas = over(), c = canvas.getContext("2d");
  c.setTransform(view.dpr, 0, 0, view.dpr, 0, 0); c.clearRect(0, 0, view.W, view.H);
  if (!state.doc) return;
  if (edge && !view.quiet) {
    c.fillStyle = "#fff"; for (let i = 0; i < edge.length; i += 2) if ((edge[i] + edge[i + 1] + phase & 7) < 4) c.fillRect(edge[i], edge[i + 1], 1, 1);
    c.fillStyle = "#111"; for (let i = 0; i < edge.length; i += 2) if ((edge[i] + edge[i + 1] + phase & 7) >= 4) c.fillRect(edge[i], edge[i + 1], 1, 1);
  }
  view.overlay?.(c);
}
export const refresh = drawOver, march = (dx, dy) => ants(true, dx, dy);
setInterval(() => { if (edge && !document.hidden) { phase = phase + 1 & 7; drawOver(); } }, 160);

export function begin() {
  new ResizeObserver(() => {
    const r = $("stage").getBoundingClientRect(); view.W = r.width; view.H = r.height; view.dpr = devicePixelRatio || 1;
    for (const canvas of [main(), over()]) { canvas.width = Math.round(view.W * view.dpr); canvas.height = Math.round(view.H * view.dpr); }
    if (view.fitted && state.doc) fit(view.fitted === "large"); else look();
  }).observe($("stage"));
  onChange(what => { if (what === "doc" || what === "doc-size") { if (what === "doc") back(); else look(); } else if (what === "tabs") return; else { draw(); if (what !== "live") ants(true); } });
}
