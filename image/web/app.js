/* Puts the screen together: the bar at the top, the tools, their settings, and the keys. */
import { state, onChange, commit, undo, redo, canUndo, canRedo, invertSelection, soften, resize, turn, crop, active, place, chosen, layer, insert, tight, copy, pick, select, selectionFrom } from "./model.js";
import { picture } from "./render.js";
import { view, begin, fit, zoomTo, pan, draw, refresh } from "./view.js";
import { TOOLS, tool, settings, use, down, move, up, cancel, space, leave, erase, fillAll, endCrop, frameRatio } from "./tools.js";
import { properties, layers, duplicate, merge, group, ungroup, discard, addMask } from "./panels.js";
import { MODES, create, choose, take, projects, list, last, save, store, touch, post } from "./files.js";
import { printer } from "/shared/files/color.js";
import { $, el, icon, button, slider, choice, toggle, pull, dialog, menu, say } from "./ui.js";

/* ---------- top ---------- */
$("home").onclick = async () => { await store(); try { const answer = await fetch("/api/home", { method: "POST" }); if (!answer.ok) throw 0; } catch { say("Open the start page with the Ahhbode shortcut."); } };
$("projects").onclick = projects; $("export").onclick = save; $("openFile").onclick = () => choose(); $("newFile").onclick = create;
const back = button("undo", "Undo (Ctrl Z)", () => { const what = undo(); if (what) say(`Undone: ${what}`); }, {}, "Undo"), forth = button("redo", "Redo (Ctrl Shift Z)", redo, {}, "Redo");
const ICONS = Object.keys(window.themes.ICONS), wide = () => document.body.classList.toggle("wide");
$("buttons").append(button("theme", "Colors of the app", looks, {}, "Colors"), button("panels", "Icons, small icons, or words", () => { const T = window.themes, icons = ICONS[(ICONS.indexOf(T.look.icons) + 1) % 3]; T.set({ icons }); say(`${T.ICONS[icons]}. Ctrl \\ hides all panels.`); }, {}, "Icons"), back, forth);
$("name").onchange = () => { state.doc.name = $("name").value.trim() || "Untitled"; $("name").value = state.doc.name; touch(); };
$("pictureMenu").onclick = e => menu(e.currentTarget, [["Size and colors", sizing], ["Turn left", () => { turn(-1); commit("Turn", "doc-size"); fit(); }], ["Turn right", () => { turn(1); commit("Turn", "doc-size"); fit(); }], null, ["Add a picture", () => choose(true)], ["Open another file", () => choose(), "Ctrl O"], ["New picture", create]]);

function looks() {
  const T = window.themes;
  dialog("Colors of the app", () => {
    const box = el("div"), root = document.documentElement, paints = key => [el("div", { class: "swatches" }, Object.entries(T.PAINT).map(([c, name]) => el("button", { type: "button", title: name, "aria-label": name, style: `background:${c}`, "aria-pressed": String(T.look[key] === c), onclick: () => { T.set({ [key]: c }); show(); } })), any(T.look[key], c => T.set({ [key]: c })))];
    const any = (value, work) => el("label", { class: "any", title: "Any color" }, el("input", { type: "color", value, "aria-label": "Any color", oninput: e => work(e.target.value), onchange: () => show() }));
    const show = () => box.replaceChildren(choice({ light: "Light", dark: "Dark" }, root.dataset.theme, m => T.setMode(m), "Brightness"), el("h3", {}, "Panels"), choice(T.PANELS, T.look.panels, panels => T.set({ panels }), "Panels"), el("h3", {}, "Icons"), choice(T.ICONS, T.look.icons, icons => T.set({ icons }), "Icons"),
      el("h3", {}, "Background"), el("div", { class: "swatches" }, Object.entries(T.WALLS).map(([key, [name, w]]) => el("button", { type: "button", title: name, "aria-label": name, style: `background:${key === "blue" || key === "mist" ? `linear-gradient(135deg,${w[root.dataset.theme]},#2ba7ab)` : w[root.dataset.theme]}`, "aria-pressed": String(T.look.wall === key), onclick: () => { T.set({ wall: key }); show(); } })), any(T.look.own, c => T.set({ wall: "own", own: c }))),
      el("h3", {}, "Pattern"), el("div", { class: "patterns" }, Object.entries(T.PATTERNS).map(([key, name]) => { const i = el("i", { "data-pattern": key }); return el("button", { type: "button", "aria-pressed": String(T.look.pattern === key), onclick: () => { T.set({ pattern: key }); show(); } }, i, name); })),
      el("h3", {}, "Main buttons"), ...paints("button"), el("h3", {}, "What is switched on"), ...paints("tab"), el("button", { type: "button", class: "text", onclick: () => { T.set({ ...T.USUAL }); show(); } }, "Back to the usual look"));
    show(); return box;
  }, { class: "looks" });
}

/** Size in pixels and on paper, and the kind of colors. */
async function sizing() {
  const { doc } = state, s = { w: doc.width, h: doc.height, dpi: Math.round(doc.dpi * 100) / 100, mode: doc.mode, how: "scale", same: true };
  const good = await dialog("Size and colors", close => {
    const number = (label, value, work) => { const i = el("input", { type: "number", min: 1, max: 16384, value, "aria-label": label }); i.addEventListener("input", () => work(+i.value)); return i; }, k = doc.width / doc.height, paper = el("small");
    const w = number("Width", s.w, v => { s.w = v; if (s.same && s.how === "scale") h.value = s.h = Math.round(v / k); show(); }), h = number("Height", s.h, v => { s.h = v; if (s.same && s.how === "scale") w.value = s.w = Math.round(v * k); show(); }), dpi = number("Pixels per inch", s.dpi, v => { s.dpi = v; show(); });
    const show = () => { paper.textContent = `${(s.w / s.dpi * 2.54).toFixed(1)} × ${(s.h / s.dpi * 2.54).toFixed(1)} cm when printed. ${s.dpi < 200 ? "For print, 300 pixels per inch look sharp." : ""}`; }; show();
    return [el("h3", {}, "Colors"), choice(MODES, s.mode, v => { s.mode = v; }, "Colors"), el("small", {}, "With CMYK the screen shows how the print will look, on coated paper. Your colors stay in the project, so you can go back."), el("h3", {}, "Size"), choice({ scale: "Resize the picture", room: "Only change the space around it" }, s.how, v => { s.how = v; }, "What changes"),
      el("div", { class: "fields" }, el("label", {}, "Width", w), el("label", {}, "Height", h), el("label", {}, "Pixels per inch", dpi)), paper, toggle("Keep the shape", true, v => { s.same = v; }), el("div", { class: "row end" }, el("button", { type: "button", class: "primary", autofocus: true, onclick: () => close(true) }, "Apply"))];
  });
  if (!good || !(s.w >= 1 && s.h >= 1 && s.dpi >= 1)) return;
  s.w = Math.min(16384, Math.round(s.w)); s.h = Math.min(16384, Math.round(s.h));
  const other = s.w !== doc.width || s.h !== doc.height;
  if (other) if (s.how === "scale") resize(s.w, s.h); else crop(Math.round((doc.width - s.w) / 2), Math.round((doc.height - s.h) / 2), s.w, s.h);
  if (!other && s.mode === doc.mode && s.dpi === doc.dpi) return;
  doc.dpi = s.dpi; doc.mode = s.mode; commit("Size and colors", "doc-size"); if (other) fit();
}

/* ---------- tools and their settings ---------- */
for (const [id, t] of Object.entries(TOOLS)) $("tools").append(...(["brush", "fill", "picker"].includes(id) ? [el("hr")] : []), button(id, `${t.name} (${t.key.toUpperCase()})`, () => use(id), { "data-tool": id }, t.word));
const colors = el("div", { class: "colors" }), first = el("input", { type: "color", "aria-label": "First color", title: "First color" }), second = el("input", { type: "color", "aria-label": "Second color", title: "Second color" });
colors.append(first, second, button("swap", "Swap the colors (X)", () => { [state.color, state.second] = [state.second, state.color]; showColors(); })); $("tools").append(colors);
const showColors = () => { first.value = state.color; second.value = state.second; }; first.oninput = () => { state.color = first.value; }; second.oninput = () => { state.second = second.value; }; document.addEventListener("color", showColors); showColors();
let sizeBox = null;
function options() {
  const t = TOOLS[tool.id], s = settings[tool.id], out = [el("b", {}, t.name)]; sizeBox = null;
  for (const b of $("tools").querySelectorAll("[data-tool]")) b.setAttribute("aria-pressed", String(b.dataset.tool === tool.id));
  $("hint").textContent = t.hint;
  for (const [key, field] of Object.entries(t.fields)) {
    if (key === "tolerance" && tool.id === "fill" && s.kind !== "bucket" || key === "fade" && s.kind === "bucket" || key === "thick" && s.shape !== "line" || key === "range" && !s.kind) continue;
    if (!Array.isArray(field)) out.push(Object.keys(field).length > 5 ? pull(Object.entries(field), s[key], v => { s[key] = v; if (tool.id === "crop") frameRatio(); }, "Shape") : choice(field, s[key], v => { s[key] = v; if (["fill", "shape"].includes(tool.id)) options(); }, key));
    else if (typeof field[0] === "boolean") out.push(toggle(field[1], s[key], v => { s[key] = v; }));
    else { const box = slider(field[0], [field[1], field[2], field[3], field[4], field[5]], s[key], v => { s[key] = v; refresh(); }); if (key === "size") sizeBox = box; out.push(box); }
  }
  if (tool.id === "crop") out.push(el("span", { class: "gap" }), el("button", { type: "button", class: "plain", onclick: () => endCrop(false) }, "Cancel"), el("button", { type: "button", class: "primary", onclick: () => endCrop(true) }, "Crop"));
  $("options").replaceChildren(...out);
}
function selection() {
  const one = (name, work, hint) => el("button", { type: "button", title: hint, onclick: work }, name); $("selection").hidden = !state.sel || tool.id === "crop";
  if (!$("selection").children.length) $("selection").append(one("Erase", erase, "Delete"), one("Fill", () => fillAll(state.color), "With the first color"), one("Mask", addMask, "Hide the rest without erasing it"), one("To new layer", duplicate, "Ctrl J"), one("The rest", () => { invertSelection(); commit("Turn the selection around", "sel"); }, "Ctrl Shift I"), one("Soften", () => { state.sel = soften(state.sel, 6); commit("Soften", "sel"); }, "A softer edge"), one("Deselect", nothing, "Ctrl D"));
}
const nothing = () => { if (state.sel) { state.sel = null; commit("Select nothing", "sel"); } };
document.addEventListener("tool", () => { options(); selection(); });

/* ---------- the picture ---------- */
const over = $("over");
over.addEventListener("pointerdown", e => { if (!state.doc || e.button > 1) return; document.activeElement?.blur?.(); over.setPointerCapture(e.pointerId); e.preventDefault(); down(e); });
over.addEventListener("pointermove", move); over.addEventListener("pointerup", up); over.addEventListener("pointercancel", () => cancel()); over.addEventListener("pointerleave", leave);
over.addEventListener("dblclick", () => { if (tool.id === "crop") endCrop(true); else if (tool.id === "move" && active()?.kind === "text") document.dispatchEvent(new Event("write")); });
$("stage").addEventListener("wheel", e => { if (!state.doc) return; e.preventDefault(); const r = over.getBoundingClientRect(); if (e.ctrlKey || e.metaKey) zoomTo(view.zoom * Math.exp(-e.deltaY * (Math.abs(e.deltaY) > 40 ? .0022 : .012)), e.clientX - r.left, e.clientY - r.top); else pan(e.shiftKey ? -e.deltaY : -e.deltaX, e.shiftKey ? 0 : -e.deltaY); }, { passive: false });
$("zoom").append(button("fit", "Show all (Ctrl 0)", fit), el("button", { type: "button", id: "zoomText", class: "text", title: "Full size (Ctrl 1)", onclick: () => zoomTo(1 / view.dpr) }, "100%"));
addEventListener("dragover", e => { if ([...e.dataTransfer.types].includes("Files")) { e.preventDefault(); document.body.classList.add("dropping"); } });
addEventListener("dragleave", e => { if (!e.relatedTarget) document.body.classList.remove("dropping"); });
addEventListener("drop", e => {
  const files = [...e.dataTransfer.files]; document.body.classList.remove("dropping"); if (!files.length) return; e.preventDefault();
  if (!state.doc) return take(files); menu({ x: e.clientX, y: e.clientY }, [["Add as a layer", () => take(files, true)], ["Open on its own", () => take(files)]]);
});

/* ---------- copy and paste ---------- */
let held = null;
function copyPart(cut) {
  const node = active(); if (!node?.canvas) return say("Choose a layer with a picture on it.");
  const c = copy(node.canvas), d = c.getContext("2d"); if (state.sel) { d.globalCompositeOperation = "destination-in"; d.drawImage(state.sel, -node.x, -node.y); }
  held = tight(layer({ name: node.name, canvas: c, x: node.x, y: node.y })); if (!held.canvas) { held = null; return say("Nothing of this layer is inside the selection."); }
  held.canvas.toBlob(b => navigator.clipboard?.write([new ClipboardItem({ "image/png": b })]).catch(() => { /* it stays inside the app */ }));
  if (cut) { if (state.sel) erase(); else discard(); } else say("Copied.");
}
addEventListener("paste", async e => {
  if (e.target.matches("input, textarea")) return; const file = [...e.clipboardData.files].find(f => f.type.startsWith("image/")); e.preventDefault();
  if (held && state.doc && file) { const shown = await createImageBitmap(file).catch(() => null); if (shown?.width === held.canvas.width && shown.height === held.canvas.height) { insert(layer({ name: held.name, canvas: copy(held.canvas), x: held.x, y: held.y })); return commit("Paste"); } }
  if (file) take([new File([file], "Pasted picture.png", { type: file.type })], !!state.doc);
  else if (held && state.doc) { insert(layer({ name: held.name, canvas: copy(held.canvas), x: held.x, y: held.y })); commit("Paste"); }
});

/* ---------- keys, the same as in Photoshop where it has one ---------- */
let nudge = null;
addEventListener("keydown", e => {
  const typing = e.target.matches("input:not([type=range]):not([type=checkbox]):not([type=color]), textarea, select"), ctrl = e.ctrlKey || e.metaKey, key = e.key.toLowerCase();
  if (document.querySelector("dialog[open]")) return;
  const run = work => { e.preventDefault(); work(); };
  if (ctrl && key === "s") return run(e.shiftKey ? save : async () => { if (await store()) say("Saved in this app. Export makes a file."); }); if (ctrl && key === "o") return run(() => choose());
  if (typing || !state.doc) return;
  if (ctrl && e.code === "Backslash") return run(wide);
  if (ctrl) {
    const work = { z: e.shiftKey ? redo : undo, y: redo, j: duplicate, e: merge, g: e.shiftKey ? ungroup : group, d: nothing, c: () => copyPart(false), x: () => copyPart(true), 0: fit, 1: () => zoomTo(1 / view.dpr), "+": () => zoomTo(view.zoom * 1.25), "=": () => zoomTo(view.zoom * 1.25), "-": () => zoomTo(view.zoom / 1.25),
      a: () => { select(selectionFrom(d => d.fillRect(0, 0, state.doc.width, state.doc.height))); commit("Select all", "sel"); }, i: e.shiftKey ? () => { invertSelection(); commit("Turn the selection around", "sel"); } : null }[key];
    if (work) run(work); return;
  }
  if (key === " ") { e.preventDefault(); return space(true); }
  if (key === "escape") { if (!cancel()) if (tool.id === "crop") endCrop(false); else nothing(); return; }
  if (key === "enter") { if (tool.id === "crop") run(() => endCrop(true)); return; }
  if (key === "delete" || key === "backspace") return run(state.sel ? erase : discard);
  if (key.startsWith("arrow") && !e.target.closest("#layers, .tabs") && e.target.type !== "range" && tool.id === "move") return run(() => { const d = e.shiftKey ? 10 : 1, [x, y] = { arrowleft: [-d, 0], arrowright: [d, 0], arrowup: [0, -d], arrowdown: [0, d] }[key]; for (const n of chosen()) if (!n.locked) place(n, [1, 0, 0, 1, x, y]); draw(); clearTimeout(nudge); nudge = setTimeout(() => commit("Move"), 350); });
  if (e.altKey) return;
  if (key === "x") return run(() => { [state.color, state.second] = [state.second, state.color]; showColors(); }); if (key === "d") return run(() => { state.color = "#000000"; state.second = "#ffffff"; showColors(); });
  if ((key === "[" || key === "]") && sizeBox) return run(() => { const s = settings[tool.id], f = TOOLS[tool.id].fields.size; s.size = Math.max(f[1], Math.min(f[2], Math.round(key === "]" ? s.size * 1.15 + 1 : s.size / 1.15 - 1))); sizeBox.show(s.size); refresh(); });
  const hit = Object.keys(TOOLS).find(id => TOOLS[id].key === key); if (hit) run(() => use(hit));
});
addEventListener("keyup", e => { if (e.key === " ") space(false); }); addEventListener("blur", () => space(false));

/* ---------- start ---------- */
let inkOf = null;
async function print() { // the colors of the paper, only when they are needed
  const { doc } = state; if (doc?.mode !== "cmyk") return; const profile = doc.keep?.colorMode === 4 ? doc.keep.imageResources?.iccProfile : null, key = profile || "usual";
  if (inkOf !== key) { inkOf = key; view.ink = null; view.ink = await printer(profile); draw(); }
}
onChange(what => {
  if (what === "live") return; const { doc } = state, had = document.body.classList.contains("open"); document.body.classList.toggle("open", !!doc); print();
  back.disabled = !canUndo(); forth.disabled = !canRedo(); $("export").disabled = !doc; $("name").hidden = $("pictureMenu").hidden = !doc; if (document.activeElement !== $("name")) $("name").value = doc.name; document.title = `${doc.name}, Ahhbode Image`;
  $("size").textContent = `${doc.width} × ${doc.height}, ${MODES[doc.mode]}, ${Math.round(doc.dpi)} per inch`; selection(); if (!had) options();
});
begin(); options(); draw(); properties(); layers(); space(false); back.disabled = forth.disabled = true;
(async () => { const all = await list().catch(() => []); $("recent").append(...all.slice(0, 4).map(p => el("button", { type: "button", class: "card face", onclick: () => { localStorage.imageLast = p.id; last(); } }, p.small ? el("img", { src: `/api/projects/${p.id}/small.jpg?${p.saved}`, alt: "" }) : el("span", { class: "blank" }), el("b", {}, p.name)))); })();
window.ahhbode = { state, view, picture, commit, pick, take, tool, use, settings }; // for tests, and for trying things in the console
