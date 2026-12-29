/* Lengths. Everything is kept in pixels. People see and type them in the unit they chose, and the resolution of the picture says how long a pixel is. */
import { state } from "./model.js";
import { el, pull } from "./ui.js";

/** Name, pixels in one of it, digits after the point, step of the arrow keys. */
export const UNITS = { px: ["Pixels", () => 1, 0, 1], in: ["Inches", dpi => dpi, 3, .05], cm: ["Centimeters", dpi => dpi / 2.54, 2, .1], mm: ["Millimeters", dpi => dpi / 25.4, 1, 1], pt: ["Points", dpi => dpi / 72, 1, 1] };
export const measure = (v, unit, dpi) => +(v / UNITS[unit][1](dpi)).toFixed(UNITS[unit][2]);
let now = Object.hasOwn(UNITS, localStorage.imageUnit || "") ? localStorage.imageUnit : "px";
export const unit = () => now;
/** From now on, in every field. */
export function setUnit(u) { if (u === now) return; now = u; localStorage.imageUnit = u; document.dispatchEvent(new Event("unit")); }
export const pixelsIn = (u = now) => UNITS[u][1](state.doc?.dpi || 72);

const NAMES = { px: /^(px|pixels?)$/, cm: /^(cm|centimet(er|re)s?)$/, mm: /^(mm|millimet(er|re)s?)$/, in: /^(in|inch|inches|"|″)$/, pt: /^(pt|points?)$/, "%": /^%$/ };
/** "5 cm", "5cm", "5,2" become { v, unit }. The unit is "" when none was typed. null: this is no number, or no unit that is known. */
export function typed(text) {
  const m = /^\s*([-+]?(?:\d+[.,]?\d*|[.,]\d+))\s*(.*?)\s*$/.exec(text); if (!m) return null;
  const found = m[2] ? Object.keys(NAMES).find(k => NAMES[k].test(m[2].toLowerCase())) : ""; return found === undefined ? null : { v: parseFloat(m[1].replace(",", ".")), unit: found };
}
export const lengthText = v => { const d = state.doc?.dpi || 72; return `${now === "px" ? Math.round(v * 10) / 10 : measure(v, now, d)} ${now}`; };
/** For `mini`: the value is in pixels. */
export const length = { text: lengthText, step: () => UNITS[now][3] * pixelsIn(), read: text => { const t = typed(text); if (!t || t.unit === "%") return null; if (t.unit) setUnit(t.unit); return t.v * pixelsIn(); } };

/** For small things that stay in pixels, such as a brush: "5 mm" is understood too. */
export const pixelsOf = text => { const t = typed(text); return !t || t.unit === "%" ? NaN : t.unit ? t.v * pixelsIn(t.unit) : t.v; };

/* The transform of layers shows W and H in percent, as Photoshop does, until a unit is chosen there. */
let percent = localStorage.imageScale !== "unit";
export const setPercent = on => { if (on === percent) return; percent = on; localStorage.imageScale = on ? "%" : "unit"; document.dispatchEvent(new Event("unit")); };
/** For `mini`: the value is in percent of `size` pixels. `always`: never shown in percent. */
export const share = (size, always) => ({
  text: v => percent && !always ? Math.round(v * 100) / 100 + "%" : lengthText(v * size / 100), step: () => percent && !always ? .1 : length.step() / size * 100,
  read(text) { const t = typed(text); if (!t) return null; const u = t.unit || (percent && !always ? "%" : now); if (u === "%") { if (!always) setPercent(true); return t.v; } setUnit(u); if (!always) setPercent(false); return t.v * pixelsIn(u) / size * 100; },
});

/** Listens as long as the element is in the page. */
export function onUnit(node, work) { const go = () => { if (node.isConnected) work(); else document.removeEventListener("unit", go); }; setTimeout(() => document.addEventListener("unit", go)); return node; }
/** The list with the units. `scale`: with percent, for W and H of layers. */
export function unitPull(scale, picked) {
  const list = pull([...(scale ? [["%", "%"]] : []), ...["px", "cm", "mm", "in", "pt"].map(u => [u, u])], scale && percent ? "%" : now, v => { if (v === "%") setPercent(true); else { setUnit(v); if (scale) setPercent(false); } picked?.(); }, "Unit");
  list.title = "Unit. You can also type it, such as 5 cm."; return onUnit(list, () => { list.value = scale && percent ? "%" : now; });
}
/** A field for a length, for the panels. work(pixels) */
export function lengthField(name, value, work) {
  const i = el("input", { type: "text", inputmode: "decimal", "aria-label": name, value: lengthText(value) }), set = v => { value = v; i.value = lengthText(v); work(v); };
  i.addEventListener("focus", () => i.select());
  i.addEventListener("change", () => { const old = value, v = length.read(i.value); if (v === null) i.value = lengthText(old); else set(v); });
  i.addEventListener("keydown", e => { const d = { ArrowUp: 1, ArrowDown: -1 }[e.key]; if (d) { e.preventDefault(); e.stopPropagation(); set(value + d * length.step() * (e.shiftKey ? 10 : 1)); } if (e.key === "Enter") i.blur(); });
  return onUnit(i, () => { i.value = lengthText(value); });
}
