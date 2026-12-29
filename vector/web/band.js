"use strict";
/* The box that is drawn around objects, or around points, to select them.
   Its size can be set before: free, in fixed proportions, or a fixed size. With "Keep Box" it stays after the
   drag: its sides can be pulled, it can be moved, and its size can be typed. What is selected follows each time.
   A box that stays ends by itself as soon as the drawing, the tool, or the selection changes in another way. */

const bandSet = { way: "normal", rw: 1, rh: 1, w: 50 * 72 / 25.4, h: 50 * 72 / 25.4, keep: false };
try { const s = JSON.parse(localStorage.band || "null"); if (s) for (const k of Object.keys(bandSet)) if (typeof s[k] === typeof bandSet[k] && (typeof s[k] !== "number" || s[k] > 0)) bandSet[k] = s[k]; if (!["normal", "ratio", "size"].includes(bandSet.way)) bandSet.way = "normal"; } catch { /* the usual box */ }
const BAND_MIN = .1, BAND_MAX = 1e6, bandSide = v => Math.min(Math.max(v, BAND_MIN), BAND_MAX);
/** The box that stays: { b, pick, doc, tool, chosen }. */
let band = null;

const bandChosen = () => [...sel, "", ...points].join();
function bandNow() { if (band && (band.doc !== doc || band.tool !== tool || band.chosen !== bandChosen())) band = null; return band; }
const endBand = () => { band = null; panelsShown = ""; draw(); };
/** Gives the box that stays another place or size, and selects again. */
function putBand(b) { const was = band; was.b = b; was.pick(b); was.chosen = bandChosen(); band = was; }
const keepBandSet = () => { localStorage.band = JSON.stringify(bandSet); panelsShown = ""; };

/** The box from its fixed corner to the pointer. */
function bandBox(a, p) {
  if (bandSet.way === "size") return [p[0], p[1], p[0] + bandSet.w, p[1] + bandSet.h];
  let w = Math.abs(p[0] - a[0]), h = Math.abs(p[1] - a[1]);
  if (bandSet.way === "ratio") { const r = bandSet.rw / bandSet.rh; if (w > h * r) h = w / r; else w = h * r; }
  const x = p[0] < a[0] ? a[0] - w : a[0], y = p[1] < a[1] ? a[1] - h : a[1]; return [x, y, x + w, y + h];
}
/** choose(box, objects before, points before) selects what a box touches. With Shift, what was selected stays. */
function marquee(from, e, choose) {
  const before = new Set(e.shiftKey ? sel : []), pts = new Set(e.shiftKey ? points : []), pick = b => choose(b, before, pts), sized = bandSet.way === "size";
  let b = null; band = null; extra = null;
  const show = p => { b = bandBox(from, p); extra = () => bandLook(b); pick(b); drawOver(); };
  if (sized) show(from);
  return { move: show, up(p, moved) {
    extra = null; if (!moved && !sized) pick([...from, ...from]);
    else if (bandSet.keep && b) band = { b, pick, doc, tool, chosen: bandChosen() };
    draw();
  } };
}
/** A press on the box that stays: on one of its marks, or inside it where no object is. */
function grabBand(e, p) {
  if (!bandNow()) return null;
  const grip = e.target.dataset?.band, b = band.b, w = b[2] - b[0], h = b[3] - b[1];
  if (!grip) { if (e.shiftKey || p[0] < b[0] || p[0] > b[2] || p[1] < b[1] || p[1] > b[3] || hit(e)) return null; return { move(q) { const dx = q[0] - p[0], dy = q[1] - p[1]; putBand([b[0] + dx, b[1] + dy, b[2] + dx, b[3] + dy]); drawOver(); }, up: draw }; }
  const [gx, gy] = grip.split(",").map(Number), ratio = bandSet.way === "ratio" ? bandSet.rw / bandSet.rh : 0;
  return { move(q) {
    const dx = q[0] - p[0], dy = q[1] - p[1]; let nw = bandSide(gx === .5 ? w : w + (gx ? dx : -dx)), nh = bandSide(gy === .5 ? h : h + (gy ? dy : -dy));
    if (ratio) { if (gx === .5 || gy !== .5 && nh * ratio > nw) nw = nh * ratio; else nh = nw / ratio; }
    // the side across from the mark stays where it is, and the middle when only the other side is pulled
    const x = gx === .5 ? (b[0] + b[2] - nw) / 2 : gx ? b[0] : b[2] - nw, y = gy === .5 ? (b[1] + b[3] - nh) / 2 : gy ? b[1] : b[3] - nh;
    putBand([x, y, x + nw, y + nh]); if (bandSet.way === "size") Object.assign(bandSet, { w: nw, h: nh }); drawOver();
  }, up() { keepBandSet(); draw(); } };
}
/** The box on the screen, with its size when that matters. */
function bandLook(b, grips) {
  const [x0, y0] = toScreen(b[0], b[1]), [x1, y1] = toScreen(b[2], b[3]), out = [outline(boxShape(b, ONE), "marquee")];
  if (grips) for (const [gx, gy] of GRIPS) if ((gx !== .5 || x1 - x0 > 30) && (gy !== .5 || y1 - y0 > 30)) out.push(svg("circle", { cx: x0 + (x1 - x0) * gx, cy: y0 + (y1 - y0) * gy, r: 4.5, class: "bandgrip", "data-band": `${gx},${gy}` }));
  if (grips || bandSet.keep || bandSet.way !== "normal") { const t = svg("text", { x: x0, y: y0 - 9, class: "bandsize" }); t.textContent = `${bandNumber(b[2] - b[0])} × ${bandNumber(b[3] - b[1])} ${unit.name}`; out.push(t); }
  return out;
}
const bandNumber = v => String(Math.round(v / unit.size * 100) / 100);
/** A size that was typed. */
function sizeBand(side, v) {
  v = bandSide(v * unit.size); const now = bandNow(); let w = now ? now.b[2] - now.b[0] : bandSet.w, h = now ? now.b[3] - now.b[1] : bandSet.h;
  if (side === "w") w = v; else h = v;
  if (bandSet.way === "size") Object.assign(bandSet, { w, h }); if (now) putBand([now.b[0], now.b[1], now.b[0] + w, now.b[1] + h]);
  keepBandSet(); draw();
}
function setBand(change) {
  Object.assign(bandSet, change); const now = bandNow();
  if (!bandSet.keep) band = null;
  else if (now && bandSet.way !== "normal") { const [x, y, x1] = now.b; putBand(bandSet.way === "size" ? [x, y, x + bandSet.w, y + bandSet.h] : [x, y, x1, y + (x1 - x) * bandSet.rh / bandSet.rw]); }
  keepBandSet(); draw();
}
/** The settings, for the control bar and for the panel Properties. */
function bandFields() {
  const now = bandNow(), { way } = bandSet, out = [pickOne({ normal: "Normal", ratio: "Fixed Ratio", size: "Fixed Size" }, way, v => setBand({ way: v }), "Selection Box Style")];
  if (way === "ratio") out.push(field("Ratio", bandSet.rw, v => setBand({ rw: bandSide(v) }), { title: "Ratio, Width" }), field(":", bandSet.rh, v => setBand({ rh: bandSide(v) }), { title: "Ratio, Height" }));
  else if (way === "size" || now) out.push(...[["w", "W", "Width of the Box"], ["h", "H", "Height of the Box"]].map(([k, name, title]) => field(name, (now ? now.b[k === "w" ? 2 : 3] - now.b[k === "w" ? 0 : 1] : bandSet[k]) / unit.size, v => sizeBand(k, v), { title, unit: unit.name })));
  if (way !== "normal") out.push(button("swap", "Swap Width and Height", () => setBand(way === "size" ? { w: bandSet.h, h: bandSet.w } : { rw: bandSet.rh, rh: bandSet.rw })));
  const tick = el("input", { type: "checkbox", checked: bandSet.keep, ariaLabel: "Keep Box" }); tick.onchange = () => setBand({ keep: tick.checked });
  out.push(el("label", { className: "tick", title: "The box stays after the drag, so you can still change it" }, tick, "Keep Box")); if (now) out.push(wordButton("Done", endBand, "Take the box away and keep the selection (Enter)"));
  return out;
}
