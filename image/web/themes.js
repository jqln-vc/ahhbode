/* The look: the layout (Studio is arranged as in Photoshop), light or dark, the color of the wall, of the panels, of the buttons and of what is switched on. The same shades as in all Ahhbode apps.
   Loaded first and on its own, so that the page never opens in the wrong colors. style.css mixes panels, lines and text from --c. */
const mix = (a, b, share) => "#" + [1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * share + parseInt(b.slice(i, i + 2), 16) * (1 - share)).toString(16).padStart(2, "0")).join("");
const strong = c => ({ c, light: c, dark: mix(c, "#0b0d12", .62) }), quiet = c => ({ c, light: mix(c, "#ffffff", .2), dark: mix(c, "#111318", .24) });
const WALLS = {
  studio: ["Studio grey", { c: "#808080", light: "#c9c9c9", dark: "#1e1e1e" }],
  mist: ["Quiet blue into turquoise", quiet("#2f5f9e")], lagoon: ["Quiet turquoise", quiet("#2ba7ab")], blush: ["Quiet burgundy", quiet("#8c2540")], sage: ["Quiet moss", quiet("#66733f")], clay: ["Quiet terracotta", quiet("#b5573a")], white: ["White", { c: "#8a8176", light: "#fbf7f2", dark: "#19191b" }],
  blue: ["Deep blue into turquoise", strong("#1d3557")], turquoise: ["Turquoise", strong("#176f74")], burgundy: ["Burgundy", strong("#6e1a2d")], moss: ["Moss green", strong("#66733f")], terracotta: ["Terracotta", strong("#b5573a")], grey: ["Dark grey", strong("#2a2a2b")],
};
const PAINT = { "#d26a45": "Terracotta", "#94304a": "Burgundy", "#7f9048": "Moss green", "#1c7d82": "Turquoise", "#2f5f9e": "Deep blue", "#c98a4b": "Caramel" };
const PANELS = { one: "One tone", blocks: "Color blocks" }, ICONS = { large: "Icons and words", small: "Small icons", hidden: "Words only" }, LAYOUTS = { studio: "Studio", cards: "Cards" };
const PATTERNS = { plain: "Plain", lines: "Fine lines", dots: "Dots", grid: "Grid", waves: "Waves", arches: "Arches", curve: "One curve", stitch: "Stitched leather" };
const USUAL = { wall: "studio", own: "#2ba7ab", pattern: "plain", panels: "one", button: "#d26a45", tab: "#1c7d82", icons: "small", layout: "studio" };
const look = { ...USUAL };
try {
  const kept = JSON.parse(localStorage.look || "{}");
  for (const [key, list] of [["wall", { ...WALLS, own: 1 }], ["pattern", PATTERNS], ["panels", PANELS], ["icons", ICONS], ["layout", LAYOUTS]]) if (Object.hasOwn(list, kept[key])) look[key] = kept[key];
  for (const key of ["own", "button", "tab"]) if (/^#[0-9a-f]{6}$/.test(kept[key])) look[key] = kept[key];
} catch { /* the usual look */ }

/** Luminance and contrast as in WCAG 2: https://www.w3.org/TR/WCAG22/#dfn-relative-luminance */
const luminance = c => [.2126, .7152, .0722].reduce((sum, part, i) => { const v = parseInt(c.slice(1 + 2 * i, 3 + 2 * i), 16) / 255; return sum + part * (v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); }, 0);
const contrast = (a, b) => { const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y); return (high + .05) / (low + .05); };
/** Two shades of a button, and letters that stay readable on them. */
function faceOf(c) {
  if (contrast("#ffffff", mix(c, "#000000", .74)) >= 5) return [c, mix(c, "#000000", .78), "#ffffff"];
  while (contrast("#17120f", mix(c, "#000000", .83)) < 5) c = mix(c, "#ffffff", .95);
  return [mix(c, "#ffffff", .8), c, "#17120f"];
}
function paintLook() {
  const root = document.documentElement; let wall = WALLS[look.wall]?.[1];
  if (!wall) { let c = look.own; while (luminance(c) > .2) c = mix(c, "#000000", .95); wall = { c, light: look.own, dark: look.own }; }
  for (const key of ["button", "tab"]) faceOf(look[key]).forEach((value, i) => root.style.setProperty(`--${key}${["", "2", "Ink"][i]}`, value));
  for (const [name, value] of [["--c", wall.c], ["--wallLight", wall.light], ["--wallDark", wall.dark]]) root.style.setProperty(name, value);
  Object.assign(root.dataset, { panels: look.panels, pattern: look.pattern, icons: look.icons, layout: look.layout, wall: look.wall }); root.toggleAttribute("data-pale", look.wall === "own" && luminance(look.own) > .4); root.toggleAttribute("data-deep", ["mist", "blue"].includes(look.wall));
}
function setMode(mode) { document.documentElement.dataset.theme = mode; localStorage.theme = mode; }
document.documentElement.dataset.theme = localStorage.theme || "dark";
paintLook();
window.themes = { WALLS, PAINT, PANELS, PATTERNS, ICONS, LAYOUTS, USUAL, look, setMode, set(change) { Object.assign(look, change); localStorage.look = JSON.stringify(look); paintLook(); document.dispatchEvent(new Event("look")); } };
