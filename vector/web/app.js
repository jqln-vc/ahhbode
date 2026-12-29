"use strict";
/* Start, buttons, and keys. */

function theme(name) { document.documentElement.dataset.theme = name; localStorage.theme = name; if (doc) draw(); }
theme(localStorage.theme || (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark"));

$("theme").onclick = openThemes; $("export").onclick = () => openSave(); $("saved").onclick = () => save(); $("files").onchange = e => takeFiles(e.target.files, filesFor);
/** The page alone, or with everything around it. */
function toggleAll(only) { const b = document.body; if (only) b.toggleAttribute("data-nopanels"); else { b.removeAttribute("data-nopanels"); b.toggleAttribute("data-alone"); } draw(); }
$("zoom").onclick = () => { const q = $("zoom").getBoundingClientRect(); showMenu([...[6400, 3200, 1600, 800, 400, 200, 150, 100, 66.67, 50, 25, 12.5].map(v => item(`${v} %`, "", () => zoomTo(v / 100), { on: Math.abs(view.z * 100 - v) < .1 })), null, item("Fit Artboard in Window", "Ctrl+0", () => showBoard()), item("Fit All in Window", "Ctrl+Alt+0", showAll)], q.left, q.top - 400); };
for (const [id, way] of [["rulerX", "y"], ["rulerY", "x"]]) $(id).onpointerdown = e => { if (doc) pullGuide(way, -1, e); };
$("home").onclick = attempt(async () => { if (dirty) await save(); const r = await fetch("/api/home", { method: "POST" }).catch(() => null); if (!r?.ok) note("The page with all apps opens from the Ahhbode shortcut."); });
$("typing").oninput = e => { if (typing) wrote(e.target.value); };
$("typing").onkeydown = e => {
  if (!e.ctrlKey && !e.metaKey) e.stopPropagation(); if (e.key === "Escape") { stopTyping(); setTool("select"); }
  if (typeKey(e)) return e.preventDefault();
  if (["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key) && !e.ctrlKey && !e.metaKey && lineKey(e)) e.preventDefault();
};
document.addEventListener("selectionchange", () => { if (typing) { looked(); drawOver(); moveTyping(); } });
$("canvas").addEventListener("mousedown", e => { if (typing) e.preventDefault(); });
document.addEventListener("focusin", e => { if (typing && e.target !== $("typing") && !$("right").contains(e.target) && !$("bar").contains(e.target) && !$("pop").contains(e.target) && !$("fonts").contains(e.target)) stopTyping(); });

/* ---- keys. The menus and the list of tools in frame.js say what they do ---- */
addEventListener("keydown", e => {
  if (document.querySelector("dialog[open]")) return;
  const away = !doc || !$("start").hidden, writing = e.target.matches?.("input:not([type=range],[type=checkbox]),textarea,select"), name = keyName(e), k = e.key;
  if (away) { if (k === "Escape" && doc) $("start").hidden = true; if (name === "Ctrl+N" || name === "Ctrl+O") { e.preventDefault(); command(name)?.run(); } return; }
  if (fingers?.act?.key) { fingers.act.key(k); return e.preventDefault(); }
  if (/^(Ctrl\+|(Shift\+)?F\d)/.test(name)) {
    if (writing && !/^Ctrl\+(Shift\+|Alt\+)?[SOP]$/.test(name)) return; pasteInPlace = name === "Ctrl+Shift+V"; const c = command(name); if (!c || c.native) return;
    e.preventDefault(); if (!c.off) { closePopups(); c.run(); } return;
  }
  if (writing) return;
  if (k === " ") { space = true; $("canvas").classList.add("pan"); if (!e.target.closest("button")) e.preventDefault(); return; }
  if (k === "Tab" && (document.activeElement === document.body || !document.activeElement)) { e.preventDefault(); return toggleAll(e.shiftKey); }
  if (e.target.closest?.("[role=menu],#menus")) return;
  if (touched && touchKey(e)) return e.preventDefault();
  if (k.startsWith("Arrow")) { if (e.target.type === "range") return; const d = e.shiftKey ? 10 : 1; nudge({ ArrowLeft: -d, ArrowRight: d }[k] || 0, { ArrowUp: -d, ArrowDown: d }[k] || 0, e.altKey); return e.preventDefault(); }
  if (k === "Delete" || k === "Backspace") return remove();
  if (k === "Enter" || k === "Escape") { if (e.target.closest("button,[role=tab]") && k === "Enter") return; const had = !$("pop").hidden || !$("menu").hidden; closePopups(); if (had) return; if (typing) { stopTyping(); return setTool("select"); } if (bandNow()) return endBand(); if (pen) return endPen(); if (bow) return endBow(); if (inside) { const id = inside; inside = null; choose([id]); return draw(); } if (k === "Enter" && ["select", "points"].includes(tool) && sel.size) return moveDialog(); if (k === "Escape" && document.body.matches("[data-alone],[data-nopanels]")) { document.body.removeAttribute("data-alone"); document.body.removeAttribute("data-nopanels"); return draw(); } if (k === "Escape") { choose([]); draw(); } return; }
  const act = { "Shift+X": swapColors, X: () => { colorOf = colorOf === "fill" ? "stroke" : "fill"; draw(); }, D: usualColors, F: () => toggleAll(), "/": () => paintKind("/"), ",": () => paintKind(","), ".": () => paintKind(".") }[name];
  if ((k === "[" || k === "]") && TIP_TOOLS.includes(tool)) { changeTip(k === "]" ? 1 : -1); return e.preventDefault(); }
  if (act) { e.preventDefault(); return act(); } if (TOOL_KEYS[name]) { setTool(TOOL_KEYS[name]); e.preventDefault(); }
});
addEventListener("keyup", e => { if (e.key === " ") { space = false; $("canvas").classList.remove("pan"); } });
addEventListener("blur", () => { space = false; $("canvas").classList.remove("pan"); });
function endPen() { const id = pen.id; pen = null; extra = null; if (find(id)?.node.shape.every(s => s.p.length < 2)) { choose([]); return commit(withLayers(remap(doc.layers, n => n.id === id ? null : n))); } draw(); }
let pasteInPlace = false; // Ctrl+Shift+V was pressed
/** Pastes objects, also those of the other apps. Gives nothing when the text is only text. From the menu there is no text yet, so the page asks for it. */
function pasteText(text, inPlace) {
  if (text === null) { (navigator.clipboard?.readText?.() || Promise.reject()).then(t => pasteText(t || "", inPlace), () => paste(inPlace ? "place" : "view")); return true; }
  if (!text || text === clipboardText) { paste(inPlace ? "place" : "view"); return true; }
  if (/^\s*(<\?xml|<svg)/.test(text)) { attempt(placeSvg)(text, false, /<svg[^>]*data-ahhbode=/.test(text) && (inPlace ? "place" : "view")); return true; }
}
addEventListener("paste", e => {
  if (!doc || !$("start").hidden || e.target.matches?.("input,textarea")) return; const files = [...e.clipboardData.files], text = e.clipboardData.getData("text/plain"); e.preventDefault();
  if (files.length) return takeFiles(files); const place3 = pasteInPlace; pasteInPlace = false; if (pasteText(text, place3)) return;
  attempt(async () => { const b = board(), size = textStyle.size; await newText(b.x + b.w * .1, b.y + b.h * .15 + size, b.w * .8); if (typing) insertText(text); })();
});
addEventListener("dragover", e => { if (e.dataTransfer.types.includes("Files")) e.preventDefault(); });
addEventListener("drop", e => { if (!e.dataTransfer.files.length) return; e.preventDefault(); takeFiles(e.dataTransfer.files, "place", doc && $("start").hidden && $("canvas").contains(e.target) ? toWorld(e) : undefined); });

/* ---- right click ---- */
$("canvas").addEventListener("contextmenu", e => {
  e.preventDefault(); const id = hit(e); if (id && !sel.has(meant(id).id)) { choose([meant(id).id]); draw(); }
  const all = MENUS(), pick = (menu, ...names) => names.map(n => n && all[menu].find(i => i?.name === n)).map(i => i || null), some = picked();
  showMenu(sel.size ? [...pick("Edit", "Undo", "Redo", null, "Cut", "Copy", "Paste"), null, ...pick("Object", some.length > 1 ? "Group" : "Ungroup", "Clipping Mask", "Compound Path", "Pathfinder"), ...pick("Type", "Create Outlines"), null, ...pick("Object", "Transform", "Arrange", "Lock", "Hide")].filter((i, n, list) => (i ? !i.off : n && list[n - 1])) : [...pick("Edit", "Undo", "Redo", null, "Paste", "Paste in Place"), null, ...pick("Select", "All"), null, ...pick("View", "Zoom In", "Zoom Out", "Fit Artboard in Window", null, "Hide Rulers", "Guides", "Smart Guides")], e.clientX, e.clientY);
});
addEventListener("pointerdown", e => { if (["fonts", "menu", "pop"].some(n => !$(n).hidden) && !e.target.closest("#fonts,#menu,#pop,.sub,#menus")) closePopups(); }, true);
addEventListener("resize", () => { if (doc) draw(); });

loadFrame(); buildMenus(); startPointer();
attempt(async () => {
  api("fonts").then(f => { fontList = f; f.byKey = {}; for (const [family, styles] of Object.entries(f.families)) for (const s of styles) f.byKey[s.key] = { family, ...s }; panelsShown = ""; if (doc) draw(); });
  if (localStorage.last) try { const r = await api("load", { key: localStorage.last }); return take(r.key, r.drawing); } catch { delete localStorage.last; }
  await openStart();
})();
