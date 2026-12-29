/* What the menus do with layers, the selection, and the whole picture. */
import { dropFilterMask } from "./smart.js";
import { state, commit, changed, pick, active, chosen, picked, listOf, parentOf, layer, insert, remove, twin, flatten, walk, own, tight, ownMask, selectionFrom, copy, newCanvas, place, soften, select, grown, invertSelection, crop, resize, turn, flip, toPixels, here } from "./model.js";
import { picture, bounds } from "./render.js";
import { fit } from "./view.js";
import { fillAll, strokeAll, pixelsOf, settings } from "./tools.js";
import { MODES, SIZE_MOST } from "./files.js";
import { UNITS, measure, unit as unitNow, setUnit } from "./units.js";
import { swatch } from "./color.js";
import { el, slider, pull, check, dialog, oks, say } from "./ui.js";

/* ---------- what can be done with layers ---------- */
export function addMask() {
  const node = active(); if (!node) return say("Choose a layer first."); if (node.mask) { pick(node.id, true); return say("This layer has a mask. Black hides, white shows."); }
  node.mask = state.sel ? { canvas: copy(state.sel), x: 0, y: 0, outside: false, on: true, linked: true } : { canvas: null, x: 0, y: 0, outside: true, on: true, linked: true }; if (!state.sel) ownMask(node); state.picked = [node.id]; state.onMask = true; state.sel = null; commit("Add Layer Mask"); say("Paint on the mask: black hides, white shows again.");
}
export function group() { const all = chosen(); if (!all.length) return; const node = layer({ name: `Group ${[...walk()].filter(([n]) => n.children).length + 1}`, kind: "group", blend: "pass through", open: true, children: [] }), l = listOf(all.at(-1).id); l.splice(l.indexOf(all.at(-1)) + 1, 0, node); remove(all); node.children = all; state.picked = [node.id]; commit("Group Layers"); }
export function ungroup() { const g = active(); if (!g?.children) return; const l = listOf(g.id); l.splice(l.indexOf(g), 1, ...g.children); state.picked = g.children.map(n => n.id); commit("Ungroup Layers"); }
/** Several chosen ones, or the chosen one with the one below. */
export function merge() {
  let all = chosen(); if (!all.length) return;
  if (all.length === 1 && !all[0].children) { const l = listOf(all[0].id), below = l.slice(0, l.indexOf(all[0])).reverse().find(n => n.visible); if (!below) return say("There is no layer below."); let i = l.indexOf(below); while (l[i].clip && i) i--; all = l.slice(i, l.indexOf(all[0]) + 1); }
  const list = listOf(all[0].id); if (!all.every(n => listOf(n.id) === list)) return say("Choose layers that are in the same place, not inside different groups.");
  all = all.filter(n => n.visible); if (!all.length) return say("These layers are hidden."); if (all[0].kind === "adjustment") return say("There is no picture below to merge it with.");
  const node = flatten(all, all[0].name); node.x ||= 0; node.y ||= 0; list.splice(list.indexOf(all.at(-1)) + 1, 0, node); remove(all); state.picked = [node.id]; state.onMask = false; commit("Merge Layers");
}
export function stamp() { const canvas = picture({ ...state.doc, mode: "rgb" }); state.doc.layers.push(layer({ name: `Layer ${[...walk()].length + 1}`, canvas })); state.picked = [state.doc.layers.at(-1).id]; commit("Stamp Visible"); }
export function flat() { const canvas = picture({ ...state.doc, mode: "rgb" }); state.doc.layers = [layer({ name: "Background", canvas })]; state.picked = [state.doc.layers[0].id]; state.onMask = false; commit("Flatten Image"); }
export function discard() { const all = chosen(); if (!all.length) return; if (state.onMask === "filter" && active()?.fmask) return dropFilterMask(); if (state.onMask && active()?.mask) { active().mask = null; state.onMask = false; return commit("Delete Layer Mask"); } const l = listOf(all[0].id), i = l.indexOf(all[0]); remove(all); const near = l[Math.max(0, i - 1)] || parentOf(all[0].id) || state.doc.layers.at(-1); state.picked = near ? [near.id] : []; commit("Delete Layer"); }
export function duplicate() {
  const node = active(); if (!node) return;
  if (state.sel && node.canvas) { const c = copy(node.canvas), d = c.getContext("2d"); d.globalCompositeOperation = "destination-in"; d.drawImage(state.sel, -node.x, -node.y); const made = tight(layer({ name: `Layer ${[...walk()].length + 1}`, canvas: c, x: node.x, y: node.y })); if (!made.canvas) return say("Nothing of this layer is inside the selection."); insert(made); state.sel = null; return commit("Layer Via Copy"); }
  const made = chosen().map(n => { const t = twin(n); t.name += " copy"; const l = listOf(n.id); l.splice(l.indexOf(n) + 1, 0, t); return t; }); state.picked = made.map(n => n.id); commit("Duplicate Layer");
}
export const newLayer = () => { insert(layer({ name: `Layer ${[...walk()].length + 1}` })); commit("New Layer"); };
export function cutLayer() { const node = active(); if (!state.sel || !node?.canvas) return; const sel = state.sel; duplicate(); if (state.sel) return; const c = own(node).getContext("2d"); c.globalCompositeOperation = "destination-out"; c.drawImage(sel, -node.x, -node.y); tight(node); commit("Layer Via Cut"); }
export function maskWith(how) { // all, none, selection, rest
  const node = active(); if (!node) return say("Choose a layer first."); if (node.mask) return say("This layer has a mask already."); const { sel } = state;
  if (how === "all" || !sel && how === "selection") { state.sel = null; addMask(); state.sel = sel; return changed("sel"); } if (how === "selection") return addMask();
  const canvas = how === "none" || !sel ? newCanvas(state.doc.width, state.doc.height) : (() => { invertSelection(); const c = copy(state.sel); state.sel = null; return c; })(); node.mask = { canvas, x: 0, y: 0, outside: false, on: true, linked: true }; state.onMask = true; commit("Add Layer Mask");
}
export function applyMask() { const node = active(); if (!node?.mask) return; if (node.kind !== "pixels") toPixels(node); const m = copy(ownMask({ ...node })), c = own(node).getContext("2d"); c.globalCompositeOperation = "destination-in"; c.drawImage(m, -node.x, -node.y); node.mask = null; state.onMask = false; tight(node); commit("Apply Layer Mask"); }
export function dropMask() { const node = active(); if (!node?.mask) return; node.mask = null; state.onMask = false; commit("Delete Layer Mask"); }
export function switchMask() { const node = active(); if (!node?.mask) return; node.mask = { ...node.mask, on: !node.mask.on }; commit(node.mask.on ? "Enable Layer Mask" : "Disable Layer Mask"); }
export function invertMask() { const node = active(); if (!node?.mask) return; const old = ownMask(node), c = newCanvas(old.width, old.height), d = c.getContext("2d"); d.fillRect(0, 0, c.width, c.height); d.globalCompositeOperation = "destination-out"; d.drawImage(old, 0, 0); node.mask = { ...node.mask, canvas: c }; commit("Invert"); }
export function clip() { const node = active(); if (!node || listOf(node.id).indexOf(node) < 1) return; node.clip = !node.clip; commit(node.clip ? "Create Clipping Mask" : "Release Clipping Mask"); }
export function lock() { const all = picked(); if (!all.length) return; const to = !active().locked; for (const n of all) n.locked = to; commit(to ? "Lock Layers" : "Unlock Layers"); }
export function hide() { const all = picked(); if (!all.length) return; const to = !active().visible; for (const n of all) n.visible = to; commit(to ? "Show Layers" : "Hide Layers"); }
export function rasterize() { for (const n of picked()) if (!n.children && n.kind !== "adjustment") toPixels(n); commit("Rasterize Layer"); }
export function arrange(way) { // front, up, down, back
  const node = active(); if (!node) return; const l = listOf(node.id), i = l.indexOf(node), to = { front: l.length - 1, up: Math.min(l.length - 1, i + 1), down: Math.max(0, i - 1), back: 0 }[way]; if (to === i) return; l.splice(i, 1); l.splice(to, 0, node); commit({ front: "Bring to Front", up: "Bring Forward", down: "Send Backward", back: "Send to Back" }[way]);
}
export function mergeSeen() { const all = state.doc.layers.filter(n => n.visible); if (!all.length) return; if (all[0].kind === "adjustment") return say("There is no picture below to merge it with."); const node = flatten(all, all[0].name), l = state.doc.layers; l.splice(l.indexOf(all.at(-1)) + 1, 0, node); remove(all); state.picked = [node.id]; state.onMask = false; commit("Merge Visible"); }

/* ---------- the selection ---------- */
export const nothing = () => { if (state.sel) { state.sel = null; commit("Deselect", "sel"); } };
export const everything = () => { select(selectionFrom(d => d.fillRect(0, 0, state.doc.width, state.doc.height))); commit("Select Canvas", "sel"); };
export const reselect = () => { const { lastSel } = here(); if (lastSel?.width === state.doc.width && lastSel.height === state.doc.height) { state.sel = lastSel; commit("Reselect", "sel"); } };
export const inverse = () => { if (state.sel) { invertSelection(); commit("Select Inverse", "sel"); } };
export const allLayers = () => pick(state.doc.layers.map(n => n.id));
export function pixelsOfLayer(node = active(), mask = false) { const part = mask ? { canvas: ownMask({ ...node }), x: 0, y: 0 } : node; if (!part?.canvas) return; select(selectionFrom(d => d.drawImage(part.canvas, part.x, part.y))); commit("Load Selection", "sel"); }
const askNumber = (title, label, spec) => { let v = spec[2]; return dialog(title, close => [slider(label, spec, v, x => { v = x; }), oks(close)], { class: "short" }).then(good => good ? v : null); };
export async function modify(how) {
  if (!state.sel) return; const [title, label, spec, work] = { feather: ["Feather Selection", "Feather Radius", [.5, 250, 5, .5, " px"], v => soften(state.sel, v)], expand: ["Expand Selection", "Expand By", [1, 100, 5, 1, " px"], v => grown(state.sel, v)], contract: ["Contract Selection", "Contract By", [1, 100, 5, 1, " px"], v => grown(state.sel, -v)] }[how];
  const v = await askNumber(title, label, spec); if (v === null) return; select(work(v)); commit(title.split(" ")[0], "sel");
}

/* ---------- Edit: Fill and Stroke ---------- */
export async function fillDialog() {
  const s = { what: "first", opacity: 100, own: state.color }, own = el("div");
  const show = () => own.replaceChildren(...(s.what === "own" ? [swatch("Color", s.own, v => { s.own = v; })] : []));
  const good = await dialog("Fill", close => [el("label", { class: "line" }, "Contents", pull([["first", "Foreground Color"], ["second", "Background Color"], ["own", "Color..."], ["#000000", "Black"], ["#808080", "50% Gray"], ["#ffffff", "White"]], s.what, v => { s.what = v; show(); }, "Contents")), own, slider("Opacity", [1, 100, 100, 1, "%"], 100, v => { s.opacity = v; }), oks(close)], { class: "short" });
  if (good) fillAll({ first: state.color, second: state.second, own: s.own }[s.what] || s.what, s.opacity / 100);
}
export async function strokeDialog() {
  if (!state.sel) { const node = active(); if (!node?.canvas) return say("Select an area first."); pixelsOfLayer(node); }
  const s = { width: 3, color: state.color, place: "center", opacity: 100 };
  const good = await dialog("Stroke", close => [slider("Width", [1, 250, 3, 1, " px"], 3, v => { s.width = v; }), swatch("Color", s.color, v => { s.color = v; }), el("label", { class: "line" }, "Location", pull([["inside", "Inside"], ["center", "Center"], ["outside", "Outside"]], s.place, v => { s.place = v; }, "Location")), slider("Opacity", [1, 100, 100, 1, "%"], 100, v => { s.opacity = v; }), oks(close)], { class: "short" });
  if (!good) return; const out = s.place === "outside" ? s.width : s.place === "center" ? s.width / 2 : 0, into = s.width - out;
  strokeAll(sel => selectionFrom(d => { d.drawImage(out ? grown(sel, out) : sel, 0, 0); d.globalCompositeOperation = "destination-out"; d.drawImage(into ? grown(sel, -into) : sel, 0, 0); d.globalCompositeOperation = "source-in"; d.globalAlpha = s.opacity / 100; d.fillStyle = s.color; d.fillRect(0, 0, d.canvas.width, d.canvas.height); }));
}

/* ---------- the whole picture ---------- */
export const setMode = mode => { if (state.doc.mode !== mode) { state.doc.mode = mode; commit(MODES[mode], "doc-size"); } };
export function rotate(how) { if (how === "right") turn(1); else if (how === "left") turn(-1); else flip(how); commit({ right: "Rotate Canvas", left: "Rotate Canvas", half: "Rotate Canvas", across: "Flip Canvas Horizontal", down: "Flip Canvas Vertical" }[how], "doc-size"); fit(); }
export function cropToSelection() { if (!state.sel) return; const p = tight({ canvas: state.sel, x: 0, y: 0 }); crop(p.x, p.y, p.canvas.width, p.canvas.height); commit("Crop", "doc-size"); fit(); }
export function trim() {
  const d = pixelsOf(true).data, { width: w, height: h } = state.doc, clear = d[3] === 0, same = i => clear ? d[i + 3] === 0 : d[i] === d[0] && d[i + 1] === d[1] && d[i + 2] === d[2] && d[i + 3] === d[3]; let l = w, r = -1, t = h, b = -1;
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) if (!same(i)) { if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; b = y; }
  if (b < 0) return say("There is nothing to trim to."); if (l || t || r < w - 1 || b < h - 1) { crop(l, t, r - l + 1, b - t + 1); commit("Trim", "doc-size"); fit(); }
}
export function reveal() { const all = state.doc.layers.map(bounds).filter(Boolean); if (!all.length) return; const { width: w, height: h } = state.doc, x = Math.min(0, ...all.map(b => b.x)), y = Math.min(0, ...all.map(b => b.y)), W = Math.max(w, ...all.map(b => b.x + b.w)) - x, H = Math.max(h, ...all.map(b => b.y + b.h)) - y; if (W === w && H === h) return; if (W > SIZE_MOST || H > SIZE_MOST) return say("That would be too large."); crop(x, y, W, H); commit("Reveal All", "doc-size"); fit(); }

const clampSize = v => Math.max(1, Math.min(SIZE_MOST, Math.round(v) || 1));
const field = (label, value) => el("input", { type: "number", min: 0, step: "any", value, "aria-label": label });
export async function imageSize() {
  const { doc } = state, s = { w: doc.width, h: doc.height, dpi: Math.round(doc.dpi * 100) / 100, unit: unitNow(), linked: true, resample: true }, k = doc.width / doc.height;
  const good = await dialog("Image Size", close => {
    const w = field("Width"), h = field("Height"), dpi = field("Resolution"), facts = el("div", { class: "facts" }), unit = pull(Object.entries(UNITS).map(([key, u]) => [key, u[0]]), s.unit, v => { s.unit = v; setUnit(v); show(); }, "Unit");
    const show = not => { for (const [i, v] of [[w, s.w], [h, s.h]]) if (i !== not) i.value = measure(v, s.unit, s.dpi); if (dpi !== not) dpi.value = Math.round(s.dpi * 100) / 100; facts.replaceChildren(el("div", {}, `Dimensions: ${Math.round(s.w)} px × ${Math.round(s.h)} px`), el("div", {}, `On paper: ${measure(s.w, "cm", s.dpi)} cm × ${measure(s.h, "cm", s.dpi)} cm`)); w.disabled = h.disabled = !s.resample && s.unit === "px"; };
    const size = (v, other, i) => { if (!(v > 0)) return; const u = UNITS[s.unit][1](s.dpi); if (!s.resample) { s.dpi *= (other ? s.h : s.w) / (v * u); } else if (other) { s.h = v * u; if (s.linked) s.w = s.h * k; } else { s.w = v * u; if (s.linked) s.h = s.w / k; } show(i); };
    w.addEventListener("input", () => size(+w.value, false, w)); h.addEventListener("input", () => size(+h.value, true, h));
    dpi.addEventListener("input", () => { const v = +dpi.value; if (!(v >= 1)) return; if (s.resample && s.unit !== "px") { s.w *= v / s.dpi; s.h *= v / s.dpi; } s.dpi = v; show(dpi); }); show();
    return [facts, el("div", { class: "form two" }, el("label", {}, "Width", w), el("label", {}, "Unit", unit), el("label", {}, "Height", h), el("label", {}, "Resolution, pixels per inch", dpi)), check("Constrain proportions", true, v => { s.linked = v; }), check("Resample", true, v => { s.resample = v; if (!v) { s.w = doc.width; s.h = doc.height; } show(); }, "Off: only the size on paper changes, not the pixels"), oks(close)];
  });
  if (!good) return; const w = clampSize(s.w), h = clampSize(s.h), other = w !== doc.width || h !== doc.height; if (!other && s.dpi === doc.dpi) return;
  if (other) resize(w, h); doc.dpi = Math.max(1, s.dpi); commit("Image Size", "doc-size"); if (other) fit();
}
export async function canvasSize() {
  const { doc } = state, s = { w: doc.width, h: doc.height, unit: unitNow(), more: false, u: .5, v: .5 };
  const good = await dialog("Canvas Size", close => {
    const w = field("Width"), h = field("Height"), unit = pull(Object.entries(UNITS).map(([key, u]) => [key, u[0]]), s.unit, v => { s.unit = v; setUnit(v); show(); }, "Unit"), grid = el("div", { class: "anchor", role: "group", "aria-label": "Anchor" });
    const show = not => { const base = s.more ? [doc.width, doc.height] : [0, 0]; [[w, s.w - base[0]], [h, s.h - base[1]]].forEach(([i, v]) => { if (i !== not) i.value = measure(v, s.unit, doc.dpi); }); }, read = i => { const v = +i.value * UNITS[s.unit][1](doc.dpi); if (i === w) s.w = v + (s.more ? doc.width : 0); else s.h = v + (s.more ? doc.height : 0); };
    w.min = h.min = -99999; w.addEventListener("input", () => read(w)); h.addEventListener("input", () => read(h)); show();
    for (const v of [0, .5, 1]) for (const u of [0, .5, 1]) grid.append(el("button", { type: "button", "aria-label": `${["Top", "Middle", "Bottom"][v * 2]} ${["left", "center", "right"][u * 2]}`, "aria-pressed": String(u === .5 && v === .5), onclick: e => { s.u = u; s.v = v; for (const b of grid.children) b.setAttribute("aria-pressed", String(b === e.currentTarget)); } }));
    return [el("small", {}, `Current size: ${doc.width} × ${doc.height} px, ${measure(doc.width, "cm", doc.dpi)} × ${measure(doc.height, "cm", doc.dpi)} cm`), el("h3", {}, "New size"), el("div", { class: "form two" }, el("label", {}, "Width", w), el("label", {}, "Unit", unit), el("label", {}, "Height", h)), check("Relative", false, v => { s.more = v; show(); }), el("label", { class: "line" }, "Anchor", grid), oks(close)];
  });
  if (!good) return; const w = clampSize(s.w), h = clampSize(s.h); if (w === doc.width && h === doc.height) return; crop(Math.round((doc.width - w) * s.u), Math.round((doc.height - h) * s.v), w, h); commit("Canvas Size", "doc-size"); fit();
}

export const count = () => [...walk()].length;
export const seen = () => picture({ ...state.doc, mode: "rgb" });
export const pixelsNow = () => pixelsOf(false).data;
/** Grow (only what touches the selection) and Similar (everywhere): colors between the lowest and the highest inside it, and a little more. */
export function spreadTo(d, s, low, high, near) {
  const { width: w, height: h } = state.doc, by = settings.wand.tolerance, like = i => d[i * 4 + 3] > 8 && [0, 1, 2].every(k => d[i * 4 + k] >= low[k] - by && d[i * 4 + k] <= high[k] + by), p = new ImageData(w, h), dots = new Uint32Array(p.data.buffer), stack = [];
  for (let i = 0; i < dots.length; i++) if (s[i * 4 + 3] > 127) { dots[i] = 0xff000000; if (near) stack.push(i); } else if (!near && like(i)) dots[i] = 0xff000000;
  const go = j => { if (!dots[j] && like(j)) { dots[j] = 0xff000000; stack.push(j); } };
  while (stack.length) { const i = stack.pop(), x = i % w; if (x) go(i - 1); if (x < w - 1) go(i + 1); if (i >= w) go(i - w); if (i < w * (h - 1)) go(i + w); }
  const c = newCanvas(w, h); c.getContext("2d").putImageData(p, 0, 0); select(c); commit(near ? "Grow" : "Similar", "sel");
}
