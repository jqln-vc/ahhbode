"use strict";
/* The Eraser. What is under the circle goes while the pointer moves, as with a brush on a picture: masks hide it during the drag (`hiding`).
   After the drag, regions.py really cuts, and `rub` puts the result in the place of each object:
     a fill         becomes smaller, or falls into several shapes
     a line         stays a line if the cut goes straight through it, otherwise what is left of it becomes a shape
     a brush line   becomes the shape that was painted
     text           becomes the shapes of its letters
     a picture      stays whole inside a clipping mask, so nothing of it is lost
   What is touched first decides: a selected object, then only the selection is erased. Anything else, then everything that is not locked. */

const free2 = n => !n.locked && n.visible !== false;
/** Where an object can be seen, with its line. */
const seenBox = n => n.type !== "path" ? boxOf(n) : n.brush && n.stroke ? join2(boxOf(n), shapeBox(inkOf(n))) : n.stroke ? swell(boxOf(n) || [0, 0, 0, 0], (n.width || 1) * .75) : boxOf(n);
/** Pictures alone in a clipping mask: the mask is cut, not the picture. */
const framed = n => n.clip && n.children.length && n.children.every(c => c.type === "image");
/** All objects the eraser may change in a box. */
function underBox(b, only, nodes = only ? picked() : doc.layers, out = new Set()) {
  for (const n of nodes) if (free2(n)) { if (n.children && !framed(n)) underBox(b, false, n.children, out); else if (touches(seenBox(n), b)) out.add(n); } return out;
}
/** Is anything of an object under the tip? */
function covers(n, [x, y], r) {
  const spots = [[0, 0]]; for (const part of [.5, .96]) for (let i = 0; i < 12; i++) spots.push([Math.cos(i * Math.PI / 6) * r * part, Math.sin(i * Math.PI / 6) * r * part]); const here = spots.map(([a, b]) => [x + a, y + b]);
  if (n.type === "image") { const back = inverse(n.m); return here.some(q => { const [u, v] = at(back, ...q); return u >= 0 && v >= 0 && u <= n.w && v <= n.h; }); }
  if (n.children) return n.children.some(c => covers(c, [x, y], r)) && here.some(q => inShape(n, q));
  const item = made.get(n.id)?.item; if (!item) return false; const back = n.type === "text" && n.m ? inverse(n.m) : ONE;
  return (item.tagName === "path" ? [item] : [...item.querySelectorAll("path")]).some(p => { const look = getComputedStyle(p), fill = look.fill !== "none", line = look.stroke !== "none"; return here.some(q => { const s = Object.assign($("canvas").createSVGPoint(), Object.fromEntries(at(back, ...q).map((v, i) => ["xy"[i], v]))); return fill && p.isPointInFill(s) || line && p.isPointInStroke(s); }); });
}
function inShape(n, [x, y]) { const p = svg("path", { d: pathData(n.clip.shape), "clip-rule": n.clip.rule || "nonzero", "fill-rule": n.clip.rule || "nonzero" }); return p.isPointInFill(Object.assign($("canvas").createSVGPoint(), { x, y })); }

/* ---- what is seen during the drag ---- */
const wholes = new WeakMap();
/** A layer or group that can be hidden as one: nothing in it is locked, and nothing in it mixes its color with what lies below. */
const whole = n => { if (!wholes.has(n)) wholes.set(n, !n.children || n.children.every(c => !c.locked && (c.visible === false || !c.blend || c.blend === "normal") && whole(c))); return wholes.get(n); };
/** The selection in as few objects as possible: a group instead of all that is in it. */
const chosenWhole = nodes => { const full = n => sel.has(n.id) || n.children?.length > 0 && n.children.every(full); return nodes.flatMap(n => full(n) ? [n] : n.children ? chosenWhole(n.children) : []); };
const MASKS = 40; // more of them make the drag slow. Then the rest is painted over in the color of the paper
function hiding(width) {
  const masks = new Map(); let shown = "", chosen2 = null, cover = null;
  function targets(b, only, nodes = only ? chosen2 ||= chosenWhole(doc.layers) : doc.layers, out = []) { for (const n of nodes) if (free2(n)) { if (n.children && !framed(n) && !(whole(n) && n.children.length)) targets(b, false, n.children, out); else if (n.children && !framed(n) || touches(seenBox(n), b)) out.push(n); } return out; }
  return {
    show(pts, only) {
      const list = pts.length > 1 ? pts : [pts[0], [pts[0][0] + .01, pts[0][1]]], tail = pts.slice(-12); shown = list.map(q => `${r3(q[0])},${r3(q[1])}`).join(" ");
      for (const n of targets(swell(boxOfPoints(tail), width), only)) {
        const item = made.get(n.id)?.item; if (!item || masks.has(item)) continue; if (masks.size >= MASKS) { cover = trailLine(pts, width, "stroke:var(--wipe);stroke-opacity:.55"); break; }
        const back = n.type !== "path" && n.m ? matrix(inverse(n.m)) : null, id = "rub-" + newId(), big = { x: -1e5, y: -1e5, width: 2e5, height: 2e5 }, line = svg("polyline", { style: `fill:none;stroke:#000;stroke-width:${width};stroke-linecap:round;stroke-linejoin:round` });
        const view2 = back ? shapeBox(boxShape(seenBox(n), inverse(n.m))) : n.children ? null : seenBox(n), area = view2 ? { x: view2[0] - 1, y: view2[1] - 1, width: view2[2] - view2[0] + 2, height: view2[3] - view2[1] + 2 } : big;
        const mask = svg("mask", { id, maskUnits: "userSpaceOnUse", ...area }, svg("g", { transform: back }, svg("rect", { ...big, style: "fill:#fff;stroke:none" }), line)); $("defs").append(mask); item.setAttribute("mask", `url(#${id})`); masks.set(item, { mask, line });
      }
      for (const { line } of masks.values()) line.setAttribute("points", shown); return cover || [];
    },
    stop() { for (const [item, { mask }] of masks) { if (item.getAttribute("mask") === `url(#${mask.id})`) item.removeAttribute("mask"); mask.remove(); } masks.clear(); },
  };
}

/* ---- the cut ---- */
/** What the helper needs to know about an object. */
function forCut(n) {
  if (n.type === "image") return { shape: boxShape([0, 0, n.w, n.h], n.m), fill: true };
  if (n.children) return { shape: n.clip.shape, rule: n.clip.rule, fill: true };
  return { shape: n.shape, rule: n.rule, fill: !!n.fill, ...(n.brush && n.stroke ? { ink: { shape: inkOf(n), rule: n.brush.kind === "art" ? "evenodd" : "nonzero" } } : n.stroke ? { line: { width: n.width || 1, cap: n.cap, join: n.join, miter: n.miter, dash: n.dash } } : {}) };
}
/** The objects that take the place of one: `left` is { fill, lines, ink }, each a list of shapes, or null where nothing changed. */
function leftOf(n, { fill, lines, ink }) {
  if (n.type === "image" || n.children) { const clip2 = { shape: fill.flat(), rule: "nonzero" }; return !fill.length ? [] : n.children ? [{ ...n, clip: clip2 }] : [{ id: newId(), type: "group", name: n.name || "Image", opacity: 1, clip: clip2, children: [n] }]; }
  const named = (list, look) => list.map((shape, i) => reshape({ ...n, press: undefined, ...look, id: i ? newId() : n.id }, shape)), painted2 = { fill: n.stroke, stroke: null, fillOpacity: n.strokeOpacity, strokeOpacity: undefined, brush: undefined, dash: undefined, rule: undefined };
  if (!n.stroke) return named(fill, { rule: undefined });
  if (!n.fill) return [...named(lines, {}), ...named(ink, painted2)].map((x, i) => i ? { ...x, id: newId() } : x);
  const part = { id: newId(), name: undefined, opacity: 1, blend: undefined }, kids = [...(fill.length ? [reshape({ ...n, ...part, stroke: null, brush: undefined, press: undefined, dash: undefined, rule: "nonzero" }, fill.flat())] : []), ...(lines.length ? [reshape({ ...n, ...part, id: newId(), fill: null }, lines.flat())] : []), ...(ink.length ? [reshape({ ...n, ...part, ...painted2, press: undefined, id: newId(), rule: "nonzero" }, ink.flat())] : [])];
  return kids.length < 2 ? kids.map(k => ({ ...k, name: n.name, opacity: n.opacity, blend: n.blend })) : [{ id: newId(), type: "group", name: n.name, opacity: n.opacity ?? 1, blend: n.blend, children: kids }];
}
/** Objects without what the tip covered on its way, or without a rectangle. */
async function rub({ pts, width, area, only }) {
  for (let again = 0; again < 4; again++) {
    const before = doc, b = area ? shapeBox(area) : swell(boxOfPoints(pts), width / 2), all = [...underBox(b, only)], met = n => area ? true : pts.some(p => covers(n, p, width / 2)), texts = all.filter(n => n.type === "text" && met(n)), words = texts.length ? await shapesOfTexts(texts) : new Map();
    const list = all.filter(n => n.type !== "text").concat([...words.values()].flatMap(g => g.children)); if (!list.length) return note("There is nothing here that can be erased. Locked objects stay as they are.");
    const { left } = await api("erase", { shapes: list.map(forCut), ...(area ? { area } : { points: pts.map(q => [q[0], q[1]]), width }) }); if (doc !== before) continue; // something else changed meanwhile
    const next = new Map(); left.forEach((l, i) => { if (l) next.set(list[i].id, leftOf(list[i], l)); }); if (!next.size) return;
    const swap = nodes => nodes.flatMap(n => { if (next.has(n.id)) return next.get(n.id); const text = words.get(n.id); if (text) { const children = swap(text.children); return children.length ? [{ ...text, children }] : []; } if (!n.children) return [n]; const children = swap(n.children); if (children.length === n.children.length && children.every((c, i) => c === n.children[i])) return [n]; if (!children.length && n.type !== "layer") return []; const { trace, ...rest } = n; return [{ ...rest, children }]; });
    const chosen2 = [...sel].flatMap(id => next.has(id) ? next.get(id).map(n => n.id) : words.has(id) ? [words.get(id).id] : [id]);
    commit(withLayers(swap(doc.layers))); choose(chosen2.filter(id => find(id))); if (words.size) note("The letters that were touched are shapes now. Ctrl+Z brings the text back."); return;
  }
}
let rubbing = Promise.resolve();
const rubNext = (job, end) => { rubbing = rubbing.then(() => attempt(rub)(job)).finally(() => { paint(); end?.(); }); };

TOOLS.eraser = { hover: hoverTip, down(p, e) {
  if (e.altKey) { const box2 = q => [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[0], q[0]), Math.max(p[1], q[1])]; return { move(q) { extra = () => [outline(boxShape(box2(q), ONE), "wipe")]; drawOver(); }, up(q, moved) { extra = null; draw(); if (moved) rubNext({ area: boxShape(box2(q), ONE), only: sel.size > 0 && [...underBox(box2(q), true)].length > 0 }); } }; }
  const width = tips.eraser, hide = hiding(width); let only = null, seen = 0; plain2 = true;
  const go = pts => {
    for (; only === null && seen < pts.length; seen++) { const b = swell([...pts[seen], ...pts[seen]], width / 2), hit2 = o => [...underBox([b[0], b[1], b[2], b[3]], o)].some(n => covers(n, pts[seen], width / 2)); if (sel.size && hit2(true)) only = true; else if (hit2(false)) only = false; }
    return [...(only !== null ? hide.show(pts, only) : []), tipRing(pts[pts.length - 1], width)];
  };
  const drag = trail(p, { show: go, done: pts => { go(pts); plain2 = false; hoverTip(pts[pts.length - 1]); draw(); rubNext({ pts, width, only: !!only }, hide.stop); } }); drawOver(); return drag;
} };
