/* Choosing colors: the panel, the swatches, and the Color Picker window. */
import { state } from "./model.js";
import { $, el, dialog, hex, unhex, button } from "./ui.js";

const two = v => Math.round(v).toString(16).padStart(2, "0");
export function toHsv(c) { const { r, g, b } = unhex(c), max = Math.max(r, g, b), d = max - Math.min(r, g, b); return [d ? 60 * ((max === r ? (g - b) / d : max === g ? (b - r) / d + 2 : (r - g) / d + 4) + 6) % 360 : 0, max ? d / max : 0, max / 255]; }
export function fromHsv(h, s, v) { const f = n => { const k = (n + h / 60) % 6; return 255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))); }; return "#" + two(f(5)) + two(f(3)) + two(f(1)); }

/** The square with a strip for the hue. show(color) sets it, live(color) tells. */
function field(live, done) {
  let h = 0, s = 0, v = 0, last = "";
  const square = el("div", { class: "square", tabindex: 0, role: "slider", "aria-label": "Saturation and brightness", "aria-valuenow": 0 }, el("i")), strip = el("div", { class: "strip", tabindex: 0, role: "slider", "aria-label": "Hue", "aria-valuenow": 0 }, el("i"));
  const paint = () => { square.style.setProperty("--hue", `hsl(${h} 100% 50%)`); Object.assign(square.firstChild.style, { left: s * 100 + "%", top: (1 - v) * 100 + "%" }); strip.firstChild.style.top = (1 - h / 360) * 100 + "%"; };
  const tell = () => { paint(); last = fromHsv(h, s, v); live(last); };
  const drag = (box, work) => { let on = false; const go = e => { const r = box.getBoundingClientRect(), cut = q => Math.max(0, Math.min(1, q)); work(cut((e.clientX - r.left) / r.width), cut((e.clientY - r.top) / r.height)); tell(); }; box.addEventListener("pointerdown", e => { on = true; box.setPointerCapture(e.pointerId); go(e); }); box.addEventListener("pointermove", e => on && go(e)); box.addEventListener("pointerup", () => { on = false; done?.(last); }); };
  drag(square, (x, y) => { s = x; v = 1 - y; }); drag(strip, (x, y) => { h = (1 - y) * 359.99; });
  square.addEventListener("keydown", e => { const m = { ArrowLeft: [-.01, 0], ArrowRight: [.01, 0], ArrowUp: [0, .01], ArrowDown: [0, -.01] }[e.key]; if (m) { e.preventDefault(); e.stopPropagation(); s = Math.max(0, Math.min(1, s + m[0])); v = Math.max(0, Math.min(1, v + m[1])); tell(); done?.(last); } });
  strip.addEventListener("keydown", e => { const m = { ArrowUp: 2, ArrowDown: -2 }[e.key]; if (m) { e.preventDefault(); e.stopPropagation(); h = Math.max(0, Math.min(359.9, h + m)); tell(); done?.(last); } });
  return Object.assign(el("div", { class: "field" }, square, strip), { show(c) { if (c === last) return; last = c; const [a, b, d] = toHsv(c); if (b && d) h = a; s = b; v = d; paint(); }, hsv: () => [h, s, v] });
}

/** The Color Picker. `live` sees every change. Resolves with a color, or null. */
export async function pickDialog(title, start, live) {
  let now = start;
  const good = await dialog(title, close => {
    const boxes = {}, fresh = el("i"), rows = el("div", { class: "numbers" }), set = (c, from) => { now = c; if (from !== "field") square.show(c); fresh.style.background = c; show(from); live?.(c); };
    const square = field(c => set(c, "field"));
    const show = from => { const { r, g, b } = unhex(now), [h, s, v] = square.hsv(), all = { H: h, S: s * 100, B: v * 100, R: r, G: g, b, "#": now.slice(1) }; for (const [k, i] of Object.entries(boxes)) if (i !== from) i.value = k === "#" ? all[k] : Math.round(all[k]); };
    const one = (key, most, name, unit = "") => { const i = boxes[key] = el("input", { type: "number", min: 0, max: most, "aria-label": name }); i.addEventListener("input", () => { const n = k => Math.max(0, Math.min(+boxes[k].max, +boxes[k].value || 0)); if ("HSB".includes(key)) { const c = fromHsv(n("H") % 360, n("S") / 100, n("B") / 100); set(c, i); } else set(hex({ r: n("R"), g: n("G"), b: n("b") }), i); }); rows.append(el("label", {}, key.toUpperCase() + ":", i, el("small", {}, unit))); };
    one("H", 360, "Hue", "°"); one("S", 100, "Saturation", "%"); one("B", 100, "Brightness", "%"); one("R", 255, "Red"); one("G", 255, "Green"); one("b", 255, "Blue");
    const code = boxes["#"] = el("input", { maxlength: 7, "aria-label": "Hex code", spellcheck: "false" }); code.addEventListener("input", () => { const c = code.value.replace(/^#/, "").toLowerCase(); if (/^[0-9a-f]{6}$/.test(c)) set("#" + c, code); }); rows.append(el("label", {}, "#", code));
    square.show(start); fresh.style.background = start; show();
    return el("div", { class: "picker" }, square, el("div", {}, el("div", { class: "compare" }, el("small", {}, "new"), fresh, el("i", { style: `background:${start}` }), el("small", {}, "current")), rows), el("div", { class: "row end" }, el("button", { type: "button", class: "plain", onclick: () => close(false) }, "Cancel"), el("button", { type: "button", class: "primary", onclick: () => close(true) }, "OK")));
  }, { class: "picking" });
  if (!good) { live?.(start); return null; }
  remember(now); return now;
}
/** A name with a field of color that opens the Color Picker. */
export function swatch(label, value, live, done) {
  const b = el("button", { type: "button", class: "patch", "aria-label": label, style: `background:${value}`, onclick: async () => { const got = await pickDialog(`Color Picker (${label})`, value, c => { b.style.background = c; live(c); }); if (got) { value = got; done?.(got); } } });
  return el("div", { class: "swatch" }, el("span", {}, label + ":"), b);
}

/* ---------- first and second color ---------- */
const told = () => document.dispatchEvent(new Event("color"));
export const setColor = (c, second) => { state[second ? "second" : "color"] = c; told(); };
export const swap = () => { [state.color, state.second] = [state.second, state.color]; told(); };
export const usual = () => { state.color = "#000000"; state.second = "#ffffff"; told(); };
export function pair() {
  const one = second => el("button", { type: "button", class: "patch " + (second ? "second" : "first"), title: second ? "Set background color" : "Set foreground color", "aria-label": second ? "Background color" : "Foreground color", onclick: async () => { const got = await pickDialog(second ? "Color Picker (Background Color)" : "Color Picker (Foreground Color)", state[second ? "second" : "color"]); if (got) setColor(got, second); } });
  const a = one(false), b = one(true), show = () => { a.style.background = state.color; b.style.background = state.second; }; document.addEventListener("color", show); show();
  return el("div", { class: "pair" }, b, a, button("swap", "Switch foreground and background colors (X)", swap), el("button", { type: "button", class: "tiny", title: "Default foreground and background colors (D)", "aria-label": "Default colors", onclick: usual }, el("i"), el("i")));
}

/* ---------- panels ---------- */
let recent = []; try { recent = JSON.parse(localStorage.imageColors || "[]").filter(c => /^#[0-9a-f]{6}$/.test(c)).slice(0, 12); } catch { /* none yet */ }
function remember(c) { recent = [c, ...recent.filter(q => q !== c)].slice(0, 12); localStorage.imageColors = JSON.stringify(recent); told(); }
let colorBox = null;
export function colorPanel() {
  if (!colorBox) { const f = field(c => { state.color = c; told(); }, remember), box = el("div", { class: "colorPanel" }, pair(), f); document.addEventListener("color", () => f.show(state.color)); f.show(state.color); colorBox = box; }
  return [colorBox];
}
const SETS = { "Ahhbode": ["#1d3557", "#2f5f9e", "#176f74", "#2ba7ab", "#46c6c6", "#dff3f3", "#6e1a2d", "#94304a", "#b5573a", "#d26a45", "#c98a4b", "#66733f", "#7f9048", "#4a2f23", "#fbf7f2"],
  Basic: ["#ff0000", "#ff8000", "#ffff00", "#80ff00", "#00ff00", "#00ff80", "#00ffff", "#0080ff", "#0000ff", "#8000ff", "#ff00ff", "#ff0080"], Grays: ["#ffffff", "#e6e6e6", "#cccccc", "#b3b3b3", "#999999", "#808080", "#666666", "#4d4d4d", "#333333", "#1a1a1a", "#000000"] };
export function swatchPanel() {
  const line = colors => el("div", { class: "grains" }, colors.map(c => el("button", { type: "button", class: "patch", title: `${c}. Ctrl and click sets the background color.`, "aria-label": c, style: `background:${c}`, onclick: e => { setColor(c, e.ctrlKey || e.metaKey); if (!e.ctrlKey) remember(c); } })));
  return [recent.length ? line(recent) : null, ...Object.entries(SETS).flatMap(([name, list]) => [el("h3", {}, name), line(list)])].filter(Boolean);
}
