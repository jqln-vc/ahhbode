/* The panels Character and Paragraph, and their fields in the options bar. Every field shows the chosen letters, or the whole layer, and stays empty where they differ.
   A field has `follow(chosen)`, which brings it up to date. Lengths are shown in points, as in Photoshop. */
import { state, onChange } from "./model.js";
import { FONTS, ready, allFonts } from "./letters.js";
import { chosenText, change, changePara, resume, finish, toBox, toPoint } from "./write.js";
import { leadingOf } from "./type.js";
import { swatch } from "./color.js";
import { el, icon, combo, check, hex, unhex, say } from "./ui.js";

/* ---------- fonts ---------- */
let fonts = FONTS;
export async function loadFonts() { try { const found = await allFonts(); if (found.length) { fonts = [...FONTS.filter(f => f.ours), ...found.filter(f => !FONTS.some(g => g.ours && g.name === f.name))]; follow(); } } catch { say("The browser did not allow it."); } }
document.addEventListener("fonts", loadFonts);
const nameOf = c => c?.style.font?.name, fontOf = name => fonts.find(f => f.name === name) || (name ? { name, family: name.split("-")[0], style: name.split("-")[1] || "Regular", missing: true } : null);
async function wearFont(name) { if (!await ready(name)) say("This font is not on this computer. Another one is shown in its place, but the file keeps the name."); await change({ font: { name } }, true); resume(); }
/** A list of words. `options(chosen)` returns [[value, name]], `value(chosen)` the one that is on, or null. */
function chooser(label, options, value, work) {
  const s = el("select", { "aria-label": label, title: label, onchange: () => work(s.value) }); let was = "";
  return Object.assign(s, { follow: c => { const list = options(c), on = value(c), key = JSON.stringify(list); if (key !== was) { was = key; s.replaceChildren(...list.map(([v, name]) => el("option", { value: v }, name))); } s.value = on ?? ""; if (on == null) s.selectedIndex = -1; } });
}
const family = () => chooser("Set the font family", c => { const all = new Set(fonts.map(f => f.family)), now = fontOf(nameOf(c)); if (now) all.add(now.family); return [...all].map(f => [f, f]); }, c => fontOf(nameOf(c))?.family, name => { const all = fonts.filter(f => f.family === name), now = fontOf(nameOf(chosenText())); const next = all.find(f => f.style === now?.style) || all.find(f => /^(Regular|Normal|Book|Roman)$/i.test(f.style)) || all[0]; if (next) wearFont(next.name); });
const style = () => chooser("Set the font style", c => { const now = fontOf(nameOf(c)); return now ? now.missing ? [[now.name, now.style]] : fonts.filter(f => f.family === now.family).map(f => [f.name, f.style]) : []; }, c => nameOf(c), wearFont);

/* ---------- numbers ---------- */
const SIZES = [6, 8, 9, 10, 11, 12, 14, 18, 24, 30, 36, 48, 60, 72], STEPS = [-100, -75, -50, -25, -10, -5, 0, 5, 10, 25, 50, 75, 100, 200], lead = c => c.style.fontSize === null || c.para.autoLeading === null ? null : leadingOf(c.style, c.para) * c.unit;
/** Icon, name, limits, how to read it from a style, and how to write it. */
const NUMBERS = {
  size: ["fontSize", "Set the font size", { least: .1, most: 1296, unit: " pt", list: SIZES }, c => c.style.fontSize === null ? null : c.style.fontSize * c.unit, (v, u) => ({ fontSize: v / u })],
  leading: ["leading", "Set the leading", { least: .1, most: 5000, unit: " pt", list: ["Auto", ...SIZES], from: lead }, c => c.style.autoLeading === null ? null : c.style.autoLeading ? "Auto" : c.style.leading === null ? null : c.style.leading * c.unit, (v, u) => v === "Auto" ? { autoLeading: true } : { autoLeading: false, leading: v / u }],
  kerning: ["kerning", "Set the kerning between two characters", { least: -1000, most: 10000, list: ["Metrics", ...STEPS] }, c => c.style.autoKerning === null ? null : c.style.autoKerning ? "Metrics" : c.style.kerning, v => v === "Metrics" ? { autoKerning: true, kerning: 0 } : { autoKerning: false, kerning: v }],
  tracking: ["tracking", "Set the tracking for the selected characters", { least: -1000, most: 10000, list: STEPS }, c => c.style.tracking, v => ({ tracking: v })],
  tall: ["tall", "Vertically scale", { least: 1, most: 1000, unit: "%", from: () => 100 }, c => c.style.verticalScale === null ? null : c.style.verticalScale * 100, v => ({ verticalScale: v / 100 })],
  wide: ["wide", "Horizontally scale", { least: 1, most: 1000, unit: "%", from: () => 100 }, c => c.style.horizontalScale === null ? null : c.style.horizontalScale * 100, v => ({ horizontalScale: v / 100 })],
  shift: ["baseline", "Set the baseline shift", { least: -1296, most: 1296, unit: " pt" }, c => c.style.baselineShift === null ? null : c.style.baselineShift * c.unit, (v, u) => ({ baselineShift: v / u })],
};
const inPara = (sign, name, key, least = -1296) => [sign, name, { least, most: 1296, unit: " pt" }, c => c.para[key] === null ? null : c.para[key] * c.unit, (v, u) => ({ [key]: v / u })];
const PARAS = { left: inPara("indentL", "Indent left margin", "startIndent"), right: inPara("indentR", "Indent right margin", "endIndent"), first: inPara("firstLine", "Indent first line", "firstLineIndent"), before: inPara("before", "Add space before paragraph", "spaceBefore"), after: inPara("after", "Add space after paragraph", "spaceAfter") };
function number([sign, name, limits, read, make], work = change) {
  const field = combo(sign, name, { ...limits, from: () => limits.from?.(chosenText()) ?? 0 }, null, v => work(make(v, chosenText().unit)), finish, resume);
  return Object.assign(field, { follow: c => { const v = read(c); field.show(v, v === "Auto" && lead(c) !== null ? `(${Math.round(lead(c) * 100) / 100} pt)` : undefined); } });
}

/* ---------- buttons ---------- */
const keep = e => e.preventDefault(); // the text keeps the cursor
function press(name, face, on, work) { const b = el("button", { type: "button", class: "icon small", title: name, "aria-label": name, onpointerdown: keep, onmousedown: keep, onclick: () => work(b.getAttribute("aria-pressed") === "true") }, ...face); return Object.assign(b, { follow: c => b.setAttribute("aria-pressed", String(on(c))) }); }
const T = (kind, ...words) => [el("b", { class: "face-" + kind }, ...words)], flag = (key, name, ...face) => press(name, T(...face), c => c.style[key] === true, on => change({ [key]: !on }, true)), one = (key, n, name, ...face) => press(name, T(...face), c => c.style[key] === n, on => change({ [key]: on ? 0 : n }, true));
const faces = () => el("div", { class: "row tight faces", role: "group", "aria-label": "Type styles" }, flag("fauxBold", "Faux Bold", "bold", "T"), flag("fauxItalic", "Faux Italic", "italic", "T"), one("fontCaps", 2, "All Caps", "caps", "TT"), one("fontCaps", 1, "Small Caps", "small", "T", el("small", {}, "T")), one("fontBaseline", 1, "Superscript", "small", "T", el("sup", {}, "1")), one("fontBaseline", 2, "Subscript", "small", "T", el("sub", {}, "1")), flag("underline", "Underline", "under", "T"), flag("strikethrough", "Strikethrough", "strike", "T"));
const ALIGN = { left: ["textL", "Left align text"], center: ["textC", "Center text"], right: ["textR", "Right align text"], "justify-left": ["justL", "Justify last left"], "justify-center": ["justC", "Justify last centered"], "justify-right": ["justR", "Justify last right"], "justify-all": ["justAll", "Justify all"] };
function aligning(keys = Object.keys(ALIGN)) { return el("div", { class: "row tight faces", role: "group", "aria-label": "Align" }, keys.map(key => { const b = press(ALIGN[key][1], [icon(ALIGN[key][0])], c => c.para.justification === key, () => changePara({ justification: key }, true)), show = b.follow; b.follow = c => { show(c); b.disabled = key.startsWith("justify") && !!c.node && !c.node.text.box; }; return b; })); }
function coloring() {
  const box = el("span", { class: "holder" }); let was; return Object.assign(box, { follow: c => { const now = c.style.fillColor ? hex(c.style.fillColor) : "#808080"; if (now === was || box.contains(document.activeElement) && document.querySelector(".picking")) return; was = now; box.replaceChildren(swatch("Color", now, v => { if (chosenText()?.node) change({ fillColor: unhex(v) }); else { state.color = v; document.dispatchEvent(new Event("color")); } }, finish)); } });
}

/* ---------- the panels ---------- */
const every = box => [box, ...box.querySelectorAll("*")].filter(e => e.follow), at = (box, c) => { for (const e of every(box)) if (e !== box) e.follow(c); };
const none = () => el("p", {}, "Open a picture first.");
/** What is chosen now, in words: a person must see if a number is for all or for some letters. */
const whom = () => { const p = el("small", { class: "whom" }); return Object.assign(p, { follow: c => { const n = c.range ? c.range[1] - c.range[0] : 0; p.textContent = !c.node ? "For the next text" : n ? `For ${n === 1 ? "the chosen letter" : `the ${n} chosen letters`}` : c.range ? "For the letters you type next" : "For the whole text"; } }); };
export function character() {
  const missing = el("small", { hidden: true }), warp = el("small", { hidden: true }, "This text is bent in Photoshop in a way that cannot be drawn here. When you change it, it becomes straight."), box = el("div", { class: "lettering" }, whom(), el("div", { class: "row" }, family(), style()),
    el("div", { class: "duo" }, Object.values(NUMBERS).map(n => number(n)), el("div", { class: "mini" }, coloring())), faces(), el("div", { class: "row" }, Object.assign(check("Standard Ligatures", false, on => { change({ ligatures: on }, true); resume(); }), { follow(c) { this.firstChild.checked = c.style.ligatures !== false; } }), el("span", { class: "gap" }), window.queryLocalFonts && fonts === FONTS && el("button", { type: "button", class: "text", onclick: e => { e.currentTarget.remove(); loadFonts(); } }, "Load all fonts")), missing, warp);
  return Object.assign(box, { follow: c => { at(box, c); warp.hidden = !c.node?.text.warped; const name = nameOf(c); if (name !== missing.dataset.for) { missing.dataset.for = name || ""; missing.hidden = true; if (name) ready(name).then(good => { if (missing.dataset.for === name) { missing.hidden = good; missing.textContent = `The font "${name}" is not on this computer. The picture of the text stays right until you change it.`; } }); } } });
}
export function paragraph() {
  const kind = el("button", { type: "button", class: "text", onclick: () => { const node = chosenText()?.node; if (node) (node.text.box ? toPoint : toBox)(); } }), box = el("div", { class: "lettering" }, aligning(), el("div", { class: "duo" }, Object.values(PARAS).map(p => number(p, changePara))), kind);
  return Object.assign(box, { follow: c => { at(box, c); kind.hidden = !c.node || !!c.node.text.path; kind.textContent = c.node?.text.box ? "Convert to Point Text" : "Convert to Paragraph Text"; } });
}
/** The fields of the Type Tool in the options bar. */
export const barFields = line => [family(), style(), number(NUMBERS.size), line(), aligning(["left", "center", "right"]), line(), coloring(), line()];
/** Fill the tab of a panel once. */
export function drawPanel(id, make) { const box = document.getElementById(id); if (!state.doc) return box.replaceChildren(none()); if (!box.firstElementChild?.follow) box.replaceChildren(make()); follow(); }

/** Bring every field on the screen up to date. A field that is being typed in stays as it is. */
export function follow() { const c = chosenText(); if (!c) return; for (const e of document.querySelectorAll(".lettering, #options *")) e.follow?.(c); }
let waiting = false; const soon = () => { if (!waiting) { waiting = true; requestAnimationFrame(() => { waiting = false; follow(); }); } };
document.addEventListener("writing", soon); document.addEventListener("tool", soon); document.addEventListener("color", soon); onChange(soon);
