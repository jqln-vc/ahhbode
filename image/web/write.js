/* Typing on the picture. A small hidden text field takes the keys and knows what is selected. The picture shows the letters,
   and the cursor and the selection are drawn over it, because letters may have different sizes and distances. */
import { state, onChange, commit, changed, active, find, listOf, pick, redraw, revert, at } from "./model.js";
import { view, toScreen, toDoc, refresh } from "./view.js";
import { tool, use, settings, overs, setTextCursor } from "./tools.js";
import { readyFor, ready, layout, bendOf, extentOf } from "./letters.js";
import { WARPS, nearLine } from "./bend.js";
import { restyle, repara, retype, common, commonPara, leadingOf, paragraphs, fresh as freshText } from "./type.js";
import { $, el, dialog, oks, pull, choice, slider, say } from "./ui.js";

let now = null; // { node, area, old, fresh, next: the style of the letters that are typed next }
export const writing = () => now?.node;
const told = () => document.dispatchEvent(new Event("writing"));
/** The letters that are chosen while typing, or null. */
const range = () => now ? [now.area.selectionStart, now.area.selectionEnd] : null;

export async function write(detail) {
  end(true); const node = active(); if (node?.kind !== "text" || node.locked) return; if (tool.id !== "text") use("text"); await readyFor(node.text);
  const area = el("textarea", { class: "typing", "aria-label": "Text", spellcheck: "false", wrap: "off" }); area.value = node.text.text; now = { node, area, old: node.text, name: node.name, fresh: !!detail?.fresh, next: null, goal: null };
  area.addEventListener("input", () => { if (now?.node !== node) return; const { text } = node.text; if (now.fresh || node.name === text.split("\n")[0].slice(0, 40)) node.name = area.value.split("\n")[0].slice(0, 40) || now.name; put(retype(node.text, area.value, now.next)); now.next = null; told(); });
  area.addEventListener("keydown", keys); $("stage").append(area); area.focus();
  if (now.fresh) area.setSelectionRange(0, 0); else if (detail?.x !== undefined) { const i = indexAt(...toDoc({ clientX: detail.x, clientY: detail.y })); area.setSelectionRange(i, i); } else area.select();
  lay(); told();
}
function put(text) { const { node } = now || {}; if (node) { node.text = text; redraw(node); changed("live"); lay(); } }

/* ---------- what the panels and the options bar change ---------- */
/** The text that the panels show: { node, style, para, unit }. A value is null where the chosen letters differ. `unit`: how many points one pixel of it is. */
export function chosenText() {
  const node = now?.node || (active()?.kind === "text" ? active() : null), dpi = state.doc?.dpi || 72; if (!node) return state.doc ? { node: null, range: null, style: typed().styleRuns[0].style, para: typed().paragraphRuns[0].style, unit: 72 / dpi } : null;
  const t = node.text, [a, b] = range() || [0, t.text.length], style = now?.next && a === b ? now.next : common(t, a, b);
  return { node, range: range(), style, para: commonPara(t, a, b), unit: 72 / dpi * Math.hypot(t.matrix[2], t.matrix[3]) };
}
const typed = () => { const s = settings.text, c = [1, 3, 5].map(i => parseInt(state.color.slice(i, i + 2), 16)); return freshText({ font: s.font, size: s.size || Math.max(12, Math.round(state.doc.height / 14)), color: { r: c[0], g: c[1], b: c[2] }, align: s.align, ...s.more }, [1, 0, 0, 1, 0, 0]); };
/** A new text at a place, with the settings of the Type Tool. */
export const newAt = (x, y, box) => { const t = typed(); return { ...t, matrix: [1, 0, 0, 1, Math.round(x), Math.round(y)], box: box || null }; };
/** Change the chosen letters, or the whole layer when nothing is being typed. `style` has the names of type.js, or is a function of the old style. */
export async function change(style, done) {
  const node = now?.node || (active()?.kind === "text" ? active() : null), plain = typeof style === "function" ? null : style;
  if (plain) { const { font, fontSize, fillColor, kerning, autoKerning, ...rest } = plain, s = settings.text; if (font) s.font = font.name; if (fontSize) s.size = fontSize; s.more = { ...s.more, ...rest }; }
  if (!node) return told(); if (plain?.font) await ready(plain.font.name); if (now && now.node !== node) return;
  if (now) { const [a, b] = range(); if (a !== b) put(restyle(node.text, style, a, b)); else if ("kerning" in (plain || style(common(node.text, a, a))) || plain && "autoKerning" in plain) { if (a) put(restyle(node.text, style, a - 1, a)); } else if (!node.text.text) put(restyle(node.text, style)); else { const was = now.next || common(node.text, a, a); now.next = { ...was, ...(plain || style(was)) }; } }
  else { node.text = restyle(node.text, style); redraw(node); changed("live"); if (done) commit("Edit Type Layer"); }
  told();
}
export function changePara(style, done) {
  if (style.justification) settings.text.align = style.justification; const node = now?.node || (active()?.kind === "text" ? active() : null); if (!node) return told();
  if (now) put(repara(node.text, style, ...range())); else { node.text = repara(node.text, style); redraw(node); changed("live"); if (done) commit("Edit Type Layer"); } told();
}

/** Back to plain letters. Font, size, and color stay. */
export const plainStyle = () => { settings.text.more = {}; change({ autoLeading: true, tracking: 0, autoKerning: true, kerning: 0, baselineShift: 0, horizontalScale: 1, verticalScale: 1, fauxBold: false, fauxItalic: false, fontCaps: 0, fontBaseline: 0, underline: false, strikethrough: false, ligatures: true }, true); };
/** A step for the history, when a field was left. While typing, the whole typing is one step. */
export const finish = () => { if (!now && active()?.kind === "text") commit("Edit Type Layer"); };
/** Back to the letters after a field was used. */
export const resume = () => { now?.area.focus(); };
const convert = make => { const node = now?.node || active(); if (node?.kind !== "text") return; const old = node.text, text = make(old); if (now) { const [a] = range(), added = text.text.length - old.text.length; put(text); now.area.value = text.text; choose(a + (added && a ? layout(old).lines.filter(l => l.soft && l.to <= a).length : 0), a + (added && a ? layout(old).lines.filter(l => l.soft && l.to <= a).length : 0)); resume(); } else { node.text = text; redraw(node); finish(); } told(); };
/** Text in a box, where the lines break by themselves, and text at a point. The letters stay where they are. */
export const toBox = () => convert(t => { const { lines } = layout(t), l = Math.min(...lines.map(q => q.xs[0])), r = Math.max(...lines.map(q => q.xs.at(-1)), l + t.size), last = lines.at(-1), top = lines[0].y - lines[0].up * .92; return { ...t, box: [l, top, r + .5, last.y + last.down + 1] }; });
export const toPoint = () => convert(t => { const { lines } = layout(t), first = lines[0], [l, , r] = t.box, kind = paragraphs(t)[0].style.justification.replace("justify-", ""), x = kind === "center" ? (l + r) / 2 : kind === "right" ? r : l; let out = { ...t, box: null, matrix: [...t.matrix.slice(0, 4), ...at(t.matrix, x, first.y)] }; for (const q of [...lines].reverse()) if (q.soft) out = retype(out, out.text.slice(0, q.to) + "\n" + out.text.slice(q.to)); return repara(out, p => ({ justification: /^justify-(center|right)$/.test(p.justification) ? p.justification.slice(8) : p.justification.replace(/^justify-.*/, "left") })); });

/* ---------- bent text ---------- */
const plainWarp = { style: "none", value: 0, perspective: 0, perspectiveOther: 0, rotate: "horizontal" };
/** The window Warp Text. Typing goes on afterwards. */
export async function warpText() {
  const node = now?.node || (active()?.kind === "text" ? active() : null); if (!node) return; if (node.locked) return say("This layer is locked."); if (node.text.path) return say("Text on a path cannot be warped here."); await readyFor(node.text); const old = node.text, w = { ...plainWarp, ...(old.warp || {}) };
  const show = () => { node.text = { ...old, warp: w.style === "none" ? null : { ...w }, warped: false }; redraw(node); changed("live"); if (now) lay(); }, body = el("div", { class: "column" }), percent = [-100, 100, 0, 1, "%"];
  const build = () => { body.replaceChildren(el("label", { class: "line" }, "Style", pull([["none", "None"], ...Object.entries(WARPS)], w.style, v => { if (w.style === "none") w.value = 50; w.style = v; build(); show(); }, "Style")), ...(w.style === "none" ? [] : [choice({ horizontal: "Horizontal", vertical: "Vertical" }, w.rotate, v => { w.rotate = v; show(); }, "Direction"), ...[["value", "Bend"], ["perspective", "Horizontal Distortion"], ["perspectiveOther", "Vertical Distortion"]].map(([k, name]) => slider(name, percent, w[k], v => { w[k] = v; show(); }))])); };
  build(); const good = await dialog("Warp Text", close => [body, oks(close)], { class: "aside" }); if (!good) { node.text = old; if (now) { redraw(node); changed("live"); lay(); } else revert(); return; }
  if (!now) commit("Warp Text"); told(); resume();
}
/** A line of a path near a place, for text on it. */
export const pathNear = (paths, x, y) => { let best = null; for (const p of paths || []) { if (p.knots.length < 2) continue; const n = nearLine(p, x, y); if (n.far * view.zoom < 8 && n.far < (best?.far ?? Infinity)) best = { ...n, path: p }; } return best; };
/** Text on a path, with x = 0 at the place that was clicked. */
export const newOn = ({ path, s }) => ({ ...newAt(0, 0), path: { knots: path.knots, open: path.open, start: s, flip: false } });
const putPath = (node, more) => { node.text = { ...node.text, path: more && { ...node.text.path, ...more } }; redraw(node); changed("live"); };
/** Path Selection on a text: pull it along its path, or over to the other side. Returns what to do on a move, or null. */
export async function pullText(node, x, y) { await readyFor(node.text); const place = (p, q) => nearLine(node.text.path, ...back(node.text.matrix, p, q)), first = place(x, y), { start } = node.text.path; return (p, q) => { const n = place(p, q); putPath(node, { start: start + n.s - first.s, flip: Math.abs(n.side) > node.text.size * .35 ? n.side > 0 : node.text.path.flip }); }; }
/** To the other side, on the same stretch of the path. */
export async function flipText() { const node = active(); if (!node?.text?.path) return; await readyFor(node.text); const { start, flip } = node.text.path, [l, , r] = extentOf(node.text); putPath(node, { flip: !flip, start: start + (flip ? -l - r : l + r) }); commit("Flip Text on Path"); }
export async function offPath() { const node = active(); if (!node?.text?.path) return; await readyFor(node.text); const go = bendOf(node.text)(0, 0), m = node.text.matrix; node.text = { ...node.text, path: null, matrix: [...m.slice(0, 4), ...at(m, ...go)] }; redraw(node); commit("Release Text from Path"); }

/* ---------- the pointer ---------- */
const back = (m, x, y) => { const d = m[0] * m[3] - m[1] * m[2] || 1e-9, u = x - m[4], v = y - m[5]; return [(m[3] * u - m[2] * v) / d, (m[0] * v - m[1] * u) / d]; };
function near(lines, v) { let best = 0, far = Infinity; lines.forEach((l, i) => { const d = v < l.y - l.up ? l.y - l.up - v : v > l.y + l.down ? v - l.y - l.down : 0; if (d < far) { far = d; best = i; } }); return best; }
const inLine = (l, u) => { let i = 0; while (i < l.xs.length - 1 && u > (l.xs[i] + l.xs[i + 1]) / 2) i++; return Math.min(l.from + i, l.soft && l.to > l.from ? l.to - 1 : l.to); };
/** The nearest place for the cursor in a bent text, and how far it is. */
function nearest(lines, go, u, v) { let best = 0, far = Infinity; for (const l of lines) l.xs.forEach((x, i) => { const [p, q] = go(x, l.y - l.up * .4), d = Math.hypot(p - u, q - v); if (d < far && !(l.soft && l.from + i === l.to && l.to > l.from)) { far = d; best = l.from + i; } }); return { best, far }; }
function indexAt(x, y) { const { lines } = layout(now.node.text), go = bendOf(now.node.text, lines); if (go) return nearest(lines, go, ...back(now.node.text.matrix, x, y)).best; const [u, v] = back(now.node.text.matrix, x, y); return inLine(lines[near(lines, v)], u); }
const ends = t => extentOf(t);
const SPOTS = [[0, 0], [.5, 0], [1, 0], [1, .5], [1, 1], [.5, 1], [0, 1], [0, .5]], spotsOf = t => { const go = t.warp && bendOf(t); return SPOTS.map(([u, v]) => { const p = [t.box[0] + (t.box[2] - t.box[0]) * u, t.box[1] + (t.box[3] - t.box[1]) * v]; return [u, v, ...toScreen(...at(t.matrix, ...(go ? go(...p) : p)))]; }); };
function spotAt(e) { const t = now.node.text, r = $("over").getBoundingClientRect(); return t.box && spotsOf(t).find(([, , x, y]) => Math.hypot(x - e.clientX + r.left, y - e.clientY + r.top) < 8); }
/** A press on the picture while typing. False when it is outside of the text. */
export function pressText(e) {
  if (!now) return false; const over = $("over"), { area, node } = now, spot = spotAt(e), [x, y] = toDoc(e), t = node.text, [u, v] = back(t.matrix, x, y), [l, top, r, b] = ends(t), room = 10 / (view.zoom * Math.hypot(t.matrix[0], t.matrix[1])); if (!spot) { const { lines } = layout(t), go = bendOf(t, lines); if (go ? nearest(lines, go, u, v).far > t.size + room : u < l - room || v < top - room || u > r + room || v > b + room) return false; }
  e.preventDefault(); area.focus(); const first = spot ? 0 : indexAt(x, y), box = t.box; let from = first, to = first;
  if (!spot) { if (e.shiftKey) from = area.selectionDirection === "backward" ? area.selectionEnd : area.selectionStart; else if (e.detail === 2) { while (from && /[\p{L}\p{N}_'’]/u.test(t.text[from - 1])) from--; while (to < t.text.length && /[\p{L}\p{N}_'’]/u.test(t.text[to])) to++; } else if (e.detail > 2) { from = t.text.lastIndexOf("\n", from - 1) + 1; to = t.text.indexOf("\n", to); if (to < 0) to = t.text.length; } choose(from, to); }
  const go = m => { const [p, q] = toDoc(m); if (!now) return; if (spot) { const [du, dv] = back(t.matrix, p, q), next = [...box]; if (spot[0] !== .5) next[spot[0] * 2] = spot[0] ? Math.max(box[0] + 8, du) : Math.min(box[2] - 8, du); if (spot[1] !== .5) next[1 + spot[1] * 2] = spot[1] ? Math.max(box[1] + 8, dv) : Math.min(box[3] - 8, dv); put({ ...now.node.text, box: next }); } else if (e.detail < 2) choose(from, indexAt(p, q)); };
  const stop = () => { over.removeEventListener("pointermove", go); over.removeEventListener("pointerup", stop); over.removeEventListener("pointercancel", stop); told(); }; over.setPointerCapture(e.pointerId); over.addEventListener("pointermove", go); over.addEventListener("pointerup", stop); over.addEventListener("pointercancel", stop); return true;
}
function cursorAt(e) { if (!now) return null; const s = spotAt(e); return s ? s[0] === .5 ? "ns-resize" : s[1] === .5 ? "ew-resize" : s[0] === s[1] ? "nwse-resize" : "nesw-resize" : "text"; }
function choose(from, to) { const { area } = now; area.setSelectionRange(Math.min(from, to), Math.max(from, to), to < from ? "backward" : "forward"); now.next = null; now.goal = null; since = Date.now(); lay(); }

/* ---------- keys ---------- */
/** Steps up and down in the usual sizes: two points, twenty thousandths, as in Photoshop. With Ctrl five times as much. */
function keys(e) {
  const { area, node } = now, ctrl = e.ctrlKey || e.metaKey, t = node.text, run = work => { e.preventDefault(); e.stopPropagation(); work(); }, unit = chosenText().unit, big = ctrl ? 5 : 1, code = e.code, shift = e.shiftKey, alt = e.altKey, [a, b] = range(); since = Date.now();
  if (e.key === "Escape" || e.key === "Enter" && (ctrl || code === "NumpadEnter")) return run(() => end(true));
  if (alt && /^Arrow/.test(e.key)) return run(() => {
    const way = { ArrowRight: 1, ArrowUp: 1 }[e.key] || -1, two = 2 / unit * big * way;
    if (/Left|Right/.test(e.key)) return a === b ? change(s => ({ autoKerning: false, kerning: (s.autoKerning ? 0 : s.kerning) + 20 * big * way }))  : change(s => ({ tracking: Math.max(-1000, s.tracking + 20 * big * way) }));
    if (shift) change(s => ({ baselineShift: s.baselineShift + two })); else change(s => ({ autoLeading: false, leading: Math.max(.1, leadingOf(s) - two) }));
  });
  if (ctrl && shift && !alt && (e.key === ">" || e.key === "<" || code === "Period" || code === "Comma")) return run(() => change(s => ({ fontSize: Math.max(.5, s.fontSize + (e.key === ">" || code === "Period" ? 2 : -2) / unit) })));
  if (ctrl && shift) {
    const flip = key => () => { const on = chosenText().style[key]; change({ [key]: !on }); }, caps = (key, n) => () => change({ [key]: chosenText().style[key] === n ? 0 : n });
    const work = alt ? { KeyA: () => change({ autoLeading: true }), KeyX: () => change({ verticalScale: 1 }), Equal: caps("fontBaseline", 2) }[code] : { KeyB: flip("fauxBold"), KeyI: flip("fauxItalic"), KeyU: flip("underline"), Slash: flip("strikethrough"), KeyK: caps("fontCaps", 2), KeyH: caps("fontCaps", 1), Equal: caps("fontBaseline", 1), KeyX: () => change({ horizontalScale: 1 }), KeyQ: () => change({ tracking: 0 }), KeyL: () => changePara({ justification: "left" }), KeyC: () => changePara({ justification: "center" }), KeyR: () => changePara({ justification: "right" }), KeyJ: () => changePara({ justification: "justify-left" }), KeyF: () => changePara({ justification: "justify-all" }) }[code];
    if (work) return run(work);
  }
  if (ctrl && !shift && !alt && code === "KeyT") return run(() => document.dispatchEvent(new Event("character")));
  if (["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key) && !alt && !(ctrl && e.key.startsWith("Arrow"))) {
    if (ctrl) return; const { lines } = layout(t), at = area.selectionDirection === "backward" ? a : b, fixed = area.selectionDirection === "backward" ? b : a, k = lineOf(lines, at), l = lines[k], u = now.goal ?? l.xs[at - l.from]; let to;
    if (e.key === "Home") to = l.from; else if (e.key === "End") to = l.soft && l.to > l.from ? l.to - 1 : l.to; else { const n = k + (e.key === "ArrowUp" ? -1 : 1); to = n < 0 ? 0 : n >= lines.length ? t.text.length : inLine(lines[n], u); }
    return run(() => { choose(shift ? fixed : to, to); if (e.key.startsWith("Arrow")) now.goal = u; told(); });
  }
  now.goal = null; if (!ctrl && e.key.length === 1) return; setTimeout(() => { if (now) { const [p, q] = range(); if (p !== a || q !== b) now.next = null; lay(); told(); } });
}
const lineOf = (lines, i) => { const k = lines.findIndex(l => i >= l.from && (l.soft ? i < l.to : i <= l.to)); return k < 0 ? lines.length - 1 : k; };

/* ---------- the cursor and the selection ---------- */
let since = 0;
function lay() { if (!now) return; const { lines } = layout(now.node.text), [a, b] = range(), i = now.area.selectionDirection === "backward" ? a : b, l = lines[lineOf(lines, i)], bend = bendOf(now.node.text, lines), spot = [l.xs[i - l.from] ?? 0, l.y], [x, y] = toScreen(...at(now.node.text.matrix, ...(bend ? bend(...spot) : spot))); Object.assign(now.area.style, { left: Math.max(0, Math.min(view.W - 4, x)) + "px", top: Math.max(0, Math.min(view.H - 20, y - 16)) + "px" }); refresh(); }
/** The path under the letters, and a cross where they begin. */
function pathLine(c) {
  const node = now?.node || active(); if (!node?.text?.path || node.kind !== "text" || !["text", "node"].includes(tool.id)) return; const { matrix: m, path } = node.text, { knots, open } = path, go = (x, y) => toScreen(...at(m, x, y)), n = knots.length;
  c.beginPath(); c.moveTo(...go(knots[0].points[2], knots[0].points[3])); for (let i = 0; i < n - (open ? 1 : 0); i++) { const a = knots[i].points, b = knots[(i + 1) % n].points; c.bezierCurveTo(...go(a[4], a[5]), ...go(b[0], b[1]), ...go(b[2], b[3])); } c.strokeStyle = "#2ba7ab"; c.lineWidth = 1; c.stroke();
  const [x, y] = go(...bendOf(node.text)(0, 0)); c.beginPath(); c.moveTo(x - 4, y - 4); c.lineTo(x + 4, y + 4); c.moveTo(x + 4, y - 4); c.lineTo(x - 4, y + 4); c.lineWidth = 1.5; c.stroke();
}
overs.push(c => {
  pathLine(c); if (!now) return; const t = now.node.text, { lines } = layout(t), [a, b] = range(), bend = bendOf(t, lines), go = (u, v) => toScreen(...at(t.matrix, ...(bend ? bend(u, v) : [u, v])));
  const run = (p, q) => { const n = bend ? 32 : 1; for (let i = 1; i <= n; i++) c.lineTo(...go(p[0] + (q[0] - p[0]) * i / n, p[1] + (q[1] - p[1]) * i / n)); }, shape = list => { c.beginPath(); c.moveTo(...go(...list[0])); list.forEach((p, i) => run(p, list[(i + 1) % list.length])); c.closePath(); };
  if (a !== b) { c.fillStyle = "rgba(43,167,171,.38)"; for (const l of lines) { const p = Math.max(a, l.from), q = Math.min(b, l.to); if (p > q || p === q && !(l.from === l.to && a <= l.from && b > l.to)) continue; const u = l.xs[p - l.from], w = q === p ? l.up * .3 : l.xs[q - l.from] - u; shape([[u, l.y - l.up], [u + w, l.y - l.up], [u + w, l.y + l.down], [u, l.y + l.down]]); c.fill(); } }
  const line = (color, width) => { c.strokeStyle = color; c.lineWidth = width; c.stroke(); };
  if (t.box) { const [l, u, r, d] = t.box; shape([[l, u], [r, u], [r, d], [l, d]]); c.setLineDash([4, 3]); line("#2ba7ab", 1); c.setLineDash([]); for (const [, , x, y] of spotsOf(t)) { c.fillStyle = "#fff"; c.fillRect(Math.round(x) - 3, Math.round(y) - 3, 6, 6); c.lineWidth = 1; c.strokeStyle = "#176f74"; c.strokeRect(Math.round(x) - 3, Math.round(y) - 3, 6, 6); } if (lines.at(-1).y > d + .5) { const [x, y] = go(r, d); c.fillStyle = "#b5573a"; c.fillRect(x - 5, y - 5, 10, 10); c.strokeStyle = "#fff"; c.beginPath(); c.moveTo(x - 3, y); c.lineTo(x + 3, y); c.moveTo(x, y - 3); c.lineTo(x, y + 3); c.stroke(); } }
  else if (!t.path) for (const l of lines) { c.beginPath(); c.moveTo(...go(l.xs[0], l.y + 1)); run([l.xs[0], l.y + 1], [l.xs.at(-1), l.y + 1]); line("rgba(43,167,171,.75)", 1); }
  if (a === b && (Date.now() - since) % 1060 < 530) { const l = lines[lineOf(lines, a)], u = l.xs[a - l.from] ?? l.xs.at(-1); c.beginPath(); c.moveTo(...go(u, l.y - l.up * .95)); c.lineTo(...go(u, l.y + l.down * .95)); line("rgba(255,255,255,.8)", 3); line("#111", 1.2); }
});
setInterval(() => { if (now && !document.hidden) refresh(); }, 265);

export function end(yes) {
  if (!now) return false; const { node, area, old, fresh } = now; now = null; area.remove(); refresh(); told(); if (find(node.id) !== node) return true;
  if (!yes) { revert(); return true; }
  if (!node.text.text.trim()) { if (fresh) revert(); else { const l = listOf(node.id); l.splice(l.indexOf(node), 1); pick(l.length ? [l.at(-1).id] : []); commit("Delete Layer"); } } else if (node.text !== old || fresh) commit(fresh ? "New Type Layer" : "Edit Type Layer");
  return true;
}
setTextCursor(cursorAt); document.addEventListener("write", e => write(e.detail)); document.addEventListener("zoom", lay); document.addEventListener("leaving", () => end(true)); document.addEventListener("tool", () => { if (tool.id !== "text") end(true); });
document.addEventListener("selectionchange", () => { if (now && document.activeElement === now.area) { refresh(); } });
onChange(what => { if (what === "live") lay(); });
document.addEventListener("color", () => { if (now && !document.querySelector("#options .picking")) change({ fillColor: Object.fromEntries(["r", "g", "b"].map((k, i) => [k, parseInt(state.color.slice(1 + i * 2, 3 + i * 2), 16)])) }); });
