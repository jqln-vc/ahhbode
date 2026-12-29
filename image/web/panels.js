/* The panels at the right: Color, Swatches, Properties, Adjustments, History, Layers. */
import { lengthField, lengthText, unitPull } from "./units.js";
import { state, onChange, changed, commit, pick, active, chosen, picked, listOf, layer, remove, walk, redraw, copy, newCanvas, place, steps, goTo } from "./model.js";
import { bounds, smaller } from "./render.js";
import * as P from "./paths.js";
import { plainStyle } from "./write.js";
import { character, paragraph, drawPanel, follow } from "./typepanel.js";
import { tipsPanel, brushesPanel, brushMenu } from "./brushes.js";
import * as S from "./smart.js";
import { ADJUST, adjusting, addAdjustment } from "./adjusting.js";
import { FX, layerStyle, effectsOf, switchEffect, blendList } from "./styles.js";
import { colorPanel, swatchPanel, swatch } from "./color.js";
import { align, use } from "./tools.js";
import { MODES } from "./files.js";
import { addMask, group, discard, newLayer, pixelsOfLayer, setMode, imageSize, canvasSize, cropToSelection, trim, clip, lock } from "./commands.js";
import { $, el, icon, button, slider, choice, check, pull, mini, hex, unhex, menu, say } from "./ui.js";

/* ---------- shapes ---------- */
const shaping = node => [node.paint?.type === "color" ? swatch("Fill", hex(node.paint.color), v => { node.paint = { type: "color", color: unhex(v) }; if (node.kind === "shape") redraw(node); changed("live"); }, () => commit("Fill Color")) : el("p", {}, "This one has a gradient or a pattern. It stays as it is.")];


/* ---------- Properties ---------- */
const section = (name, ...inside) => el("section", {}, el("h3", {}, name), ...inside.filter(Boolean));
function transformBox(all) {
  const list = all.map(bounds).filter(Boolean); if (!list.length) return null; const x = Math.min(...list.map(b => b.x)), y = Math.min(...list.map(b => b.y)), w = Math.max(...list.map(b => b.x + b.w)) - x, h = Math.max(...list.map(b => b.y + b.h)) - y;
  const go = (m, label) => { if (all.some(n => n.locked)) return say("This layer is locked."); for (const n of all) place(n, m); commit(label); }, one = (label, name, value, work) => el("label", { title: name }, label, lengthField(name, value, work));
  const size = k => k > 0 && Number.isFinite(k) && go([k, 0, 0, k, x - x * k, y - y * k], "Transform");
  const made = section("Transform", el("div", { class: "quad" }, one("W", "Width", w, v => size(v / w)), one("X", "Horizontal position", x, v => go([1, 0, 0, 1, v - x, 0], "Move")), one("H", "Height", h, v => size(v / h)), one("Y", "Vertical position", y, v => go([1, 0, 0, 1, 0, v - y], "Move")))); made.firstChild.append(unitPull()); return made;
}
export const ALIGNS = { alignL: "Align left edges", alignC: "Align horizontal centers", alignR: "Align right edges", alignT: "Align top edges", alignM: "Align vertical centers", alignB: "Align bottom edges", spreadH: "Distribute horizontally", spreadV: "Distribute vertically" };
export const aligns = () => el("div", { class: "row tight" }, Object.entries(ALIGNS).map(([key, name]) => button(key, name, () => align(key))));
document.addEventListener("unit", () => { if (state.doc && !active()) properties(); });
export function properties() {
  const box = $("properties"); if (!state.doc) return box.replaceChildren(); const node = active(), { doc } = state, key = `${node?.id}`, top = box.scrollTop, same = box.dataset.for === key; let out;
  if (!node) out = [section("Canvas", el("p", {}, `W: ${lengthText(doc.width)}   H: ${lengthText(doc.height)}`), el("p", {}, `Resolution: ${Math.round(doc.dpi)} pixels/inch`), el("label", { class: "line" }, "Mode", pull(Object.entries(MODES), doc.mode, setMode, "Mode"))), section("Quick Actions", el("div", { class: "picks" }, el("button", { type: "button", onclick: imageSize }, "Image Size"), el("button", { type: "button", onclick: canvasSize }, "Canvas Size"), el("button", { type: "button", onclick: state.sel ? cropToSelection : trim }, state.sel ? "Crop" : "Trim")))];
  else if (node.kind === "adjustment") {
    const kind = ADJUST[node.adjustment.type], first = kind && { type: node.adjustment.type, ...kind.start() };
    out = [el("div", { class: "kind" }, icon(kind?.icon || "adjust"), kind?.name || node.name), ...adjusting(node, properties), el("div", { class: "row foot" }, button("clip", node.clip ? "This adjustment affects the layer below. Click to affect all layers below." : "This adjustment affects all layers below. Click to clip to the layer.", clip, { "aria-pressed": String(node.clip) }), kind && button("reset", "Reset to adjustment defaults", () => { node.adjustment = first; commit("Reset Adjustment"); properties(); }), button(node.visible ? "eye" : "noeye", "Toggle layer visibility", () => { node.visible = !node.visible; commit("Layer Visibility"); }), button("trash", "Delete this adjustment layer", () => { state.onMask = false; discard(); }))];
  } else {
    const what = node.children ? ["folder", "Group"] : { pixels: ["picture", "Pixel Layer"], text: ["text", "Type Layer"], shape: ["rect", "Shape"], fill: ["fill", "Fill Layer"], smart: ["copy", "Smart Object"] }[node.kind] || ["picture", "Layer"];
    out = [el("div", { class: "kind" }, icon(what[0]), what[1]), node.kind === "text" && !panelOn("character") && section("Character", character()), node.kind === "text" && !panelOn("paragraph") && section("Paragraph", paragraph()), transformBox(chosen()), ["shape", "fill"].includes(node.kind) && section("Appearance", ...shaping(node)), section("Align", aligns())];
  }
  box.replaceChildren(...out.filter(Boolean)); box.dataset.for = key; if (same) box.scrollTop = top; follow();
}
const adjustments = () => { const box = $("adjustments"); if (!box.children.length) box.append(el("small", {}, "Add an adjustment layer. The pixels below stay as they are."), el("div", { class: "kinds" }, Object.entries(ADJUST).map(([type, a]) => button(a.icon, a.name, () => addAdjustment(type), {}, a.name)))); };
function history() { const box = $("history"), { list, at } = steps(); if (!state.doc) return box.replaceChildren(); box.replaceChildren(el("ol", {}, list.map((name, i) => el("li", {}, el("button", { type: "button", class: i > at ? "off" : "", "aria-current": String(i === at), onclick: () => goTo(i) }, name))))); box.querySelector("[aria-current=true]")?.scrollIntoView({ block: "nearest" }); }

/* ---------- the groups of tabs ---------- */
const GROUPS = { color: { color: "Color", swatches: "Swatches" }, change: { properties: "Properties", adjustments: "Adjustments", history: "History" }, brush: { tips: "Brush Settings", brushes: "Brushes" }, letters: { character: "Character", paragraph: "Paragraph" }, layers: { layers: "Layers", paths: "Paths" } }, DRAW = { paths: () => P.panel(), tips: () => tipsPanel(), brushes: () => brushesPanel(), color: () => $("color").replaceChildren(...colorPanel()), swatches: () => $("swatches").replaceChildren(...swatchPanel()), properties, adjustments, history, layers: () => layers(), character: () => drawPanel("character", character), paragraph: () => drawPanel("paragraph", paragraph) };
const place0 = { on: { color: "color", change: "properties", brush: "tips", letters: "character", layers: "layers" }, folded: {}, off: { tips: true, brushes: true, character: true, paragraph: true } }, desk = structuredClone(place0);
try { const kept = JSON.parse(localStorage.imagePanels || "{}"); for (const [g, tabs] of Object.entries(GROUPS)) { if (Object.hasOwn(tabs, kept.on?.[g])) desk.on[g] = kept.on[g]; desk.folded[g] = !!kept.folded?.[g]; } for (const g of Object.values(GROUPS)) for (const t of Object.keys(g)) desk.off[t] = !!(kept.off?.[t] ?? place0.off[t]); } catch { /* as at the start */ }
export const PANELS = Object.assign({}, ...Object.values(GROUPS));
const groupOf = name => Object.keys(GROUPS).find(g => name in GROUPS[g]);
export const panelOn = name => !desk.off[name] && desk.on[groupOf(name)] === name && !desk.folded[groupOf(name)];
const together = g => g === "brush" ? Object.keys(GROUPS[g]) : null; // Brush Settings and Brushes come and go as one
export function showPanel(name) { const g = groupOf(name); for (const t of together(g) || [name]) desk.off[t] = false; desk.on[g] = name; desk.folded[g] = false; document.body.classList.remove("nopanels", "bare"); arrangePanels(); }
export function switchPanel(name) { if (panelOn(name)) { const g = groupOf(name); for (const t of together(g) || [name]) desk.off[t] = true; const next = Object.keys(GROUPS[g]).find(t => !desk.off[t]); if (next) desk.on[g] = next; arrangePanels(); } else showPanel(name); }
export const resetPanels = () => { Object.assign(desk, structuredClone(place0)); document.body.classList.remove("nopanels", "bare"); arrangePanels(); };
export function arrangePanels() {
  localStorage.imagePanels = JSON.stringify(desk); let any = false;
  for (const [g, tabs] of Object.entries(GROUPS)) {
    const box = $("group-" + g), seen = Object.keys(tabs).filter(t => !desk.off[t]); box.hidden = !seen.length; if (!seen.length) continue; any = true; if (!seen.includes(desk.on[g])) desk.on[g] = seen[0]; box.classList.toggle("folded", !!desk.folded[g]);
    box.querySelector(".heads").replaceChildren(...seen.map(t => el("button", { type: "button", role: "tab", "aria-selected": String(desk.on[g] === t), onclick: () => { if (desk.on[g] === t) desk.folded[g] = !desk.folded[g]; else { desk.on[g] = t; desk.folded[g] = false; } arrangePanels(); } }, tabs[t])), el("span", { class: "gap" }), button("more", "Panel options", e => menu(e.currentTarget, [...(desk.on[g] === "paths" ? [...P.pathMenu(), null] : g === "layers" ? [["Blending Options...", () => layerStyle(), "", !!active()], null] : g === "brush" ? brushMenu() : g === "letters" ? [["Reset Character", plainStyle], null] : []), ["Close", () => switchPanel(desk.on[g])], ["Reset panels", resetPanels]]), { class: "icon small" }));
    for (const t of Object.keys(tabs)) $(t).hidden = desk.on[g] !== t || desk.folded[g]; if (!desk.folded[g]) DRAW[desk.on[g]]();
  }
  document.querySelector("aside").hidden = !any;
}
document.addEventListener("character", () => showPanel("character"));
document.addEventListener("panel", e => showPanel(e.detail));
for (const what of ["tool", "sized", "brush"]) document.addEventListener(what, () => { if (panelOn("tips") && !$("tips").contains(document.activeElement)) tipsPanel(); });
document.addEventListener("adjusting", () => showPanel("properties"));
document.addEventListener("color", () => { if (panelOn("swatches") && !document.querySelector(".picking")) DRAW.swatches(); });

/* ---------- the list of layers ---------- */
const SIZE = 34, thumbs = new WeakMap();
function thumb(node) {
  const { doc } = state, k = SIZE * 2 / Math.max(doc.width, doc.height), c = newCanvas(Math.max(1, doc.width * k), Math.max(1, doc.height * k)).getContext("2d");
  if (node.kind === "adjustment") return el("span", { class: "thumb sign" }, icon(ADJUST[node.adjustment.type]?.icon || "adjust")); if (node.children) return el("span", { class: "thumb sign" }, icon("folder"));
  if (node.kind === "fill") { c.fillStyle = node.paint?.type === "color" ? hex(node.paint.color) : "#888"; c.fillRect(0, 0, 99, 99); }
  if (node.canvas) { const key = [node.x, node.y, doc.width, doc.height].join(), old = thumbs.get(node.canvas); if (old?.key === key) return old.canvas.parentNode?.isConnected || old.canvas.isConnected ? copyOf(old.canvas) : old.canvas; c.imageSmoothingQuality = "medium"; c.drawImage(smaller(node.canvas, k)[0], node.x * k, node.y * k, node.canvas.width * k, node.canvas.height * k); thumbs.set(node.canvas, { key, canvas: c.canvas }); }
  c.canvas.className = "thumb"; return c.canvas;
}
const copyOf = canvas => { const c = copy(canvas); c.className = canvas.className; return c; };
function maskThumb(node, mask = node.mask) {
  const { doc } = state, m = mask, k = SIZE * 2 / Math.max(doc.width, doc.height), c = newCanvas(Math.max(1, doc.width * k), Math.max(1, doc.height * k)).getContext("2d");
  c.fillStyle = m.outside ? "#fff" : "#000"; c.fillRect(0, 0, 99, 99); if (m.canvas) { c.fillStyle = "#000"; c.fillRect(m.x * k, m.y * k, m.canvas.width * k, m.canvas.height * k); const s = newCanvas(m.canvas.width * k + 1, m.canvas.height * k + 1), d = s.getContext("2d"); d.drawImage(m.canvas, 0, 0, m.canvas.width * k, m.canvas.height * k); d.globalCompositeOperation = "source-in"; d.fillStyle = "#fff"; d.fillRect(0, 0, 99, 99); c.drawImage(s, m.x * k, m.y * k); }
  c.canvas.className = "thumb mask"; return c.canvas;
}
let dragged = null;
function row(node, depth) {
  const on = state.picked.includes(node.id), title = el("span", { class: "title" }, node.name);
  const r = el("li", { class: "layer" + (on ? " on" : "") + (node.visible ? "" : " off"), style: `--depth:${depth}`, draggable: true, tabindex: 0, "aria-selected": String(on), role: "treeitem" },
    button(node.visible ? "eye" : "noeye", node.visible ? "Hide" : "Show", e => { e.stopPropagation(); if (e.altKey) return alone(node); node.visible = !node.visible; commit(node.visible ? "Show Layer" : "Hide Layer"); }, { class: "icon eye" }),
    node.clip && el("span", { class: "clip", title: "Clipping mask: only seen where the layer below is" }, icon("clip")), node.children && button("chevron", node.open ? "Close group" : "Open group", e => { e.stopPropagation(); node.open = !node.open; changed("layers"); }, { "aria-expanded": String(!!node.open) }),
    el("button", { type: "button", class: "face" + (on && !state.onMask ? " in" : ""), title: "Layer thumbnail. Ctrl and click selects its pixels.", tabindex: -1, onclick: e => { if (e.ctrlKey || e.metaKey) { e.stopPropagation(); pixelsOfLayer(node); } }, ondblclick: e => { e.stopPropagation(); if (node.kind === "text") document.dispatchEvent(new CustomEvent("write")); else if (node.kind === "adjustment") showPanel("properties"); else layerStyle(); } }, thumb(node)), node.mask && el("button", { type: "button", class: "face" + (on && state.onMask === true ? " in" : "") + (node.mask.on ? "" : " off"), title: "Layer mask thumbnail. Shift and click switches it off, Ctrl and click selects it.", "aria-label": "Layer mask", tabindex: -1, onclick: e => { e.stopPropagation(); if (e.ctrlKey || e.metaKey) pixelsOfLayer(node, true); else if (e.shiftKey) { node.mask = { ...node.mask, on: !node.mask.on }; commit(node.mask.on ? "Enable Layer Mask" : "Disable Layer Mask"); } else pick(node.id, true); } }, maskThumb(node)),
    node.paths && node.kind !== "shape" && el("button", { type: "button", class: "face" + (node.keep.vectorMask?.disable ? " off" : ""), title: "Vector mask thumbnail. Shift and click switches it off, Ctrl and click selects it.", "aria-label": "Vector mask", tabindex: -1, onclick: e => { e.stopPropagation(); if (e.shiftKey) P.switchVector(node); else { state.doc.pathOn = null; pick(node.id); if (e.ctrlKey || e.metaKey) P.toSelection(); else use("node"); } } }, P.pathThumb(node.paths)),
    title, effectsOf(node).length || S.filtersOf(node).length ? button("fx", "Effects. Click to show or hide the list.", e => { e.stopPropagation(); node.shut = !node.shut; changed("layers"); }, { class: "icon small" }) : null, node.locked && button("lock", "Unlock", e => { e.stopPropagation(); node.locked = false; commit("Unlock Layers"); }, { class: "icon small" }));
  r.addEventListener("click", e => { if (e.ctrlKey || e.metaKey) pick(on ? state.picked.filter(id => id !== node.id) : [...state.picked, node.id]); else if (e.shiftKey && state.picked.length) { const all = [...document.querySelectorAll("#layers .layer")].map(x => x.node.id), a = all.indexOf(state.picked.at(-1)), b = all.indexOf(node.id); pick([...new Set([...state.picked, ...all.slice(Math.min(a, b), Math.max(a, b) + 1)])]); } else pick(node.id); });
  title.addEventListener("dblclick", e => { e.stopPropagation(); rename(node); });
  r.addEventListener("keydown", e => { if (e.target === r && e.key === "Enter") { pick(node.id); e.preventDefault(); } if (e.target === r && e.key === "F2") rename(node); });
  r.addEventListener("contextmenu", e => { e.preventDefault(); if (!on) pick(node.id); actions({ x: e.clientX, y: e.clientY }); });
  r.addEventListener("dragstart", e => { if (!on) { state.picked = [node.id]; } dragged = chosen(); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", node.name); });
  r.addEventListener("dragover", e => { if (!dragged || dragged.some(d => d === node || [...walk(d.children || [])].some(([n]) => n === node))) return; e.preventDefault(); const b = r.getBoundingClientRect(), y = (e.clientY - b.top) / b.height; r.dataset.drop = node.children && y > .3 && (y < .7 || node.open) ? "in" : y < .5 ? "above" : "below"; });
  r.addEventListener("dragleave", () => { delete r.dataset.drop; }); r.addEventListener("dragend", () => { dragged = null; delete r.dataset.drop; });
  r.addEventListener("drop", e => { const where = r.dataset.drop; delete r.dataset.drop; if (!where || !dragged) return; e.preventDefault(); e.stopPropagation(); remove(dragged); if (where === "in") { node.children.push(...dragged); node.open = true; } else { const l = listOf(node.id); l.splice(l.indexOf(node) + (where === "above" ? 1 : 0), 0, ...dragged); } state.picked = dragged.map(d => d.id); dragged = null; commit("Layer Order"); });
  r.addEventListener("dblclick", e => { if (e.target === r) layerStyle(); });
  r.node = node; return r;
}
/** Alt and a click on the eye: only this layer, and back. */
let others = null;
function alone(node) { const all = state.doc.layers, only = all.every(n => n === node || !n.visible); if (only && others) { for (const n of all) if (others.has(n.id)) n.visible = true; others = null; } else { others = new Set(all.filter(n => n.visible).map(n => n.id)); for (const n of all) n.visible = n === node || [...walk(n.children || [])].some(([c]) => c === node); node.visible = true; } commit("Layer Visibility"); }
const effectRows = (node, depth) => effectsOf(node).map(([key, name, on]) => el("li", { class: "effect" + (on ? "" : " off"), style: `--depth:${depth}` }, button(on ? "eye" : "noeye", on ? `Hide ${name}` : `Show ${name}`, () => switchEffect(node, key), { class: "icon eye" }), el("button", { type: "button", ondblclick: () => { pick(node.id); layerStyle(key in FX ? key : null); }, title: "Double click to change it" }, name)));
/** The smart filters of a layer. The one on top works last. */
let dragging = null;
function filterRows(node, depth) {
  const all = S.filtersOf(node), on = S.filterOn(node), m = node.fmask, mine = work => e => { e.stopPropagation(); if (active() !== node || state.picked.length > 1) pick(node.id, state.onMask); work(e); }, inUse = active() === node && state.onMask === "filter"; if (!all.length) return [];
  const open = i => mine(async e => { e.preventDefault(); const { filterMenu } = await import("./menus.js"); menu({ x: e.clientX, y: e.clientY }, filterMenu(i)); });
  const head = el("li", { class: "effect filters" + (on ? "" : " off"), style: `--depth:${depth}` }, button(on ? "eye" : "noeye", on ? "Hide Smart Filters" : "Show Smart Filters", mine(S.switchFilters), { class: "icon eye" }), m && el("button", { type: "button", class: "face" + (inUse ? " in" : "") + (m.on ? "" : " off"), title: "Filter mask thumbnail. Shift and click switches it off.", "aria-label": "Filter mask", onclick: mine(e => { if (e.shiftKey) S.switchFilterMask(); else pick(node.id, "filter"); }) }, maskThumb(node, m)), el("button", { type: "button", onclick: mine(() => {}) }, "Smart Filters"), !m && button("mask", "Add Filter Mask", mine(S.filterMask), { class: "icon small" }));
  return [head, ...all.map((f, i) => { const seen = f.enabled !== false, r = el("li", { class: "effect filter" + (seen && on ? "" : " off"), style: `--depth:${depth}`, draggable: true }, button(seen ? "eye" : "noeye", seen ? `Hide ${S.nameOf(f)}` : `Show ${S.nameOf(f)}`, mine(() => S.switchFilter(i)), { class: "icon eye" }), el("button", { type: "button", ondblclick: mine(() => S.editFilter(i)), title: "Double click to change it, drag to change the order" }, S.nameOf(f)), button("size", "Edit the blending options of this filter", mine(() => S.filterBlending(i)), { class: "icon small" }));
    r.addEventListener("contextmenu", open(i)); r.addEventListener("dragstart", e => { e.stopPropagation(); dragging = [node, i]; e.dataTransfer.effectAllowed = "move"; }); r.addEventListener("dragover", e => { if (dragging?.[0] === node && dragging[1] !== i) e.preventDefault(); }); r.addEventListener("dragend", () => { dragging = null; }); r.addEventListener("drop", e => { if (dragging?.[0] !== node) return; e.preventDefault(); const from = dragging[1]; dragging = null; mine(() => S.moveFilter(from, i))(e); }); return r; }).reverse()];
}
export function rename(node) { const r = [...document.querySelectorAll("#layers .layer")].find(x => x.node === node); if (!r) return; const input = el("input", { value: node.name, "aria-label": "Name" }), t = r.querySelector(".title"); r.draggable = false; t.replaceWith(input); input.focus(); input.select(); let over = false; const end = yes => { if (over) return; over = true; if (yes && input.value.trim() && input.value !== node.name) { node.name = input.value.trim(); commit("Rename Layer"); } else layers(); }; input.addEventListener("keydown", e => { e.stopPropagation(); if (e.key === "Enter") end(true); if (e.key === "Escape") end(false); }); input.addEventListener("blur", () => end(true)); input.addEventListener("click", e => e.stopPropagation()); }


function mixing(node) {
  const each = work => { for (const n of picked()) work(n); }, mode = blendList(node?.blend || "normal", v => { each(n => { n.blend = v; }); commit("Blending Change"); }, !!node?.children, "Set the blending mode for the layer");
  const amount = (label, key) => mini(label, [0, 100, 100, 1, "%"], node ? (node[key] ?? 1) * 100 : 100, v => { each(n => { n[key] = v / 100; }); changed("live"); }, () => commit(key === "fill" ? "Fill Opacity Change" : "Opacity Change")), a = amount("Opacity:", "opacity"), b = amount("Fill:", "fill"); if (!node) for (const i of [mode, ...a.querySelectorAll("input"), ...b.querySelectorAll("input")]) i.disabled = true;
  return [mode, a, el("div", { class: "row tight" }, el("span", {}, "Lock:"), button("lock", "Lock all", lock, { "aria-pressed": String(!!node?.locked), class: "icon small", disabled: !node })), b];
}
export const styleMenu = () => [["Blending Options...", () => layerStyle()], null, ...Object.entries(FX).map(([key, fx]) => [fx.name + "...", () => layerStyle(key)])];
export function layers() {
  const box = $("layers"); if (!state.doc) return box.replaceChildren();
  const node = active(), list = box.querySelector("ul"), top = list?.scrollTop, had = document.activeElement?.closest?.(".layer")?.node, rows = [], add = (nodes, depth) => { for (const n of [...nodes].reverse()) { rows.push(row(n, depth)); if (!n.shut) rows.push(...filterRows(n, depth), ...effectRows(n, depth)); if (n.children && n.open) add(n.children, depth + 1); } }; add(state.doc.layers, 0);
  if (!list) box.replaceChildren(el("div", { class: "mixing" }), el("ul", { role: "tree", "aria-label": "Layers", "aria-multiselectable": "true" }), el("div", { class: "row foot" }, button("fx", "Add a layer style", e => menu(e.currentTarget, styleMenu()), {}, "Style"), button("mask", "Add layer mask", addMask, {}, "Mask"), button("adjust", "Create new fill or adjustment layer", e => menu(e.currentTarget, adjustMenu()), {}, "Adjust"), button("folder", "Create a new group", group, {}, "Group"), button("plus", "Create a new layer", newLayer, {}, "New"), button("trash", "Delete layer", discard, {}, "Delete")));
  const head = box.querySelector(".mixing"), ul = box.querySelector("ul"); if (!head.contains(document.activeElement) && !document.querySelector(".drop") || head.node !== node?.id) { head.replaceChildren(...mixing(node)); head.node = node?.id; }
  ul.replaceChildren(...rows); if (top != null) ul.scrollTop = top; if (had) rows.find(r => r.node?.id === had.id)?.focus({ preventScroll: true });
}
export const adjustMenu = () => [["Solid Color...", async () => { const { solid } = await import("./menus.js"); solid(); }], null, ...Object.entries(ADJUST).map(([t, a]) => [a.name + (t === "invert" ? "" : "..."), () => addAdjustment(t)])];
/** The menu of a layer, at the pointer. */
export const actions = async at => { const { layerMenu } = await import("./menus.js"); menu(at, layerMenu()); };
onChange(what => {
  if (what === "live" || what === "view" || what === "tabs") return; layers(); if (what !== "sel" || !active()) { const at = document.activeElement; if (!($("properties").contains(at) && (at.matches("textarea, input[type=range], input[type=number]") || at.closest(".lettering") && $("properties").dataset.for === String(active()?.id)))) properties(); } if (panelOn("history")) history();
});
