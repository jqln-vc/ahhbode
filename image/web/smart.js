/* Smart objects and smart filters. A smart object keeps its content as a file of its own (`node.linked`, as ag-psd names it) and only shows a picture of it.
   Its filters stand in node.keep.placedLayer.filter, exactly as in a Photoshop file, so they can be changed, switched off, or taken away at any time:
   the picture is drawn again from the untouched content. Every change puts a new placedLayer in the old one's place.
   `node.fmask` is the filter mask, like a layer mask, in the picture's own places. How Photoshop stores this mask is not documented well enough
   to write it safely, so it travels inside the content, as the mask of a hidden layer with the name VEIL. Photoshop does not use it. */
import { state, layer, number, walk, active, chosen, listOf, remove, commit, changed, revert, place, bounds, flatten, copy, newCanvas, ownMask, tight, hooks } from "./model.js";
import { picture, NATIVE } from "./render.js";
import { FILTERS } from "./adjust.js";
import { now as atOnce, later, latest } from "./background.js";
import { wait } from "./files.js";
import { readPsd, writePsd } from "/shared/files/psd.js";
import { el, slider, check, choice, pull, dialog, ask, oks, say } from "./ui.js";

const VEIL = "Filter Mask (Ahhbode)", KNOWN = new Map(Object.entries(FILTERS).filter(([, f]) => f.smart).map(([key, f]) => [f.smart.type, key]));
const contents = new WeakMap(), chains = new WeakMap(), veils = new WeakMap(); // by linked file, by placedLayer, and by linked file

/* ---------- the content ---------- */
const isPsd = d => d?.[0] === 56 && d[1] === 66 && d[2] === 80 && d[3] === 83;
/** The picture inside a smart object, or null when this app cannot read it. Afterwards it is at hand at once. */
async function load(node) {
  const { linked } = node; if (!linked?.data) return null; if (contents.has(linked)) return contents.get(linked);
  let shown = null; try {
    if (isPsd(linked.data)) { const doc = await readPsd(linked.data.slice()), veil = doc.layers.find(n => n.name === VEIL); if (veil) { veils.set(linked, veil.mask); node.fmask ||= veil.mask; } shown = picture({ ...doc, mode: "rgb" }); }
    else { const b = await createImageBitmap(new Blob([linked.data])); shown = newCanvas(b.width, b.height); shown.getContext("2d").drawImage(b, 0, 0); }
  } catch (error) { console.warn(error); } // a PDF, a camera file, or one that lies elsewhere: its picture stays as it is
  contents.set(linked, shown); return shown;
}
/** Bring what a file says about its smart filters to hand. */
export async function settle(doc) { for (const [n] of walk(doc.layers)) if (n.kind === "smart" && filtersOf(n).length) await load(n); return doc; }
/** A net of 4 × 4 points in even steps bends nothing. Photoshop and ag-psd write one for every placed file. */
function bent(warp) {
  if (!warp || (warp.style || "none") === "none") return false; const net = warp.customEnvelopeWarp?.meshPoints, b = warp.bounds; if (warp.style !== "custom" || net?.length !== 16 || !b) return true;
  const n = v => v?.value ?? v, [x, y, w, h] = [n(b.left), n(b.top), n(b.right) - n(b.left), n(b.bottom) - n(b.top)]; return net.some((q, i) => Math.abs(q.x - x - w * (i % 4) / 3) > .01 * w + .1 || Math.abs(q.y - y - h * (i >> 2) / 3) > .01 * h + .1);
}
/** Where the content lies in the picture, or null when it is bent. */
function matrix(node, inside) {
  const p = node.keep.placedLayer, t = p.nonAffineTransform || p.transform; if (!t || bent(p.warp) || [0, 1].some(i => Math.abs(t[i] - t[i + 2] + t[i + 4] - t[i + 6]) > .5)) return null;
  const { width: w, height: h } = inside; return [(t[2] - t[0]) / w, (t[3] - t[1]) / w, (t[6] - t[0]) / h, (t[7] - t[1]) / h, t[0], t[1]];
}
function placedAt(inside, m) {
  if (m[0] === 1 && !m[1] && !m[2] && m[3] === 1 && Number.isInteger(m[4]) && Number.isInteger(m[5])) return { canvas: inside, x: m[4], y: m[5] };
  const { width: w, height: h } = inside, xs = [0, w].flatMap(x => [0, h].map(y => m[0] * x + m[2] * y + m[4])), ys = [0, w].flatMap(x => [0, h].map(y => m[1] * x + m[3] * y + m[5])), x = Math.floor(Math.min(...xs) + .001), y = Math.floor(Math.min(...ys) + .001);
  let from = inside, k = 1; const most = Math.max(Math.hypot(m[0], m[1]), Math.hypot(m[2], m[3])); while (most * k < .5 && from.width > 2 && from.height > 2) { const half = newCanvas(from.width / 2, from.height / 2), d = half.getContext("2d"); d.imageSmoothingQuality = "high"; d.drawImage(from, 0, 0, half.width, half.height); from = half; k *= 2; } // much smaller: by halves
  const c = newCanvas(Math.ceil(Math.max(...xs) - .001) - x, Math.ceil(Math.max(...ys) - .001) - y).getContext("2d"); c.imageSmoothingQuality = "high"; c.setTransform(m[0], m[1], m[2], m[3], m[4] - x, m[5] - y); c.drawImage(from, 0, 0, w, h); return { canvas: c.canvas, x, y };
}

/* ---------- drawing it with its filters ---------- */
export const filtersOf = node => node?.kind === "smart" ? node.keep.placedLayer?.filter?.list || [] : [];
export const filterOn = node => node.keep.placedLayer?.filter?.enabled !== false;
const keyOf = f => KNOWN.get(f.type);
export const nameOf = f => keyOf(f) ? FILTERS[keyOf(f)].name : f.name || "Filter";
/** What keeps this app from drawing the layer again, in words, or "" when it can. */
function trouble(node) {
  const inside = contents.get(node.linked); if (!inside) return "The content of this smart object cannot be read here."; if (!matrix(node, inside)) return "This smart object is bent. It stays as it is.";
  const strange = filterOn(node) && filtersOf(node).find(f => f.enabled !== false && !keyOf(f)); return strange ? `This app cannot draw the filter "${nameOf(strange)}". Hide it or delete it to change the others.` : "";
}
const blank = (w, h) => { const c = newCanvas(w, h); return [c, c.getContext("2d")]; };
/** The picture before and after its filters: { canvas, bare, x, y }. Steps for `background.js`. */
function* chain(node) {
  const placed = node.keep.placedLayer; if (chains.has(placed)) return chains.get(placed);
  const inside = contents.get(node.linked); let { canvas, x, y } = placedAt(inside, matrix(node, inside)), bare = canvas;
  for (const f of filterOn(node) ? filtersOf(node) : []) {
    if (f.enabled === false) continue; const kind = FILTERS[keyOf(f)], values = kind.smart.from(f.filter), pad = Math.ceil(kind.reach?.(values) || 0);
    if (pad) { // a soft edge needs room. Where the layer reaches the end of the picture it stays full, as in Photoshop
      const { doc } = state, l = x > 0 ? pad : 0, t = y > 0 ? pad : 0, r = x + canvas.width < doc.width ? pad : 0, b = y + canvas.height < doc.height ? pad : 0, grow = from => { const [c, d] = blank(from.width + l + r, from.height + t + b); d.drawImage(from, l, t); return c; }; canvas = grow(canvas); bare = grow(bare); x -= l; y -= t;
    }
    const made = yield* kind.steps(canvas, values), how = NATIVE[f.blendMode] || "source-over", part = f.opacity ?? 1; if (how === "source-over" && part >= 1) { canvas = made; continue; }
    const [c, d] = blank(canvas.width, canvas.height); if (how === "source-over") { d.globalAlpha = 1 - part; d.drawImage(canvas, 0, 0); d.globalCompositeOperation = "lighter"; } else { d.drawImage(canvas, 0, 0); d.globalCompositeOperation = how; } d.globalAlpha = part; d.drawImage(made, 0, 0); canvas = c;
  }
  const out = { canvas, bare, x, y }; chains.set(placed, out); return out;
}
/** Draw a smart object again. False when that is not possible, then its picture stays. */
export function redrawSmart(node) {
  if (trouble(node)) return false; const { canvas, bare, x, y } = atOnce(chain(node)), m = node.fmask; let shown = canvas;
  if (m?.on && m.canvas && canvas !== bare) {
    const veil = ownMask({ mask: m }), cut = (from, how) => { const [c, d] = blank(from.width, from.height); d.drawImage(from, 0, 0); d.globalCompositeOperation = how; d.drawImage(veil, -x, -y); return c; }, [c, d] = blank(canvas.width, canvas.height);
    d.drawImage(cut(canvas, "destination-in"), 0, 0); d.globalCompositeOperation = "lighter"; d.drawImage(cut(bare, "destination-out"), 0, 0); shown = c;
  }
  Object.assign(node, { canvas: shown, x, y }); delete node.free; return true;
}
hooks.smart = node => redrawSmart(node) && tight(node);
/** The filter mask in the shape of a layer mask, so that every tool can paint on it. */
export const veilOf = node => ({ id: node.id, get mask() { return node.fmask; }, set mask(m) { node.fmask = m; node.stale = true; }, remask: () => redrawSmart(node) });

/* ---------- making and undoing smart objects ---------- */
const guid = () => crypto.randomUUID();
/** Layer, Smart Objects, Convert to Smart Object. One layer keeps its mask, its style, and how it mixes. Several become one. */
export async function toSmart(label = "Convert to Smart Object") {
  const all = chosen(); if (!all.length) return; if (all.length === 1 && all[0].kind === "smart") { if (await load(all[0])) return true; return say("The content of this smart object cannot be read here."), false; }
  if (all.some(n => n.locked)) return say("This layer is locked. Open the lock in the Layers panel first."); if (all.length === 1 && all[0].kind === "adjustment") return say("Choose a layer with a picture on it.");
  const one = all.length === 1 && !all[0].children && all[0], { doc } = state, frame = one ? one.kind === "fill" ? { x: 0, y: 0, w: doc.width, h: doc.height } : bounds(one) : (() => { const f = flatten(all); return bounds(f); })(); if (!frame) return say("This layer is empty.");
  const x = Math.floor(frame.x), y = Math.floor(frame.y), width = Math.ceil(frame.x + frame.w) - x, height = Math.ceil(frame.y + frame.h) - y;
  const inner = (one ? [{ ...one, opacity: 1, fill: 1, blend: "normal", clip: false, visible: true, mask: null, mask2: null, effects: null, ...(one.kind === "shape" ? {} : { paths: undefined }) }] : all.map(function deep(n) { return { ...n, ...(n.children ? { children: n.children.map(deep) } : {}) }; })); for (const n of inner) { if (one) { const { mask, realMask, vectorMask, ...keep } = n.keep; n.keep = one.kind === "shape" ? { ...keep, vectorMask } : keep; if (!n.paths) delete n.paths; } place(n, [1, 0, 0, 1, -x, -y]); }
  const seen = picture({ width, height, mode: "rgb", layers: inner }), { linked, placedLayer } = await wait("Converting", async () => fileOf({ width, height, dpi: doc.dpi, layers: inner, composite: seen }, one ? one.name : all.at(-1).name)); contents.set(linked, seen);
  const top = all.at(-1), node = one || layer({ name: top.name, clip: false }), place4 = { ...placedLayer, transform: [x, y, x + width, y, x + width, y + height, x, y + height] };
  if (one) { const { vectorMask, ink, vectorOrigination, text, ...keep } = one.keep; for (const k of ["text", "paint", "line", "live", "free", ...(one.kind === "shape" ? ["paths"] : [])]) delete node[k]; node.keep = { ...keep, ...(one.kind !== "shape" && vectorMask ? { vectorMask } : {}) }; }
  else { const l = listOf(top.id); l.splice(l.indexOf(top) + 1, 0, node); remove(all); number([node]); state.picked = [node.id]; state.onMask = false; }
  Object.assign(node, { kind: "smart", linked, canvas: seen, x, y }); node.keep = { ...node.keep, placedLayer: place4 }; if (label) commit(label); return true;
}
async function fileOf(doc, name) { const id = guid(), data = await writePsd({ mode: "rgb", ...doc }); return { linked: { id, name: `${name}.psd`, type: "8BPS", creator: "8BIM", data }, placedLayer: { id, placed: guid(), type: "raster", width: doc.width, height: doc.height, resolution: { value: doc.dpi || 72, units: "Density" } } }; }
/** Layer, Smart Objects, Convert to Layers: what is inside comes back, as it was. The filters go. */
export async function toLayers() {
  const node = active(); if (node?.kind !== "smart") return; const inside = await load(node); if (!inside || !isPsd(node.linked.data)) return say("The content of this smart object cannot be opened as layers here."); const m = matrix(node, inside); if (!m) return say("This smart object is bent. It stays as it is.");
  if (filtersOf(node).length && !await ask("Convert to layers?", "The smart filters of this layer will be removed.", "OK")) return;
  const doc = await readPsd(node.linked.data.slice()), layers = doc.layers.filter(n => n.name !== VEIL), one = layers.length === 1 && !layers[0].children && !layers[0].mask && !layers[0].effects; number(layers);
  const { name, opacity, fill, blend, visible, clip, mask, mask2, effects, paths } = node, outer = { name, opacity, fill, blend, visible, clip, mask, mask2, effects }, next = one ? layers[0] : layer({ kind: "group", open: true, children: layers }); place(next, m); const { mask: _, realMask, ...rest } = next.keep; Object.assign(next, outer, { keep: rest }); if (paths && next.kind !== "shape") { next.paths = paths; next.keep = { ...next.keep, vectorMask: node.keep.vectorMask }; } if (!one && blend === "normal") next.blend = "pass through";
  const l = listOf(node.id); l.splice(l.indexOf(node), 1, next); state.picked = [next.id]; state.onMask = false; commit("Convert to Layers");
}

/* ---------- the filters ---------- */
const plain = () => ({ enabled: true, validAtPosition: true, maskEnabled: true, maskLinked: true, maskExtendWithWhite: true, list: [] });
/** A new list of filters. The layer gets a new number as a placed file, so that no program uses an old picture of its filters. */
const withList = (node, change) => { const p = node.keep.placedLayer; return { ...node.keep, placedLayer: { ...p, placed: guid(), filter: { ...plain(), ...p.filter, ...change } } }; };
function put(node, change) { node.keep = withList(node, change); node.stale = true; return redrawSmart(node); }
/** The same with the slow part in the background. `still` tells whether the result is still wanted. */
async function putLater(node, change, still) { const keep = withList(node, change); await later(chain({ ...node, keep })); if (!still()) return; node.keep = keep; node.stale = true; redrawSmart(node); }
const swapIn = (node, i, f) => put(node, { list: filtersOf(node).map((g, k) => k === i ? f : g) });
const black = { r: 0, g: 0, b: 0 }, white = { r: 255, g: 255, b: 255 };
async function able(node) { if (node.locked) { say("This layer is locked. Open the lock in the Layers panel first."); return false; } await load(node); const why = trouble(node); if (why) say(why); return !why; }
/** The values a filter starts with. */
export const startOf = kind => Object.fromEntries(Object.entries(kind.fields).map(([k, f]) => [k, typeof f[1] === "object" ? Object.keys(f[1])[0] : typeof f[1] === "boolean" ? f[1] : f[3]]));
/** The sliders of a filter. `f` is one of FILTERS. */
export const knobs = (f, values, work) => Object.entries(f.fields).map(([k, [label, ...r]]) => typeof r[0] === "boolean" ? check(label, values[k], v => { values[k] = v; work(); }) : r[0] && typeof r[0] === "object" ? choice(r[0], values[k], v => { values[k] = v; work(); }, label) : slider(label, r, values[k], v => { values[k] = v; work(); }));
/** Add a filter, or change number `i`. */
export async function smartFilter(key, i = -1) {
  const node = active(), kind = FILTERS[key]; if (!await able(node)) return; const old = filtersOf(node), was = old[i], values = was ? kind.smart.from(was.filter) : startOf(kind);
  const first = !old.length && state.sel && !node.fmask, at = was ? i : old.length; if (first) node.fmask = { canvas: copy(state.sel), x: 0, y: 0, outside: false, on: true, linked: true };
  const now = () => ({ name: `${kind.name}...`, opacity: 1, blendMode: "normal", enabled: true, hasOptions: true, foregroundColor: black, backgroundColor: white, ...was, type: kind.smart.type, filter: { ...was?.filter, ...kind.smart.to(values) } });
  let open = true, on = true; const soon = latest(async () => { if (!open) return; const list = [...old]; if (on) list[at] = now(); await putLater(node, { list }, () => open); if (open) changed("live"); }); soon();
  const good = await dialog(kind.name, close => [first && el("small", {}, "The selection becomes the filter mask."), ...knobs(kind, values, soon), check("Preview", true, v => { on = v; soon(); }), oks(close)], { class: "aside" }); if (!good) { open = false; return revert(); }
  on = true; await wait("Working", soon); open = false; if (first) state.sel = null; commit(kind.name); return true;
}
export async function filterBlending(i) {
  const node = active(); if (!await able(node)) return; const was = filtersOf(node)[i], f = { opacity: 1, blendMode: "normal", ...was }, show = () => { swapIn(node, i, { ...f }); changed("live"); };
  const modes = Object.keys(NATIVE).filter(k => k !== "dissolve").map(k => [k, k.replace(/(^| )./g, c => c.toUpperCase())]), good = await dialog(`Blending Options (${nameOf(was)})`, close => [el("label", { class: "line" }, "Mode", pull(modes, f.blendMode, v => { f.blendMode = v; show(); }, "Mode")), slider("Opacity", [0, 100, 100, 1, "%"], f.opacity * 100, v => { f.opacity = v / 100; show(); }), oks(close)], { class: "aside" });
  if (good) commit("Filter Blending Options"); else revert();
}
/** After hiding or deleting a filter: draw again, or say why the old picture stays. */
function after(node, good, label) { if (good) return commit(label); const why = trouble(node); revert(); say(why); }
export async function editFilter(i) { const f = filtersOf(active())[i]; if (!keyOf(f)) return say(`This app cannot change the filter "${nameOf(f)}". It stays as it is.`); await smartFilter(keyOf(f), i); }
export async function switchFilter(i) { const node = active(); await load(node); const f = filtersOf(node)[i], on = f.enabled === false; after(node, swapIn(node, i, { ...f, enabled: on }), on ? "Enable Smart Filter" : "Disable Smart Filter"); }
export async function switchFilters() { const node = active(); await load(node); const on = !filterOn(node); after(node, put(node, { enabled: on }), on ? "Enable Smart Filters" : "Disable Smart Filters"); }
export async function dropFilter(i) { const node = active(); await load(node); const list = filtersOf(node).filter((f, k) => k !== i); if (!list.length) { node.fmask = null; if (state.onMask === "filter") state.onMask = false; } after(node, put(node, { list }), "Delete Smart Filter"); }
export async function clearFilters() { const node = active(); await load(node); node.fmask = null; if (state.onMask === "filter") state.onMask = false; after(node, put(node, { list: [] }), "Clear Smart Filters"); }
export async function moveFilter(i, to) { const node = active(), list = [...filtersOf(node)]; if (to < 0 || to >= list.length || i === to) return; await load(node); list.splice(to, 0, list.splice(i, 1)[0]); after(node, put(node, { list }), "Move Smart Filter"); }

/* ---------- the filter mask ---------- */
export async function filterMask() {
  const node = active(); if (!await able(node)) return; if (!isPsd(node.linked.data)) { const seen = contents.get(node.linked), file = await fileOf({ width: seen.width, height: seen.height, dpi: state.doc.dpi, layers: [layer({ name: node.name, canvas: seen })], composite: seen }, node.name); contents.set(file.linked, seen); node.linked = file.linked; node.keep = { ...node.keep, placedLayer: { ...node.keep.placedLayer, id: file.linked.id } }; }
  node.fmask = { canvas: null, x: 0, y: 0, outside: true, on: true, linked: true }; if (state.sel) { node.fmask = { ...node.fmask, canvas: copy(state.sel), outside: false }; state.sel = null; } else ownMask(veilOf(node)); state.onMask = "filter"; redrawSmart(node); commit("Add Filter Mask"); say("Paint on the mask: black hides the filters, white shows them again. Photoshop keeps the picture, but not this mask.");
}
export function dropFilterMask() { const node = active(); node.fmask = null; state.onMask = false; redrawSmart(node); commit("Delete Filter Mask"); }
export function switchFilterMask() { const node = active(), on = !node.fmask.on; node.fmask = { ...node.fmask, on }; redrawSmart(node); commit(on ? "Enable Filter Mask" : "Disable Filter Mask"); }
/** Before a file is written: put changed filter masks into the contents. */
export async function packSmart(doc) {
  for (const [n] of walk(doc.layers)) {
    if (n.kind !== "smart" || !n.linked?.data || !isPsd(n.linked.data) || !contents.has(n.linked)) continue; const was = veils.get(n.linked) || null, m = n.fmask || null; if (was === m || was && m && was.canvas === m.canvas && ["x", "y", "outside", "on"].every(k => was[k] === m[k])) continue;
    const inner = await readPsd(n.linked.data.slice()); inner.layers = inner.layers.filter(l => l.name !== VEIL); if (m) inner.layers.unshift(layer({ name: VEIL, canvas: newCanvas(1, 1), visible: false, mask: m }));
    const linked = { ...n.linked, id: guid(), data: await writePsd({ ...inner, composite: contents.get(n.linked) }) }; contents.set(linked, contents.get(n.linked)); veils.set(linked, m && { ...m }); const old = n.keep.placedLayer, p = { ...old, id: linked.id }; if (chains.has(old)) chains.set(p, chains.get(old)); n.linked = linked; n.keep = { ...n.keep, placedLayer: p };
  }
  return doc;
}
