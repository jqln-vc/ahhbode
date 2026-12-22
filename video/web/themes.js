"use strict";
/* Themes: light or dark, a color for the wall, a pattern on it, and panels in one tone or as color blocks.
   Loaded before app.js, so the page never opens in the wrong colors. style.css turns --c, the chosen color, into panels and text. */

const mix = (a, b, share) => "#" + [1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * share + parseInt(b.slice(i, i + 2), 16) * (1 - share)).toString(16).padStart(2, "0")).join("");
/** The wall of a full color, and of a quiet one. */
const strong = c => ({ c, light: c, dark: mix(c, "#0b0d12", .62) }), quiet = c => ({ c, light: mix(c, "#ffffff", .2), dark: mix(c, "#111318", .24) });
const WALLS = {
  blue: ["Deep blue", strong("#1d3557")], burgundy: ["Burgundy", strong("#6e1a2d")], moss: ["Moss green", strong("#66733f")], terracotta: ["Terracotta", strong("#b5573a")],
  caramel: ["Caramel", strong("#c98a4b")], brown: ["Brown", strong("#4a2f23")], grey: ["Dark grey", strong("#2a2a2b")], white: ["White", { c: "#8a8176", light: "#fbf7f2", dark: "#19191b" }],
  mist: ["Quiet blue", quiet("#2f5f9e")], blush: ["Quiet burgundy", quiet("#8c2540")], sage: ["Quiet moss", quiet("#66733f")], clay: ["Quiet terracotta", quiet("#b5573a")],
};
const PATTERNS = { plain: "Plain", lines: "Fine lines", dots: "Dots", grid: "Grid", waves: "Waves", arches: "Arches", curve: "One curve", stitch: "Stitched leather" };
const PANELS = { one: "One tone", blocks: "Color blocks" };
const chosen = { wall: "mist", pattern: "plain", panels: "blocks" };
try { const kept = JSON.parse(localStorage.look || "{}"); for (const [key, list] of [["wall", WALLS], ["pattern", PATTERNS], ["panels", PANELS]]) if (Object.hasOwn(list, kept[key])) chosen[key] = kept[key]; } catch { /* the usual look */ }

function paintLook() {
  const root = document.documentElement, wall = WALLS[chosen.wall][1];
  root.style.setProperty("--c", wall.c); root.style.setProperty("--wallLight", wall.light); root.style.setProperty("--wallDark", wall.dark);
  Object.assign(root.dataset, { wall: chosen.wall, pattern: chosen.pattern, panels: chosen.panels });
}
paintLook();
function setLook(patch) { Object.assign(chosen, patch); localStorage.look = JSON.stringify(chosen); paintLook(); draw(); drawThemes(); }

function closeThemes() { $("themes").hidden = true; $("theme").setAttribute("aria-expanded", "false"); }
function openThemes() {
  if (!$("themes").hidden) return closeThemes();
  $("themes").hidden = false; $("theme").setAttribute("aria-expanded", "true"); drawThemes(); $("themes").querySelector("[aria-pressed=true]").focus();
}
/** One group of choices. `face` fills a button with its preview. */
function themeGroup(title, cls, list, now, onpick, face) {
  const box = el("div", { className: cls, role: "group", ariaLabel: title });
  for (const [key, name] of Object.entries(list)) { const b = el("button", { type: "button", title: name, onclick: () => { onpick(key); $("themes").querySelector(`.${cls} [data-key=${key}]`).focus(); } }); b.dataset.key = key; b.setAttribute("aria-pressed", key === now); face(b, key, name); box.append(b); }
  return [el("h3", { textContent: title }), box];
}
function drawThemes() {
  const mode = document.documentElement.dataset.theme, words = (b, key, name) => { b.textContent = name; };
  $("themes").replaceChildren(
    ...themeGroup("Brightness", "modes", { light: "Light", dark: "Dark" }, mode, key => { theme(key); drawThemes(); }, words),
    ...themeGroup("Panels", "panels", PANELS, chosen.panels, panels => setLook({ panels }), (b, key, name) => { b.append(el("i", { className: key }, el("u"), el("u"), el("u"), el("u")), name); }),
    ...themeGroup(`Background: ${WALLS[chosen.wall][0]}`, "walls", Object.fromEntries(Object.entries(WALLS).map(([k, [name]]) => [k, name])), chosen.wall, wall => setLook({ wall }), (b, key, name) => { b.ariaLabel = name; b.style.background = WALLS[key][1][mode]; }),
    ...themeGroup("Pattern", "patterns", PATTERNS, chosen.pattern, pattern => setLook({ pattern }), (b, key, name) => { const i = el("i"); i.dataset.pattern = key; b.append(i, name); }));
}
addEventListener("pointerdown", e => { if (!$("themes").hidden && !$("themes").contains(e.target) && !$("theme").contains(e.target)) closeThemes(); });
addEventListener("keydown", e => { if (e.key === "Escape" && !$("themes").hidden) { e.stopImmediatePropagation(); closeThemes(); $("theme").focus(); } }, true);
