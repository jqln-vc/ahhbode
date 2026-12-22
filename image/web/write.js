/* Typing on the picture. An invisible text field with the same letters lies over the layer: it gives the cursor and the selection, the picture shows the text. */
import { onChange, commit, changed, active, find, listOf, pick, redraw, revert } from "./model.js";
import { view, toScreen } from "./view.js";
import { tool, use, settings } from "./tools.js";
import { ready, familyOf } from "./letters.js";
import { $, el } from "./ui.js";

let now = null; // { node, area, old, fresh }
export const writing = () => now?.node;
const told = () => document.dispatchEvent(new Event("writing"));

export async function write(detail) {
  end(true); const node = active(); if (node?.kind !== "text" || node.locked) return; if (tool.id !== "text") use("text"); await ready(node.text.font);
  const area = el("textarea", { class: "typing", "aria-label": "Text", spellcheck: "false", wrap: node.text.box ? "soft" : "off" }); area.value = node.text.text; now = { node, area, old: node.text, name: node.name, fresh: !!detail?.fresh };
  area.addEventListener("input", () => { if (now?.node !== node) return; const { text } = node.text; if (now.fresh || node.name === text.split("\n")[0].slice(0, 40)) node.name = area.value.split("\n")[0].slice(0, 40) || now.name; change({ text: area.value, runs: undefined }); });
  area.addEventListener("keydown", e => { if (e.key === "Escape" || e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.stopPropagation(); end(true); } });
  $("stage").append(area); lay(); area.focus(); if (!now.fresh) area.select(); told();
}
/** Change the text that is being typed, or the chosen text layer. */
export async function change(more, done) {
  const node = now?.node || (active()?.kind === "text" ? active() : null); for (const key of ["font", "align", "bold", "italic", "size"]) if (key in more) settings.text[key] = more[key];
  if (!node) return told(); if (more.font) await ready(more.font);
  node.text = { ...node.text, ...more }; redraw(node); changed("live"); lay(); if (done && !now) commit("Edit Type Layer"); told();
}
const pen = document.createElement("canvas").getContext("2d");
function lay() {
  if (!now) return; const { node: { text: t }, area } = now, m = t.matrix, z = view.zoom, [x, y] = toScreen(m[4], m[5]), s = area.style; pen.font = s.font = `${t.italic ? "italic " : ""}${t.bold ? "700 " : ""}${t.size}px ${familyOf(t.font)}`; s.lineHeight = t.leading + "px"; pen.letterSpacing = s.letterSpacing = t.tracking / 1000 * t.size + "px"; s.textAlign = t.align;
  const f = pen.measureText("Hg"), rows = area.value.split("\n"), w = t.box ? t.box[2] - t.box[0] : Math.max(t.size, ...rows.map(r => pen.measureText(r).width)) + t.size, up = (t.leading - f.fontBoundingBoxAscent - f.fontBoundingBoxDescent) / 2 + f.fontBoundingBoxAscent, left = t.box ? t.box[0] : t.align === "center" ? -w / 2 : t.align === "right" ? -w : 0, first = t.box ? t.box[1] + f.fontBoundingBoxAscent * .92 : 0;
  s.width = w + "px"; s.height = Math.max(rows.length * t.leading, t.box ? t.box[3] - t.box[1] : 0) + "px"; s.caretColor = "#2ba7ab"; s.transform = `matrix(${m[0] * z},${m[1] * z},${m[2] * z},${m[3] * z},${x},${y}) translate(${left}px,${first - up}px)`;
}
export function end(yes) {
  if (!now) return false; const { node, area, old, fresh } = now; now = null; area.remove(); told(); if (find(node.id) !== node) return true;
  if (!yes) { revert(); return true; }
  if (!node.text.text.trim()) { if (fresh) revert(); else { const l = listOf(node.id); l.splice(l.indexOf(node), 1); pick(l.length ? [l.at(-1).id] : []); commit("Delete Layer"); } } else if (node.text !== old || fresh) commit(fresh ? "New Type Layer" : "Edit Type Layer");
  return true;
}
document.addEventListener("write", e => write(e.detail)); document.addEventListener("zoom", lay); document.addEventListener("leaving", () => end(true)); document.addEventListener("tool", () => { if (tool.id !== "text") end(true); });
onChange(what => { if (what === "live") lay(); });
