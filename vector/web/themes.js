"use strict";
/* Themes: light or dark, a color for the wall, a pattern on it, panels in one tone or as color blocks, and the color of the buttons.
   Loaded before app.js, so the page never opens in the wrong colors. style.css turns --c, the chosen color, into panels and text. */

const mix = (a, b, share) => "#" + [1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * share + parseInt(b.slice(i, i + 2), 16) * (1 - share)).toString(16).padStart(2, "0")).join("");
/** The wall of a full color, and of a quiet one. */
const strong = c => ({ c, light: c, dark: mix(c, "#0b0d12", .62) }), quiet = c => ({ c, light: mix(c, "#ffffff", .2), dark: mix(c, "#111318", .24) });
const WALLS = {
  studio: ["Studio grey", { c: "#5a5a5a", light: "#f0f0f0", dark: "#323232" }],
  blue: ["Deep blue", strong("#1d3557")], turquoise: ["Turquoise", strong("#1f8a8e")], burgundy: ["Burgundy", strong("#6e1a2d")], moss: ["Moss green", strong("#66733f")], terracotta: ["Terracotta", strong("#b5573a")],
  caramel: ["Caramel", strong("#c98a4b")], brown: ["Brown", strong("#4a2f23")], grey: ["Dark grey", strong("#2a2a2b")], white: ["White", { c: "#8a8176", light: "#fbf7f2", dark: "#19191b" }],
  mist: ["Quiet blue", quiet("#2f5f9e")], lagoon: ["Quiet turquoise", quiet("#2ba7ab")], blush: ["Quiet burgundy", quiet("#8c2540")], sage: ["Quiet moss", quiet("#66733f")], clay: ["Quiet terracotta", quiet("#b5573a")],
};
const PATTERNS = { plain: "Plain", lines: "Fine lines", dots: "Dots", grid: "Grid", waves: "Waves", arches: "Arches", curve: "One curve", stitch: "Stitched leather" };
const ICONS = { large: "Icons and words", small: "Small icons", hidden: "Words only" };
const PANELS = { one: "One tone", blocks: "Color blocks" };
/** Colors for the buttons. Any other color works too. */
const PAINT = { "#d26a45": "Terracotta", "#94304a": "Burgundy", "#7f9048": "Moss green", "#2f5f9e": "Deep blue", "#1c7d82": "Turquoise", "#c98a4b": "Caramel", "#6a4534": "Brown", "#55565a": "Dark grey", "#f3ece2": "White" };
const USUAL = { wall: "studio", own: "#2ba7ab", pattern: "plain", panels: "one", button: "#d26a45", tab: "#1c7d82", icons: "small" };
const chosen = { ...USUAL };
try { const kept = JSON.parse(localStorage.look || "{}"); for (const [key, list] of [["wall", WALLS], ["pattern", PATTERNS], ["panels", PANELS], ["icons", ICONS]]) if (Object.hasOwn(list, kept[key])) chosen[key] = kept[key];
  for (const key of ["own", "button", "tab"]) if (/^#[0-9a-f]{6}$/.test(kept[key])) chosen[key] = kept[key]; if (kept.wall === "own") chosen.wall = "own"; } catch { /* the usual look */ }

/** Luminance and contrast as in WCAG 2: https://www.w3.org/TR/WCAG22/#dfn-relative-luminance */
const luminance = c => [.2126, .7152, .0722].reduce((sum, part, i) => { const v = parseInt(c.slice(1 + 2 * i, 3 + 2 * i), 16) / 255; return sum + part * (v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); }, 0);
const contrast = (a, b) => { const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y); return (high + .05) / (low + .05); };
/** A button in any color: its two shades and the letters that stay readable on them. The leather darkens it a little, so that counts too. */
function buttonOf(c) {
  const leather = shade => mix(shade, "#000000", .83), shades = [c, mix(c, "#000000", .78)];
  if (contrast("#ffffff", leather(mix(...shades, .5))) >= 5.4) return { shades, ink: "#ffffff", back: "rgba(20,10,5,.6)" };
  while (contrast("#17120f", leather(c)) < 5) c = mix(c, "#ffffff", .95);
  return { shades: [mix(c, "#ffffff", .8), c], ink: "#17120f", back: "rgba(255,255,255,.35)" };
}
/** The wall takes a free color as it is. Panels take a darker one if needed, so that their text stays readable. */
function wallOf(key) {
  if (key !== "own") return WALLS[key][1];
  let c = chosen.own; while (luminance(c) > .2) c = mix(c, "#000000", .95);
  return { c, light: chosen.own, dark: chosen.own };
}

function paintLook() {
  const root = document.documentElement, wall = wallOf(chosen.wall);
  for (const [name, c] of [["button", chosen.button], ["tab", chosen.tab]]) {
    const { shades, ink, back } = buttonOf(c);
    for (const [part, value] of [["", shades[0]], ["2", shades[1]], ["Ink", ink], ["Back", back]]) root.style.setProperty(`--${name}${part}`, value);
  }
  root.toggleAttribute("data-pale", chosen.wall === "own" && luminance(chosen.own) > .4);
  root.style.setProperty("--c", wall.c); root.style.setProperty("--wallLight", wall.light); root.style.setProperty("--wallDark", wall.dark);
  Object.assign(root.dataset, { wall: chosen.wall, pattern: chosen.pattern, panels: chosen.panels, icons: chosen.icons });
}
paintLook();
/** `still` leaves the picker as it is, because drawing it again would close the color window in the middle of a choice. */
function setLook(patch, still) { Object.assign(chosen, patch); localStorage.look = JSON.stringify(chosen); paintLook(); draw(); if (!still) drawThemes(); }

function closeThemes() { $("themes").hidden = true; $("theme").setAttribute("aria-expanded", "false"); }
function openThemes() {
  if (!$("themes").hidden) return closeThemes();
  $("themes").hidden = false; $("theme").setAttribute("aria-expanded", "true"); drawThemes(); $("themes").querySelector("[aria-pressed=true]").focus();
}
/** One group of choices. `face` fills a button with its preview. */
function themeGroup(title, cls, list, now, onpick, face) {
  const box = el("div", { className: cls, role: "group", ariaLabel: title });
  for (const [key, name] of Object.entries(list)) { const b = el("button", { type: "button", title: name, onclick: () => { onpick(key); $("themes").querySelector(`.${cls} [data-key="${key}"]`).focus(); } }); b.dataset.key = key; b.setAttribute("aria-pressed", key === now); face(b, key, name); box.append(b); }
  return [el("h3", { textContent: title }), box];
}
/** Opens the color window of the system. The editor changes while a color is being chosen. */
function anyColor(title, key, on, more = {}) {
  const input = el("input", { type: "color", value: chosen[key], ariaLabel: title }), box = el("label", { className: "own" + (on ? " on" : ""), title }, input);
  input.oninput = () => setLook({ [key]: input.value, ...more }, true); input.onchange = () => setLook({ [key]: input.value, ...more });
  return box;
}
function paintGroup(title, key) {
  const [head, box] = themeGroup(title, key, PAINT, chosen[key], c => setLook({ [key]: c }), (b, c, name) => { b.ariaLabel = name; b.style.background = c; });
  box.classList.add("paints"); box.append(anyColor("Any color", key, !PAINT[chosen[key]])); return [head, box];
}
function drawThemes() {
  const mode = document.documentElement.dataset.theme, words = (b, key, name) => { b.textContent = name; };
  $("themes").replaceChildren(
    ...themeGroup("Brightness", "modes", { light: "Light", dark: "Dark" }, mode, key => { theme(key); drawThemes(); }, words),
    ...themeGroup("Panels", "panels", PANELS, chosen.panels, panels => setLook({ panels }), (b, key, name) => { b.append(el("i", { className: key }, el("u"), el("u"), el("u"), el("u")), name); }),
    ...themeGroup("Icons", "iconset", ICONS, chosen.icons, icons => setLook({ icons }), words),
    ...themeGroup(`Background: ${chosen.wall === "own" ? "Your color" : WALLS[chosen.wall][0]}`, "walls", Object.fromEntries(Object.entries(WALLS).map(([k, [name]]) => [k, name])), chosen.wall, wall => setLook({ wall }), (b, key, name) => { b.ariaLabel = name; b.style.background = WALLS[key][1][mode]; }),
    el("div", { className: "row any" }, anyColor("Any background color", "own", chosen.wall === "own", { wall: "own" }), "Any color"),
    ...themeGroup("Pattern", "patterns", PATTERNS, chosen.pattern, pattern => setLook({ pattern }), (b, key, name) => { const i = el("i"); i.dataset.pattern = key; b.append(i, name); }),
    ...paintGroup("Main buttons", "button"), ...paintGroup("Tabs and switches", "tab"),
    el("button", { className: "text", type: "button", textContent: "Back to the usual look", onclick: () => setLook(USUAL) }));
}
addEventListener("pointerdown", e => { if (!$("themes").hidden && !$("themes").contains(e.target) && !$("theme").contains(e.target)) closeThemes(); });
addEventListener("keydown", e => { if (e.key === "Escape" && !$("themes").hidden) { e.stopImmediatePropagation(); closeThemes(); $("theme").focus(); } }, true);
