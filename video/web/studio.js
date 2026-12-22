"use strict";
/* Studio, the layout for people who know Photoshop and Illustrator: menus on top, a bar with options, a strip of tools at the left,
   panels with tabs at the right, and a status line. Every entry presses a button of the editor or calls the function behind it. */

const drawIcon = path => { const s = el("span"); s.innerHTML = `<svg viewBox="0 0 24 24">${path}</svg>`; return s.firstChild; };
const toolButton = (id, name, key, path) => el("button", { className: "tool", id, title: `${name} (${key})`, ariaLabel: name, onclick: () => pickTool(id) }, drawIcon(path));
/** The two tools that change what the pointer does on the timeline. */
const POINTERS = [
  toolButton("toolSelect", "Selection tool", "V", '<path d="M6 3.500 18.500 13H12.500L9.500 19z" fill="currentColor"/>'),
  toolButton("toolRazor", "Razor tool, click a clip to split it", "C", '<path d="M4 14.500 14.500 4l5.500 5.500L9.500 20zM9 14l5-5M7 11.500l1 1M11.500 7l1 1"/>'),
];
/** The strip from top to bottom. A line separates the groups. */
const STRIP = [POINTERS, ["add2", "more"], ["cutLeft", "cutRight", "cut"], ["hush"], ["short", "poster"]];
const inStudio = () => document.body.dataset.layout === "studio";
let tool = "toolSelect";
function pickTool(id) { tool = id; document.body.dataset.tool = id; for (const b of POINTERS) b.setAttribute("aria-pressed", b.id === id); drawOptions(); }

function enterStudio() {
  $("rail").append(...STRIP.flatMap((group, i) => [...(i ? [el("hr")] : []), ...group.map(b => typeof b === "string" ? $(b) : b)]));
  $("options").append(...HOME.filter(b => b.classList.contains("part"))); $("dock").append($("right"), $("left"));
  $("docline").prepend($("name")); $("status").append($("hint")); pickTool("toolSelect");
}
function leaveStudio() {
  closeDrop(); $("rail").replaceChildren(); $("projects").after($("name")); delete document.body.dataset.tool; document.body.removeAttribute("data-undocked");
}

/* ---------- menus ---------- */
/** An entry that presses the button `id`, and is grey when that button is. */
const presses = (name, id, key) => ({ name, key, run: () => $(id).click(), off: () => $(id).disabled });
const needsFilm = (name, key, run) => ({ name, key, run, off: () => !segs.length });
const needsPart = (name, id, key) => ({ ...presses(name, id, key), off: () => !range });
const shows = (name, tab) => ({ name, run: () => { showPanels(true); document.body.removeAttribute("data-undocked"); openTab(tab); }, on: () => !$(tab).hidden && !$(tab).closest(".side").classList.contains("folded") });
const LINE = null;
const MENUS = {
  File: () => [
    { name: "New or open project...", run: openProjects }, LINE, presses("Import video...", "add2", "Ctrl+I"), presses("Save", "saved", "Ctrl+S"), LINE,
    { ...needsFilm("Export...", "Ctrl+M", () => $("export").click()), off: () => $("export").disabled || !segs.length }, needsFilm("Make thumbnail...", "", () => $("poster").click()), LINE, presses("All Ahhbode apps", "allApps"),
  ],
  Edit: () => [
    presses("Undo", "undo", "Ctrl+Z"), presses("Redo", "redo", "Ctrl+Shift+Z"), LINE, needsFilm("Split at the playhead", "Ctrl+K", split), presses("Delete", "cut", "Delete"),
    needsFilm("Delete left of the playhead", "Q", () => trimAt(true)), needsFilm("Delete right of the playhead", "W", () => trimAt(false)), LINE, presses("Remove silence", "hush"),
  ],
  Clip: () => [
    needsFilm("Auto balance", "", () => $("balance").click()), needsFilm("Auto level", "", () => $("level").click()), needsFilm("Mute or unmute in the film", "", () => $("silent").click()),
    { ...needsFilm("Cleaner voice", "", () => $("denoise").click()), on: () => $("denoise").checked }, LINE, needsFilm("Make short", "", () => $("short").click()), LINE, needsFilm("Reset adjustments", "", () => $("reset").click()),
  ],
  Layer: () => [
    ...MENU.map(([name, , run]) => needsFilm(name + (/^(Text|Zoom|Captions)/.test(name) ? "" : "..."), name === "Text" ? "T" : "", run)), LINE,
    { name: pickedLayer()?.off ? "Show layer" : "Hide layer", key: "Shift+E", run: () => turnLayer(pickedLayer()), off: () => !pickedLayer() },
  ],
  Select: () => [
    needsFilm("Start at the playhead", "I", () => mark(false)), needsFilm("End at the playhead", "O", () => mark(true)), { name: "Deselect", key: "Ctrl+Shift+A", run: deselect, off: () => !range && !selected && !picked }, LINE,
    needsPart("Play the selected part", "playRange"), needsPart("Cut out the selected part", "cutOut", "Delete"), needsPart("Keep only the selected part", "keepOnly"),
  ],
  View: () => [
    needsFilm(playing ? "Pause" : "Play", "Space", () => $("play").click()), presses("Full screen", "full", "Ctrl+`"), presses("Mute while you watch", "mute", "M"), LINE,
    needsFilm("Zoom in the timeline", "=", () => zoomBy(10)), needsFilm("Zoom out the timeline", "-", () => zoomBy(-10)), needsFilm("Fit the timeline", "\\", showAll), LINE,
    ...["dark", "light"].map(name => ({ name: name === "dark" ? "Dark" : "Light", run: () => { theme(name); draw(); }, on: () => document.documentElement.dataset.theme === name })), { name: "Colors...", run: openThemes },
  ],
  Window: () => [
    shows("Adjust", "adjust"), shows("Looks", "looks"), shows("Claude", "ask"), shows("Layers", "overview"), shows("Clips", "clips"), shows("Transcript", "words"), shows("Shorts", "shorts"), LINE,
    { name: "Tools and panels", key: "Tab", run: () => $("bare").click(), on: () => !document.body.hasAttribute("data-bare") }, LINE,
    { name: "Large icons", run: () => setLook({ icons: "large" }, true), on: () => chosen.icons !== "small" }, { name: "Small icons", run: () => setLook({ icons: "small" }, true), on: () => chosen.icons === "small" }, LINE,
    ...LAYOUTS.map(name => ({ name: `${name[0].toUpperCase()}${name.slice(1)} layout`, run: () => layout(name), on: () => document.body.dataset.layout === name })),
  ],
  Help: () => [{ name: "Keyboard shortcuts", run: shortcuts }, { name: "Change the editor itself...", run: () => { openTab("ask"); $("tweak").click(); }, off: () => !$("tweak") }],
};
function deselect() { range = selected = picked = null; draw(); }
function showAll() { $("zoom").value = 0; $("zoom").oninput(); }
let dropped = null;
function closeDrop() { if (!dropped) return; dropped.setAttribute("aria-expanded", "false"); dropped = null; $("drop").hidden = true; }
function openDrop(title, focus) {
  closeDrop(); closeMenu(); dropped = title; title.setAttribute("aria-expanded", "true");
  $("drop").replaceChildren(...MENUS[title.textContent]().map(m => {
    if (!m) return el("hr");
    const b = el("button", { disabled: !!m.off?.(), onclick: () => { closeDrop(); m.run(); } }, el("i", { textContent: m.on?.() ? "\u2713" : "" }), el("span", { textContent: m.name }), el("kbd", { textContent: m.key || "" }));
    b.setAttribute("role", m.on ? "menuitemcheckbox" : "menuitem"); if (m.on) b.setAttribute("aria-checked", m.on()); return b;
  }));
  const r = title.getBoundingClientRect(); $("drop").hidden = false; $("drop").style.left = Math.min(r.left, innerWidth - $("drop").offsetWidth - 6) + "px"; $("drop").style.top = r.bottom + "px";
  if (focus) $("drop").querySelector("button:enabled")?.focus();
}
$("menus").append(...Object.keys(MENUS).map(textContent => {
  const b = el("button", { textContent, onpointerdown: e => { if (e.button) return; e.preventDefault(); dropped === b ? closeDrop() : openDrop(b); }, onpointerenter: () => { if (dropped && dropped !== b) openDrop(b); }, onclick: e => { if (!e.detail) openDrop(b, true); } });
  b.setAttribute("role", "menuitem"); b.setAttribute("aria-haspopup", "menu"); b.setAttribute("aria-expanded", "false"); return b;
}));
addEventListener("pointerdown", e => { if (dropped && !$("drop").contains(e.target) && !$("menus").contains(e.target)) closeDrop(); });
addEventListener("blur", closeDrop);
/** Arrow keys inside the menus. Returns true when the key was used. */
function menuKey(e) {
  const titles = [...$("menus").children], title = dropped || titles.find(b => b === document.activeElement); if (!title) return false;
  const items = [...$("drop").querySelectorAll("button:enabled")], i = items.indexOf(document.activeElement), side = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
  if (side) { const next = titles.at((titles.indexOf(title) + side) % titles.length); next.focus(); if (dropped) openDrop(next, true); }
  else if (e.key === "ArrowDown") dropped ? items[(i + 1) % items.length]?.focus() : openDrop(title, true);
  else if (e.key === "ArrowUp" && dropped) items.at(i < 0 ? -1 : (i - 1) % items.length)?.focus();
  else if (e.key === "Escape") { closeDrop(); title.focus(); title.blur(); }
  else return !!dropped && e.key !== "Enter" && e.key !== " " && e.key !== "Tab";
  return true;
}

/* ---------- keys ---------- */
const step = frames => { pause(); seek(head + frames / 30); };
/** To the cut before or after the playhead. */
function nextCut(way) {
  const cuts = [0, ...segs.map(s => startOf(s) + len(s))], to = way > 0 ? cuts.find(t => t > head + .02) : cuts.findLast(t => t < head - .02);
  if (to != null) { pause(); seek(to); }
}
/** Keys as in Premiere Pro, and Tab as in Photoshop. Premiere's list: https://helpx.adobe.com/au/premiere-pro/using/default-keyboard-shortcuts.chromeless.html
    M is different: Premiere adds a marker, and this editor has none, so M mutes as in the other layouts. They work only in Studio; everything else goes on to the usual keys. */
const STUDIO_KEYS = {
  v: () => pickTool("toolSelect"), c: () => pickTool("toolRazor"), t: () => segs.length && MENU[0][2](), j: () => $("backward").click(), k: pause, l: () => playing || play(),
  "=": () => zoomBy(10), "+": () => zoomBy(10), "-": () => zoomBy(-10), "\\": showAll, "ctrl+k": split, "ctrl+m": () => $("export").click(), "shift+e": () => turnLayer(pickedLayer()), "shift+delete": remove, "ctrl+shift+x": () => $("unpick").click(), "ctrl+shift+a": deselect, "alt+backspace": remove, "'": () => range && $("cutOut").click(), "ctrl+`": () => $("full").click(),
  arrowup: () => nextCut(-1), arrowdown: () => nextCut(1), home: () => { pause(); seek(0); }, end: () => { pause(); seek(total()); }, "shift+arrowleft": () => step(-5), "shift+arrowright": () => step(5),
  f10: () => $("menus").firstChild.focus(), tab: () => $("bare").click(), "shift+tab": () => { document.body.toggleAttribute("data-undocked"); draw(); },
};
addEventListener("keydown", e => {
  if (!inStudio() || document.querySelector("dialog[open]")) return;
  if (menuKey(e)) { e.preventDefault(); return e.stopImmediatePropagation(); }
  if (e.target.matches("textarea, select, input:not([type=range]):not([type=checkbox])") || !$("themes").hidden || !$("menu").hidden) return;
  const key = e.code === "Backquote" ? "`" : e.key.toLowerCase(); if (/^(arrow|home|end)/.test(key) && e.target.matches("input, [role=tab]")) return; if (key === "tab" && document.querySelector(":focus-visible")) return; // someone who walks through the buttons with Tab goes on
  const run = STUDIO_KEYS[(e.ctrlKey || e.metaKey ? "ctrl+" : "") + (e.altKey ? "alt+" : "") + (e.shiftKey && key !== "+" ? "shift+" : "") + key]; if (!run) return;
  e.preventDefault(); e.stopImmediatePropagation(); run();
}, true);
function shortcuts() {
  const rows = [["V, C", "Selection tool, razor tool"], ["Space, or L and K", "Play and pause"], ["J", "Back 5 seconds"], ["Left, Right", "One frame, with Shift five"], ["Up, Down", "Previous or next cut"], ["Home, End", "Start or end of the film"], ["I, O", "Start or end the selected part"], ["Ctrl+K", "Split at the playhead"], ["Q, W", "Delete left or right of the playhead"], ["Delete, '", "Delete the selection, cut out the selected part"], ["Ctrl+Shift+A", "Deselect"],
    ["T", "Add text"], ["Shift+E", "Hide or show the selected layer"], ["=, -, \\", "Zoom the timeline in, out, and to fit"], ["Ctrl+Z, Ctrl+Shift+Z", "Undo, redo"], ["Ctrl+I, Ctrl+M, Ctrl+S", "Import, export, save"], ["Tab", "Hide or show tools and panels"], ["Shift+Tab", "Hide or show only the panels"], ["Ctrl+`, or F", "Full screen"], ["M", "Mute while you watch"], ["F10", "Go to the menus"]];
  sheet("Keyboard shortcuts in Studio", el("dl", { className: "keys" }, ...rows.flatMap(([key, what]) => [el("dt", { textContent: key }), el("dd", { textContent: what })])));
}

/* ---------- pointer, panels, bars ---------- */
$("strip").addEventListener("pointerdown", e => {
  if (!inStudio() || tool !== "toolRazor" || e.button || !e.target.closest(".seg")) return;
  e.stopPropagation(); e.preventDefault(); pause(); seek(timeAt(e)); split();
}, true);
/** A click on the open tab folds its group. Any other way to a tab unfolds it. */
for (const bar of document.querySelectorAll(".side .tabs")) bar.addEventListener("click", e => {
  const tab = e.target.closest("[data-tab]"); if (!tab) return;
  const side = bar.parentElement, open = tab.getAttribute("aria-selected") === "true" && !side.classList.contains("folded"); side.classList.toggle("folded", inStudio() && e.detail > 0 && open);
}, true);

/** The options bar, the tab with the film's name, and the status line. */
function drawOptions() {
  $("icons").title = `Buttons: ${ICONS[chosen.icons]}. Click for the next`;
  if (!inStudio()) return;
  const l = pickedLayer(), press = (id, text = $(id).textContent) => choice("text", text, () => $(id).click());
  $("chosenTool").replaceChildren(POINTERS.find(b => b.id === tool).firstChild.cloneNode(true));
  $("chosenName").textContent = !segs.length ? "No video yet" : tool === "toolRazor" ? "Razor: click a clip to split it" : range ? "Selected part" : l ? laneName(l) : selected ? `Clip ${segs.findIndex(s => s.id === selected) + 1}` : "Whole film";
  $("quick").replaceChildren(...(!segs.length || range ? [] : l ? [choice("text", l.off ? "Show" : "Hide", () => turnLayer(l)), press("cut", "Delete")] : [press("balance"), press("level"), press("silent"), press("reset")]));
  const m = segs.length && media[segs[0].m];
  $("filmInfo").textContent = m ? `${m.width} x ${m.height}   ${segs.length} ${segs.length === 1 ? "clip" : "clips"}   ${clock(total())}` : "";
  requestAnimationFrame(() => { $("docInfo").textContent = m && $("frame").clientWidth ? `@ ${Math.round($("frame").clientWidth / m.width * 100)}%` : ""; });
}
