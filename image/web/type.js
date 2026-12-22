/* The words of a text layer and how they look. Every letter belongs to a run with one style, every line of typing to a paragraph.
   Names are those of a Photoshop file, lengths are pixels before `matrix`:
     styleRuns      [{ length, style: { font: { name }, fontSize, autoLeading, leading, tracking, autoKerning, kerning, baselineShift, horizontalScale, verticalScale,
                    fauxBold, fauxItalic, fontCaps, fontBaseline, underline, strikethrough, ligatures, fillColor } }], together as long as the text
     paragraphRuns  [{ length, style: { justification, startIndent, endIndent, firstLineIndent, spaceBefore, spaceAfter, autoLeading } }]
   `font`, `size`, `color` and so on beside them repeat the first run. A text is never changed: everything here returns a new one. */
import { rgb } from "/shared/files/psd.js";

const STYLE = { fontSize: 12, autoLeading: true, leading: 0, tracking: 0, autoKerning: true, kerning: 0, baselineShift: 0, horizontalScale: 1, verticalScale: 1, fauxBold: false, fauxItalic: false, fontCaps: 0, fontBaseline: 0, underline: false, strikethrough: false, ligatures: true, fillColor: { r: 0, g: 0, b: 0 } };
const PARA = { justification: "left", startIndent: 0, endIndent: 0, firstLineIndent: 0, spaceBefore: 0, spaceAfter: 0, autoLeading: 1.2 };
export const like = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);
const flat = t => ({ font: { name: t.font }, fontSize: t.size, autoLeading: false, leading: t.leading ?? t.size * 1.2, tracking: t.tracking || 0, fauxBold: !!t.bold, fauxItalic: !!t.italic, fillColor: { r: t.color[0], g: t.color[1], b: t.color[2] } });

/** The runs of a text without holes, whatever the file says. */
function whole(list, length, usual, first) {
  const out = []; let left = length; for (const r of list || []) { const n = Math.min(left, r.length); if (n > 0) out.push({ length: n, style: { ...usual, ...r.style } }); left -= n; }
  if (left > 0 || !out.length) { if (out.length) out.at(-1).length += left; else out.push({ length, style: { ...usual, ...list?.[0]?.style, ...first } }); } return out;
}
export const runs = t => whole(t.styleRuns, t.text.length, STYLE, t.styleRuns ? null : flat(t));
export const paragraphs = t => whole(t.paragraphRuns, t.text.length + 1, PARA, t.paragraphRuns ? null : { justification: { all: "justify-all" }[t.align] || t.align || "left" });
const joined = list => { const out = []; for (const r of list) if (r.length) { if (out.length && like(out.at(-1).style, r.style)) out.at(-1).length += r.length; else out.push({ ...r }); } return out.length ? out : list.slice(0, 1); };
/** The facts beside the runs follow the first run. */
export function settle(t, styleRuns = runs(t), paragraphRuns = paragraphs(t)) {
  styleRuns = joined(styleRuns); paragraphRuns = joined(paragraphRuns); const s = styleRuns[0].style, p = paragraphRuns[0].style;
  return { ...t, styleRuns, paragraphRuns, runs: styleRuns.length, font: s.font?.name || t.font, size: s.fontSize, color: rgb(s.fillColor), bold: s.fauxBold, italic: s.fauxItalic, tracking: s.tracking, leading: leadingOf(s, p), align: p.justification.replace("justify-", "") };
}
export const leadingOf = (s, p = PARA) => s.autoLeading || !s.leading ? s.fontSize * p.autoLeading : s.leading;
function change(list, from, to, more) {
  const out = []; let at = 0; for (const r of list) { const end = at + r.length, a = Math.max(at, Math.min(end, from)), b = Math.max(a, Math.min(end, to)); out.push({ length: a - at, style: r.style }, { length: b - a, style: { ...r.style, ...(b > a ? typeof more === "function" ? more(r.style) : more : {}) } }, { length: end - b, style: r.style }); at = end; }
  return out.filter(r => r.length);
}
/** Another style for the letters from `from` to `to`. `more` may be a function of the old style. */
export function restyle(t, more, from = 0, to = t.text.length) {
  if (!t.text.length) { const [r] = runs(t); return settle(t, [{ length: 0, style: { ...r.style, ...(typeof more === "function" ? more(r.style) : more) } }]); } return settle(t, change(runs(t), from, to, more));
}
/** The paragraphs that the letters from `from` to `to` belong to, as [first, after the last]. */
export const span = (t, from, to) => { const a = t.text.lastIndexOf("\n", from - 1) + 1, b = t.text.indexOf("\n", Math.max(from, to > from && t.text[to - 1] === "\n" ? to - 1 : to)); return [a, b < 0 ? t.text.length + 1 : b + 1]; };
export function repara(t, more, from = 0, to = t.text.length) { const [a, b] = span(t, from, to); return settle(t, undefined, change(paragraphs(t), a, b, more)); }

/** New words. What was typed takes the style of the letter before it, or `style`. */
export function retype(t, text, style) {
  const old = t.text, most = Math.min(old.length, text.length); let a = 0; while (a < most && old[a] === text[a]) a++; let z = 0; while (z < most - a && old[old.length - 1 - z] === text[text.length - 1 - z]) z++;
  const put = (list, cut, plus, given) => { const out = [], gone = old.length - a - z; let at = 0, done = !plus; const pick = r => given || r.style;
    for (const r of list) { const end = at + r.length, before = Math.max(0, Math.min(end, a) - at), after = Math.max(0, end - Math.max(at, a + gone)); if (before) out.push({ length: before, style: r.style }); if (!done && (a > 0 ? end >= a : true) && at <= a) { out.push({ length: plus, style: gone && !given ? (list.reduce((f, q) => f.done ? f : { at: f.at + q.length, style: q.style, done: f.at + q.length > a }, { at: 0 }).style) : pick(r) }); done = true; } if (after) out.push({ length: after, style: r.style }); at = end; }
    if (!done) out.push({ length: plus, style: pick(list.at(-1)) }); return out; };
  const plus = text.length - a - z, first = runs(t), made = plus || text.length ? put(first, 0, plus, style) : [{ length: 0, style: style || first[0].style }];
  return settle({ ...t, text }, made, put(paragraphs(t), 0, plus));
}
/** What the letters have in common: the value of each key, or null where they differ. At a cursor: the letter before it. */
export function common(t, from = 0, to = t.text.length, list = runs(t)) {
  if (from === to) { from = Math.max(0, from - 1); to = from + 1; } let at = 0, out = null; for (const r of list) { const end = at + r.length; if (end > from && at < to || !out && end >= from && r === list.at(-1)) { if (!out) out = { ...r.style }; else for (const k of Object.keys(out)) if (!like(out[k], r.style[k])) out[k] = null; } at = end; } return out || { ...list[0].style };
}
export const commonPara = (t, from = 0, to = t.text.length) => { const [a, b] = span(t, from, to); return common(t, a, b, paragraphs(t)); };
/** A fresh text. */
export const fresh = ({ font, size, color, align = "left", bold = false, italic = false, ...more }, matrix, box = null) => settle({ text: "", matrix, box }, [{ length: 0, style: { ...STYLE, font: { name: font }, fontSize: size, fauxBold: bold, fauxItalic: italic, fillColor: color, ...more } }], [{ length: 1, style: { ...PARA, justification: align } }]);
