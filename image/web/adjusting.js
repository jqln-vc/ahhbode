/* Changing colors and pixels: adjustment layers, the same adjustments on the pixels themselves, and the filters. */
import { smartFilter, knobs, startOf } from "./smart.js";
import { state, changed, commit, active, listOf, walk, layer, insert, own, tight, toPixels, revert, copy, newCanvas } from "./model.js";
import { picture } from "./render.js";
import { SELECTIVE, FILTERS } from "./adjust.js";
import { swatch } from "./color.js";
import { el, slider, choice, check, pull, hex, unhex, dialog, ask, oks, say } from "./ui.js";

const line2 = (label, field) => el("label", { class: "line" }, label, field);
const HUES = { reds: [315, 345, 15, 45], yellows: [15, 45, 75, 105], greens: [75, 105, 135, 165], cyans: [135, 165, 195, 225], blues: [195, 225, 255, 285], magentas: [255, 285, 315, 345] };
const TITLE = { all: "All", master: "Master", reds: "Reds", yellows: "Yellows", greens: "Greens", cyans: "Cyans", blues: "Blues", magentas: "Magentas", whites: "Whites", neutrals: "Neutrals", blacks: "Blacks" };
const DOT = { master: "conic-gradient(#d33,#dd3,#3b3,#3cc,#44d,#d3c,#d33)", reds: "#d23b3b", yellows: "#e2c33a", greens: "#3fa64a", cyans: "#35b8c4", blues: "#3a57c9", magentas: "#c43aa4", whites: "#fff", neutrals: "#8a8a8a", blacks: "#111" };
const plain = [["all"]], line = (a, b) => `linear-gradient(90deg,${a},${b})`;
export const ADJUST = {
  "brightness/contrast": { name: "Brightness/Contrast", icon: "sun", start: () => ({ brightness: 0, contrast: 0, meanValue: 127, useLegacy: false }), fields: { brightness: ["Brightness", -150, 150, 0], contrast: ["Contrast", -50, 100, 0] } },
  "hue/saturation": { name: "Hue/Saturation", icon: "hue", start: () => ({ colorize: false, colorization: { hue: 200, saturation: 35, lightness: 0 }, master: { hue: 0, saturation: 0, lightness: 0 }, ...Object.fromEntries(Object.entries(HUES).map(([k, [a, b, c, d]]) => [k, { a, b, c, d, hue: 0, saturation: 0, lightness: 0 }])) }) },
  "selective color": { name: "Selective Color", icon: "selective", start: () => ({ mode: "relative", ...Object.fromEntries(SELECTIVE.map(k => [k, { c: 0, m: 0, y: 0, k: 0 }])) }) },
  curves: { name: "Curves", icon: "curves", start: () => ({ channels: [[{ input: 0, output: 0 }, { input: 255, output: 255 }]] }) },
  levels: { name: "Levels", icon: "levels", start: () => ({ channels: [{ shadowInput: 0, highlightInput: 255, shadowOutput: 0, highlightOutput: 255, midtoneInput: 1 }] }) },
  "color balance": { name: "Color Balance", icon: "balance", start: () => ({ shadows: { cyanRed: 0, magentaGreen: 0, yellowBlue: 0 }, midtones: { cyanRed: 0, magentaGreen: 0, yellowBlue: 0 }, highlights: { cyanRed: 0, magentaGreen: 0, yellowBlue: 0 }, preserveLuminosity: true }) },
  vibrance: { name: "Vibrance", icon: "vibrance", start: () => ({ vibrance: 0, saturation: 0 }), fields: { vibrance: ["Vibrance", -100, 100, 0], saturation: ["Saturation", -100, 100, 0] } },
  exposure: { name: "Exposure", icon: "exposure", start: () => ({ exposure: 0, offset: 0, gamma: 1 }), fields: { exposure: ["Exposure", -5, 5, 0, .05], offset: ["Offset", -.5, .5, 0, .005], gamma: ["Gamma Correction", .1, 3, 1, .01] } },
  "black & white": { name: "Black & White", icon: "bw", start: () => ({ reds: 40, yellows: 60, greens: 40, cyans: 60, blues: 20, magentas: 80, useTint: false, tintColor: { r: 225, g: 211, b: 179 } }), fields: Object.fromEntries(Object.entries({ reds: 40, yellows: 60, greens: 40, cyans: 60, blues: 20, magentas: 80 }).map(([k, v]) => [k, [TITLE[k], -200, 300, v]])) },
  "photo filter": { name: "Photo Filter", icon: "photo", start: () => ({ color: { r: 236, g: 138, b: 0 }, density: .25, preserveLuminosity: true }) },
  "gradient map": { name: "Gradient Map", icon: "gradient", start: () => ({ gradientType: "solid", smoothness: 1, reverse: false, dither: false, name: "", colorStops: [{ location: 0, midpoint: .5, color: unhex("#1d3557") }, { location: 1, midpoint: .5, color: unhex("#f3ece2") }], opacityStops: [{ location: 0, midpoint: .5, opacity: 1 }, { location: 1, midpoint: .5, opacity: 1 }] }) },
  posterize: { name: "Posterize", icon: "posterize", start: () => ({ levels: 4 }), fields: { levels: ["Levels", 2, 32, 4] } }, threshold: { name: "Threshold", icon: "threshold", start: () => ({ level: 128 }), fields: { level: ["Threshold Level", 1, 255, 128] } }, invert: { name: "Invert", icon: "invert", start: () => ({}) },
};
const part = {}; // the group of colors that is open, for each kind
/** The sliders of an adjustment. `again` draws them anew, `over` is told at the end of each change. */
export function adjusting(node, again, over = label => commit(label)) {
  const a = node.adjustment, kind = ADJUST[a.type];
  if (!kind) return [el("p", {}, `This kind of layer (${a.type}) stays in the file, but it cannot be changed here.`)];
  const set = change => { node.adjustment = { ...node.adjustment, ...change }; changed("live"); }, end = () => over(kind.name), both = () => { end(); again(); };
  const deep = (key, change) => set({ [key]: { ...node.adjustment[key], ...change } });
  const out = [];
  const groups = (label, names) => { const now = part[a.type] ||= names[0], go = k => { part[a.type] = k; again(); }; return [now, el("div", {}, line2(label, pull(names.map(k => [k, TITLE[k]]), now, go, label)), el("div", { class: "dots", role: "group", "aria-label": label }, names.map(k => el("button", { type: "button", title: TITLE[k], "aria-label": TITLE[k], "aria-pressed": String(k === now), style: `--dot:${DOT[k]}`, onclick: () => go(k) }))))]; };
  if (kind.fields) for (const [key, [label, ...r]] of Object.entries(kind.fields)) out.push(slider(label, r, a[key] ?? r[2], v => set({ [key]: v }), end));
  if (a.type === "brightness/contrast" && a.useLegacy) out.push(el("small", {}, "Use Legacy is on in this file."));
  if (a.type === "black & white") { out.push(check("Tint", a.useTint, v => { set({ useTint: v }); both(); })); if (a.useTint) out.push(swatch("Color", hex(a.tintColor || { r: 225, g: 211, b: 179 }), v => set({ tintColor: unhex(v) }), end)); }
  if (a.type === "hue/saturation") {
    const [now, dots] = groups("Range", ["master", ...Object.keys(HUES)]), key = a.colorize ? "colorization" : now, v = a[key] || {}, rainbow = "linear-gradient(90deg,#3cc,#44d,#d3c,#d33,#dd3,#3b3,#3cc)";
    if (!a.colorize) out.push(dots);
    out.push(a.colorize ? slider("Hue", [0, 360, 200], v.hue ?? 0, x => deep(key, { hue: x }), end, "linear-gradient(90deg,#d33,#dd3,#3b3,#3cc,#44d,#d3c,#d33)") : slider("Hue", [-180, 180, 0], v.hue ?? 0, x => deep(key, { hue: x }), end, rainbow),
      slider("Saturation", a.colorize ? [0, 100, 35] : [-100, 100, 0], v.saturation ?? 0, x => deep(key, { saturation: x }), end), slider("Lightness", [-100, 100, 0], v.lightness ?? 0, x => deep(key, { lightness: x }), end, line("#111", "#fff")),
      check("Colorize", a.colorize, x => { set({ colorize: x }); both(); }));
  }
  if (a.type === "selective color") {
    const [now, dots] = groups("Colors", SELECTIVE), v = a[now] || {}; out.push(dots);
    for (const [key, label, from, to] of [["c", "Cyan", "#c4433a", "#2ba7c4"], ["m", "Magenta", "#3f9a4c", "#b8378f"], ["y", "Yellow", "#3a57c9", "#e2c33a"], ["k", "Black", "#eee", "#111"]]) out.push(slider(label, [-100, 100, 0, 1, "%"], v[key] ?? 0, x => deep(now, { [key]: x }), end, line(from, to)));
    out.push(choice({ relative: "Relative", absolute: "Absolute" }, a.mode || "relative", mode => { set({ mode }); end(); }, "Method"));
  }
  if (a.type === "color balance") {
    const now = part.balance ||= "midtones", v = a[now] || {}; out.push(choice({ shadows: "Shadows", midtones: "Midtones", highlights: "Highlights" }, now, k => { part.balance = k; again(); }, "Tones"));
    for (const [key, label, from, to] of [["cyanRed", "Cyan, Red", "#35b8c4", "#d23b3b"], ["magentaGreen", "Magenta, Green", "#c43aa4", "#3fa64a"], ["yellowBlue", "Yellow, Blue", "#e2c33a", "#3a57c9"]]) out.push(slider(label, [-100, 100, 0], v[key] ?? 0, x => deep(now, { [key]: x }), end, line(from, to)));
    out.push(check("Preserve Luminosity", a.preserveLuminosity !== false, x => { set({ preserveLuminosity: x }); end(); }));
  }
  if (a.type === "photo filter") out.push(swatch("Color", hex(a.color.r === undefined ? { r: 236, g: 138, b: 0 } : a.color), v => set({ color: unhex(v) }), end), slider("Density", [1, 100, 25, 1, "%"], a.density > 1 ? a.density : a.density * 100, v => set({ density: v / 100 }), end));
  if (a.type === "gradient map") { const stop = i => (v => set({ colorStops: node.adjustment.colorStops.map((s, k, all) => k === (i ? all.length - 1 : 0) ? { ...s, color: unhex(v) } : s) })); const all = a.colorStops, simple = c => c?.r === undefined ? "#808080" : hex(c); out.push(swatch("Shadows", simple(all[0]?.color), stop(0), end), swatch("Highlights", simple(all.at(-1)?.color), stop(1), end), check("Reverse", a.reverse, v => { set({ reverse: v }); end(); })); }
  if (a.type === "levels" || a.type === "curves") {
    const now = part.channel ||= 0; if (state.doc.mode !== "grey") out.push(line2("Channel", pull([["0", "RGB"], ["1", "Red"], ["2", "Green"], ["3", "Blue"]], String(now), k => { part.channel = +k; again(); }, "Channel")));
    const put = value => { const channels = [...(node.adjustment.channels || [])]; for (let i = 0; i < now; i++) channels[i] ||= a.type === "curves" ? [] : ADJUST.levels.start().channels[0]; channels[now] = value; set({ channels }); };
    if (a.type === "curves") out.push(a.values ? el("p", {}, "This curve was drawn freely in Photoshop. It stays as it is.") : curveBox(a.channels?.[now]?.length ? a.channels[now] : [{ input: 0, output: 0 }, { input: 255, output: 255 }], put, end));
    else { const v = () => ({ ...ADJUST.levels.start().channels[0], ...node.adjustment.channels?.[now] }), s = (key, label, ...r) => slider(label, r, v()[key], x => put({ ...v(), [key]: x }), end);
      out.push(s("shadowInput", "Input shadows", 0, 253, 0), s("midtoneInput", "Input midtones", .1, 9.99, 1, .01), s("highlightInput", "Input highlights", 2, 255, 255), s("shadowOutput", "Output black", 0, 255, 0), s("highlightOutput", "Output white", 0, 255, 255)); }
  }
  return out;
}
function curveBox(points, put, end) {
  const canvas = el("canvas", { class: "curve", width: 512, height: 512, "aria-label": "Curve. Click to add a point, drag it away to remove it." }), c = canvas.getContext("2d"); let list = points.map(p => ({ ...p })), held = -1;
  import("./adjust.js").then(({ curve }) => { const S = 2, draw = () => {
    c.clearRect(0, 0, 512, 512); c.strokeStyle = "rgba(140,150,160,.4)"; c.lineWidth = 1; c.beginPath(); for (const v of [128, 256, 384]) { c.moveTo(v, 0); c.lineTo(v, 512); c.moveTo(0, v); c.lineTo(512, v); } c.moveTo(0, 512); c.lineTo(512, 0); c.stroke();
    const t = curve(list); c.strokeStyle = "#46c6c6"; c.lineWidth = 5; c.beginPath(); for (let i = 0; i < 256; i++) c[i ? "lineTo" : "moveTo"](i * S, 511 - t[i] * S); c.stroke();
    list.forEach((p, i) => { c.beginPath(); c.arc(p.input * S, 511 - p.output * S, i === held ? 13 : 10, 0, 7); c.fillStyle = "#fff"; c.fill(); c.strokeStyle = "#176f74"; c.lineWidth = 4; c.stroke(); });
  }; draw();
  const at = e => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * 255, 255 - (e.clientY - r.top) / r.height * 255]; }, clamp = (v, a, b) => Math.round(Math.max(a, Math.min(b, v))), show = () => { draw(); put(list.map(p => ({ ...p }))); };
  canvas.addEventListener("pointerdown", e => { const [x, y] = at(e); held = list.findIndex(p => Math.hypot(p.input - x, p.output - y) < 16); if (held < 0) { if (list.length > 13) return; list.push({ input: clamp(x, 1, 254), output: clamp(y, 0, 255) }); list.sort((a, b) => a.input - b.input); held = list.findIndex(p => p.input === clamp(x, 1, 254)); } canvas.setPointerCapture(e.pointerId); show(); });
  canvas.addEventListener("pointermove", e => { if (held < 0) return; const [x, y] = at(e), inner = held > 0 && held < list.length - 1; if (inner && (x < -25 || x > 280 || y < -25 || y > 280)) { list.splice(held, 1); held = -1; return show(); } list[held] = { input: clamp(x, held ? list[held - 1].input + 1 : 0, held < list.length - 1 ? list[held + 1].input - 1 : 255), output: clamp(y, 0, 255) }; show(); });
  canvas.addEventListener("pointerup", () => { held = -1; draw(); end(); }); });
  return canvas;
}

export function addAdjustment(type) {
  const node = layer({ name: `${ADJUST[type].name} ${[...walk()].filter(([n]) => n.adjustment?.type === type).length + 1}`, kind: "adjustment", adjustment: { type, ...ADJUST[type].start() } });
  if (state.sel) node.mask = { canvas: copy(state.sel), x: 0, y: 0, outside: false, on: true, linked: true };
  insert(node); commit(node.name); document.dispatchEvent(new Event("adjusting"));
}

/* ---------- changes to the pixels, with a preview ---------- */
/** Is this a layer with pixels that may be changed? Asks before a text or a shape becomes pixels. */
async function ready(node) {
  if (!node) return say("Choose a layer first."); if (node.locked) return say("This layer is locked. Open the lock in the Layers panel first.");
  if (node.children || node.kind === "adjustment") return say("Choose a layer with a picture on it.");
  if (node.kind !== "pixels") { if (!await ask("Rasterize this layer?", "It becomes pixels. Its text, shape, or placed file can no longer be edited as before.", "OK")) return; toPixels(node); }
  if (!node.canvas) return say("This layer is empty."); return true;
}
export async function filter(key) {
  const kind = FILTERS[key], node = active(); if (node?.kind === "smart" && kind.smart) { if (await smartFilter(key)) lastFilter = key; return; } if (!await ready(node)) return;
  const values = startOf(kind), before = node.canvas, x0 = node.x, y0 = node.y;
  let source = before, sx = x0, sy = y0;
  if (kind.reach) { source = own(node); sx = node.x; sy = node.y; } // a soft edge needs room
  let waiting = false;
  const show = () => { if (waiting) return; waiting = true; requestAnimationFrame(() => { waiting = false; if (!box) return;
    let made = kind.run(source, values);
    if (state.sel) { const c = copy(source), d = c.getContext("2d"), piece = newCanvas(c.width, c.height), p = piece.getContext("2d"); p.drawImage(made, 0, 0); p.globalCompositeOperation = "destination-in"; p.drawImage(state.sel, -sx, -sy); d.globalCompositeOperation = "destination-out"; d.drawImage(state.sel, -sx, -sy); d.globalCompositeOperation = "lighter"; d.drawImage(piece, 0, 0); made = c; }
    Object.assign(node, { canvas: made, x: sx, y: sy }); delete node.free; changed("live"); }); };
  let box = true; const look = on => { if (on) show(); else { Object.assign(node, { canvas: before, x: x0, y: y0 }); changed("live"); } };
  let on = true; show();
  const good = await dialog(kind.name, close => [state.sel && el("small", {}, "Only inside the selection."), ...knobs(kind, values, () => { if (on) show(); }), check("Preview", true, v => { on = v; look(v); }), oks(close)], { class: "aside" });
  if (good && !on) show(); if (waiting) await new Promise(r => requestAnimationFrame(() => r())); box = null;
  if (good) { tight(node); commit(kind.name); lastFilter = key; } else revert();
}
let lastFilter = null;
export const again = () => lastFilter;

/** Image, Adjustments: changes the pixels of the layer itself. The same sliders as an adjustment layer, which is melted in at the end. */
export async function adjustPixels(type, given) {
  const node = active(), kind = ADJUST[type]; if (!await ready(node)) return;
  const top = layer({ kind: "adjustment", clip: true, adjustment: { type, ...kind.start(), ...given } }), l = listOf(node.id); if (state.sel) top.mask = { canvas: copy(state.sel), x: 0, y: 0, outside: false, on: true, linked: true };
  l.splice(l.indexOf(node) + 1, 0, top); changed("live");
  const none = type === "invert" || given, box = el("div"), draw = () => box.replaceChildren(...adjusting(top, draw, () => {}).filter(Boolean)); if (!none) draw();
  const good = none || await dialog(kind.name, close => [box, check("Preview", true, v => { top.visible = v; changed("live"); }), oks(close, "OK", el("button", { type: "button", class: "plain", onclick: () => { top.adjustment = { type, ...kind.start() }; draw(); changed("live"); } }, "Reset"))], { class: "aside" });
  if (!good) return revert(); top.visible = true; l.splice(l.indexOf(top), 1);
  const canvas = picture({ ...state.doc, mode: "rgb" }, { x: node.x, y: node.y, w: node.canvas.width, h: node.canvas.height, nodes: [{ ...node, visible: true, clip: false, opacity: 1, fill: 1, blend: "normal", effects: null, mask: null, mask2: null }, top] });
  Object.assign(node, { canvas }); delete node.free; commit(given ? given.label || kind.name : kind.name);
}
/** Auto Tone and Auto Contrast: the darkest and the lightest thousandth become black and white. */
export async function auto(apart) {
  const node = active(); if (!await ready(node)) return; const d = node.canvas.getContext("2d").getImageData(0, 0, node.canvas.width, node.canvas.height).data, counts = [0, 1, 2].map(() => new Uint32Array(256)); let all = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 127) { all++; for (let k = 0; k < 3; k++) counts[k][d[i + k]]++; } if (!all) return;
  const ends = counts.map(c => { let a = 0, b = 255, n = 0; while (a < 254 && (n += c[a]) < all / 1000) a++; n = 0; while (b > a + 1 && (n += c[b]) < all / 1000) b--; return [a, b]; }), whole = [Math.min(...ends.map(e => e[0])), Math.max(...ends.map(e => e[1]))], one = ([a, b]) => ({ shadowInput: a, highlightInput: b, shadowOutput: 0, highlightOutput: 255, midtoneInput: 1 });
  await adjustPixels("levels", { label: apart ? "Auto Tone" : "Auto Contrast", channels: apart ? [one([0, 255]), ...ends.map(one)] : [one(whole)] });
}
