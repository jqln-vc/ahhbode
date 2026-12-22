"use strict";
/* The frame around the drawing: menus and their keys, tool strip, open drawings, docked panels, rulers, status line.
   MENUS is the one list of commands. The menus, the keys, and the list of shortcuts all come from it. */

/* ---- menus ---- */
const item = (name, key, run, more = {}) => ({ name, key, run, ...more });
/** Entries: a line (null), or { name, key, run, on: a check mark, off: cannot be used now, sub: more entries }. */
function MENUS() {
  const none = !doc, empty = none || !sel.size, nodes = none ? [] : picked(), has = f => nodes.some(f), all = none ? [] : [...walk(doc.layers)], kinds = nodes.flatMap(n => [...walk([n])]), text = kinds.some(n => n.type === "text"), path = kinds.some(n => n.type === "path"), one = nodes.length === 1 && nodes[0];
  const panel = id => item(DOCK[id].title, DOCK[id].key || "", () => togglePanel(id), { on: panelOpen(id) });
  return {
    File: [item("New...", "Ctrl+N", newDialog), item("Open...", "Ctrl+O", () => pickFiles("open")), item("Home", "", openStart), null, item("Close", "Ctrl+W", () => closeDoc(current), { off: none }), item("Save", "Ctrl+S", saveAgain, { off: none }), item("Save As...", "Ctrl+Shift+S", () => openSave(["ai", "pdf", "svg"]), { off: none }), null,
      item("Place...", "Ctrl+Shift+P", () => pickFiles("place"), { off: none }), null, item("Export", "", null, { off: none, sub: [item("Export As...", "Ctrl+Alt+Shift+W", () => openSave(), {}), item("Selection as PNG", "", exportSelection, { off: empty })] }), null,
      item("Document Setup...", "Ctrl+Alt+P", setupDialog, { off: none }), item("Document Color Mode", "", null, { off: none, sub: Object.entries(MODES).map(([k, n]) => item(n, "", () => commit({ ...doc, mode: k }), { on: doc?.mode === k })) }), null, item("Print...", "Ctrl+P", printIt, { off: none })],
    Edit: [item("Undo", "Ctrl+Z", undo, { off: !past.length }), item("Redo", "Ctrl+Shift+Z", redo, { off: !future.length }), null, item("Cut", "Ctrl+X", () => { copy(); remove(); }, { off: empty }), item("Copy", "Ctrl+C", copy, { off: empty }), item("Paste", "Ctrl+V", () => pasteText(null), { off: none, native: true }), item("Paste in Front", "Ctrl+F", () => paste("front"), { off: none }), item("Paste in Back", "Ctrl+B", () => paste("back"), { off: none }), item("Paste in Place", "Ctrl+Shift+V", () => pasteText(null, true), { off: none, native: true }), item("Clear", "Delete", remove, { off: empty, shown: true }), null,
      item("Units", "", null, { sub: Object.entries(UNIT_NAMES).map(([k, n]) => item(n, "", () => setUnit(k), { on: unit.name === k })) }), item("Keyboard Shortcuts...", "Ctrl+Alt+Shift+K", keysDialog)],
    Object: [item("Transform", "", null, { off: empty, sub: [item("Transform Again", "Ctrl+D", transformAgain, { off: empty }), null, item("Move...", "Ctrl+Shift+M", moveDialog), item("Rotate...", "", rotateDialog), item("Reflect...", "", reflectDialog), item("Scale...", "", scaleDialog)] }),
      item("Arrange", "", null, { off: empty, sub: [item("Bring to Front", "Ctrl+Shift+]", () => order("front")), item("Bring Forward", "Ctrl+]", () => order("up")), item("Send Backward", "Ctrl+[", () => order("down")), item("Send to Back", "Ctrl+Shift+[", () => order("back"))] }), null,
      item("Group", "Ctrl+G", group, { off: empty }), item("Ungroup", "Ctrl+Shift+G", ungroup, { off: !has(n => n.type === "group") }), item("Lock", "Ctrl+2", lockThem, { off: empty }), item("Unlock All", "Ctrl+Alt+2", unlockAll, { off: !all.some(n => n.locked && n.type !== "layer") }), item("Hide", "Ctrl+3", hideThem, { off: empty }), item("Show All", "Ctrl+Alt+3", unhideAll, { off: !all.some(n => n.visible === false && n.type !== "layer") }), null,
      item("Expand Appearance", "", expandBrush, { off: !kinds.some(n => n.brush) }), item("Path", "", null, { off: !path, sub: [item("Join", "Ctrl+J", joinEnds), item("Average...", "Ctrl+Alt+J", averageDialog), null, item("Outline Stroke", "", outlineStroke), item("Offset Path...", "", offsetDialog), item("Reverse Path Direction", "", reverseThem), null, item("Simplify...", "", simplifyDialog), item("Add Anchor Points", "", morePoints), null, item("Divide Objects Below", "", divideBelow), item("Split Into Grid...", "", gridDialog), null, item("Clean Up...", "", cleanDialog)] }),
      item("Pathfinder", "", null, { off: kinds.filter(n => n.type === "path").length < 2, sub: [item("Unite", "", () => combine("unite")), item("Minus Front", "", () => combine("minus")), item("Intersect", "", () => combine("intersect")), item("Exclude", "", () => combine("exclude")), null, ...PARTING.map(([, n, way]) => item(n, "", () => pathfinder(way)))] }),
      item("Image Trace", "", null, { off: !kinds.some(n => n.type === "image") && !tracedOne()?.trace, sub: [item("Make", "", () => traceIt(kinds.find(n => n.type === "image"), { preset: "auto" }), { off: !kinds.some(n => n.type === "image") }), item("Expand", "", expandTrace, { off: !tracedOne()?.trace }), item("Release", "", releaseTrace, { off: !tracedOne()?.trace }), item("Options...", "", () => showPanel("trace"))] }),
      item("Clipping Mask", "", null, { off: empty, sub: [item("Make", "Ctrl+7", clip), item("Release", "Ctrl+Alt+7", () => releaseClip(), { off: !has(n => n.clip) })] }), item("Compound Path", "", null, { off: !path, sub: [item("Make", "Ctrl+8", () => compound(true)), item("Release", "Ctrl+Alt+Shift+8", () => compound(false))] }), null,
      item("Artboards", "", null, { off: none, sub: [item("New Artboard", "", () => addPage(false)), item("Duplicate Artboard", "", () => addPage(true)), item("Delete Artboard", "", removePage), null, item("Fit to Artwork Bounds", "", () => fitBoard(false)), item("Fit to Selected Art", "", () => fitBoard(true), { off: empty })] })],
    Type: [item("Font...", "", () => { showPanel("character"); $("right").querySelector(".fontname")?.click(); }, { off: none }), item("Size", "", null, { off: none, sub: [6, 7, 8, 9, 10, 11, 12, 14, 18, 21, 24, 36, 48, 60, 72].map(v => item(`${v} pt`, "", () => setTextSize(v), { on: textStyle.size === v })) }), null,
      item("Create Outlines", "Ctrl+Shift+O", textToShapes, { off: !text }), item("Join Lines into One Text", "", joinTexts, { off: kinds.filter(n => n.type === "text").length < 2 }), item(one?.wrap ? "Convert to Point Type" : "Convert to Area Type", "", () => retype(one.id, one.wrap ? { wrap: undefined } : { wrap: r3(Math.max(boxOf(one)[2] - boxOf(one)[0], 20) / scaleOf(one.m) + 2) }), { off: one?.type !== "text" }), null,
      item("Change Case", "", null, { off: !text, sub: [["UPPERCASE", t => t.toLocaleUpperCase()], ["lowercase", t => t.toLocaleLowerCase()], ["Title Case", t => t.toLocaleLowerCase().replace(/(^|[\s(])(\p{L})/gu, (_, a, b) => a + b.toLocaleUpperCase())], ["Sentence case", t => t.toLocaleLowerCase().replace(/(^|[.!?]\s+|\n)(\p{L})/gu, (_, a, b) => a + b.toLocaleUpperCase())]].map(([n, f]) => item(n, "", () => { for (const t of kinds) if (t.type === "text") retype(t.id, { text: f(t.text) }); })) })],
    Select: [item("All", "Ctrl+A", chooseAll, { off: none }), item("Deselect", "Ctrl+Shift+A", () => { choose([]); inside = null; draw(); }, { off: none }), item("Inverse", "", invert, { off: none }), null, item("Same", "", null, { off: empty, sub: [["Appearance", n => [n.fill, n.stroke, n.stroke && n.width, n.opacity ?? 1]], ["Fill Color", n => n.fill], ["Stroke Color", n => n.stroke], ["Stroke Weight", n => n.stroke && (n.width || 1)], ["Opacity", n => n.opacity ?? 1], ["Font", n => n.font?.name || n.font?.key]].map(([n, f]) => item(n, "", () => selectSame(f))) }),
      item("Object", "", null, { off: none, sub: [["All Text", n => n.type === "text"], ["All Images", n => n.type === "image"], ["All Paths", n => n.type === "path"], ["Clipping Masks", n => n.clip]].map(([n, f]) => item(n, "", () => selectAll(f))) })],
    View: [item(outlineView ? "Preview" : "Outline", "Ctrl+Y", () => { outlineView = !outlineView; draw(); }), null, item("Zoom In", "Ctrl++", () => zoomTo(view.z * 1.5)), item("Zoom Out", "Ctrl+-", () => zoomTo(view.z / 1.5)), item("Fit Artboard in Window", "Ctrl+0", () => showBoard(), { off: none }), item("Fit All in Window", "Ctrl+Alt+0", showAll, { off: none }), item("Actual Size", "Ctrl+1", () => zoomTo(1), { off: none }), null,
      item(edges ? "Hide Edges" : "Show Edges", "Ctrl+H", () => { edges = !edges; draw(); }), item(boundingBox ? "Hide Bounding Box" : "Show Bounding Box", "Ctrl+Shift+B", () => { boundingBox = !boundingBox; draw(); }), null,
      item(rulers ? "Hide Rulers" : "Show Rulers", "Ctrl+R", () => { rulers = !rulers; keepFrame(); draw(); }), item("Guides", "", null, { sub: [item(guidesShown ? "Hide Guides" : "Show Guides", "Ctrl+;", () => { guidesShown = !guidesShown; draw(); }), item(guidesLocked ? "Unlock Guides" : "Lock Guides", "Ctrl+Alt+;", () => { guidesLocked = !guidesLocked; draw(); }), item("Clear Guides", "", () => commit({ ...doc, guides: [] }), { off: !doc?.guides?.length })] }),
      item("Smart Guides", "Ctrl+U", () => { snap = !snap; draw(); }, { on: snap }), item("Margins, Columns, and Bleed", "", () => { showLines = !showLines; draw(); }, { on: showLines })],
    Window: [item("Workspace", "", null, { sub: [...Object.keys(SPACES).map(k => item(k, "", () => setSpace(k), { on: space2 === k })), null, item("Reset " + space2, "", () => setSpace(space2))] }), item("Icons", "", null, { sub: Object.entries(ICONS).map(([k, n]) => item(n, "", () => setLook({ icons: k }, $("themes").hidden), { on: chosen.icons === k })) }), item("Theme...", "", () => setTimeout(openThemes)), null,
      item("Control", "", () => { controlBar = !controlBar; keepFrame(); draw(); }, { on: controlBar }), item("Toolbar, Two Columns", "", () => { wideTools = !wideTools; keepFrame(); draw(); }, { on: wideTools }), null, ...Object.keys(DOCK).sort((a, b) => DOCK[a].title.localeCompare(DOCK[b].title)).map(panel), ...(docs.length ? [null, ...docs.map(d => item(d === current ? doc.name : d.doc.name, "", () => showDoc(d), { on: d === current }))] : [])],
    Help: [item("Keyboard Shortcuts...", "", keysDialog), item("About Ahhbode Vector", "", () => askYes("Ahhbode Vector", "Draws, lays out pages, and prepares them for print. It runs on your own computer and keeps everything in its folder. What others made for it is listed in THIRD_PARTY.txt.", "OK", () => {}))],
  };
}
let menuOpen = null;
function buildMenus() {
  $("menus").replaceChildren(...Object.keys(MENUS()).map(name => { const b = el("button", { type: "button", role: "menuitem", textContent: name, ariaHasPopup: "true" }); b.onpointerdown = e => { e.preventDefault(); menuOpen === name ? closePopups() : openMenu(name, b); }; b.onclick = e => { if (!e.detail) openMenu(name, b, true); }; b.onpointerenter = () => { if (menuOpen && menuOpen !== name) openMenu(name, b); }; return b; }));
}
function openMenu(name, b, first) { const r = b.getBoundingClientRect(); showMenu(MENUS()[name], r.left, r.bottom, { first, back: b }); menuOpen = name; for (const x of $("menus").children) x.classList.toggle("opened", x === b); }
/** A list of commands at a place on the screen. Arrow keys move through it. */
function showMenu(items, x, y, { first, back } = {}) {
  closePopups(); const m = $("menu"); let sub = null;
  const build = (box, list, level) => box.replaceChildren(...list.map(i => {
    if (!i) return el("hr");
    const b = el("button", { type: "button", role: "menuitem", disabled: !!i.off }, el("i", { textContent: i.on ? "✓" : "" }), el("span", { textContent: i.name }), el("small", { textContent: i.sub ? "▸" : i.key || "" }));
    const open = go => { sub?.remove(); sub = null; if (!i.sub || i.off) return; sub = el("div", { className: "popup menu sub", role: "menu" }); build(sub, i.sub, 1); m.after(sub); const r = b.getBoundingClientRect(); sub.style.left = (r.right + sub.offsetWidth > innerWidth ? r.left - sub.offsetWidth : r.right - 2) + "px"; sub.style.top = clamp(r.top - 5, 4, Math.max(4, innerHeight - sub.offsetHeight - 4)) + "px"; if (go) sub.querySelector("button:not(:disabled)")?.focus(); };
    if (!level) b.onpointerenter = () => open(false); b.onclick = () => i.sub ? open(true) : (closePopups(), i.run());
    b.onkeydown = e => { const row = [...b.parentNode.querySelectorAll("button:not(:disabled)")], at0 = row.indexOf(b); if (e.key === "ArrowDown" || e.key === "ArrowUp") row[(at0 + (e.key === "ArrowDown" ? 1 : -1) + row.length) % row.length].focus(); else if (e.key === "ArrowRight" && i.sub) open(true); else if (e.key === "ArrowLeft" && level) { sub?.remove(); sub = null; m.querySelector("button")?.focus(); } else if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && menuOpen) { const all = [...$("menus").children], n = all[(all.findIndex(q => q.textContent === menuOpen) + (e.key === "ArrowRight" ? 1 : -1) + all.length) % all.length]; openMenu(n.textContent, n, true); } else if (e.key === "Escape") { closePopups(); back?.focus(); } else return; e.preventDefault(); e.stopPropagation(); };
    return b;
  }));
  build(m, items, 0); m.classList.add("menu"); m.hidden = false; m.style.left = clamp(x, 2, innerWidth - m.offsetWidth - 4) + "px"; m.style.top = clamp(y, 2, Math.max(2, innerHeight - m.offsetHeight - 4)) + "px"; if (first) m.querySelector("button:not(:disabled)")?.focus();
}

/* ---- keys: the menus and the tools say which ---- */
/** "Ctrl+Shift+G" for a key press, whatever the keyboard writes with Shift or Alt held. */
function keyName(e) {
  let k = e.key; const c = e.code || "";
  if (/^Key[A-Z]$/.test(c) && !/^[a-z]$/i.test(k)) k = c[3]; else if (/^Digit\d$/.test(c) && (e.ctrlKey || e.metaKey)) k = c[5]; else k = { "}": "]", "{": "[", ":": ";", "=": "+", "_": "-", "|": "\\" }[k] || k;
  return (e.ctrlKey || e.metaKey ? "Ctrl+" : "") + (e.altKey ? "Alt+" : "") + (e.shiftKey ? "Shift+" : "") + (k.length === 1 ? k.toUpperCase() : k);
}
function* commands() { for (const list of Object.values(MENUS())) for (const i of list) if (i) { if (i.sub) { for (const x of i.sub) if (x) yield i.off ? { ...x, off: true } : x; } else yield i; } }
const command = name => { for (const i of commands()) if (i.key === name && !i.shown) return i; return null; };

/* ---- the tool strip ---- */
const T = (id, name, key, pic = id) => ({ id, name, key, pic });
/** Each row is one place in the strip. Tools that share a place open with a long press or a right click. */
const TOOLBOX = [[T("select", "Selection Tool", "V")], [T("points", "Direct Selection Tool", "A")], "", [T("pen", "Pen Tool", "P"), T("addpoint", "Add Anchor Point Tool", "+", "pen-plus"), T("delpoint", "Delete Anchor Point Tool", "-", "pen-minus"), T("convert", "Anchor Point Tool", "Shift+C", "anchor")], [T("curvature", "Curvature Tool", "Shift+~")], [T("text", "Type Tool", "T")], [T("line", "Line Segment Tool", "\\")],
  [T("rect", "Rectangle Tool", "M"), T("round", "Rounded Rectangle Tool", ""), T("ellipse", "Ellipse Tool", "L"), T("polygon", "Polygon Tool", ""), T("star", "Star Tool", "")], [T("brush", "Paintbrush Tool", "B"), T("blob", "Blob Brush Tool", "Shift+B")], [T("free", "Pencil Tool", "N"), T("smooth", "Smooth Tool", ""), T("patheraser", "Path Eraser Tool", "")], [T("eraser", "Eraser Tool", "Shift+E"), T("scissors", "Scissors Tool", "C"), T("knife", "Knife", "")], "", [T("rotate", "Rotate Tool", "R", "turn"), T("reflect", "Reflect Tool", "O", "flip-x")], [T("scale", "Scale Tool", "S")], [T("builder", "Shape Builder Tool", "Shift+M")], "",
  [T("gradient", "Gradient Tool", "G")], [T("dropper", "Eyedropper Tool", "I")], "", [T("page", "Artboard Tool", "Shift+O")], [T("hand", "Hand Tool", "H")], [T("zoom", "Zoom Tool", "Z")]];
const TOOL_KEYS = Object.fromEntries(TOOLBOX.flat().filter(t => t?.key).map(t => [t.key, t.id])), TOOL_NAMES = Object.fromEntries(TOOLBOX.flat().filter(Boolean).map(t => [t.id, t.name]));
TOOL_KEYS["Shift++"] = "addpoint"; TOOL_KEYS["Shift+`"] = "curvature";
const front = {}; // the tool that shows for a shared place
let shownTools = "";
function drawTools() {
  const row = TOOLBOX.findIndex(r => r && r.some(t => t.id === tool)); front[row] = tool;
  const look = [value2("fill"), value2("stroke")], now = JSON.stringify([tool, front, look, colorOf, wideTools, chosen.icons]); if (now === shownTools) return; shownTools = now;
  const out = [el("button", { type: "button", className: "columns", title: wideTools ? "One column" : "Two columns", ariaLabel: wideTools ? "One column" : "Two columns", textContent: wideTools ? "«" : "»", onclick: () => { wideTools = !wideTools; keepFrame(); draw(); } })];
  TOOLBOX.forEach((r, i) => {
    if (!r) return out.push(el("hr")); const t = r.find(x => x.id === front[i]) || r[0], b = el("button", { type: "button", className: "toolbtn" + (r.length > 1 ? " more" : ""), title: t.name + (t.key ? ` (${t.key})` : ""), ariaLabel: t.name }, icon(t.pic), el("span", { textContent: t.name.replace(/ Tool$/, "") })); b.dataset.tool = t.id; b.setAttribute("aria-pressed", t.id === tool);
    let hold = 0; const list = () => { const q = b.getBoundingClientRect(); showMenu(r.map(x => item(x.name, x.key, () => setTool(x.id), { on: x.id === t.id })), q.right + 2, q.top); };
    b.onclick = () => { if (!hold2) setTool(t.id); hold2 = false; }; let hold2 = false; if (r.length > 1) { b.onpointerdown = () => { hold = setTimeout(() => { hold2 = true; list(); }, 350); }; b.onpointerup = b.onpointerleave = () => clearTimeout(hold); } b.oncontextmenu = e => { e.preventDefault(); clearTimeout(hold); if (r.length > 1) list(); };
    b.ondblclick = () => ({ rotate: rotateDialog, reflect: reflectDialog, scale: scaleDialog, hand: () => showBoard(), zoom: () => zoomTo(1), free: () => showPanel("properties"), brush: () => showPanel("brushes"), blob: tipDialog, eraser: tipDialog, page: () => showPanel("properties") })[t.id]?.(); out.push(b);
  });
  const chip = (which, p) => { const c = el("button", { type: "button", className: `chip ${which}${p === null ? " none" : p === undefined ? " mixed" : ""}`, title: which === "fill" ? "Fill (X)" : "Stroke (X)", ariaLabel: which === "fill" ? "Fill" : "Stroke", onclick: () => { colorOf = which; showPanel("color"); } }); c.style.setProperty("--p", showPaint(p) || "#fff"); if (colorOf === which) c.classList.add("on"); return c; };
  out.push(el("hr"), el("div", { className: "chips" }, chip("fill", look[0]), chip("stroke", look[1]), el("button", { type: "button", className: "mini swap", title: "Swap Fill and Stroke (Shift+X)", ariaLabel: "Swap Fill and Stroke", onclick: swapColors }, icon("swap")), el("button", { type: "button", className: "mini usual", title: "Default Fill and Stroke (D)", ariaLabel: "Default Fill and Stroke", onclick: usualColors })),
    el("div", { className: "kinds" }, ...[["Color (,)", "solid", ","], ["Gradient (.)", "linear", "."], ["None (/)", "none", "/"]].map(([t, k, key2]) => el("button", { type: "button", className: "mini " + k, title: t, ariaLabel: t, onclick: () => paintKind(key2) }))));
  $("left").replaceChildren(...out);
}
/** Fill or stroke of the selection, or of what is drawn next. */
const value2 = which => { const nodes = picked().flatMap(n => [...walk([n])]).filter(n => !n.children && n.type !== "image"); return nodes.length ? common(nodes, n => n[which] || null) : style[which] || null; };
const black = () => doc?.mode === "cmyk" ? { rgb: inkToScreen([0, 0, 0, 1]), cmyk: [0, 0, 0, 1] } : { rgb: "#000000" }, white = () => doc?.mode === "cmyk" ? { rgb: "#ffffff", cmyk: [0, 0, 0, 0] } : { rgb: "#ffffff" };
function usualColors() { restyle({ fill: white(), stroke: black(), width: 1 }); }
function paintKind(k) {
  const now = value2(colorOf), plain = now?.kind ? strip(now.stops[0]) : now || lastPaint || black(); if (now && !now.kind) lastPaint = now;
  restyle({ [colorOf]: k === "/" ? null : k === "," ? plain : now?.kind ? now : { kind: "linear", stops: [{ at: 0, ...white() }, { at: 1, ...black() }], rgb: "#ffffff" } }); showPanel(k === "." ? "gradient" : "color");
}
let lastPaint = null;

/* ---- open drawings ---- */
let docs = [], current = null;
/** Keeps undo and the view of a drawing while another one is shown. */
function stash() { if (current && doc) Object.assign(current, { key, doc, past, future, view: { ...view }, boardId, layerId, dirty }); }
function enter(k, drawing) {
  stash(); const old = k && docs.find(d => d.key === k);
  if (old) Object.assign(old, { doc: drawing }); else docs.push({ key: k, doc: drawing, kept: null }); current = old || docs[docs.length - 1];
}
const showDoc = attempt(async d => {
  if (d === current) { $("start").hidden = true; return; } if (typing) stopTyping(); if (dirty) await save(); if (current) current.key = key;
  stash(); current = d; show2(d.key, d.doc); past = d.past || []; future = d.future || []; boardId = d.boardId || boardId; layerId = d.layerId || null; if (d.view) Object.assign(view, d.view); draw();
});
const closeDoc = attempt(async d => {
  if (d === current && dirty) await save(); const i = docs.indexOf(d); docs.splice(i, 1); if (d !== current) return draw();
  current = null; if (docs.length) return showDoc(docs[Math.min(i, docs.length - 1)]); doc = null; key = null; delete localStorage.last; $("docs").replaceChildren(); shownDocs = ""; $("start").hidden = true; openStart();
});
let shownDocs = "";
function drawDocs() {
  if (!current) return; current.doc = doc; current.key = key; if (current.kept === null) current.kept = doc;
  const text = d => `${d.doc.name || "Untitled"}${d.kept && d.kept !== d.doc ? "*" : ""}` + (d === current ? ` @ ${Math.round(view.z * 100)} % (${{ rgb: "RGB", cmyk: "CMYK", grey: "Grayscale" }[doc.mode || "rgb"]}/${outlineView ? "Outline" : "Preview"})` : ""), now = docs.map(text).join("|") + docs.indexOf(current); if (now === shownDocs) return; shownDocs = now;
  $("docs").replaceChildren(...docs.map(d => { const b = el("div", { className: "doctab", role: "tab", tabIndex: 0, title: "Double-click to change the name", onclick: () => showDoc(d), ondblclick: () => ask("Name of the drawing", d.doc.name, v => { if (v && d === current) commit({ ...doc, name: v }); }), onkeydown: e => { if (e.key === "Enter" && e.target === b) showDoc(d); }, onauxclick: e => { if (e.button === 1) closeDoc(d); } }, el("button", { type: "button", className: "mini", title: "Close (Ctrl+W)", ariaLabel: "Close", onclick: e => { e.stopPropagation(); closeDoc(d); } }, icon("close")), el("span", { textContent: text(d) })); b.setAttribute("aria-selected", d === current); return b; }));
}

/* ---- docked panels ---- */
const SPACES = {
  Studio: { icons: "small", bar: true, groups: [["color", "swatches", "brushes", "stroke"], ["properties", "layers", "artboards"]] },
  "Page Layout": { icons: "small", bar: true, groups: [["artboards", "layers"], ["character", "paragraph"], ["properties", "swatches", "color"]] },
  Simple: { icons: "large", bar: false, groups: [["properties", "layers", "artboards"]] },
};
const HOME_OF = [["color", "swatches", "gradient", "stroke", "brushes"], ["align", "pathfinder", "transform"], ["character", "paragraph"], ["properties", "layers", "artboards"], ["trace"]], ROOMY = ["properties", "layers", "artboards"];
let space2 = "Studio", dock = [], wideTools = false, controlBar = true, rulers = true;
const fromSpace = k => SPACES[k].groups.map(tabs => ({ tabs: [...tabs], now: tabs[0], fold: false }));
function setSpace(k) { space2 = k; dock = fromSpace(k); controlBar = SPACES[k].bar; wideTools = false; panelsShown = ""; keepFrame(); setLook({ icons: SPACES[k].icons }, $("themes").hidden); }
function keepFrame() { localStorage.frame = JSON.stringify({ space2, dock, wideTools, controlBar, rulers }); }
function loadFrame() {
  dock = fromSpace(space2);
  try { const f = JSON.parse(localStorage.frame || "null"); if (!f || !SPACES[f.space2]) return; const good = f.dock.map(g => ({ tabs: g.tabs.filter(t => DOCK[t]), now: g.now, fold: !!g.fold })).filter(g => g.tabs.length); for (const g of good) if (!g.tabs.includes(g.now)) g.now = g.tabs[0]; ({ space2, wideTools, controlBar, rulers } = f); dock = good; } catch { /* the usual frame */ }
}
const groupOf = id => dock.find(g => g.tabs.includes(id)), panelOpen = id => { const g = groupOf(id); return !!g && g.now === id && !g.fold; };
/** Brings a panel to the front, and into the dock if it is not there. */
function showPanel(id) {
  document.body.removeAttribute("data-alone"); document.body.removeAttribute("data-nopanels"); let g = groupOf(id);
  if (!g) { const home = HOME_OF.find(h => h.includes(id)); g = { tabs: ROOMY.includes(id) ? [id] : [...home].filter(t => !groupOf(t)), now: id, fold: false }; ROOMY.includes(id) ? dock.push(g) : dock.splice(Math.max(dock.findIndex(x => ROOMY.includes(x.now)), 0), 0, g); }
  g.now = id; g.fold = false; panelsShown = ""; keepFrame(); if (doc) drawPanels();
}
function togglePanel(id) { if (!panelOpen(id)) return showPanel(id); const g = groupOf(id); HOME_OF[0].includes(id) || ROOMY.includes(id) ? g.fold = true : dock.splice(dock.indexOf(g), 1); panelsShown = ""; keepFrame(); draw(); }
function drawDock() {
  const kept = new Map([...$("right").querySelectorAll("[data-panel]")].map(n => [n.dataset.panel, (n.querySelector(".rows") || n).scrollTop])), active = document.activeElement, was = $("right").contains(active) && active.matches("input,select") && active.ariaLabel;
  $("right").replaceChildren(...dock.map(g => {
    const strip2 = el("div", { className: "tabs", role: "tablist" }, ...g.tabs.map(t => { const b = el("button", { type: "button", role: "tab", textContent: DOCK[t].title, title: DOCK[t].title + (DOCK[t].key ? ` (${DOCK[t].key})` : ""), onclick: () => { if (g.now === t) g.fold = !g.fold; else { g.now = t; g.fold = false; } panelsShown = ""; keepFrame(); draw(); } }); b.dataset.tab = t; b.setAttribute("aria-selected", g.now === t); return b; }),
      el("button", { type: "button", className: "mini shut", title: "Close this group. The Window menu brings it back.", ariaLabel: "Close this group", onclick: () => { dock.splice(dock.indexOf(g), 1); panelsShown = ""; keepFrame(); draw(); } }, icon("close")));
    const body = el("div", { className: "pane" }); body.dataset.panel = g.now; if (!g.fold) body.append(...DOCK[g.now].make());
    return el("section", { className: "group" + (g.fold ? " fold" : ROOMY.includes(g.now) ? " roomy" : "") }, strip2, ...(g.fold ? [] : [body]));
  }));
  for (const n of $("right").querySelectorAll("[data-panel]")) if (kept.get(n.dataset.panel)) (n.querySelector(".rows") || n).scrollTop = kept.get(n.dataset.panel);
  if (was) { const i = [...$("right").querySelectorAll("input,select")].find(x => x.ariaLabel === was); i?.focus({ preventScroll: true }); }
}

/* ---- rulers and guides ---- */
let guidesShown = true, guidesLocked = false, outlineView = false, edges = true, boundingBox = true;
function drawRulers() {
  $("stage").toggleAttribute("data-rulers", rulers); if (!rulers || !doc) return;
  const css = getComputedStyle($("stage")), ink = css.getPropertyValue("--quiet"), b = board(), sharp = devicePixelRatio || 1, u = unit.size * view.z, steps = [.1, .2, .5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000], step = steps.find(s => s * u >= 46) || 10000, parts2 = step * u > 90 ? 10 : 5;
  for (const [id, way] of [["rulerX", 0], ["rulerY", 1]]) {
    const c = $(id), long = way ? c.clientHeight : c.clientWidth, w = way ? 18 : long, h = way ? long : 18; if (c.width !== Math.round(w * sharp) || c.height !== Math.round(h * sharp)) { c.width = Math.round(w * sharp); c.height = Math.round(h * sharp); }
    const g = c.getContext("2d"); g.setTransform(sharp, 0, 0, sharp, 0, 0); g.clearRect(0, 0, w, h); g.strokeStyle = g.fillStyle = ink; g.globalAlpha = .85; g.lineWidth = 1; g.font = "9px " + css.fontFamily; g.beginPath();
    const zero = (way ? view.y + b.y * view.z : view.x + b.x * view.z) - 18, first = Math.floor(-zero / u / step) * step;
    for (let v = first; zero + v * u < long; v += step) for (let k = 0; k < parts2; k++) { const p = Math.round(zero + (v + k * step / parts2) * u) + .5; if (way) { g.moveTo(k ? k * 2 === parts2 ? 11 : 14 : 0, p); g.lineTo(18, p); } else { g.moveTo(p, k ? k * 2 === parts2 ? 11 : 14 : 0); g.lineTo(p, 18); } }
    g.stroke(); for (let v = first; zero + v * u < long; v += step) { const t = String(Math.round(Math.abs(v) * 10) / 10), p = Math.round(zero + v * u); if (way) [...t].forEach((d, i) => g.fillText(d, 3, p + 9 + i * 8.5)); else g.fillText(t, p + 3, 9); }
  }
}
/** Pulls a guide, a new one out of a ruler or one that is there. Dropped on the ruler, it goes away. */
function pullGuide(way, index, e) {
  const before = doc, list = doc.guides || [], other = list.filter((_, i) => i !== index), step = unit.name === "mm" ? mm(.5) : 1; let next = before;
  const go = ev => { const r = $("canvas").getBoundingClientRect(), p = toWorld(ev), out = way === "x" ? ev.clientX < r.left + 18 : ev.clientY < r.top + 18, b = board(), zero = way === "x" ? b.x : b.y, v = p[way === "x" ? 0 : 1]; next = { ...before, guides: out ? other : [...other, [way, r3(ev.shiftKey ? zero + Math.round((v - zero) / step) * step : v)]] }; doc = next; guidesShown = true; draw(); };
  const stop = () => { removeEventListener("pointermove", go); removeEventListener("pointerup", stop); doc = before; if (next !== before) commit(next, "", before); }; addEventListener("pointermove", go); addEventListener("pointerup", stop); e.preventDefault();
}

/** Where the pointer is, as a thin line in both rulers. */
function markRulers(e) { const r = $("stage").getBoundingClientRect(); $("stage").style.setProperty("--mx", e.clientX - r.left + "px"); $("stage").style.setProperty("--my", e.clientY - r.top + "px"); }

/* ---- the status line ---- */
let shownStatus = "";
function drawStatus() {
  const i = doc.artboards.indexOf(board()), total = doc.artboards.length; $("help").textContent = `${TOOL_NAMES[tool]}. ${HELP[tool] || ""}`;
  const now = [i, total].join(); if (now === shownStatus) return; shownStatus = now;
  const go = (pic, title, n) => { const b = el("button", { type: "button", className: "mini", title, ariaLabel: title, disabled: n < 0 || n >= total || n === i, onclick: () => showBoard(doc.artboards[n]) }, icon(pic)); return b; };
  $("boardNav").replaceChildren(go("first", "First artboard", 0), go("prev", "Previous artboard", i - 1), pickOne(Object.fromEntries(doc.artboards.map((_, k) => [k, k + 1])), String(i), k => showBoard(doc.artboards[+k]), "Artboard"), go("next", "Next artboard", i + 1), go("last", "Last artboard", total - 1));
}
/** Everything around the drawing. Called with every change. */
function drawFrame() {
  Object.assign(document.body.dataset, { bar: controlBar ? "on" : "off", tools: wideTools ? "two" : "one" }); $("art").classList.toggle("outline", outlineView);
  drawTools(); drawDocs(); drawStatus(); drawRulers();
}
