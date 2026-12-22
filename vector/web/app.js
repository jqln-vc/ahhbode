"use strict";
/* Start, buttons, and keys. */

function theme(name) { document.documentElement.dataset.theme = name; localStorage.theme = name; if (doc) draw(); }
theme(localStorage.theme || (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark"));

for (const b of document.querySelectorAll("button[data-tool]")) b.onclick = () => setTool(b.dataset.tool);
for (const b of document.querySelectorAll("#tabs button")) b.onclick = () => { tab = b.dataset.tab; draw(); };
$("theme").onclick = openThemes; $("undo").onclick = undo; $("redo").onclick = redo; $("export").onclick = openSave; $("openStart").onclick = openStart; $("saved").onclick = () => save();
$("icons").onclick = () => { const all = Object.keys(ICONS), next = all[(all.indexOf(chosen.icons) + 1) % all.length]; setLook({ icons: next }, $("themes").hidden); note(ICONS[next]); };
/** The page alone, or with everything around it. */
function toggleAll() { document.body.toggleAttribute("data-alone"); showAll(); }
$("placePicture").onclick = () => pickFiles("place"); $("files").onchange = e => takeFiles(e.target.files, filesFor);
$("addPage").onclick = () => addPage(false); $("fit").onclick = showAll; $("zoom").onclick = () => zoomTo(1);
$("modes").onchange = e => { commit({ ...doc, mode: e.target.value }); e.target.blur(); };
$("name").onchange = () => { if ($("name").value.trim()) commit({ ...doc, name: $("name").value.trim() }); draw(); }; $("name").onkeydown = e => { if (e.key === "Enter") e.target.blur(); };
$("home").onclick = attempt(async () => { if (dirty) await save(); const r = await fetch("/api/home", { method: "POST" }).catch(() => null); if (!r?.ok) note("The page with all apps opens from the Ahhbode shortcut."); });
$("typing").oninput = e => { if (typing) retype(typing, { text: e.target.value }); };
$("typing").onkeydown = e => { e.stopPropagation(); if (e.key === "Escape") { stopTyping(); setTool("select"); } };
document.addEventListener("focusin", e => { if (typing && e.target !== $("typing") && !$("right").contains(e.target) && !$("fonts").contains(e.target)) stopTyping(); });

/* ---- keys: the ones people know from Illustrator ---- */
const KEYS = { v: "select", a: "points", p: "pen", n: "free", "\\": "line", m: "rect", l: "ellipse", t: "text", g: "gradient", i: "dropper", h: "hand", z: "zoom" };
const CTRL = { z: undo, y: redo, a: chooseAll, d: duplicate, g: group, s: openSave, e: openSave, o: () => pickFiles("open"), n: openStart, c: copy, x: () => { copy(); remove(); }, 0: showAll, 1: () => zoomTo(1), "+": () => zoomTo(view.z * 1.4), "=": () => zoomTo(view.z * 1.4), "-": () => zoomTo(view.z / 1.4), "]": () => order("up"), "[": () => order("down"), 7: clip, 8: compound, j: joinEnds, "\\": toggleAll };
const CTRL_SHIFT = { z: redo, g: ungroup, "]": () => order("front"), "}": () => order("front"), "[": () => order("back"), "{": () => order("back"), o: textToShapes, s: openSave };
addEventListener("keydown", e => {
  if (document.querySelector("dialog[open]") || !doc || !$("start").hidden) { if (e.key === "Escape" && doc && !$("start").hidden && !document.querySelector("dialog[open]")) $("start").hidden = true; return; }
  const writing = e.target.matches?.("input:not([type=range],[type=checkbox]),textarea,select"), k = e.key.toLowerCase();
  if (e.ctrlKey || e.metaKey) { if (writing && !["s", "o"].includes(k)) return; const fn = (e.shiftKey ? CTRL_SHIFT : CTRL)[k]; if (fn) { e.preventDefault(); fn(); } return; }
  if (writing) return;
  if (e.key === " ") { space = true; $("canvas").classList.add("pan"); if (!e.target.closest("button")) e.preventDefault(); return; }
  if (e.key.startsWith("Arrow")) { if (e.target.type === "range") return; const d = e.shiftKey ? 10 : 1; nudge({ ArrowLeft: -d, ArrowRight: d }[e.key] || 0, { ArrowUp: -d, ArrowDown: d }[e.key] || 0); return e.preventDefault(); }
  if (e.key === "Delete" || e.key === "Backspace") return remove();
  if (e.key === "Enter" || e.key === "Escape") { if (e.target.closest("button") && e.key === "Enter") return; closePopups(); if (pen) { endPen(); return; } if (inside) { const id = inside; inside = null; choose([id]); return draw(); } if (tool !== "select") return setTool("select"); if (e.key === "Escape") { choose([]); draw(); } return; }
  if (e.shiftKey && k === "x") return swapColors(); if (e.shiftKey && k === "o") return setTool("page");
  if (!e.shiftKey && !e.altKey && KEYS[k]) { setTool(KEYS[k]); e.preventDefault(); }
});
addEventListener("keyup", e => { if (e.key === " ") { space = false; $("canvas").classList.remove("pan"); } });
addEventListener("blur", () => { space = false; $("canvas").classList.remove("pan"); });
function endPen() { const id = pen.id; pen = null; extra = null; if (find(id)?.node.shape.every(s => s.p.length < 2)) { choose([]); return commit(withLayers(remap(doc.layers, n => n.id === id ? null : n))); } draw(); }
addEventListener("paste", e => {
  if (!doc || !$("start").hidden || e.target.matches?.("input,textarea")) return; const files = [...e.clipboardData.files], text = e.clipboardData.getData("text/plain"); e.preventDefault();
  if (files.length) return takeFiles(files); if (/^\s*(<\?xml|<svg)/.test(text)) return attempt(placeSvg)(text); if (text === "Ahhbode Vector" || !text) return paste();
  attempt(async () => { const b = board(), size = textStyle.size; await newText(b.x + b.w * .1, b.y + b.h * .15 + size, b.w * .8); if (!typing) return; $("typing").value = text; await retype(typing, { text }); })();
});
addEventListener("dragover", e => { if (e.dataTransfer.types.includes("Files")) e.preventDefault(); });
addEventListener("drop", e => { if (!e.dataTransfer.files.length) return; e.preventDefault(); takeFiles(e.dataTransfer.files, "place", doc && $("start").hidden && $("canvas").contains(e.target) ? toWorld(e) : undefined); });

/* ---- right click ---- */
$("canvas").addEventListener("contextmenu", e => {
  e.preventDefault(); const id = hit(e); if (id && !sel.has(meant(id).id)) { choose([meant(id).id]); draw(); }
  const items = sel.size ? [["Copy", "Ctrl+C", copy], ["Duplicate", "Ctrl+D", duplicate], ["Delete", "Del", remove], null, ["Bring to front", "Ctrl+Shift+]", () => order("front")], ["Send to back", "Ctrl+Shift+[", () => order("back")], null, ["Group", "Ctrl+G", group], ["Ungroup", "Ctrl+Shift+G", ungroup], ["Clip with the top shape", "Ctrl+7", clip], ...(picked().some(n => n.type === "text") ? [["Turn text into shapes", "Ctrl+Shift+O", textToShapes]] : [])] : [["Paste", "Ctrl+V", () => paste()], ["Select all", "Ctrl+A", chooseAll], ["Show all pages", "Ctrl+0", showAll]];
  $("menu").replaceChildren(...items.map(i => i ? el("button", { type: "button", role: "menuitem", onclick: () => { closePopups(); i[2](); } }, i[0], el("small", { textContent: i[1] })) : el("hr"))); $("menu").hidden = false; $("menu").style.left = Math.min(e.clientX, innerWidth - 270) + "px"; $("menu").style.top = Math.min(e.clientY, innerHeight - $("menu").offsetHeight - 10) + "px";
});
addEventListener("pointerdown", e => { for (const n of ["fonts", "menu"]) if (!$(n).hidden && !$(n).contains(e.target)) $(n).hidden = true; }, true);
addEventListener("resize", () => { if (doc) draw(); });

startPointer();
attempt(async () => {
  api("fonts").then(f => { fontList = f; f.byKey = {}; for (const [family, styles] of Object.entries(f.families)) for (const s of styles) f.byKey[s.key] = { family, ...s }; panelsShown = ""; if (doc) draw(); });
  if (localStorage.last) try { const r = await api("load", { key: localStorage.last }); return take(r.key, r.drawing); } catch { delete localStorage.last; }
  await openStart();
})();
