/* The Layer Style window: shadow, glow, stroke, and color overlay, as Photoshop stores them. */
import { state, changed, commit, active, picked, revert } from "./model.js";
import { BLENDS } from "./render.js";
import { swatch } from "./color.js";
import { el, slider, choice, check, pull, hex, unhex, dialog, oks, say } from "./ui.js";

const px = v => ({ units: "Pixels", value: v }), PX = v => typeof v === "object" ? v?.value ?? 0 : v ?? 0, base = { enabled: true, present: true, showInDialog: true }, black = { r: 0, g: 0, b: 0 };
const ANGLE = ["Angle", -180, 180, 120, 1, "°"], far = (most, usual) => [0, most, usual, 1, " px"];
export const FX = {
  stroke: { name: "Stroke", start: () => ({ ...base, overprint: false, position: "outside", fillType: "color", blendMode: "normal", opacity: 1, color: unhex(state.color), size: px(6) }), fields: { size: ["Size", 1, 200, 6, 1, " px"] } },
  innerShadow: { name: "Inner Shadow", start: () => ({ ...base, blendMode: "multiply", color: black, opacity: .5, useGlobalLight: false, angle: 120, distance: px(8), choke: px(0), size: px(12), antialiased: false, noise: 0 }), fields: { angle: ANGLE, distance: ["Distance", ...far(300, 8)], size: ["Size", ...far(250, 12)] } },
  solidFill: { name: "Color Overlay", start: () => ({ ...base, blendMode: "normal", opacity: 1, color: unhex(state.color) }), fields: {} },
  outerGlow: { name: "Outer Glow", start: () => ({ ...base, blendMode: "screen", color: { r: 255, g: 240, b: 190 }, opacity: .75, technique: "softer", choke: px(0), size: px(30), antialiased: false, noise: 0, range: 50, jitter: 0 }), fields: { choke: ["Spread", 0, 100, 0, 1, "%"], size: ["Size", ...far(250, 30)] } },
  dropShadow: { name: "Drop Shadow", start: () => ({ ...base, blendMode: "multiply", color: black, opacity: .5, useGlobalLight: false, angle: 120, distance: px(12), choke: px(0), size: px(18), antialiased: false, noise: 0, layerConceals: true }), fields: { angle: ANGLE, distance: ["Distance", ...far(300, 12)], choke: ["Spread", 0, 100, 0, 1, "%"], size: ["Size", ...far(250, 18)] } },
};
export const nameOf = b => b.replace(/(^| )[a-z]/g, m => m.toUpperCase());
export function blendList(value, onpick, group, label = "Blend Mode") {
  const s = pull([], "", onpick, label); if (group) s.append(el("option", { value: "pass through" }, "Pass Through"));
  BLENDS.forEach((g, i) => { if (i || group) s.append(el("hr")); for (const b of g) s.append(el("option", { value: b }, ({ "linear dodge": "Linear Dodge (Add)" })[b] || nameOf(b))); }); s.value = value; return s;
}
const first = (node, key) => [].concat(node.effects?.[key] || [])[0];
function set(node, key, change) {
  const old = node.effects?.[key], now = [].concat(old || []); now[0] = { ...(now[0] || FX[key].start()), ...change };
  node.effects = { disabled: false, scale: 1, ...node.effects, [key]: Array.isArray(old) || key !== "outerGlow" ? now : now[0] };
}
/** What is switched on, for the list of layers. Some come from Photoshop and are only kept. */
export const effectsOf = node => Object.entries(node.effects || {}).filter(([, v]) => v && typeof v === "object" && [].concat(v).some(e => e?.present !== false && (e?.enabled || e?.present))).map(([key, v]) => [key, FX[key]?.name || nameOf(key.replace(/[A-Z]/g, m => " " + m.toLowerCase())), [].concat(v).some(e => e.enabled)]);
export function switchEffect(node, key) { const v = node.effects[key], on = ![].concat(v).some(e => e.enabled), to = e => ({ ...e, enabled: on }); node.effects = { ...node.effects, [key]: Array.isArray(v) ? v.map(to) : to(v) }; commit(on ? "Show Effect" : "Hide Effect"); }

/** `open`: the style to start with, or null for the blending options. */
export async function layerStyle(open = null) {
  const node = active(); if (!node) return say("Choose a layer first."); if (node.kind === "adjustment") return say("An adjustment layer has no picture of its own. Choose another layer.");
  const live = () => changed("live"); let at = open, before = null;
  if (open && !first(node, open)?.enabled) { set(node, open, { enabled: true }); live(); }
  const good = await dialog("Layer Style", close => {
    const list = el("div", { class: "styles", role: "tablist" }), pane = el("div", { class: "stylePane" });
    const show = () => {
      list.replaceChildren(el("button", { type: "button", role: "tab", "aria-selected": String(!at), onclick: () => { at = null; show(); } }, "Blending Options"), ...Object.entries(FX).map(([key, fx]) => el("div", { class: "style" }, el("input", { type: "checkbox", "aria-label": fx.name, ...(first(node, key)?.enabled ? { checked: true } : {}), onchange: e => { set(node, key, { enabled: e.target.checked }); at = key; live(); show(); } }), el("button", { type: "button", role: "tab", "aria-selected": String(at === key), onclick: () => { at = key; if (!first(node, key)?.enabled) { set(node, key, { enabled: true }); live(); } show(); } }, fx.name))));
      if (!at) return pane.replaceChildren(el("h3", {}, "Blending Options"), el("label", { class: "line" }, "Blend Mode", blendList(node.blend, v => { node.blend = v; live(); }, !!node.children)), slider("Opacity", [0, 100, 100, 1, "%"], node.opacity * 100, v => { node.opacity = v / 100; live(); }), slider("Fill Opacity", [0, 100, 100, 1, "%"], (node.fill ?? 1) * 100, v => { node.fill = v / 100; live(); }));
      const fx = FX[at], e = first(node, at) || fx.start(), key = at, change = c => { set(node, key, c); live(); }, count = [].concat(node.effects?.[key] || []).length;
      pane.replaceChildren(...[el("h3", {}, fx.name), el("label", { class: "line" }, "Blend Mode", blendList(e.blendMode || "normal", v => change({ blendMode: v }))),
        !e.fillType || e.fillType === "color" ? swatch("Color", e.color?.r === undefined ? "#000000" : hex(e.color), v => change({ color: unhex(v) })) : el("small", {}, "This one has a gradient or a pattern. It stays as it is."),
        slider("Opacity", [0, 100, fx.start().opacity * 100, 1, "%"], (e.opacity ?? 1) * 100, v => change({ opacity: v / 100 })), key === "stroke" && el("label", { class: "line" }, "Position", pull([["outside", "Outside"], ["inside", "Inside"], ["center", "Center"]], e.position || "outside", v => change({ position: v }), "Position")),
        ...Object.entries(fx.fields).map(([k, [label, ...r]]) => slider(label, r, k === "angle" ? (e.useGlobalLight ? state.doc.angle ?? 120 : e.angle ?? 120) : PX(e[k]), v => change(k === "angle" ? { angle: v, useGlobalLight: false } : { [k]: k === "choke" ? { units: "Percent", value: v } : px(v) }))),
        count > 1 && el("small", {}, `There are ${count} of them. You are changing the first one.`)].filter(Boolean));
    };
    show();
    return [el("div", { class: "styling" }, list, pane), oks(close, "OK", check("Preview", true, on => { if (on) { node.effects = before; before = null; } else { before = node.effects; node.effects = null; } live(); }))];
  }, { class: "wideStyle" });
  if (before) node.effects = before; if (good) commit("Layer Style"); else revert();
}
let held = null;
export const styleHeld = () => !!held;
export const copyStyle = () => { held = active()?.effects || null; };
export function pasteStyle() { for (const n of picked()) if (n.kind !== "adjustment") n.effects = held; commit("Paste Layer Style"); }
export function clearStyle() { for (const n of picked()) n.effects = null; commit("Clear Layer Style"); }
