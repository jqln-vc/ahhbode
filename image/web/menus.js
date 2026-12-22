/* The menus, their shortcuts, and what is behind them. Names, order, and keys are those of Photoshop. */
import { state, undo, redo, canUndo, canRedo, active, chosen, picked, opened, here, show, goTo, insert, commit, layer, steps, changed, copy, tight, own, listOf } from "./model.js";
import { view, fit, zoomTo, draw, refresh } from "./view.js";
import { startFree, transformBy, erase, zoomStep, align, similar } from "./tools.js";
import { ADJUST, addAdjustment, adjustPixels, auto, filter, again } from "./adjusting.js";
import { layerStyle, copyStyle, pasteStyle, clearStyle, styleHeld, FX } from "./styles.js";
import * as C from "./commands.js";
import * as P from "./paths.js";
import { defineBrush } from "./brushes.js";
import { MODES, SHORT, create, choose, projects, list, openProject, save, exportAs, quick, print, close, take, post } from "./files.js";
import { PANELS, panelOn, switchPanel, resetPanels, ALIGNS } from "./panels.js";
import { setColor, usual, swap, pickDialog } from "./color.js";
import { fillAll } from "./tools.js";
import { chosenText, change, changePara, toBox, toPoint, plainStyle } from "./write.js";
import { el, hex, unhex, dialog, say, button } from "./ui.js";

/* ---------- copy and paste ---------- */
let held = null;
export function copyPart(cut, all) {
  if (!all && !state.sel && P.copyPath(cut)) return;
  const node = active(); let part;
  if (all) { const canvas = C.seen(); part = { name: "Layer", canvas, x: 0, y: 0 }; } else { if (!node?.canvas) return say("Choose a layer with a picture on it."); part = { name: node.name, canvas: copy(node.canvas), x: node.x, y: node.y }; }
  if (state.sel) { const d = part.canvas.getContext("2d"); d.globalCompositeOperation = "destination-in"; d.drawImage(state.sel, -part.x, -part.y); }
  held = tight(layer(part)); if (!held.canvas) { held = null; return say("The selected area of this layer is empty."); }
  const svg = all || state.sel ? "" : P.shapeText();
  held.canvas.toBlob(b => navigator.clipboard?.write([new ClipboardItem({ "image/png": b, ...(svg ? { "text/plain": new Blob([svg], { type: "text/plain" }) } : {}) })]).catch(() => { /* it stays inside the app */ }));
  if (cut) { if (state.sel) erase(undefined, null, "Cut"); else C.discard(); }
}
function pasteHeld(inPlace) {
  const node = layer({ name: `Layer ${C.count() + 1}`, canvas: copy(held.canvas), x: held.x, y: held.y }), { width, height } = state.doc, { width: w, height: h } = held.canvas;
  if (!inPlace) { let mx = width / 2, my = height / 2; if (state.sel) { const s = tight({ canvas: state.sel, x: 0, y: 0 }); mx = s.x + s.canvas.width / 2; my = s.y + s.canvas.height / 2; } else if (held.x + w > 0 && held.y + h > 0 && held.x < width && held.y < height) { mx = held.x + w / 2; my = held.y + h / 2; } node.x = Math.round(mx - w / 2); node.y = Math.round(my - h / 2); }
  insert(node); state.sel = null; commit("Paste");
}
export async function pasteFile(file) {
  if (held && state.doc && file) { const shown = await createImageBitmap(file).catch(() => null); if (shown?.width === held.canvas.width && shown.height === held.canvas.height) return pasteHeld(); }
  if (file) take([new File([file], "Pasted picture.png", { type: file.type })], !!state.doc); else if (held && state.doc) pasteHeld();
}
async function paste() { try { for (const item of await navigator.clipboard.read()) { if (state.doc && item.types.includes("text/plain")) { const text = await (await item.getType("text/plain")).text(); if (P.isSvg(text)) return P.pasteSvg(text, P.heldAs(text)); } const type = item.types.find(t => t.startsWith("image/")); if (type) return pasteFile(await item.getType(type)); } } catch { /* the browser did not allow it */ } if (held) pasteHeld(); else say("There is no picture to paste. Ctrl V also works."); }

export async function solid() { const c = await pickDialog("Color Picker (Solid Color)", state.color); if (!c) return; const node = layer({ name: "Color Fill 1", kind: "fill", paint: { type: "color", color: unhex(c) } }); if (state.sel) node.mask = { canvas: copy(state.sel), x: 0, y: 0, outside: false, on: true, linked: true }; insert(node); commit("New Color Fill Layer"); }
const spread = near => { // Select, Grow and Similar
  const { width: w, height: h } = state.doc, d = C.pixelsNow(), s = state.sel.getContext("2d").getImageData(0, 0, w, h).data, low = [255, 255, 255], high = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) if (s[i + 3] > 127 && d[i + 3]) for (let k = 0; k < 3; k++) { if (d[i + k] < low[k]) low[k] = d[i + k]; if (d[i + k] > high[k]) high[k] = d[i + k]; }
  C.spreadTo(d, s, low, high, near);
};
let screen = 0;
export function screenMode(to = (screen + 1) % 3) { screen = to; document.body.classList.toggle("bare", to > 0); document.body.classList.toggle("full", to === 2); if (to === 2) document.documentElement.requestFullscreen?.().catch(() => {}); else if (document.fullscreenElement) document.exitFullscreen(); }
document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement && screen === 2) screenMode(0); });
const T = () => window.themes, open = () => !!state.doc, has = () => !!active(), sel = () => !!state.sel, turn = a => { const r = a * Math.PI / 180, c = Math.round(Math.cos(r)), s = Math.round(Math.sin(r)); return [c, s, -s, c]; };

/* ---------- every command once: [name, keys, work, possible, ticked] ---------- */
const can = () => has() || !!P.transformJob(true);
const DO = {
  new: ["New...", "Ctrl+N", () => create()], open: ["Open...", "Ctrl+O", () => choose()], close: ["Close", "Ctrl+W", () => close(), open], closeAll: ["Close All", "Ctrl+Alt+W", async () => { for (const e of [...opened]) await close(e); }, open], save: ["Save", "Ctrl+S", () => save(), open], saveAs: ["Save As...", "Ctrl+Shift+S", () => save(true), open], revert: ["Revert", "F12", () => goTo(0), open],
  place: ["Place Embedded...", "", () => choose(true), open], quick: ["Quick Export as PNG", "", () => quick(), open], export: ["Export As...", "Ctrl+Alt+Shift+W", () => exportAs(), open], print: ["Print...", "Ctrl+P", () => print(), open], all: ["All Pictures in This App...", "", () => projects()], exportPaths: ["Paths to SVG...", "", () => P.exportPaths(), open], load: ["Make Selection from Path", "Ctrl+Enter", () => P.toSelection(), () => !!P.current()], folder: ["Finished Images Folder", "", () => post("/api/folder")],
  undo: [() => `Undo ${canUndo() ? steps().list[steps().at] : ""}`, "Ctrl+Z", () => undo(), () => canUndo()], redo: [() => `Redo ${canRedo() ? steps().list[steps().at + 1] : ""}`, "Ctrl+Shift+Z", () => redo(), () => canRedo()], last: ["Toggle Last State", "Ctrl+Alt+Z", () => { if (canRedo()) redo(); else undo(); }, () => canUndo() || canRedo()],
  cut: ["Cut", "Ctrl+X", () => copyPart(true), has], copy: ["Copy", "Ctrl+C", () => copyPart(false), has], copyAll: ["Copy Merged", "Ctrl+Shift+C", () => copyPart(false, true), open], paste: ["Paste", "", paste, open], pasteThere: ["Paste in Place", "Ctrl+Shift+V", () => held && pasteHeld(true), () => open() && !!held], clear: ["Clear", "", () => erase(), sel],
  fill: ["Fill...", "Shift+F5", () => C.fillDialog(), has], stroke: ["Stroke...", "", () => C.strokeDialog(), has], free: [() => P.transformJob(true) ? "Free Transform Path" : "Free Transform", "Ctrl+T", () => startFree(P.transformJob()), () => has() || !!P.transformJob(true)], half: ["Rotate 180°", "", () => transformBy(turn(180), "Rotate 180°", P.transformJob()), can], right: ["Rotate 90° Clockwise", "", () => transformBy(turn(90), "Rotate 90° Clockwise", P.transformJob()), can], left: ["Rotate 90° Counter Clockwise", "", () => transformBy(turn(-90), "Rotate 90° Counter Clockwise", P.transformJob()), can], flipH: ["Flip Horizontal", "", () => transformBy([-1, 0, 0, 1], "Flip Horizontal", P.transformJob()), can], flipV: ["Flip Vertical", "", () => transformBy([1, 0, 0, -1], "Flip Vertical", P.transformJob()), can],
  defineBrush: ["Define Brush Preset...", "", () => defineBrush(), open],
  prefs: ["Interface...", "Ctrl+K", () => document.dispatchEvent(new Event("looks"))],
  autoTone: ["Auto Tone", "Ctrl+Shift+L", () => auto(true), has], autoContrast: ["Auto Contrast", "Ctrl+Alt+Shift+L", () => auto(false), has], gray: ["Desaturate", "Ctrl+Shift+U", () => adjustPixels("hue/saturation", { label: "Desaturate", master: { hue: 0, saturation: -100, lightness: 0 } }), has],
  imageSize: ["Image Size...", "Ctrl+Alt+I", () => C.imageSize(), open], canvasSize: ["Canvas Size...", "Ctrl+Alt+C", () => C.canvasSize(), open], crop: ["Crop", "", () => C.cropToSelection(), sel], trim: ["Trim", "", () => C.trim(), open], reveal: ["Reveal All", "", () => C.reveal(), open],
  newLayer: ["Layer", "Ctrl+Shift+N", () => C.newLayer(), open], viaCopy: ["Layer Via Copy", "Ctrl+J", () => C.duplicate(), has], viaCut: ["Layer Via Cut", "Ctrl+Shift+J", () => C.cutLayer(), () => has() && sel()], twin: ["Duplicate Layer", "", () => { const s = state.sel; state.sel = null; C.duplicate(); state.sel = s; changed("sel"); }, has], drop: ["Delete Layer", "", () => { state.onMask = false; C.discard(); }, has], rename: ["Rename Layer...", "F2", () => import("./panels.js").then(p => p.rename(active())), has],
  clip: [() => active()?.clip ? "Release Clipping Mask" : "Create Clipping Mask", "Ctrl+Alt+G", () => C.clip(), () => has() && listOf(active().id).indexOf(active()) > 0], group: ["Group Layers", "Ctrl+G", () => C.group(), has], ungroup: ["Ungroup Layers", "Ctrl+Shift+G", () => C.ungroup(), () => !!active()?.children], hide: [() => active()?.visible === false ? "Show Layers" : "Hide Layers", "Ctrl+,", () => C.hide(), has], lock: [() => active()?.locked ? "Unlock Layers" : "Lock Layers", "Ctrl+/", () => C.lock(), has], rasterize: ["Rasterize Layer", "", () => C.rasterize(), () => has() && !["pixels", "adjustment", "group"].includes(active().kind)],
  front: ["Bring to Front", "Ctrl+Shift+]", () => C.arrange("front"), has], up: ["Bring Forward", "Ctrl+]", () => C.arrange("up"), has], down: ["Send Backward", "Ctrl+[", () => C.arrange("down"), has], back: ["Send to Back", "Ctrl+Shift+[", () => C.arrange("back"), has],
  merge: [() => picked().length > 1 ? "Merge Layers" : active()?.children ? "Merge Group" : "Merge Down", "Ctrl+E", () => C.merge(), has], mergeSeen: ["Merge Visible", "Ctrl+Shift+E", () => C.mergeSeen(), open], stamp: ["Stamp Visible to a New Layer", "Ctrl+Alt+Shift+E", () => C.stamp(), open], flat: ["Flatten Image", "", () => C.flat(), open],
  selAll: ["All", "Ctrl+A", () => C.everything(), open], selNone: ["Deselect", "Ctrl+D", () => C.nothing(), sel], reselect: ["Reselect", "Ctrl+Shift+D", () => C.reselect(), () => !sel() && !!here()?.lastSel], inverse: ["Inverse", "Ctrl+Shift+I", () => C.inverse(), sel], allLayers: ["All Layers", "Ctrl+Alt+A", () => C.allLayers(), open], expand: ["Expand...", "", () => C.modify("expand"), sel], contract: ["Contract...", "", () => C.modify("contract"), sel], feather: ["Feather...", "Shift+F6", () => C.modify("feather"), sel], grow: ["Grow", "", () => spread(true), sel], similar: ["Similar", "", () => spread(false), sel], ofLayer: ["Load Layer Pixels", "", () => C.pixelsOfLayer(), () => !!active()?.canvas],
  again: ["Last Filter", "Ctrl+Alt+F", () => filter(again()), () => has() && !!again()], blur: ["Gaussian Blur...", "", () => filter("blur"), has], sharpen: ["Unsharp Mask...", "", () => filter("sharpen"), has], noise: ["Add Noise...", "", () => filter("noise"), has], shadows: ["Shadows/Highlights...", "", () => filter("shadows"), has],
  proof: ["Proof Colors", "Ctrl+Y", () => { const { doc } = state; doc.proof = !proofing(); document.dispatchEvent(new Event("proof")); }, open, () => proofing()], zoomIn: ["Zoom In", "Ctrl++", () => zoomStep(1), open], zoomOut: ["Zoom Out", "Ctrl+-", () => zoomStep(-1), open], fit: ["Fit on Screen", "Ctrl+0", () => fit(true), open], full: ["100%", "Ctrl+1", () => zoomTo(1 / view.dpr), open], double: ["200%", "", () => zoomTo(2 / view.dpr), open],
  edges: ["Selection Edges", "Ctrl+H", () => { view.quiet = !view.quiet; refresh(); }, open, () => !view.quiet], screen: ["Next Screen Mode", "F", () => screenMode()], reset: ["Reset Studio", "", () => { T().set({ layout: "studio" }); screenMode(0); resetPanels(); }],
  bare: ["Tools and Panels", "Tab", () => document.body.classList.toggle("bare"), undefined, () => !document.body.classList.contains("bare")], nopanels: ["Panels", "Shift+Tab", () => document.body.classList.toggle("nopanels"), undefined, () => !document.body.classList.contains("nopanels")],
  keys: ["Keyboard Shortcuts...", "", () => shortcuts()], about: ["About Ahhbode Image", "", () => dialog("About Ahhbode Image", closing => [el("p", {}, "Opens and saves Photoshop files, opens Illustrator and PDF files, and runs on this computer only."), el("p", {}, "Your pictures are kept in the app's own folder. The licenses of the parts it uses are in THIRD_PARTY.txt."), el("div", { class: "row end" }, el("button", { type: "button", class: "primary", onclick: () => closing() }, "OK"))])],
};
export const proofing = () => { const { doc } = state; return doc ? doc.mode === "cmyk" ? doc.proof !== false : doc.mode === "rgb" && doc.proof === true : false; };
const ADJUST_KEYS = { levels: "Ctrl+L", curves: "Ctrl+M", "hue/saturation": "Ctrl+U", "color balance": "Ctrl+B", "black & white": "Ctrl+Alt+Shift+B", invert: "Ctrl+I" };
for (const [type, a] of Object.entries(ADJUST)) DO["pixels " + type] = [a.name + (type === "invert" ? "" : "..."), ADJUST_KEYS[type] || "", () => type === "invert" && state.onMask && active()?.mask ? C.invertMask() : adjustPixels(type), has];
for (const [name, title] of Object.entries(PANELS)) DO["panel " + name] = [title, { tips: "F5", color: "F6", layers: "F7" }[name] || "", () => switchPanel(name), undefined, () => panelOn(name)];
const it = id => { const [name, keys, work, can, on] = DO[id]; return [typeof name === "function" ? name() : name, work, keys, can ? !!can() : undefined, on ? !!on() : undefined]; }, group = (...ids) => ids.map(id => id ? it(id) : null);
let recent = []; const fresh = () => list().then(all => { recent = all.slice(0, 10); }).catch(() => {}); fresh();

export const MENUS = {
  File: () => { fresh(); return [...group("new", "open"), ["Open Recent", recent.length ? recent.map(p => [p.name, () => openProject(p)]) : [["Nothing yet", () => {}, "", false]]], it("all"), null, ...group("close", "closeAll", null, "save", "saveAs", "revert", null), ["Export", group("quick", "export", null, "exportPaths", null, "folder"), "", open()], it("place"), null, it("print")]; },
  Edit: () => [...group("undo", "redo", "last", null, "cut", "copy", "copyAll", "paste", "pasteThere", "clear", null, "fill", "stroke", null, "free"), ["Transform", group("half", "right", "left", null, "flipH", "flipV"), "", has()], null, it("defineBrush"), null, ["Preferences", group("prefs")]],
  Image: () => [["Mode", Object.entries(MODES).map(([k, name]) => [name, () => C.setMode(k), "", true, state.doc?.mode === k]), "", open()], ["Adjustments", [...group(...["brightness/contrast", "levels", "curves", "exposure"].map(k => "pixels " + k), null, ...["vibrance", "hue/saturation", "color balance", "black & white", "photo filter"].map(k => "pixels " + k), null, ...["invert", "posterize", "threshold", "gradient map", "selective color"].map(k => "pixels " + k), null, "shadows", null, "gray")], "", has()], null, ...group("autoTone", "autoContrast", null, "imageSize", "canvasSize"),
    ["Image Rotation", [["180°", () => C.rotate("half")], ["90° Clockwise", () => C.rotate("right")], ["90° Counter Clockwise", () => C.rotate("left")], null, ["Flip Canvas Horizontal", () => C.rotate("across")], ["Flip Canvas Vertical", () => C.rotate("down")]], "", open()], ...group("crop", "trim", "reveal")],
  Layer: () => [["New", group("newLayer", "group", null, "viaCopy", "viaCut"), "", open()], ...group("twin", "drop", "rename", null), ["Layer Style", [["Blending Options...", () => layerStyle()], null, ...Object.entries(FX).map(([k, f]) => [f.name + "...", () => layerStyle(k)]), null, ["Copy Layer Style", copyStyle, "", !!active()?.effects], ["Paste Layer Style", pasteStyle, "", styleHeld()], ["Clear Layer Style", clearStyle, "", !!active()?.effects]], "", has()],
    ["New Fill Layer", [["Solid Color...", solid]], "", open()], ["New Adjustment Layer", Object.entries(ADJUST).map(([k, a]) => [a.name + (k === "invert" ? "" : "..."), () => addAdjustment(k)]), "", open()], null, maskMenu(), vectorMenu(), ...group("clip", null, "rasterize", null, "group", "ungroup", "hide", null), ["Arrange", group("front", "up", "down", "back"), "", has()], ["Align", Object.entries(ALIGNS).slice(0, 6).map(([k, name]) => [name, () => align(k)]), "", has()], ["Distribute", Object.entries(ALIGNS).slice(6).map(([k, name]) => [name, () => align(k)]), "", chosen().length > 2], null, ...group("lock", null, "merge", "mergeSeen", "stamp", "flat")],
  Type: () => {
    const t = active()?.kind === "text", c = chosenText(), st = c?.style || {}, flag = (name, key, on = true, off = false) => [name, () => change({ [key]: st[key] === on ? off : on }, true), "", t, t && st[key] === on], way = (name, key) => [name, () => changePara({ justification: key }, true), "", undefined, c?.para.justification === key];
    return [["Edit Type", () => document.dispatchEvent(new CustomEvent("write")), "", t], ["Panels", [it("panel character"), it("panel paragraph")]], null, flag("Faux Bold", "fauxBold"), flag("Faux Italic", "fauxItalic"), flag("All Caps", "fontCaps", 2, 0), flag("Small Caps", "fontCaps", 1, 0), flag("Superscript", "fontBaseline", 1, 0), flag("Subscript", "fontBaseline", 2, 0), flag("Underline", "underline"), flag("Strikethrough", "strikethrough"), null,
      ["Align", [way("Left", "left"), way("Center", "center"), way("Right", "right"), ...(active()?.text?.box ? [null, way("Justify Last Left", "justify-left"), way("Justify Last Centered", "justify-center"), way("Justify Last Right", "justify-right"), way("Justify All", "justify-all")] : [])], "", t], active()?.text?.box ? ["Convert to Point Text", toPoint, "", t] : ["Convert to Paragraph Text", toBox, "", t], null, ["Reset Character", plainStyle, "", !!c], ["Rasterize Type Layer", C.rasterize, "", t], ["Load All Fonts", () => document.dispatchEvent(new Event("fonts")), "", !!window.queryLocalFonts]];
  },
  Select: () => [...group("selAll", "selNone", "reselect", "inverse", null, "allLayers", null), ["Modify", group("expand", "contract", "feather"), "", sel()], ...group("grow", "similar", null, "ofLayer", null), ["Transform Selection Pixels", () => startFree(), "", sel() && has()]],
  Filter: () => [it("again"), null, ["Blur", group("blur"), "", has()], ["Noise", group("noise"), "", has()], ["Sharpen", group("sharpen"), "", has()]],
  View: () => [...group("proof", null, "zoomIn", "zoomOut", "fit", "full", "double", null, "edges", null, "screen")],
  Window: () => [["Workspace", [...Object.entries(T().LAYOUTS).map(([k, name]) => [name, () => T().set({ layout: k }), "", undefined, T().look.layout === k]), null, it("reset")]], ["Icons", Object.entries(T().ICONS).map(([k, name]) => [name, () => T().set({ icons: k }), "", undefined, T().look.icons === k])], ["Colors", [["Dark", () => T().setMode("dark"), "", undefined, document.documentElement.dataset.theme === "dark"], ["Light", () => T().setMode("light"), "", undefined, document.documentElement.dataset.theme === "light"], null, ["More...", () => document.dispatchEvent(new Event("looks"))]]], null, ...group(...Object.keys(PANELS).map(p => "panel " + p), null, "bare", "nopanels"), ...(opened.length ? [null, ...opened.map(e => [(e === here() ? state.doc : e.doc).name, () => show(e), "", undefined, e === here()])] : [])],
  Help: () => group("keys", null, "about"),
};
const maskMenu = () => { const m = active()?.mask; return ["Layer Mask", [["Reveal All", () => C.maskWith("all"), "", !m], ["Hide All", () => C.maskWith("none"), "", !m], ["Reveal Selection", () => C.maskWith("selection"), "", !m && sel()], ["Hide Selection", () => C.maskWith("rest"), "", !m && sel()], null, ["Delete", C.dropMask, "", !!m], ["Apply", C.applyMask, "", !!m && !active().children && active().kind !== "adjustment"], [m?.on === false ? "Enable" : "Disable", C.switchMask, "", !!m]], "", has()]; };
export const layerMenu = () => { const n = active(); if (!n) return group("newLayer"); return [["Blending Options...", () => layerStyle(), "", n.kind !== "adjustment"], null, ...group("twin", "drop", "rename", null, "group", "ungroup", null), maskMenu(), vectorMenu(), ...group("clip", "rasterize", null), ["Copy Layer Style", copyStyle, "", !!n.effects], ["Paste Layer Style", pasteStyle, "", styleHeld()], ["Clear Layer Style", clearStyle, "", !!n.effects], null, ...group("ofLayer", null, "merge", "mergeSeen", "flat")]; };
export const selectionMenu = () => [...group("selNone", "inverse", "feather", null, "viaCopy", "viaCut", "newLayer", null, "free", null, "fill", "stroke")];

const vectorMenu = () => { const n = active(), shape = n?.kind === "shape", there = !!n?.paths && !shape, off = n?.keep.vectorMask?.disable; return ["Vector Mask", [["Reveal All", () => P.vectorMaskWith("all"), "", !!n && !n.paths], ["Hide All", () => P.vectorMaskWith("none"), "", !!n && !n.paths], ["Current Path", () => P.vectorMaskWith("path"), "", !!n && !n.paths && !!P.current()?.paths.length], null, ["Delete", P.dropVector, "", there], ["Rasterize", P.rasterizeVector, "", there && !off], [off ? "Enable" : "Disable", () => P.switchVector(), "", there]], "", has()]; };

/* ---------- keys ---------- */
const byKey = new Map(Object.entries(DO).filter(([, c]) => c[1]).map(([id, c]) => [c[1], id]));
/** A press as the menus write it, also on keyboards where Alt or another alphabet changes the letter. */
export function pressed(e) {
  let k = e.key; if (/^(Key|Digit)/.test(e.code) && !/^[a-z0-9]$/i.test(k) || e.shiftKey && /^Digit/.test(e.code)) k = e.code.slice(-1); if (e.code === "BracketLeft" && "{[".includes(k)) k = "["; if (e.code === "BracketRight" && "}]".includes(k)) k = "]"; if (k === "=" && e.ctrlKey) k = "+";
  if (k.length === 1) k = k.toUpperCase(); return [(e.ctrlKey || e.metaKey) && "Ctrl", e.altKey && "Alt", e.shiftKey && k !== "+" && "Shift", k].filter(Boolean).join("+");
}
/** True when a menu has this key. */
export function runKey(e) { const id = byKey.get(pressed(e)); if (!id) return false; e.preventDefault(); const [, , work, can] = DO[id]; if (!can || can()) work(); return true; }
function shortcuts() {
  const line = (name, keys) => el("div", { class: "short" }, el("span", {}, name), el("kbd", {}, keys));
  dialog("Keyboard Shortcuts", () => [el("div", { class: "keys" }, ...Object.values(DO).filter(c => c[1]).map(([name, keys]) => line((typeof name === "function" ? name().replace(/^(Undo|Redo) .*/, "$1") : name).replace("...", ""), keys)),
    ...[["Foreground color fill", "Alt+Backspace"], ["Background color fill", "Ctrl+Backspace"], ["Switch the two colors", "X"], ["Black and white", "D"], ["Brush size", "[ ]"], ["Brush hardness", "Shift+[ ]"], ["Opacity", "1 to 0"], ["Hand Tool", "Space"], ["Zoom", "Alt+wheel"], ["Next tool in the same place", "Shift+its key"]].map(k => line(...k)))], { class: "wide" });
}
export const fillKey = e => { if (e.key !== "Backspace" || !(e.altKey || e.ctrlKey) || !has()) return false; e.preventDefault(); fillAll(e.altKey ? state.color : state.second); return true; };
