/* The right side: what can be changed on the chosen layer, and the list of layers. */
import { state, onChange, changed, commit, pick, active, chosen, picked, find, listOf, parentOf, layer, insert, remove, twin, flatten, walk, own, tight, redraw, ownMask, selectionFrom, revert, copy, newCanvas, place, soften, select } from "./model.js";
import { BLENDS, picture, bounds } from "./render.js";
import { SELECTIVE, FILTERS } from "./adjust.js";
import { FONTS, ready, allFonts } from "./letters.js";
import { $, el, icon, button, slider, choice, toggle, pull, swatch, hex, unhex, dialog, menu, say } from "./ui.js";
import { choose } from "./files.js";

/* ---------- adjustment layers ---------- */
const HUES = { reds: [315, 345, 15, 45], yellows: [15, 45, 75, 105], greens: [75, 105, 135, 165], cyans: [135, 165, 195, 225], blues: [195, 225, 255, 285], magentas: [255, 285, 315, 345] };
const TITLE = { all: "All", master: "All", reds: "Reds", yellows: "Yellows", greens: "Greens", cyans: "Cyans", blues: "Blues", magentas: "Magentas", whites: "Whites", neutrals: "Greys", blacks: "Blacks" };
const DOT = { master: "conic-gradient(#d33,#dd3,#3b3,#3cc,#44d,#d3c,#d33)", reds: "#d23b3b", yellows: "#e2c33a", greens: "#3fa64a", cyans: "#35b8c4", blues: "#3a57c9", magentas: "#c43aa4", whites: "#fff", neutrals: "#8a8a8a", blacks: "#111" };
const plain = [["all"]], line = (a, b) => `linear-gradient(90deg,${a},${b})`;
export const ADJUST = {
  "brightness/contrast": { name: "Brightness and contrast", start: () => ({ brightness: 0, contrast: 0, meanValue: 127, useLegacy: false }), fields: { brightness: ["Brightness", -150, 150, 0], contrast: ["Contrast", -50, 100, 0] } },
  "hue/saturation": { name: "Hue and saturation", start: () => ({ colorize: false, colorization: { hue: 200, saturation: 35, lightness: 0 }, master: { hue: 0, saturation: 0, lightness: 0 }, ...Object.fromEntries(Object.entries(HUES).map(([k, [a, b, c, d]]) => [k, { a, b, c, d, hue: 0, saturation: 0, lightness: 0 }])) }) },
  "selective color": { name: "Selective color", start: () => ({ mode: "relative", ...Object.fromEntries(SELECTIVE.map(k => [k, { c: 0, m: 0, y: 0, k: 0 }])) }) },
  curves: { name: "Curves", start: () => ({ channels: [[{ input: 0, output: 0 }, { input: 255, output: 255 }]] }) },
  levels: { name: "Levels", start: () => ({ channels: [{ shadowInput: 0, highlightInput: 255, shadowOutput: 0, highlightOutput: 255, midtoneInput: 1 }] }) },
  "color balance": { name: "Color balance", start: () => ({ shadows: { cyanRed: 0, magentaGreen: 0, yellowBlue: 0 }, midtones: { cyanRed: 0, magentaGreen: 0, yellowBlue: 0 }, highlights: { cyanRed: 0, magentaGreen: 0, yellowBlue: 0 }, preserveLuminosity: true }) },
  vibrance: { name: "Vibrance", start: () => ({ vibrance: 0, saturation: 0 }), fields: { vibrance: ["Vibrance", -100, 100, 0], saturation: ["Saturation", -100, 100, 0] } },
  exposure: { name: "Exposure", start: () => ({ exposure: 0, offset: 0, gamma: 1 }), fields: { exposure: ["Exposure", -5, 5, 0, .05], offset: ["Offset", -.5, .5, 0, .005], gamma: ["Gamma", .1, 3, 1, .01] } },
  "black & white": { name: "Black and white", start: () => ({ reds: 40, yellows: 60, greens: 40, cyans: 60, blues: 20, magentas: 80, useTint: false, tintColor: { r: 225, g: 211, b: 179 } }), fields: Object.fromEntries(Object.entries({ reds: 40, yellows: 60, greens: 40, cyans: 60, blues: 20, magentas: 80 }).map(([k, v]) => [k, [TITLE[k], -200, 300, v]])) },
  "photo filter": { name: "Photo filter", start: () => ({ color: { r: 236, g: 138, b: 0 }, density: .25, preserveLuminosity: true }) },
  "gradient map": { name: "Two colors", start: () => ({ gradientType: "solid", smoothness: 1, reverse: false, dither: false, name: "", colorStops: [{ location: 0, midpoint: .5, color: unhex("#1d3557") }, { location: 1, midpoint: .5, color: unhex("#f3ece2") }], opacityStops: [{ location: 0, midpoint: .5, opacity: 1 }, { location: 1, midpoint: .5, opacity: 1 }] }) },
  posterize: { name: "Few shades", start: () => ({ levels: 4 }), fields: { levels: ["Shades", 2, 32, 4] } }, threshold: { name: "Only black and white", start: () => ({ level: 128 }), fields: { level: ["Border", 1, 255, 128] } }, invert: { name: "Turn colors around", start: () => ({}) },
};
export function addAdjustment(type) {
  const node = layer({ name: ADJUST[type].name, kind: "adjustment", adjustment: { type, ...ADJUST[type].start() } });
  if (state.sel) node.mask = { canvas: copy(state.sel), x: 0, y: 0, outside: false, on: true, linked: true };
  tab = "adjust"; insert(node); commit(node.name);
}
const part = {}; // the group of colors that is open, for each kind
function adjusting(node) {
  const a = node.adjustment, kind = ADJUST[a.type];
  if (!kind) return [el("p", {}, `This kind of layer (${a.type}) stays in the file, but it cannot be changed here.`)];
  const set = change => { node.adjustment = { ...node.adjustment, ...change }; changed("live"); }, end = () => commit(kind.name), again = () => { end(); properties(); };
  const deep = (key, change) => set({ [key]: { ...node.adjustment[key], ...change } });
  const out = [];
  const groups = names => { const now = part[a.type] ||= names[0]; return [now, el("div", { class: "dots", role: "group", "aria-label": "Colors" }, names.map(k => el("button", { type: "button", title: TITLE[k], "aria-label": TITLE[k], "aria-pressed": String(k === now), style: `--dot:${DOT[k]}`, onclick: () => { part[a.type] = k; properties(); } })))]; };
  if (kind.fields) for (const [key, [label, ...r]] of Object.entries(kind.fields)) out.push(slider(label, r, a[key] ?? r[2], v => set({ [key]: v }), end));
  if (a.type === "brightness/contrast" && a.useLegacy) out.push(el("small", {}, "This file uses Photoshop's old way for this layer."));
  if (a.type === "black & white") { out.push(toggle("Color it", a.useTint, v => { set({ useTint: v }); again(); })); if (a.useTint) out.push(swatch("Color", hex(a.tintColor || { r: 225, g: 211, b: 179 }), v => set({ tintColor: unhex(v) }), end)); }
  if (a.type === "hue/saturation") {
    const [now, dots] = groups(["master", ...Object.keys(HUES)]), key = a.colorize ? "colorization" : now, v = a[key] || {}, rainbow = "linear-gradient(90deg,#3cc,#44d,#d3c,#d33,#dd3,#3b3,#3cc)";
    if (!a.colorize) out.push(dots, el("h3", {}, TITLE[now]));
    out.push(a.colorize ? slider("Hue", [0, 360, 200], v.hue ?? 0, x => deep(key, { hue: x }), end, "linear-gradient(90deg,#d33,#dd3,#3b3,#3cc,#44d,#d3c,#d33)") : slider("Hue", [-180, 180, 0], v.hue ?? 0, x => deep(key, { hue: x }), end, rainbow),
      slider("Saturation", a.colorize ? [0, 100, 35] : [-100, 100, 0], v.saturation ?? 0, x => deep(key, { saturation: x }), end), slider("Lightness", [-100, 100, 0], v.lightness ?? 0, x => deep(key, { lightness: x }), end, line("#111", "#fff")),
      toggle("One color for everything", a.colorize, x => { set({ colorize: x }); again(); }));
  }
  if (a.type === "selective color") {
    const [now, dots] = groups(SELECTIVE), v = a[now] || {}; out.push(dots, el("h3", {}, TITLE[now]));
    for (const [key, label, from, to] of [["c", "Cyan", "#c4433a", "#2ba7c4"], ["m", "Magenta", "#3f9a4c", "#b8378f"], ["y", "Yellow", "#3a57c9", "#e2c33a"], ["k", "Black", "#eee", "#111"]]) out.push(slider(label, [-100, 100, 0, 1, "%"], v[key] ?? 0, x => deep(now, { [key]: x }), end, line(from, to)));
    out.push(choice({ relative: "Relative", absolute: "Absolute" }, a.mode || "relative", mode => { set({ mode }); end(); }, "Method"));
  }
  if (a.type === "color balance") {
    const now = part.balance ||= "midtones", v = a[now] || {}; out.push(choice({ shadows: "Shadows", midtones: "Midtones", highlights: "Highlights" }, now, k => { part.balance = k; properties(); }, "Tones"));
    for (const [key, label, from, to] of [["cyanRed", "Cyan to red", "#35b8c4", "#d23b3b"], ["magentaGreen", "Magenta to green", "#c43aa4", "#3fa64a"], ["yellowBlue", "Yellow to blue", "#e2c33a", "#3a57c9"]]) out.push(slider(label, [-100, 100, 0], v[key] ?? 0, x => deep(now, { [key]: x }), end, line(from, to)));
    out.push(toggle("Keep the brightness", a.preserveLuminosity !== false, x => { set({ preserveLuminosity: x }); end(); }));
  }
  if (a.type === "photo filter") out.push(swatch("Color", hex(a.color.r === undefined ? { r: 236, g: 138, b: 0 } : a.color), v => set({ color: unhex(v) }), end), slider("Strength", [1, 100, 25, 1, "%"], a.density > 1 ? a.density : a.density * 100, v => set({ density: v / 100 }), end));
  if (a.type === "gradient map") { const stop = i => (v => set({ colorStops: node.adjustment.colorStops.map((s, k, all) => k === (i ? all.length - 1 : 0) ? { ...s, color: unhex(v) } : s) })); const all = a.colorStops, simple = c => c?.r === undefined ? "#808080" : hex(c); out.push(swatch("Dark parts", simple(all[0]?.color), stop(0), end), swatch("Light parts", simple(all.at(-1)?.color), stop(1), end), toggle("The other way round", a.reverse, v => { set({ reverse: v }); end(); })); }
  if (a.type === "levels" || a.type === "curves") {
    const now = part.channel ||= 0; if (state.doc.mode !== "grey") out.push(choice(["All", "Red", "Green", "Blue"], String(now), k => { part.channel = +k; properties(); }, "Channel"));
    const put = value => { const channels = [...(node.adjustment.channels || [])]; for (let i = 0; i < now; i++) channels[i] ||= a.type === "curves" ? [] : ADJUST.levels.start().channels[0]; channels[now] = value; set({ channels }); };
    if (a.type === "curves") out.push(a.values ? el("p", {}, "This curve was drawn freely in Photoshop. It stays as it is.") : curveBox(a.channels?.[now]?.length ? a.channels[now] : [{ input: 0, output: 0 }, { input: 255, output: 255 }], put, end));
    else { const v = () => ({ ...ADJUST.levels.start().channels[0], ...node.adjustment.channels?.[now] }), s = (key, label, ...r) => slider(label, r, v()[key], x => put({ ...v(), [key]: x }), end);
      out.push(s("shadowInput", "Darkest point", 0, 253, 0), s("midtoneInput", "Middle", .1, 9.99, 1, .01), s("highlightInput", "Lightest point", 2, 255, 255), s("shadowOutput", "Make black lighter", 0, 255, 0), s("highlightOutput", "Make white darker", 0, 255, 255)); }
  }
  out.push(toggle("Only for the layer below", node.clip, v => { node.clip = v; commit("Only for the layer below"); }));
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

/* ---------- changes to the pixels, with a preview ---------- */
export async function filter(key) {
  const kind = FILTERS[key], node = active(); if (!node) return say("Choose a layer first.");
  if (node.children || node.kind === "adjustment") return say("Choose a layer with a picture on it.");
  if (node.kind !== "pixels") { const { ask } = await import("./ui.js"); if (!await ask("This layer becomes pixels", "Its text, shape, or placed file can no longer be edited as before.", "Go on")) return; (await import("./model.js")).toPixels(node); }
  if (!node.canvas) return say("This layer is empty.");
  const values = Object.fromEntries(Object.entries(kind.fields).map(([k, f]) => [k, f[3]])), before = node.canvas, x0 = node.x, y0 = node.y;
  let source = before, sx = x0, sy = y0;
  if (key === "blur") { source = own(node); sx = node.x; sy = node.y; } // a soft edge needs room
  let waiting = false;
  const show = () => { if (waiting) return; waiting = true; requestAnimationFrame(() => { waiting = false; if (!box) return;
    let made = kind.run(source, values);
    if (state.sel) { const c = copy(source), d = c.getContext("2d"), piece = newCanvas(c.width, c.height), p = piece.getContext("2d"); p.drawImage(made, 0, 0); p.globalCompositeOperation = "destination-in"; p.drawImage(state.sel, -sx, -sy); d.globalCompositeOperation = "destination-out"; d.drawImage(state.sel, -sx, -sy); d.globalCompositeOperation = "lighter"; d.drawImage(piece, 0, 0); made = c; }
    Object.assign(node, { canvas: made, x: sx, y: sy }); delete node.free; changed("live"); }); };
  let box = true; show();
  const good = await dialog(kind.name, close => [state.sel && el("small", {}, "Only inside the selection."), ...Object.entries(kind.fields).map(([k, [label, ...r]]) => slider(label, r, values[k], v => { values[k] = v; show(); })), el("div", { class: "row end" }, el("button", { type: "button", class: "plain", onclick: () => close(false) }, "Cancel"), el("button", { type: "button", class: "primary", autofocus: true, onclick: () => close(true) }, "Apply"))], { class: "aside" });
  if (waiting) await new Promise(r => requestAnimationFrame(() => r())); box = null;
  if (good) { tight(node); commit(kind.name); } else revert();
}

/* ---------- shadow, outline, glow ---------- */
const px = v => ({ units: "Pixels", value: v }), PX = v => typeof v === "object" ? v?.value ?? 0 : v ?? 0;
const FX = {
  dropShadow: { name: "Shadow", start: () => ({ enabled: true, present: true, showInDialog: true, blendMode: "multiply", color: { r: 0, g: 0, b: 0 }, opacity: .5, useGlobalLight: false, angle: 120, distance: px(12), choke: px(0), size: px(18), antialiased: false, noise: 0, layerConceals: true }), fields: { distance: ["Distance", 0, 300, 12], size: ["Softness", 0, 250, 18], angle: ["Direction", -180, 180, 120, 1, "°"] } },
  innerShadow: { name: "Shadow inside", start: () => ({ enabled: true, present: true, showInDialog: true, blendMode: "multiply", color: { r: 0, g: 0, b: 0 }, opacity: .5, useGlobalLight: false, angle: 120, distance: px(8), choke: px(0), size: px(12), antialiased: false, noise: 0 }), fields: { distance: ["Distance", 0, 300, 8], size: ["Softness", 0, 250, 12], angle: ["Direction", -180, 180, 120, 1, "°"] } },
  outerGlow: { name: "Glow", start: () => ({ enabled: true, present: true, showInDialog: true, blendMode: "screen", color: { r: 255, g: 240, b: 190 }, opacity: .75, technique: "softer", choke: px(0), size: px(30), antialiased: false, noise: 0, range: 50, jitter: 0 }), fields: { size: ["Size", 0, 250, 30], choke: ["Strength", 0, 100, 0, 1, "%"] } },
  stroke: { name: "Outline", start: () => ({ enabled: true, present: true, showInDialog: true, overprint: false, position: "outside", fillType: "color", blendMode: "normal", opacity: 1, color: unhex(state.color), size: px(6) }), fields: { size: ["Width", 1, 200, 6] } },
  solidFill: { name: "One color over it", start: () => ({ enabled: true, present: true, showInDialog: true, blendMode: "normal", opacity: 1, color: unhex(state.color) }), fields: {} },
};
function effects(node) {
  if (node.kind === "adjustment") return [el("p", {}, "This layer has no picture of its own. Choose another one for a shadow or an outline.")];
  const out = [];
  for (const [key, fx] of Object.entries(FX)) {
    const list = [].concat(node.effects?.[key] || []), e = list[0], many = Array.isArray(node.effects?.[key]) || key !== "outerGlow", set = change => { const now = [].concat(node.effects?.[key] || []); now[0] = { ...(now[0] || fx.start()), ...change }; node.effects = { disabled: false, scale: 1, ...node.effects, [key]: many ? now : now[0] }; changed("live"); }, end = () => commit(fx.name);
    out.push(toggle(fx.name, !!e?.enabled, on => { set(e ? { enabled: on } : {}); end(); properties(); }));
    if (!e?.enabled) continue;
    const box = el("div", { class: "nest" }); out.push(box);
    if (!e.fillType || e.fillType === "color") box.append(swatch("Color", e.color?.r === undefined ? "#000000" : hex(e.color), v => set({ color: unhex(v) }), end));
    box.append(slider("Opacity", [0, 100, fx.start().opacity * 100, 1, "%"], (e.opacity ?? 1) * 100, v => set({ opacity: v / 100 }), end));
    for (const [k, [label, ...r]] of Object.entries(fx.fields)) box.append(slider(label, r[4] || k === "angle" ? r : [...r, 1, " px"].slice(0, 5), k === "angle" ? (e.useGlobalLight ? state.doc.angle ?? 120 : e.angle ?? 120) : PX(e[k]), v => set(k === "angle" ? { angle: v, useGlobalLight: false } : { [k]: px(v) }), end));
    if (key === "stroke") box.append(choice({ outside: "Outside", center: "Middle", inside: "Inside" }, e.position || "outside", v => { set({ position: v }); end(); }, "Place"));
    if (list.length > 1) box.append(el("small", {}, `There are ${list.length} of them. You are changing the first one.`));
  }
  const others = Object.entries(node.effects || {}).filter(([k, v]) => !(k in FX) && typeof v === "object" && [].concat(v).some(e => e?.enabled)).map(([k]) => k.replace(/[A-Z]/g, m => " " + m.toLowerCase()));
  if (others.length) out.push(el("small", {}, `Also in the file: ${others.join(", ")}.`));
  return out;
}

/* ---------- text and shapes ---------- */
let fonts = FONTS;
function writing(node) {
  const t = node.text, draw = async change => { node.text = { ...node.text, ...change }; if (change.font) await ready(change.font); redraw(node); changed("live"); }, end = () => commit("Text");
  const area = el("textarea", { rows: 3, "aria-label": "Text", id: "words", spellcheck: "false" }); area.value = t.text; area.addEventListener("input", () => { if (/^Text$|^$/.test(node.name) || node.name === t.text.slice(0, 40)) node.name = area.value.split("\n")[0].slice(0, 40) || "Text"; draw({ text: area.value, runs: undefined }); }); area.addEventListener("change", end);
  const known = fonts.some(f => f.name === t.font), list = [...(known ? [] : [{ family: t.font, name: t.font }]), ...fonts], out = [area];
  out.push(el("div", { class: "row" }, pull(list.map(f => [f.name, f.family]), t.font, async font => { if (!await ready(font)) say("This font is not on this computer. Another one is shown in its place, but the file keeps the name."); await draw({ font }); end(); }, "Font"), window.queryLocalFonts && fonts === FONTS && el("button", { type: "button", class: "text", onclick: async () => { try { const found = await allFonts(); if (found.length) { fonts = [...FONTS.filter(f => f.ours), ...found]; properties(); } } catch { say("The browser did not allow it."); } } }, "All my fonts")));
  if (!known) ready(t.font).then(good => { if (!good) out[1].after(el("small", {}, `The font "${t.font}" is not on this computer. The picture of the text stays right until you change it.`)); });
  out.push(slider("Size", [1, 1000, 60, 1, " px"], t.size, v => draw({ size: v, leading: Math.round(v * (t.leading / t.size || 1.2)) }), end), slider("Space between lines", [1, 1500, Math.round(t.size * 1.2), 1, " px"], t.leading, v => draw({ leading: v }), end), slider("Space between letters", [-100, 1000, 0], t.tracking, v => draw({ tracking: v }), end));
  out.push(choice({ left: "Left", center: "Middle", right: "Right" }, t.align, align => { draw({ align }); end(); }, "Side"), swatch("Color", "#" + t.color.map(v => Math.round(v).toString(16).padStart(2, "0")).join(""), v => { const c = unhex(v); draw({ color: [c.r, c.g, c.b] }); }, end));
  out.push(el("div", { class: "row" }, toggle("Bold", t.bold, bold => { draw({ bold }); end(); }), toggle("Slanted", t.italic, italic => { draw({ italic }); end(); })));
  if (t.runs?.length > 1) out.push(el("small", {}, "This text has several styles. When you change its words, it gets one style."));
  if (t.warped) out.push(el("small", {}, "This text is bent in Photoshop. When you change it, it becomes straight here."));
  return out;
}
const shaping = node => [node.paint?.type === "color" ? swatch("Color", hex(node.paint.color), v => { node.paint = { type: "color", color: unhex(v) }; if (node.kind === "shape") redraw(node); changed("live"); }, () => commit("Color")) : el("p", {}, "This one has a gradient or a pattern. It stays as it is.")];

/* ---------- the panel itself ---------- */
let tab = "adjust";
export function properties() {
  const box = $("properties"); if (!state.doc) return box.replaceChildren();
  const node = active(), own = node?.kind === "text" ? "Text" : ["shape", "fill"].includes(node?.kind) ? "Color" : null, tabs = { ...(own ? { own } : {}), adjust: "Adjust", effects: "Effects" }; if (!(tab in tabs)) tab = own ? "own" : "adjust";
  const list = tab === "own" ? (node.kind === "text" ? writing(node) : shaping(node)) : tab === "effects" ? node ? effects(node) : [el("p", {}, "Choose a layer.")] : node?.kind === "adjustment" ? adjusting(node)
    : [el("small", {}, "As a new layer above this one. The picture below stays as it was."), el("div", { class: "picks" }, Object.entries(ADJUST).map(([type, a]) => el("button", { type: "button", onclick: () => addAdjustment(type) }, a.name))), el("h3", {}, "On this layer itself"), el("div", { class: "picks" }, Object.entries(FILTERS).map(([key, f]) => el("button", { type: "button", onclick: () => filter(key) }, f.name)))];
  const pane = el("div", { class: "pane" }, node?.kind === "adjustment" && tab === "adjust" && el("h3", {}, ADJUST[node.adjustment.type]?.name || node.name), ...list), before = box.querySelector(".pane"), same = box.dataset.for === `${node?.id} ${tab}`, top = before?.scrollTop;
  box.replaceChildren(choice(tabs, tab, k => { tab = k; properties(); }, "Panel"), pane); if (same) pane.scrollTop = top; box.dataset.for = `${node?.id} ${tab}`;
}
document.addEventListener("write", () => { tab = "own"; properties(); $("words")?.focus(); $("words")?.select(); });

/* ---------- the list of layers ---------- */
const SIZE = 38, thumbs = new WeakMap();
function thumb(node) {
  const { doc } = state, k = SIZE * 2 / Math.max(doc.width, doc.height), c = newCanvas(Math.max(1, doc.width * k), Math.max(1, doc.height * k)).getContext("2d");
  if (node.kind === "adjustment") return el("span", { class: "thumb sign" }, icon("adjust")); if (node.children) return el("span", { class: "thumb sign" }, icon("folder"));
  if (node.kind === "fill") { c.fillStyle = node.paint?.type === "color" ? hex(node.paint.color) : "#888"; c.fillRect(0, 0, 99, 99); }
  if (node.canvas) { const key = [node.x, node.y, doc.width, doc.height].join(), old = thumbs.get(node.canvas); if (old?.key === key) return old.canvas.parentNode?.isConnected || old.canvas.isConnected ? copyOf(old.canvas) : old.canvas; c.imageSmoothingQuality = "medium"; c.drawImage(node.canvas, node.x * k, node.y * k, node.canvas.width * k, node.canvas.height * k); thumbs.set(node.canvas, { key, canvas: c.canvas }); }
  c.canvas.className = "thumb"; return c.canvas;
}
const copyOf = canvas => { const c = copy(canvas); c.className = canvas.className; return c; };
function maskThumb(node) {
  const { doc } = state, m = node.mask, k = SIZE * 2 / Math.max(doc.width, doc.height), c = newCanvas(Math.max(1, doc.width * k), Math.max(1, doc.height * k)).getContext("2d");
  c.fillStyle = m.outside ? "#fff" : "#000"; c.fillRect(0, 0, 99, 99); if (m.canvas) { c.fillStyle = "#000"; c.fillRect(m.x * k, m.y * k, m.canvas.width * k, m.canvas.height * k); const s = newCanvas(m.canvas.width * k + 1, m.canvas.height * k + 1), d = s.getContext("2d"); d.drawImage(m.canvas, 0, 0, m.canvas.width * k, m.canvas.height * k); d.globalCompositeOperation = "source-in"; d.fillStyle = "#fff"; d.fillRect(0, 0, 99, 99); c.drawImage(s, m.x * k, m.y * k); }
  c.canvas.className = "thumb mask"; return c.canvas;
}
let dragged = null;
function row(node, depth) {
  const on = state.picked.includes(node.id), title = el("span", { class: "title" }, node.name);
  const r = el("li", { class: "layer" + (on ? " on" : "") + (node.visible ? "" : " off"), style: `--depth:${depth}`, draggable: true, tabindex: 0, "aria-selected": String(on), role: "treeitem" },
    button(node.visible ? "eye" : "noeye", node.visible ? "Hide" : "Show", e => { e.stopPropagation(); node.visible = !node.visible; commit(node.visible ? "Show" : "Hide"); }),
    node.clip && el("span", { class: "clip", title: "Only seen where the layer below is" }, icon("clip")), node.children && button("chevron", node.open ? "Close group" : "Open group", e => { e.stopPropagation(); node.open = !node.open; changed("layers"); }, { "aria-expanded": String(!!node.open) }),
    el("button", { type: "button", class: "face" + (on && !state.onMask ? " in" : ""), title: "Work on the picture", tabindex: -1 }, thumb(node)), node.mask && el("button", { type: "button", class: "face" + (on && state.onMask ? " in" : "") + (node.mask.on ? "" : " off"), title: "Work on the mask. Shift switches it off.", "aria-label": "Mask", tabindex: -1, onclick: e => { e.stopPropagation(); if (e.shiftKey) { node.mask = { ...node.mask, on: !node.mask.on }; commit("Mask"); } else pick(node.id, true); } }, maskThumb(node)),
    title, node.locked && button("lock", "Unlock", e => { e.stopPropagation(); node.locked = false; commit("Unlock"); }), Object.values(node.effects || {}).some(v => [].concat(v).some(e => e?.enabled)) && el("span", { class: "fx", title: "Has effects" }, "fx"));
  r.addEventListener("click", e => { if (e.ctrlKey || e.metaKey) pick(on ? state.picked.filter(id => id !== node.id) : [...state.picked, node.id]); else if (e.shiftKey && state.picked.length) { const all = [...document.querySelectorAll("#layers .layer")].map(x => x.node.id), a = all.indexOf(state.picked.at(-1)), b = all.indexOf(node.id); pick([...new Set([...state.picked, ...all.slice(Math.min(a, b), Math.max(a, b) + 1)])]); } else pick(node.id); });
  title.addEventListener("dblclick", e => { e.stopPropagation(); rename(node); });
  r.addEventListener("keydown", e => { if (e.target === r && e.key === "Enter") { pick(node.id); e.preventDefault(); } if (e.target === r && e.key === "F2") rename(node); });
  r.addEventListener("contextmenu", e => { e.preventDefault(); if (!on) pick(node.id); actions({ x: e.clientX, y: e.clientY }); });
  r.addEventListener("dragstart", e => { if (!on) { state.picked = [node.id]; } dragged = chosen(); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", node.name); });
  r.addEventListener("dragover", e => { if (!dragged || dragged.some(d => d === node || [...walk(d.children || [])].some(([n]) => n === node))) return; e.preventDefault(); const b = r.getBoundingClientRect(), y = (e.clientY - b.top) / b.height; r.dataset.drop = node.children && y > .3 && (y < .7 || node.open) ? "in" : y < .5 ? "above" : "below"; });
  r.addEventListener("dragleave", () => { delete r.dataset.drop; }); r.addEventListener("dragend", () => { dragged = null; delete r.dataset.drop; });
  r.addEventListener("drop", e => { const where = r.dataset.drop; delete r.dataset.drop; if (!where || !dragged) return; e.preventDefault(); e.stopPropagation(); remove(dragged); if (where === "in") { node.children.push(...dragged); node.open = true; } else { const l = listOf(node.id); l.splice(l.indexOf(node) + (where === "above" ? 1 : 0), 0, ...dragged); } state.picked = dragged.map(d => d.id); dragged = null; commit("Order"); });
  r.node = node; return r;
}
export function rename(node) { const r = [...document.querySelectorAll("#layers .layer")].find(x => x.node === node); if (!r) return; const input = el("input", { value: node.name, "aria-label": "Name" }), t = r.querySelector(".title"); r.draggable = false; t.replaceWith(input); input.focus(); input.select(); let over = false; const end = yes => { if (over) return; over = true; if (yes && input.value.trim() && input.value !== node.name) { node.name = input.value.trim(); commit("Rename"); } else layers(); }; input.addEventListener("keydown", e => { e.stopPropagation(); if (e.key === "Enter") end(true); if (e.key === "Escape") end(false); }); input.addEventListener("blur", () => end(true)); input.addEventListener("click", e => e.stopPropagation()); }

export function layers() {
  const box = $("layers"); if (!state.doc) return box.replaceChildren();
  const node = active(), list = box.querySelector("ul"), top = list?.scrollTop, had = document.activeElement?.closest?.(".layer")?.node, rows = [], add = (nodes, depth) => { for (const n of [...nodes].reverse()) { rows.push(row(n, depth)); if (n.children && n.open) add(n.children, depth + 1); } }; add(state.doc.layers, 0);
  const each = work => { for (const n of picked()) work(n); };
  const mode = pull([], "", v => { each(n => { n.blend = v; }); commit("Blend mode"); }, "How the layer mixes with those below");
  if (node?.children) mode.append(el("option", { value: "pass through" }, "Pass through")); BLENDS.forEach((g, i) => { if (i) mode.append(el("hr")); for (const b of g) mode.append(el("option", { value: b }, b[0].toUpperCase() + b.slice(1))); }); mode.value = node?.blend || "normal"; mode.disabled = !node;
  const ul = el("ul", { role: "tree", "aria-label": "Layers", "aria-multiselectable": "true" }, rows), depth = node && node.kind !== "adjustment" ? "Opacity" : "Strength";
  box.replaceChildren(el("div", { class: "mixing" }, mode, node && slider(depth, [0, 100, 100, 1, "%"], node.opacity * 100, v => { each(n => { n.opacity = v / 100; }); changed("live"); }, () => commit("Opacity"))), ul,
    el("div", { class: "row foot" }, button("plus", "New layer", () => { insert(layer({ name: `Layer ${[...walk()].length + 1}` })); commit("New layer"); }, {}, "New"), button("picture", "Add a picture", () => choose(true), {}, "Picture"), button("adjust", "New adjustment layer", e => menu(e.currentTarget, Object.entries(ADJUST).map(([t, a]) => [a.name, () => addAdjustment(t)])), {}, "Adjust"), button("mask", "Mask: hide parts without erasing them", addMask, {}, "Mask"), button("folder", "Group", group, {}, "Group"), button("merge", "Merge", merge, {}, "Merge"), button("trash", "Delete layer", discard, {}, "Delete"), button("more", "More", e => actions(e.currentTarget), {}, "More")));
  if (top != null) ul.scrollTop = top; if (had) rows.find(r => r.node.id === had.id)?.focus({ preventScroll: true });
}

/* ---------- what can be done with layers ---------- */
export function addMask() {
  const node = active(); if (!node) return say("Choose a layer first."); if (node.mask) { pick(node.id, true); return say("This layer has a mask. Black hides, white shows. Delete it under More."); }
  node.mask = state.sel ? { canvas: copy(state.sel), x: 0, y: 0, outside: false, on: true, linked: true } : { canvas: null, x: 0, y: 0, outside: true, on: true, linked: true }; if (!state.sel) ownMask(node); state.picked = [node.id]; state.onMask = true; state.sel = null; commit("Mask"); say("Paint on the mask: black hides, white shows again.");
}
export function group() { const all = chosen(); if (!all.length) return; const node = layer({ name: "Group", kind: "group", blend: "pass through", open: true, children: [] }), l = listOf(all.at(-1).id); l.splice(l.indexOf(all.at(-1)) + 1, 0, node); remove(all); node.children = all; state.picked = [node.id]; commit("Group"); }
export function ungroup() { const g = active(); if (!g?.children) return; const l = listOf(g.id); l.splice(l.indexOf(g), 1, ...g.children); state.picked = g.children.map(n => n.id); commit("Ungroup"); }
/** Several chosen ones, or the chosen one with the one below. */
export function merge() {
  let all = chosen(); if (!all.length) return;
  if (all.length === 1 && !all[0].children) { const l = listOf(all[0].id), below = l.slice(0, l.indexOf(all[0])).reverse().find(n => n.visible); if (!below) return say("There is no layer below."); let i = l.indexOf(below); while (l[i].clip && i) i--; all = l.slice(i, l.indexOf(all[0]) + 1); }
  const list = listOf(all[0].id); if (!all.every(n => listOf(n.id) === list)) return say("Choose layers that are in the same place, not inside different groups.");
  all = all.filter(n => n.visible); if (!all.length) return say("These layers are hidden."); if (all[0].kind === "adjustment") return say("There is no picture below to merge it with.");
  const node = flatten(all, all[0].name); node.x ||= 0; node.y ||= 0; list.splice(list.indexOf(all.at(-1)) + 1, 0, node); remove(all); state.picked = [node.id]; state.onMask = false; commit("Merge");
}
export function stamp() { const canvas = picture({ ...state.doc, mode: "rgb" }); state.doc.layers.push(layer({ name: "All together", canvas })); state.picked = [state.doc.layers.at(-1).id]; commit("Merge into a new layer"); }
export function flat() { const canvas = picture({ ...state.doc, mode: "rgb" }); state.doc.layers = [layer({ name: "Picture", canvas })]; state.picked = [state.doc.layers[0].id]; state.onMask = false; commit("Merge everything"); }
export function discard() { const all = chosen(); if (!all.length) return; if (state.onMask && active()?.mask) { active().mask = null; state.onMask = false; return commit("Delete mask"); } const l = listOf(all[0].id), i = l.indexOf(all[0]); remove(all); const near = l[Math.max(0, i - 1)] || parentOf(all[0].id) || state.doc.layers.at(-1); state.picked = near ? [near.id] : []; commit("Delete layer"); }
export function duplicate() {
  const node = active(); if (!node) return;
  if (state.sel && node.canvas) { const c = copy(node.canvas), d = c.getContext("2d"); d.globalCompositeOperation = "destination-in"; d.drawImage(state.sel, -node.x, -node.y); const made = tight(layer({ name: node.name, canvas: c, x: node.x, y: node.y })); if (!made.canvas) return say("Nothing of this layer is inside the selection."); insert(made); state.sel = null; return commit("Copy into a new layer"); }
  const made = chosen().map(n => { const t = twin(n); t.name += " copy"; const l = listOf(n.id); l.splice(l.indexOf(n) + 1, 0, t); return t; }); state.picked = made.map(n => n.id); commit("Duplicate");
}
export function mirror(across) { const all = chosen(), b = all.map(bounds).filter(Boolean); if (!b.length) return; const l = Math.min(...b.map(q => q.x)), r = Math.max(...b.map(q => q.x + q.w)), t = Math.min(...b.map(q => q.y)), d = Math.max(...b.map(q => q.y + q.h)); for (const n of all) place(n, across ? [-1, 0, 0, 1, l + r, 0] : [1, 0, 0, -1, 0, t + d]); commit("Mirror"); }
function maskOf(node) { const m = copy(ownMask({ ...node })); return m; }
export function actions(at) {
  const node = active(); if (!node) return;
  menu(at, [["Duplicate", duplicate, "Ctrl J"], ["Rename", () => rename(node), "F2"], [node.locked ? "Unlock" : "Lock", () => { const to = !node.locked; for (const n of picked()) n.locked = to; commit(to ? "Lock" : "Unlock"); }], [node.clip ? "Show everywhere" : "Show only on the layer below", () => { node.clip = !node.clip; commit("Show only on the layer below"); }, undefined, listOf(node.id).indexOf(node) > 0], null,
    ["Mirror left and right", () => mirror(true)], ["Mirror up and down", () => mirror(false)], ["Select what is on it", () => { const b = node.canvas; if (b) { select(selectionFrom(d => d.drawImage(b, node.x, node.y))); commit("Select", "sel"); } }, undefined, !!node.canvas], null,
    node.mask ? ["Apply the mask", () => { const m = maskOf(node), c = own(node).getContext("2d"); c.globalCompositeOperation = "destination-in"; c.drawImage(m, -node.x, -node.y); node.mask = null; state.onMask = false; tight(node); commit("Apply mask"); }, undefined, node.kind === "pixels" && !!node.canvas] : undefined, node.mask ? ["Delete the mask", () => { node.mask = null; state.onMask = false; commit("Delete mask"); }] : undefined,
    node.children ? ["Ungroup", ungroup] : ["Group", group, "Ctrl G"], ["Merge", merge, "Ctrl E"], ["Merge a copy of everything", stamp], ["Merge everything", flat]]);
}
onChange(what => { if (what === "live" || what === "view") return; layers(); if (what !== "sel" && !$("properties").contains(document.activeElement?.matches?.("textarea, input[type=range], input[type=color], input[type=number]") ? document.activeElement : null)) properties(); });
