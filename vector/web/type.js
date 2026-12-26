"use strict";
/* Text: what it looks like, changing it, and writing on the page. The helper sets the lines (../shared/text), so the page and the
   saved file always match. words.py lists what a text object holds. */

/** What letters and paragraphs are when nothing else is said. */
const LETTER_USUAL = { autoLeading: true, tracking: 0, autoKerning: true, optical: false, kerning: null, baselineShift: 0, horizontalScale: 1, verticalScale: 1, characterRotation: 0, shift: 0, fauxBold: false, fauxItalic: false, fontCaps: 0, fontBaseline: 0, underline: false, strikethrough: false, ligatures: true, dLigatures: false, contextual: true, features: {}, language: "", noBreak: false };
const PARA_USUAL = { firstLineIndent: 0, startIndent: 0, endIndent: 0, spaceBefore: 0, spaceAfter: 0, autoHyphenate: false, hyphenatedWordSize: 6, preHyphen: 2, postHyphen: 2, consecutiveHyphens: 2, hyphenateCaps: true, wordSpacing: [.8, 1, 1.33], letterSpacing: [0, 0, 0], glyphSpacing: [1, 1, 1], everyLine: true, hanging: false, tabs: 36 };
/** Values that are lengths. They grow with the object. */
const LONG = ["fontSize", "leading", "baselineShift", "firstLineIndent", "startIndent", "endIndent", "spaceBefore", "spaceAfter", "tabs", "gutter", "inset"];
/** What belongs to one frame, and not to the words that flow through it. */
const FRAME = ["m", "wrap", "height", "top", "columns", "gutter", "inset", "area", "along", "from", "next"], SEEN = ["d", "bits", "box", "rest"];
const textStyle = { font: null, size: 12, align: "left", tracking: 0, leading: 1.2 };
const same2 = (a, b) => JSON.stringify(a) === JSON.stringify(b), without = (o, keys) => Object.fromEntries(Object.entries(o || {}).filter(([k, v]) => !keys.includes(k) && v !== undefined)), some2 = o => o && Object.keys(o).length ? o : undefined;

/* ---- letters ---- */
/** The parts of a text that look alike: [{ a, b, s }]. */
function spans(n) { const out = [], end = (n.text || "").length; let a = 0; for (const r of n.runs || []) { if (a >= end) break; const b = Math.min(a + r.n, end); if (b > a) out.push({ a, b, s: r.s }); a = b; } if (a < end || !out.length) out.push({ a, b: end, s: {} }); return out; }
/** Back to what is kept. Neighbors that look alike become one. */
function runsOf(list) { const out = []; for (const { a, b, s } of list) { if (b <= a) continue; const last = out[out.length - 1]; if (last && same2(last.s, s)) last.n += b - a; else out.push({ n: b - a, s }); } while (out.length && !some2(out[out.length - 1].s)) out.pop(); return out.length ? out : undefined; }
const baseLetter = n => ({ ...LETTER_USUAL, fontSize: n.size, font: n.font, tracking: n.tracking || 0, fill: n.fill, ...n.style });
function letterOf(n, i) { const at0 = spans(n).find(r => i >= r.a && i < r.b); return { ...baseLetter(n), ...at0?.s }; }
/** Letters a to b get other values. All letters: it is the look of the object itself. */
function dressLetters(n, patch, a = 0, b = (n.text || "").length) {
  const keys = Object.keys(patch);
  if (!a && b >= (n.text || "").length) {
    const style = { ...without(n.style, keys), ...without(patch, ["fontSize", "font", "tracking"]) }, out = { style: some2(style), runs: runsOf(spans(n).map(r => ({ ...r, s: without(r.s, keys) }))) };
    if ("fontSize" in patch) out.size = patch.fontSize; if (patch.font) out.font = patch.font; if ("tracking" in patch) out.tracking = patch.tracking; return out;
  }
  return { runs: runsOf(spans(n).flatMap(r => [{ ...r, b: Math.min(r.b, a) }, { a: Math.max(r.a, a), b: Math.min(r.b, b), s: { ...r.s, ...patch } }, { ...r, a: Math.max(r.a, b) }])) };
}
/* ---- paragraphs ---- */
const JUSTIFY = { justify: "justify-left" }, basePara = n => ({ ...PARA_USUAL, justification: JUSTIFY[n.align] || n.align || "left", ...n.para }), paraAt = (n, i) => (n.text || "").slice(0, i).split("\n").length - 1;
const paraOf = (n, k) => ({ ...basePara(n), ...n.paras?.[k] });
function dressParas(n, patch, first, last) {
  const keys = Object.keys(patch), count = (n.text || "").split("\n").length;
  if (first == null || !first && last >= count - 1) { const out = { para: some2({ ...without(n.para, keys), ...patch }), paras: cleanParas((n.paras || []).map(p => without(p, keys))) }; if (patch.justification) out.align = patch.justification.startsWith("justify") ? "justify" : patch.justification; return out; }
  return { paras: cleanParas(Array.from({ length: count }, (_, k) => k >= first && k <= last ? { ...n.paras?.[k], ...patch } : n.paras?.[k] || {})) };
}
const cleanParas = list => { const out = [...list]; while (out.length && !some2(out[out.length - 1])) out.pop(); return out.length ? out : undefined; };
/** Other words: letters that stay keep their look, new ones take that of the letter before. */
function reword(n, text, caret, look) {
  const old = n.text || ""; let tail = 0; const most = Math.min(old.length, text.length); while (tail < most && old[old.length - 1 - tail] === text[text.length - 1 - tail] && (caret == null || text.length - tail > caret)) tail++;
  let head2 = 0; while (head2 < most - tail && old[head2] === text[head2]) head2++;
  const from = old.length - tail, more = text.length - tail - head2, before = head2 && (old[head2 - 1] !== "\n" || head2 >= old.length) ? head2 - 1 : head2, list = spans(n), s = without({ ...(list.find(r => before >= r.a && before < r.b) || list[list.length - 1]).s, ...look }, look?.gone || ["gone"]), count = t => t.split("\n").length - 1, k = paraAt(n, head2), paras = [...(n.paras || [])];
  if (n.paras) { while (paras.length <= k) paras.push({}); paras.splice(k + 1, count(old.slice(head2, from)), ...Array.from({ length: count(text.slice(head2, head2 + more)) }, () => ({ ...paras[k] }))); }
  return { text, runs: runsOf([...list.map(r => ({ ...r, b: Math.min(r.b, head2) })), { a: 0, b: more, s }, ...list.map(r => ({ ...r, a: Math.max(r.a, from) }))]), paras: n.paras ? cleanParas(paras) : undefined };
}

/* ---- setting the lines anew ---- */
const pending = new Map();
const headOf = n => n.from && find(n.from)?.node || n, framesOf = n => { const h = headOf(n); return [h, ...(h.next || []).map(i => find(i)?.node).filter(Boolean)]; };
const asked2 = n => without(n, [...SEEN, "codes", "name"]);
/** Change texts: [[id, patch]]. All of it is one step to undo. `quiet` belongs to the step before.
    One question goes to the helper at a time. What changes meanwhile goes along with the next one, so fast typing never waits in line. */
let setting = null, waiting = null;
function retypeAll(list, label = "", quiet) {
  const next = waiting ||= { heads: new Set(), label, quiet: true }; next.label = label; if (!quiet) next.quiet = false;
  for (const [id, patch] of list) { const n = find(id)?.node; if (!n) continue; const h = headOf(n), keep = (i, p) => pending.set(i, { ...pending.get(i), ...p }); keep(n.id, n === h ? patch : Object.fromEntries(Object.entries(patch).filter(([k]) => FRAME.includes(k)))); if (n !== h) keep(h.id, without2(patch)); next.heads.add(h.id); }
  const run = () => { waiting = null; return setting = setLines(next).finally(() => { setting = null; }); }; return next.done ||= setting ? setting.then(run) : run();
}
const setLines = attempt(async ({ heads, label, quiet }) => {
  const list = [...heads].filter(i => find(i)).map(id => { const nodes = framesOf(find(id).node); return { sent: nodes.map(n => pending.get(n.id)), nodes: nodes.map(n => ({ ...n, ...pending.get(n.id) })) }; }), change = new Map(); let word = "";
  try { await Promise.all(list.map(async x => { x.r = await api("text", { ...asked2(x.nodes[0]), key, chain: x.nodes.slice(1).map(asked2) }); })); } catch (e) { for (const { nodes } of list) nodes.forEach(n => pending.delete(n.id)); throw e; }
  for (const { nodes, sent, r } of list) {
    const [h] = nodes; if (!find(h.id)) continue; if (typing === h.id) caretLines = r.lines; if (touched?.id === h.id) touched.lines = r.lines;
    nodes.forEach((n, k) => {
      const now = find(n.id)?.node, look = k ? r.chain[k - 1] : r, next = { ...now, ...sent[k], d: look.d, box: look.box, bits: look.bits, rest: k === nodes.length - 1 && r.rest != null ? r.rest : undefined }; if (pending.get(n.id) === sent[k]) pending.delete(n.id); if (!now) return; delete next.codes;
      if (!k) { next.font = r.font; if (r.runs) next.runs = r.runs; } else { const a = r.cut[k - 1], b = r.cut.slice(k).find(v => v != null) ?? r.rest ?? undefined; next.text = a == null ? "" : h.text.slice(a, b); }
      change.set(n.id, without(next, []));
    });
    if (r.lost) word = `The font in the file does not have "${r.lost}". This text now uses ${r.font.name}.`; else if (r.missing) word ||= "This font does not have some of these letters.";
  }
  if (change.size) { const next = patched(new Set(change.keys()), n => change.get(n.id)); if (quiet) { doc = next; changed(); draw(); } else commit(next, label); } moveTyping(); if (word) note(word);
});
const without2 = patch => Object.fromEntries(Object.entries(patch).filter(([k]) => !FRAME.includes(k)));
const retype = (id, patch) => retypeAll([[id, patch]], "text" + (find(id)?.node.from || id));
/** Frames of a text that lost their first one, or are gone, or were pasted alone. */
function mendThreads(next, before) {
  if (!next) return next; const all = new Map(); for (const n of walk(next.layers)) if (n.type === "text" && (n.next || n.from)) all.set(n.id, n); if (!all.size) return next;
  const change = new Map(), again2 = new Set();
  for (const n of all.values()) {
    if (n.next) { const good = n.next.filter(i => all.get(i)?.from === n.id); if (good.length !== n.next.length) { change.set(n.id, without({ ...n, next: good.length ? good : undefined }, [])); again2.add(n.id); } }
    if (!n.from || all.get(n.from)?.next?.includes(n.id)) continue;
    const old = !all.has(n.from) && before && [...walk(before.layers)].find(x => x.id === n.from), rest = (old?.next || []).filter(i => all.get(i)?.from === n.from);
    if (rest[0] === n.id) change.set(n.id, without({ ...n, ...without(old, [...FRAME, ...SEEN, "id", "name", "codes"]), next: rest.length > 1 ? rest.slice(1) : undefined }, ["from"])); else change.set(n.id, rest.length ? { ...n, from: rest[0] } : without(n, ["from"])); again2.add(rest[0] || n.id);
  }
  if (!change.size) return next; setTimeout(() => retypeAll([...again2].filter(i => find(i)).map(i => [i, {}]), "", true)); return patched(new Set(change.keys()), n => change.get(n.id), next);
}

/* ---- what is chosen, and changing it ---- */
let nextLook = null; // how the next letter will look, when something is changed without any letter marked
const typedNode = () => { const n = typing && find(typing)?.node; return n ? { ...n, ...pending.get(typing) } : null; }, typedPlace = () => typing ? [$("typing").selectionStart, $("typing").selectionEnd, nextLook] : touched ? [touched.id, touched.i] : 0;
/** The chosen letters: [[text, from, to]]. */
function markedIn() { if (!doc) return []; const n = typedNode(); if (n) return [[n, $("typing").selectionStart, $("typing").selectionEnd]]; if (touched && find(touched.id)) return [[find(touched.id).node, touched.i, touched.i + touchSize()]]; return [...new Set(chosenTexts().map(headOf))].map(h => [h, 0, (h.text || "").length]); }
/** A value that all chosen letters share, in points on the page. Undefined when they differ. */
function letterNow(k) {
  const found = new Set(); let out; const add = (n, s) => { let v = k === "leading" && s.autoLeading ? s.fontSize * (n.leading || 1.2) : s[k]; if (LONG.includes(k) && typeof v === "number") v = r3(v * scaleOf(n.m)); found.add(JSON.stringify(v ?? null)); out = v; }, all = markedIn();
  if (!all.length) { add({ ...textStyle, m: ONE }, baseLetter({ ...textStyle, fill: style.fill })); return out; }
  for (const [n, a, b] of all) { if (a === b) add(n, { ...letterOf(n, Math.max(a - 1, 0)), ...nextLook }); else for (const r of spans(n)) if (r.b > a && r.a < b) add(n, { ...baseLetter(n), ...r.s }); } return found.size === 1 ? out : undefined;
}
const local = (n, patch) => { const s = scaleOf(n.m); return s === 1 ? patch : Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, LONG.includes(k) && typeof v === "number" ? r3(v / s) : v])); };
function setLetter(patch) {
  const keep = markedIn().length ? Object.fromEntries(Object.entries(patch).filter(([k]) => k === "font" || k === "fontSize")) : without(patch, ["fill", "kerning"]); // new texts start like this
  Object.assign(textStyle, without(dressLetters({ ...textStyle, text: "" }, keep), ["runs"]));
  const all = markedIn(); if (!all.length) return draw(); const [n, a, b] = all[0];
  if (typing && a === b && n.text) { nextLook = { ...nextLook, ...local(n, patch) }; return draw(); }
  retypeAll(all.map(([t, x, y]) => [t.id, dressLetters(t, local(t, patch), ...(typing && !t.text ? [] : [x, y]))]), "letters" + all.map(t => t[0].id) + Object.keys(patch));
}
function paraNow(k) {
  const found = new Set(); let out; const add = (n, p) => { let v = p[k]; if (LONG.includes(k)) v = r3(v * scaleOf(n.m)); found.add(JSON.stringify(v ?? null)); out = v; }, all = markedIn(); if (!all.length) { add({ m: ONE }, basePara(textStyle)); return out; }
  for (const [n, a, b] of all) for (let i = paraAt(n, a); i <= paraAt(n, b); i++) add(n, paraOf(n, i)); return found.size === 1 ? out : undefined;
}
function setPara(patch) {
  const all = markedIn(); if (!all.length) { Object.assign(textStyle, without(dressParas({ ...textStyle, text: "" }, patch), ["paras"])); return draw(); }
  retypeAll(all.map(([n, a, b]) => [n.id, dressParas(n, local(n, patch), ...(typing || touched ? [paraAt(n, a), paraAt(n, b)] : []))]), "paras" + all.map(t => t[0].id) + Object.keys(patch));
}
const setTextSize = v => setLetter({ fontSize: v });
/** A color for marked letters only. */
function paintLetters(patch) {
  const all = markedIn(), k = Object.keys(patch)[0]; if (!typing && !touched || !["fill", "stroke", "width"].includes(k) || !all.length) return false; const [n, a, b] = all[0]; if (typing && a === b) { if (!n.text || !patch.fill || patch.fill.kind) return false; nextLook = { ...nextLook, fill: patch.fill }; draw(); return true; }
  if (!a && b === n.text.length) return false; if (patch[k]?.kind) { note("A gradient goes over a whole text. Choose the text with the Selection Tool for it."); return true; } if (!patch[k]) { note("Single letters cannot be without a color. Make them white, or set their opacity by creating outlines."); return true; }
  setLetter(k === "width" ? { strokeWidth: patch.width } : { [k]: patch[k] }); return true;
}
/** A new color for a whole text replaces those of single letters. */
function plainLetters(n, patch) { const keys = ["fill", "stroke"].filter(k => k in patch); if (!keys.length || !n.runs && !n.bits) return n; const out = { ...n, runs: runsOf(spans(n).map(r => ({ ...r, s: without(r.s, keys) }))), bits: n.bits?.map(b => ({ ...b, ...Object.fromEntries(keys.map(k => [k, undefined])) })) }; return without(out, []); }

/* ---- showing ---- */
function dressText(item, n) {
  const kids = []; if (n.height && n.wrap || n.area) { const [x0, y0, x1, y1] = n.box || [0, 0, 1, 1]; kids.push(svg("rect", { x: x0, y: y0, width: Math.max(x1 - x0, 0), height: Math.max(y1 - y0, 0), fill: "none", stroke: "none" })); }
  if (n.along && !n.d) kids.push(svg("path", { d: pathData(n.along.path), fill: "none", stroke: "none" }));
  if (n.bits) for (const b of n.bits) kids.push(svg("path", { d: b.d, fill: b.fill ? b.fill.rgb : null, stroke: b.stroke ? b.stroke.rgb : b.bold && !n.stroke ? (b.fill || n.fill)?.kind ? null : (b.fill || n.fill)?.rgb : null, "stroke-width": b.strokeWidth || (b.bold && !n.stroke && !b.stroke ? b.bold : null), "stroke-linejoin": b.bold && !n.stroke ? "round" : null })); else kids.push(svg("path", { d: n.d || "M0 0" }));
  item.replaceChildren(...kids);
}
/** Groups with the shapes of the letters, by the id of each text. Linked frames come along. */
async function shapesOfTexts(texts) {
  const made2 = new Map(), done = new Set();
  for (const t of texts) {
    if (done.has(headOf(t).id)) continue; done.add(headOf(t).id); const nodes = framesOf(t), r = t.codes ? { parts: (await api("letters", { d: t.d })).parts } : await api("text", { ...asked2(nodes[0]), key, chain: nodes.slice(1).map(asked2), shapes: true });
    nodes.forEach((n, k) => {
      const look = k ? r.chain[k - 1] : r, plain = { ...without(n, [...SEEN, ...FRAME, "text", "font", "size", "codes", "align", "tracking", "leading", "style", "runs", "para", "paras", "id", "name"]) }, bits = look.bits || [{ parts: look.parts }];
      made2.set(n.id, { id: newId(), type: "group", name: (n.text || "Type").slice(0, 40), opacity: n.opacity ?? 1, blend: n.blend, children: bits.flatMap(b => { const own = { ...plain, ...(b.fill ? { fill: b.fill } : {}), ...(b.stroke ? { stroke: b.stroke } : {}), ...(b.strokeWidth ? { width: b.strokeWidth } : {}) }; if (b.bold && !own.stroke) Object.assign(own, { stroke: own.fill, width: r3(b.bold * scaleOf(n.m)), join: "round" }); return letterShapes(moveShape(b.parts, n.m)).map(shape => ({ ...own, id: newId(), type: "path", opacity: 1, blend: undefined, shape })); }) });
    });
  }
  return made2;
}
const textToShapes = attempt(async () => {
  const texts = leavesOf(picked()).filter(n => n.type === "text"); if (!texts.length) return note("Choose a text first."); if (typing) stopTyping(); const made2 = await shapesOfTexts(texts);
  commit(withLayers(remap(doc.layers, n => made2.get(n.id) || n))); choose([...made2.values()].map(n => n.id)); draw(); note("The letters are shapes now. Double-click one to change its points.");
});
/** Lines that were separate in an opened file become one text with a frame. */
const joinTexts = attempt(async () => {
  const nodes = picked().filter(n => n.type === "text" && Math.abs(n.m[1]) < 1e-3 && !n.from && !n.next); if (nodes.length < 2) return note("Choose at least two lines of text that are not turned.");
  const lines = [...nodes].sort((a, b) => a.m[5] - b.m[5] || a.m[4] - b.m[4]), first = lines[0], size = first.size * first.m[3], own = n => { const base = baseLetter(n), k = scaleOf(n.m) / scaleOf(first.m); return Object.fromEntries(Object.entries({ fontSize: r3(n.size * k), font: n.font, fill: n.fill }).filter(([key2, v]) => !same2(v, key2 === "fontSize" ? first.size : first[key2])).concat(Object.entries(n.style || {}).filter(([key2]) => !same2(base[key2], first.style?.[key2])))); };
  let text = "", y = null; const steps = [], list = [];
  for (const n of lines) { const from = text.length; if (y == null || Math.abs(n.m[5] - y) < size * .4) text += (text && !/\s$/.test(text) ? " " : "") + n.text; else { steps.push(n.m[5] - y); text += (n.m[5] - y > size * 2 ? "\n\n" : /-$/.test(text) ? "" : " ") + n.text; } y = n.m[5]; list.push({ a: from, b: text.length - n.text.length, s: {} }, ...spans(n).map(r => ({ a: text.length - n.text.length + r.a, b: text.length - n.text.length + r.b, s: { ...own(n), ...r.s } }))); }
  const b = lines.map(boxOf).reduce(join2), small = steps.length ? Math.min(...steps) / size : 1.2, node = without({ ...first, id: newId(), text, runs: runsOf(list), m: [first.m[0], 0, 0, first.m[3], b[0], first.m[5]], wrap: r3((b[2] - b[0]) / first.m[0] + size * .1), leading: r3(clamp(small, .8, 3)), align: "left" }, ["codes"]);
  const r = await api("text", { ...asked2(node), key }); Object.assign(node, { d: r.d, box: r.box, bits: r.bits, font: r.font }); gather(() => [without(node, [])]);
});

/* ---- writing on the page ---- */
let typing = null, caretLines = []; // where the writing mark can stand, line by line, each in the space of its frame
const newText = attempt(async (x, y, wrap, height, more) => {
  if (!textStyle.font) textStyle.font = { key: fontList.usual };
  const node = without({ id: newId(), type: "text", text: "", ...textStyle, font: { ...textStyle.font }, m: more?.area || more?.along ? ONE : shift(r3(x), r3(y)), fill: black(), stroke: null, opacity: 1, d: "", box: more?.area || more?.along ? shapeBox(more.area || more.along.path) : [0, height ? 0 : -textStyle.size, wrap || 4, height || textStyle.size * .3], ...(wrap ? { wrap: r3(wrap) } : {}), ...(height ? { height: r3(height), top: 0 } : {}), ...without(more, ["take"]) }, []);
  const gone = more?.take; commit(gone ? withLayers(remap(doc.layers, n => n.id === gone ? node : n)) : withNew([node])); choose([node.id]); startTyping(node.id);
});
/** A hidden text box takes the keys, and the marks are drawn over the letters. With a place, the mark goes there. */
async function startTyping(id, p) {
  stopTyping(); const n = headOf(find(id).node); typing = n.id; nextLook = null; choose([n.id]); caretLines = []; placeSeen = "";
  const t = $("typing"); t.value = n.text; t.hidden = false; moveTyping(); t.focus(); t.setSelectionRange(n.text.length, n.text.length); draw();
  const r = await api("text", { ...asked2(n), key, chain: framesOf(n).slice(1).map(asked2) }).catch(() => null); if (typing !== n.id || !r) return;
  if (!caretLines.length) caretLines = r.lines; if (p) { const i = letterAt(p); t.setSelectionRange(i, i); } drawOver(); moveTyping();
}
/** The words in the hidden box changed. */
function wrote(text) { const n = typedNode(); if (!n) return; retype(typing, reword(n, text, $("typing").selectionEnd, nextLook)); nextLook = null; }
function insertText(text) { const t = $("typing"); if (!typing) return note("Click into a text first."); t.setRangeText(text, t.selectionStart, t.selectionEnd, "end"); wrote(t.value); t.focus(); }
let placeSeen = "";
/** The mark moved: a look chosen for the next letter is gone, and the panels show the letters at the new place. */
function looked() { const t = $("typing"), now = `${t.selectionStart} ${t.selectionEnd} ${t.value.length}`; if (now === placeSeen) return; if (placeSeen && placeSeen.split(" ")[2] === now.split(" ")[2]) nextLook = null; placeSeen = now; draw(); }
const stopsOf = l => (l.x || l.spots).length;
/** The line of a letter and its place there. `turn` is the angle on a path. */
function caretOf(i) {
  let line = 0; while (line < caretLines.length - 1 && i >= caretLines[line + 1].a) line++; const l = caretLines[line]; if (!l) return { line: 0, i: 0, x: 0, y: 0, turn: 0, up: 1, low: 0, frame: 0 };
  const k = clamp(i - l.a, 0, stopsOf(l) - 1), s = l.spots?.[k]; return { line, i: k, x: s ? s[0] : l.x[k], y: s ? s[1] : l.y, turn: s ? s[2] : 0, up: l.up, low: l.low, frame: l.frame };
}
const nearestIn = (line, x) => { const l = caretLines[line]; return l.a + (l.x || l.spots.map(s => s[0])).reduce((best, v, i, all) => Math.abs(v - x) < Math.abs(all[best] - x) ? i : best, 0); };
function placeIn(lines, frames, p) {
  let best = null; lines.forEach((l, k) => { const n = frames[l.frame]; if (!n) return; const [x, y] = at(inverse(n.m), ...p), s = scaleOf(n.m); if (l.spots) return l.spots.forEach((q, i) => { const d = Math.hypot(q[0] - x, q[1] - y) * s; if (!best || d < best.d) best = { d, line: k, i }; });
    const d = Math.hypot(Math.max(l.x[0] - x, 0, x - l.x[l.x.length - 1]), 3 * Math.max(l.y - l.up - y, 0, y - l.y - l.low)) * s; if (!best || d < best.d) best = { d, line: k, x }; }); return best;
}
function letterAt(p) { const n = find(typing)?.node, b = n && placeIn(caretLines, framesOf(n), p); return !b ? 0 : b.i != null ? caretLines[b.line].a + b.i : nearestIn(b.line, b.x); }
/** Select from one letter to another. The mark stays at the second. */
function markLetters(a, b) { $("typing").setSelectionRange(Math.min(a, b), Math.max(a, b), b < a ? "backward" : "forward"); looked(); drawOver(); moveTyping(); }
function wordAt(i) { const v = $("typing").value; let a = i, b = i; const letter = c => c && /[\p{L}\p{N}\p{M}'’_-]/u.test(c); while (letter(v[a - 1])) a--; while (letter(v[b])) b++; markLetters(a, b === a ? Math.min(b + 1, v.length) : b); }
function wholeParagraph(i) { const v = $("typing").value, b = v.indexOf("\n", i); markLetters(v.lastIndexOf("\n", i - 1) + 1, b < 0 ? v.length : b); }
/** Keys that move by lines: the hidden box does not know where the lines break. */
function lineKey(e) {
  const t = $("typing"), way = t.selectionDirection === "backward", from = way ? t.selectionStart : t.selectionEnd, tail = way ? t.selectionEnd : t.selectionStart, now = caretOf(from); if (!caretLines.length) return false;
  const l = caretLines[now.line], next = caretLines[now.line + 1]; let to; if (e.key === "Home") to = l.a; else if (e.key === "End") to = l.a + stopsOf(l) - 1;
  else { const line2 = now.line + (e.key === "ArrowUp" ? -1 : 1); to = line2 < 0 ? 0 : !next && line2 > now.line ? t.value.length : nearestIn(line2, now.x); }
  markLetters(e.shiftKey ? tail : to, to); return true;
}
/** Keys of Illustrator while writing. */
function typeKey(e) {
  const t = $("typing"), marked = t.selectionStart !== t.selectionEnd, name = keyName(e), step2 = { ArrowLeft: -20, ArrowRight: 20 }[e.key];
  if (e.key === "Enter" && e.shiftKey) { insertText("\u2028"); return true; }
  if (e.altKey && !e.ctrlKey && !e.shiftKey && step2) { if (marked) setLetter({ tracking: (letterNow("tracking") ?? 0) + step2 }); else kernBefore((letterNow("kerning") ?? 0) + step2); return true; }
  if (e.altKey && !e.ctrlKey && /^Arrow(Up|Down)$/.test(e.key)) { const up = e.key === "ArrowUp" ? 1 : -1; e.shiftKey ? setLetter({ baselineShift: (letterNow("baselineShift") ?? 0) + 2 * up }) : setLetter({ autoLeading: false, leading: Math.max(.5, r3((letterNow("leading") ?? 12) - 2 * up)) }); return true; }
  if (name.startsWith("Ctrl+")) { const c = command(name); if (c?.type) { if (!c.off) c.run(); return true; } } return false;
}
/** The distance between the two letters at the mark. Nothing: what the font says. */
function kernBefore(v) { const n = typedNode(), i = $("typing").selectionStart; if (!n || !i) return; const a = i - (n.text.codePointAt(i - 2) > 0xffff ? 2 : 1); retype(typing, dressLetters2(n, { kerning: v == null ? undefined : v }, a, i)); }
/** As dressLetters, but always for these letters alone. */
function dressLetters2(n, patch, a, b) { return { runs: runsOf(spans(n).flatMap(r => [{ ...r, b: Math.min(r.b, a) }, { a: Math.max(r.a, a), b: Math.min(r.b, b), s: without({ ...r.s, ...patch }, []) }, { ...r, a: Math.max(r.a, b) }])) }; }
let hiddenSigns = false;
function drawCaret() {
  const n = find(typing)?.node, t = $("typing"); if (!n || !caretLines.length) return []; const frames = framesOf(n), out = [];
  const corner2 = (c, x, y) => toScreen(...at(frames[c.frame]?.m || n.m, c.x + Math.cos(c.turn) * x - Math.sin(c.turn) * y, c.y + Math.sin(c.turn) * x + Math.cos(c.turn) * y)).map(v => v.toFixed(1)).join(","), a = caretOf(t.selectionStart), b = caretOf(t.selectionEnd), size = n.size;
  if (hiddenSigns) for (const l of caretLines.slice(0, 400)) for (let k = 0; k < stopsOf(l); k++) { const c = n.text[l.a + k], sign = { " ": "·", "\t": "»", "\n": "¶", "\u2028": "¬", "\u00a0": "°", "\u00ad": "-" }[c] || (l.a + k === n.text.length ? "#" : ""); if (sign) { const q = caretOf(l.a + k), [x, y] = corner2(q, (c === " " ? size * .06 : 0), 0).split(","); out.push(svg("text", { x, y, class: "sign", "font-size": clamp(size * scaleOf(n.m) * view.z * .8, 7, 60) }, sign)); } }
  if (t.selectionStart === t.selectionEnd) { const l = caretLines[a.line]; if (t.selectionStart <= l.a + stopsOf(l) - 1 || a.line < caretLines.length - 1) out.push(svg("path", { d: `M${corner2(a, 0, -a.up)}L${corner2(a, 0, a.low)}`, class: "caret" })); return out; }
  for (let k = a.line; k <= b.line; k++) {
    const l = caretLines[k], from = k === a.line ? a.i : 0, to = k === b.line ? b.i : stopsOf(l) - 1; if (l.spots) { const c = [from, to].map(i => caretOf(l.a + i)); let up = "", low = ""; for (let i = from; i <= to; i++) { const q = caretOf(l.a + i); up += (up ? "L" : "M") + corner2(q, 0, -l.up); low = "L" + corner2(q, 0, l.low) + low; } if (c) out.push(svg("path", { d: up + low + "Z", class: "marked" })); continue; }
    const c = { x: 0, y: l.y, turn: 0, frame: l.frame }, x0 = l.x[from], x1 = l.x[to] + (k === b.line ? 0 : size * .15); out.push(svg("path", { d: `M${corner2(c, x0, -l.up)}L${corner2(c, x1, -l.up)}L${corner2(c, x1, l.low)}L${corner2(c, x0, l.low)}Z`, class: "marked" }));
  }
  return out;
}
function moveTyping() { if (!typing) return; const n = find(typing)?.node; if (!n) return stopTyping(); const c = caretOf($("typing").selectionEnd), [x, y] = toScreen(...at((framesOf(n)[c.frame] || n).m, c.x, c.y)), r = $("stage").getBoundingClientRect(), t = $("typing"); t.style.left = clamp(x, 0, r.width - 20) + "px"; t.style.top = clamp(y - 14, 0, r.height - 20) + "px"; }
function stopTyping() {
  if (!typing) return; const id = typing, n = find(id)?.node; typing = null; nextLook = null; $("typing").hidden = true;
  if (!$("typing").value.trim() && n && !n.next && !n.height && !n.area) { choose([]); commit(withLayers(remap(doc.layers, x => x.id === id ? n.along ? { id: newId(), type: "path", shape: moveShape(n.along.path, n.m), ...lineStyle() } : null : x)), "text" + id); }
}
TOOLS.text = {
  twice(p) { if (typing) { const i = letterAt(p); Date.now() - twiceAt < 700 ? wholeParagraph(i) : wordAt(i); twiceAt = Date.now(); } },
  down(p, e) {
    const id = hit(e); if (id && find(id).node.type === "text") {
      const h = headOf(find(id).node); if (typing === h.id) { if (Date.now() - twiceAt < 450) { twiceAt = 0; wholeParagraph(letterAt(p)); return; } const a = letterAt(p), t = $("typing"), from = e.shiftKey ? t.selectionStart : a; t.focus(); markLetters(from, a); return { move(q) { markLetters(from, letterAt(q)); } }; }
      choose([h.id]); draw(); startTyping(id, p); return; }
    if (typing) return stopTyping();
    collectMarks(); const from = snapPoint(p, e);
    return { move(q) { const b = [Math.min(from[0], q[0]), Math.min(from[1], q[1]), Math.max(from[0], q[0]), Math.max(from[1], q[1])]; extra = () => [outline(boxShape(b, ONE), "marquee")]; drawOver(); },
      up(q, moved) { extra = null; guides = []; const wide = Math.abs(q[0] - from[0]), high = Math.abs(q[1] - from[1]), size = textStyle.size; moved && wide > 10 ? newText(Math.min(from[0], q[0]), Math.min(from[1], q[1]), wide, Math.max(high, size * 1.3)) : newText(from[0], from[1]); } };
  },
};
let twiceAt = 0;
