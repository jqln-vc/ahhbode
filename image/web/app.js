/* Puts the screen together: menus, options bar, tool strip, tabs, and the keys. */
import { state, onChange, commit, active, chosen, place, picked, pick, opened, here, docOf, show, redraw, changed } from "./model.js";
import { picture } from "./render.js";
import { view, begin, fit, zoomTo, pan, draw, refresh, march } from "./view.js";
import { TOOLS, STRIP, tool, settings, use, wear, faceNow, down, move, up, cancel, space, leave, endCrop, frameRatio, polyKey, transforming, endFree, freeNumbers, setFree, under, lock, transformSelection } from "./tools.js";
import { arrangePanels, aligns, showPanel, switchPanel } from "./panels.js";
import { MENUS, runKey, fillKey, proofing, pasteFile, selectionMenu, layerMenu, screenMode } from "./menus.js";
import { SHORT, create, choose, take, projects, list, openProject, exportAs, touch, close, loose, storeAll } from "./files.js";
import { nothing, duplicate, addMask, inverse, modify, discard, cutLayer } from "./commands.js";
import { writing, end, pressText, warpText } from "./write.js";
import { tabs } from "./tabs.js";
import { unit, pixelsIn, length, lengthText, share, unitPull, onUnit } from "./units.js";
import { barFields, follow } from "./typepanel.js";
import { pair, swatch, swap, usual } from "./color.js";
import { printer } from "/shared/files/color.js";
import { $, el, icon, button, choice, check, pull, mini, dialog, menu, menubar, shutMenu, say, hex, unhex } from "./ui.js";
import { erase, fillAll, MORE } from "./tools.js";
import { pickBrush, brushButton } from "./brushes.js";
import { operate, arrangePath, lineOf, isSvg, pasteSvg, heldAs } from "./paths.js";

/* ---------- top ---------- */
menubar($("menus"), MENUS);
$("home").onclick = async () => { await storeAll(); try { const answer = await fetch("/api/home", { method: "POST" }); if (!answer.ok) throw 0; } catch { say("Open the start page with the Ahhbode shortcut."); } };
$("export").onclick = exportAs; $("openFile").onclick = () => choose(); $("newFile").onclick = create; $("allFiles").onclick = projects;

/** Edit, Preferences, Interface. */
function looks() {
  const T = window.themes, root = document.documentElement;
  dialog("Interface", () => {
    const box = el("div"), any = (value, work) => el("label", { class: "any", title: "Any color" }, el("input", { type: "color", value, "aria-label": "Any color", oninput: e => work(e.target.value), onchange: () => show() }));
    const paints = key => [el("div", { class: "swatches" }, Object.entries(T.PAINT).map(([c, name]) => el("button", { type: "button", title: name, "aria-label": name, style: `background:${c}`, "aria-pressed": String(T.look[key] === c), onclick: () => { T.set({ [key]: c }); show(); } })), any(T.look[key], c => T.set({ [key]: c })))];
    const show = () => box.replaceChildren(el("h3", {}, "Brightness"), choice({ dark: "Dark", light: "Light" }, root.dataset.theme, m => T.setMode(m), "Brightness"), el("h3", {}, "Layout"), choice(T.LAYOUTS, T.look.layout, layout => { T.set({ layout }); show(); }, "Layout"), el("small", {}, "Studio is arranged as in Photoshop. Cards has the same places, with round panels."), el("h3", {}, "Icons"), choice(T.ICONS, T.look.icons, icons => T.set({ icons }), "Icons"),
      el("h3", {}, "Color"), el("div", { class: "swatches" }, Object.entries(T.WALLS).map(([key, [name, w]]) => el("button", { type: "button", title: name, "aria-label": name, style: `background:${key === "blue" || key === "mist" ? `linear-gradient(135deg,${w[root.dataset.theme]},#2ba7ab)` : key === "studio" ? "linear-gradient(135deg,#f0f0f0 50%,#323232 50%)" : w[root.dataset.theme]}`, "aria-pressed": String(T.look.wall === key), onclick: () => { T.set({ wall: key }); show(); } })), any(T.look.own, c => T.set({ wall: "own", own: c }))), el("h3", {}, "Panels"), choice(T.PANELS, T.look.panels, panels => T.set({ panels }), "Panels"),
      T.look.layout === "cards" ? el("h3", {}, "Pattern") : "", T.look.layout === "cards" ? el("div", { class: "patterns" }, Object.entries(T.PATTERNS).map(([key, name]) => { const i = el("i", { "data-pattern": key }); return el("button", { type: "button", "aria-pressed": String(T.look.pattern === key), onclick: () => { T.set({ pattern: key }); show(); } }, i, name); })) : "",
      el("h3", {}, "Main buttons"), ...paints("button"), el("h3", {}, "What is switched on"), ...paints("tab"), el("div", { class: "row end" }, el("button", { type: "button", class: "plain", onclick: () => { T.set({ ...T.USUAL }); show(); } }, "Back to the usual look")));
    show(); return box;
  }, { class: "looks" });
}
document.addEventListener("looks", looks);

/* ---------- tool strip ---------- */
const lastFace = new Map(STRIP.filter(Boolean).map(p => [p, p.faces[0]])), nameOf = (face, key) => face[1] + (key ? ` (${key.toUpperCase()})` : "");
function flyout(b, place) { menu({ x: b.getBoundingClientRect().right + 2, y: b.getBoundingClientRect().top - 2 }, place.faces.map(f => [f[1], () => wear(f), place.key.toUpperCase(), true, f === faceNow()])); }
function strip() {
  const now = faceNow(), mine = STRIP.find(p => p?.faces.includes(now)); if (mine) lastFace.set(mine, now);
  if (!$("tools").children.length) {
    $("tools").append(...STRIP.map(p => {
      if (!p) return el("hr"); let timer = null, held = false; const b = el("button", { type: "button", class: "icon named" + (p.faces.length > 1 ? " more" : "") });
      b.addEventListener("pointerdown", e => { held = false; if (p.faces.length > 1 && !e.button) timer = setTimeout(() => { held = true; flyout(b, p); }, 350); }); for (const end of ["pointerup", "pointerleave"]) b.addEventListener(end, () => clearTimeout(timer));
      b.addEventListener("click", e => { if (held) return; if (e.altKey) return cycle(p); wear(lastFace.get(p)); }); b.addEventListener("contextmenu", e => { e.preventDefault(); if (p.faces.length > 1) flyout(b, p); }); b.place = p; return b;
    }), pair(), button("screen", "Change screen mode (F)", () => screenMode(), {}, "Screen"));
  }
  for (const b of $("tools").children) if (b.place) { const f = lastFace.get(b.place), title = nameOf(f, b.place.key); if (b.title !== title) { b.title = title; b.setAttribute("aria-label", f[1]); b.replaceChildren(icon(f[2]), el("span", {}, f[1].replace(/ Tool$/, ""))); } b.dataset.tool = f[0]; b.setAttribute("aria-pressed", String(b.place === mine)); }
}
const cycle = p => { const i = p.faces.indexOf(lastFace.get(p)), next = p.faces[(i + 1) % p.faces.length]; wear(p.faces.includes(faceNow()) ? next : lastFace.get(p)); };

/* ---------- options bar ---------- */
let sizeBox = null, hardBox = null, opacityBox = null;
const bar = () => el("i", { class: "bar" }), yesNo = (no, yes, what) => [el("span", { class: "gap" }), button("ban", `Cancel ${what} (Esc)`, no), button("check", `Commit ${what} (Enter)`, yes)];
function transformBar() {
  const n = freeNumbers(), { b, job } = transforming(), box = !!job?.selection, kept = lock(), one = (label, key, spec, code) => mini(label, spec, n[key], v => setFree({ [key]: v }), undefined, code);
  // the outline of a selection has a length, layers are in percent until a unit is chosen
  const both = (key, other) => mini(key.toUpperCase() + ":", box ? [.01, 3e6 / b[key], 100, .1] : [-1000, 1000, 100, .1], n[key], v => setFree(kept.kept ? { [key]: v, [other]: v } : { [key]: v }), undefined, share(b[key], box));
  const boxes = { x: one("X:", "x", [-20000, 20000, 0, .5], length), y: one("Y:", "y", [-20000, 20000, 0, .5], length), w: both("w", "h"), h: both("h", "w"), a: one("Angle:", "a", [-180, 180, 0, .1, "°"]) };
  const link = button("lock", "Maintain aspect ratio", () => { kept.kept = !kept.kept; link.setAttribute("aria-pressed", String(kept.kept)); }, { "aria-pressed": String(kept.kept), class: "icon small" });
  transformBar.show = () => { if (!transforming()) return; const now = freeNumbers(); for (const [k, b] of Object.entries(boxes)) if (!b.contains(document.activeElement)) b.show(box && "wh".includes(k) ? Math.abs(now[k]) : now[k]); };
  const units = onUnit(unitPull(!box), () => transformBar.show());
  return [icon("size"), bar(), boxes.x, boxes.y, bar(), boxes.w, link, boxes.h, units, bar(), boxes.a, ...yesNo(() => endFree(false), () => endFree(true), "transform")];
}
document.addEventListener("transform", () => transformBar.show?.());
let barFor = null; // whether the options bar was built for typing
const textBar = () => { barFor = !!writing(); return [...barFields(bar), button("panels", "Toggle the Character and Paragraph panels", () => switchPanel("character")), button("warp", "Create warped text", warpText, active()?.kind === "text" ? {} : { disabled: true }), ...(writing() ? yesNo(() => end(false), () => end(true), "edits") : [])]; };
/** Fill and stroke: of the chosen shape layer, and of the next one. */
function shapeBar() {
  const s = settings.shape, node = active()?.kind === "shape" ? active() : null; if (!node && (tool.id === "node" || settings[tool.id].mode === "path")) return []; if (tool.id !== "node" && settings[tool.id].mode === "pixels") return [bar(), swatch("Color", state.color, c => { state.color = c; document.dispatchEvent(new Event("color")); })];
  const l = node?.line, now = node ? { filled: l?.fillEnabled !== false, lined: !!l?.strokeEnabled, line: hex(l?.content?.color || { r: 0, g: 0, b: 0 }), width: l?.lineWidth?.value ?? s.width, place: l?.lineAlignment || s.place, fill: node.paint?.type === "color" ? hex(node.paint.color) : null } : { ...s, fill: state.color };
  const set = more => { Object.assign(now, more); Object.assign(s, { filled: now.filled, lined: now.lined, line: now.line, width: now.width, place: now.place }); if (node) { node.line = { ...lineOf(unhex(now.line), now.width, now.place), ...l, strokeEnabled: now.lined, fillEnabled: now.filled, lineWidth: { value: now.width, units: "Pixels" }, lineAlignment: now.place, content: { type: "color", color: unhex(now.line) } }; redraw(node); changed("live"); } }, done = () => { if (node) commit("Shape Appearance"); };
  const bare = box => { box.firstChild.remove(); return box; };
  return [bar(), check("Fill:", now.filled, v => { set({ filled: v }); done(); }), now.fill && bare(swatch("Fill color", now.fill, c => { if (node) { node.paint = { type: "color", color: unhex(c) }; redraw(node); changed("live"); } else { state.color = c; document.dispatchEvent(new Event("color")); } }, done)), check("Stroke:", now.lined, v => { set({ lined: v }); done(); }), bare(swatch("Stroke color", now.line, c => set({ line: c }), done)), mini("Width:", [.1, 500, 3, .1, " px"], now.width, v => set({ width: v }), done), pull([["inside", "Inside"], ["center", "Center"], ["outside", "Outside"]], now.place, v => { set({ place: v }); done(); }, "Stroke position"), bar()].filter(Boolean);
}
const penButton = (key, sign, name) => { const s = settings[tool.id], b = button(sign, name, () => { s[key] = !s[key]; b.setAttribute("aria-pressed", String(s[key])); document.dispatchEvent(new Event("sized")); }, { "aria-pressed": String(!!s[key]) }); return b; };
/** Marquee: a free box, a fixed ratio, or a fixed size. */
function styleBar() {
  const s = settings.marquee, size = s.style === "size", [w, h] = size ? ["w", "h"] : ["rw", "rh"], again = () => { options(); refresh(); };
  const long = key => s[key] * pixelsIn(s.unit), turn = () => { const v = [long("w"), long("h")]; s.unit = unit(); [s.w, s.h] = v.map(x => x / pixelsIn()); }; // kept in its unit, so that 5 cm stay 5 cm in a picture with another resolution
  const one = (label, key) => size ? mini(label, [1, 30000, 400, 1], long(key), v => { turn(); s[key] = v / pixelsIn(); }, undefined, length) : mini(label, [.01, 1000, 1, .01], s[key], v => { s[key] = v; });
  return [bar(), pull([["normal", "Normal"], ["ratio", "Fixed Ratio"], ["size", "Fixed Size"]], s.style, v => { s.style = v; again(); }, "Style"), ...(s.style === "normal" ? [] : [one("Width:", w), button("swap", "Swap width and height", () => { [s[w], s[h]] = [s[h], s[w]]; again(); }, { class: "icon small" }), one("Height:", h)]),
    ...(size ? [unitPull(false, () => { turn(); again(); })] : [])];
}
function options() {
  const t = TOOLS[tool.id], s = settings[tool.id], face = faceNow(), out = []; sizeBox = hardBox = opacityBox = null; strip(); if (t.paint) out.push(brushButton(), button("panels", "Toggle the Brush Settings panel (F5)", () => switchPanel("tips")), bar());
  $("hint").textContent = transforming() ? "Drag to move, the corners to resize, outside to turn. Shift keeps the proportions. Enter applies, Esc cancels." : t.hint; if (!state.doc) return $("options").replaceChildren();
  if (transforming()) return $("options").replaceChildren(...transformBar());
  for (const [key, field] of Object.entries(t.fields)) {
    const bucket = tool.id === "fill" && s.kind === "bucket"; if (tool.id === "fill" && ["tolerance", "near", "all"].includes(key) !== bucket || key === "thick" && s.shape !== "line") continue; if (tool.id === "pen" && !({ pen: ["mode", "how", "auto", "band"], free: ["mode", "how", "fit"] }[s.face] || []).includes(key)) continue;
    if (key === "how" && ["pen", "shape"].includes(tool.id)) out.push(pull(Object.entries(field), s.how, v => { if (!operate(v)) s.how = v; }, "Path operations"));
    else if (key === "how") out.push(choice(field, s[key], v => { s[key] = v; }, "Selection"), bar());
    else if (!Array.isArray(field)) out.push(key === "kind" ? choice(field, s[key], v => { s[key] = v; strip(); }, "Kind") : pull(Object.entries(field), s[key], v => { s[key] = v; if (tool.id === "crop") frameRatio(); if (key === "mode") options(); }, { range: "Range", mode: TOOLS[tool.id].paint ? "Mode" : "Pick tool mode" }[key] || "Ratio"));
    else if (typeof field[0] === "boolean") out.push(check(field[1], s[key], v => { s[key] = v; refresh(); }));
    else { const turned = key === "soft", box = mini(field[0] + ":", [field[1], field[2], turned ? 100 - field[3] : field[3], field[4], field[5]], turned ? 100 - s[key] : s[key], v => { s[key] = turned ? 100 - v : v; refresh(); if (["size", "soft"].includes(key)) document.dispatchEvent(new Event("sized")); }); if (key === "size") sizeBox = box; if (turned) hardBox = box; if (["opacity", "strength"].includes(key)) opacityBox = [box, key]; out.push(box); }
    if (t.paint && ["opacity", "strength"].includes(key)) out.push(penButton("byOpacity", "penOpacity", "Pen pressure controls opacity")); if (t.paint && key === "soft") out.push(penButton("bySize", "penSize", "Pen pressure controls size"));
  }
  if (tool.id === "marquee" && ["box", "ellipse"].includes(s.shape)) out.push(...styleBar());
  if (tool.id === "move") out.push(bar(), aligns());
  if (tool.id === "crop") out.push(...yesNo(() => endCrop(false), () => endCrop(true), "crop"));
  if (tool.id === "text") out.push(...textBar());
  if (tool.id === "pen" && ["pen", "free"].includes(s.face) || tool.id === "shape" || tool.id === "node") out.push(...shapeBar());
  if (tool.id === "node") out.push(pull([["", "Path Operations"], ...Object.entries(TOOLS.pen.fields.how).slice(1)], "", v => { if (v && !operate(v)) say("Choose a path first."); options(); }, "Path operations"), pull([["", "Path Arrangement"], ["front", "Bring Shape To Front"], ["up", "Bring Shape Forward"], ["down", "Send Shape Backward"], ["back", "Send Shape To Back"]], "", v => { if (v) arrangePath(v); options(); }, "Path arrangement"));
  if (tool.id === "fill") out.unshift(swatch(s.kind !== "bucket" ? "From" : "Fill", state.color, c => { state.color = c; document.dispatchEvent(new Event("color")); }), ...(s.kind !== "bucket" ? [swatch("To", state.second, c => { state.second = c; document.dispatchEvent(new Event("color")); })] : []), bar());
  if (["hand", "zoom"].includes(tool.id)) out.push(el("button", { type: "button", class: "plain", onclick: () => zoomTo(1 / view.dpr) }, "100%"), el("button", { type: "button", class: "plain", onclick: () => fit(true) }, "Fit Screen"));
  $("options").replaceChildren(el("span", { class: "face", title: face?.[1] }, icon(face?.[2] || "move")), bar(), ...out); if (tool.id === "text") follow();
}
document.addEventListener("tool", () => { options(); selection(); }); document.addEventListener("brush", options); document.addEventListener("sized", () => document.querySelector(".tipnow")?.replaceWith(brushButton())); document.addEventListener("writing", () => { if (tool.id === "text" && barFor !== !!writing()) options(); }); document.addEventListener("color", () => { if (["shape", "fill"].includes(tool.id) && !document.querySelector(".picking") && !$("color").contains(document.activeElement)) options(); });

/** The bar that follows a selection. */
function selection() {
  const one = (name, sign, work, hint) => el("button", { type: "button", title: hint, onclick: work }, icon(sign), el("span", {}, name)); $("selection").hidden = !state.sel || tool.id === "crop" || !!transforming();
  if (!$("selection").children.length) $("selection").append(one("Erase", "eraser", () => erase(), "Delete"), one("Fill", "fill", () => fillAll(state.color), "Fill with the foreground color (Alt Backspace)"), one("Mask", "mask", addMask, "Add layer mask"), one("New layer", "copy", duplicate, "Layer via copy (Ctrl J)"), one("Inverse", "invert", inverse, "Ctrl Shift I"), one("Resize", "size", transformSelection, "Transform Selection: change the size of the selection, not of the picture"), one("Feather", "blur", () => modify("feather"), "Shift F6"), one("Deselect", "x", nothing, "Ctrl D"));
}

/* ---------- tabs and the line below ---------- */
function row() { tabs(); if (document.activeElement !== $("zoomText")) $("zoomText").value = state.doc ? `${Math.round(view.zoom * view.dpr * 1000) / 10}%` : ""; }
document.addEventListener("zoom", row);
function sizeLine() { const { doc } = state; $("size").textContent = doc ? `${lengthText(doc.width)} × ${lengthText(doc.height)} (${Math.round(doc.dpi)} ppi)` : ""; $("size").title = doc ? `${doc.width} × ${doc.height} px` : ""; }
document.addEventListener("unit", sizeLine);
$("zoomText").addEventListener("change", () => { const v = parseFloat($("zoomText").value); if (v > 0) zoomTo(v / 100 / view.dpr); $("zoomText").blur(); row(); }); $("zoomText").addEventListener("focus", () => $("zoomText").select()); $("zoomText").addEventListener("keydown", e => { if (e.key === "Enter") $("zoomText").blur(); });

/* ---------- the picture ---------- */
const over = $("over");
over.addEventListener("pointerdown", e => { if (!state.doc || e.button > 1) return; if (writing()) { if (e.button || pressText(e)) return; e.preventDefault(); return end(true); } document.activeElement?.blur?.(); over.setPointerCapture(e.pointerId); e.preventDefault(); down(e); });
over.addEventListener("pointermove", move); over.addEventListener("pointerup", up); over.addEventListener("pointercancel", () => cancel()); over.addEventListener("pointerleave", leave);
over.addEventListener("dblclick", () => { if (transforming()) endFree(true); else if (tool.id === "crop") endCrop(true); else if (tool.id === "marquee") polyKey("enter"); else if (tool.id === "move" && active()?.kind === "text") document.dispatchEvent(new CustomEvent("write")); });
over.addEventListener("contextmenu", e => {
  e.preventDefault(); if (!state.doc || writing()) return; const at = { x: e.clientX, y: e.clientY }, t = TOOLS[tool.id];
  if (transforming()) return menu(at, [...MENUS.Edit().find(i => i?.[0] === "Transform")[1]]);
  if (t.paint) return pickBrush(at);
  if (["marquee", "wand"].includes(tool.id) && state.sel) return menu(at, selectionMenu());
  if (tool.id === "zoom" || tool.id === "hand") return menu(at, MENUS.View().slice(4, 7));
  const r = over.getBoundingClientRect(), x = (e.clientX - r.left - view.x) / view.zoom, y = (e.clientY - r.top - view.y) / view.zoom, hit = under(x, y); menu(at, [...(hit && !state.picked.includes(hit.id) ? [[`Select ${hit.name}`, () => pick(hit.id)], null] : []), ...layerMenu()]);
});
$("stage").addEventListener("wheel", e => { if (!state.doc) return; e.preventDefault(); const r = over.getBoundingClientRect(); if (e.altKey || e.ctrlKey || e.metaKey) zoomTo(view.zoom * Math.exp(-(e.deltaY || e.deltaX) * (Math.abs(e.deltaY || e.deltaX) > 40 ? .0022 : .012)), e.clientX - r.left, e.clientY - r.top); else pan(e.shiftKey ? -e.deltaY : -e.deltaX, e.shiftKey ? 0 : -e.deltaY); }, { passive: false });
addEventListener("dragover", e => { if ([...e.dataTransfer.types].includes("Files")) { e.preventDefault(); document.body.classList.add("dropping"); } });
addEventListener("dragleave", e => { if (!e.relatedTarget) document.body.classList.remove("dropping"); });
addEventListener("drop", e => { const files = [...e.dataTransfer.files]; document.body.classList.remove("dropping"); if (!files.length) return; e.preventDefault(); take(files, !!state.doc && $("stage").contains(e.target)); }); // on the picture: a new layer. Anywhere else: a new tab
addEventListener("paste", e => { if (e.target.matches("input, textarea") || document.querySelector("dialog[open]")) return; e.preventDefault(); const text = e.clipboardData.getData("text/plain") || e.clipboardData.getData("image/svg+xml"); if (state.doc && isSvg(text)) return pasteSvg(text, heldAs(text)); pasteFile([...e.clipboardData.files].find(f => f.type.startsWith("image/"))); });

/* ---------- keys ---------- */
let nudge = null, digits = "", digitsAt = 0;
function opacity(d) {
  const now = Date.now(); digits = now - digitsAt < 600 && digits.length === 1 ? digits + d : d; digitsAt = now; const v = digits.length === 2 ? +digits || 100 : +d * 10 || 100;
  if (opacityBox) { settings[tool.id][opacityBox[1]] = Math.max(1, v); opacityBox[0].show(Math.max(1, v)); } else if (active()) { for (const n of picked()) n.opacity = v / 100; commit("Opacity Change"); }
}
addEventListener("keydown", e => {
  if (e.key === "Alt" && !e.target.matches("input, textarea")) e.preventDefault(); // otherwise Windows moves to the browser's menu
  const typing = e.target.matches("input:not([type=range]):not([type=checkbox]):not([type=color]), textarea, select"), ctrl = e.ctrlKey || e.metaKey, key = e.key.toLowerCase(), run = work => { e.preventDefault(); work(); };
  if (document.querySelector("dialog[open]") || !$("wait").hidden) return;
  if (typing) { if (ctrl && ["s", "o", "n", "p", "w"].includes(key)) { end(true); runKey(e); } return; }
  if (transforming() && !["control", "alt", "shift", " "].includes(key)) { if (key === "enter") return run(() => endFree(true)); if (key === "escape" || ctrl && key === "z") return run(() => endFree(false)); if (key.startsWith("arrow")) return run(() => { const d = e.shiftKey ? 10 : 1, n = freeNumbers(); setFree({ x: n.x + ({ arrowleft: -d, arrowright: d }[key] || 0), y: n.y + ({ arrowup: -d, arrowdown: d }[key] || 0) }); }); if (!ctrl) return; endFree(true); }
  if (fillKey(e) || runKey(e) || !state.doc) return; if (ctrl) return;
  if (key === " ") { e.preventDefault(); return space(true); }
  if (key === "tab" && !e.target.closest(".group, #options, #top, .menu")) return run(() => { document.body.classList.toggle(e.shiftKey ? "nopanels" : "bare"); });
  if (key === "escape") { if (!cancel()) if (tool.id === "crop") endCrop(false); else polyKey("escape"); return; }
  if (key === "enter") { if (tool.id === "crop") run(() => endCrop(true)); else if (polyKey(key)) e.preventDefault(); return; }
  if (key === "delete" || key === "backspace") return run(() => { if (polyKey(key)) return; if (state.sel) erase(); else discard(); });
  if (key.startsWith("arrow") && !e.target.closest(".group, .tabs, .menu") && e.target.type !== "range") {
    const d = e.shiftKey ? 10 : 1, [x, y] = { arrowleft: [-d, 0], arrowright: [d, 0], arrowup: [0, -d], arrowdown: [0, d] }[key];
    if (MORE[tool.id]?.nudge?.(x, y)) return e.preventDefault();
    if (state.sel && ["marquee", "wand"].includes(tool.id)) return run(() => { const c = document.createElement("canvas"); c.width = state.doc.width; c.height = state.doc.height; c.getContext("2d").drawImage(state.sel, x, y); state.sel = c; march(); clearTimeout(nudge); nudge = setTimeout(() => commit("Move Selection", "sel"), 350); });
    if (tool.id === "move") return run(() => { if (chosen().some(n => n.locked)) return say("This layer is locked."); for (const n of chosen()) place(n, [1, 0, 0, 1, x, y]); draw(); clearTimeout(nudge); nudge = setTimeout(() => commit("Nudge"), 350); });
  }
  if (e.altKey) return;
  if (/^[0-9]$/.test(key) && !e.shiftKey) return run(() => opacity(key));
  if (key === "x") return run(swap); if (key === "d") return run(usual);
  const smaller = e.code === "BracketLeft" || key === "[", larger = e.code === "BracketRight" || key === "]";
  if ((smaller || larger) && sizeBox) return run(() => { const s = settings[tool.id], f = TOOLS[tool.id].fields.size; if (e.shiftKey) { s.soft = Math.max(0, Math.min(100, s.soft + (larger ? -25 : 25))); hardBox.show(100 - s.soft); } else { s.size = Math.max(f[1], Math.min(f[2], Math.round(larger ? s.size * 1.15 + 1 : s.size / 1.15 - 1))); sizeBox.show(s.size); } refresh(); document.dispatchEvent(new Event("sized")); });
  const letter = /^[a-z]$/.test(key) ? key : e.code.startsWith("Key") ? e.code.slice(3).toLowerCase() : "", p = letter && STRIP.find(q => q?.key === letter); if (p) run(() => e.shiftKey ? cycle(p) : wear(lastFace.get(p)));
});
addEventListener("keyup", e => { if (e.key === " ") space(false); }); addEventListener("blur", () => space(false));

/* ---------- start ---------- */
let inkOf = null;
async function print() { // the colors of the paper, only when they are needed
  const { doc } = state; if (!proofing()) return; const profile = doc.keep?.colorMode === 4 ? doc.keep.imageResources?.iccProfile : null, key = profile || "usual";
  if (inkOf !== key) { inkOf = key; view.ink = null; view.ink = await printer(profile); draw(); }
}
document.addEventListener("proof", () => { print(); draw(); });
async function recent() { const all = await list().catch(() => []); $("recentTitle").hidden = !all.length; $("recent").replaceChildren(...all.slice(0, 12).map(p => el("button", { type: "button", class: "card face", onclick: () => openProject(p) }, p.small ? el("img", { src: `/api/projects/${p.id}/small.jpg?${p.saved}`, alt: "" }) : el("span", { class: "blank" }), el("b", {}, p.name), el("small", {}, `${p.width} × ${p.height}`)))); }
onChange(what => {
  if (what === "live") return; const { doc } = state, had = document.body.classList.contains("open"); document.body.classList.toggle("open", !!doc); row(); $("export").disabled = !doc; document.title = doc ? `${doc.name}, Ahhbode Image` : "Ahhbode Image"; if (what === "tabs") return;
  if (!doc) { $("size").textContent = ""; selection(); options(); for (const id of ["paths", "layers", "properties", "history", "character", "paragraph"]) $(id).replaceChildren(); return recent(); }
  print(); sizeLine(); selection(); if (!had || what === "doc") options(); else if (["shape", "pen", "node"].includes(tool.id) && !$("options").contains(document.activeElement)) options();
});
begin(); options(); draw(); arrangePanels(); space(false); recent();
window.ahhbode = { state, view, picture, commit, pick, take, tool, use, settings, opened, close, showPanel }; // for tests, and for trying things in the console
