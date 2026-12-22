"use strict";
/* Shorts: vertical clips cut from the recordings. Each one has its own small timeline, layers, and captions.
   While one is open, `short` (in app.js) holds it and the usual editor works on it. */

const TALL = { w: 1080, h: 1920 };
const SHORT_LIMIT = 180; // seconds, YouTube's limit: https://support.google.com/youtube/answer/15424877
let shorts = [], film = null; // film: the main timeline, kept here while a short is open
const following = new Map(); // short id: share done of finding the speaker
let ideas = []; // thumbnail texts that came with the last answer from Claude

/* ---------- the vertical frame ---------- */
/** Middle of the frame at a second of the recording, 0 to 1. */
function pathAt(path, t) {
  if (!path?.length) return .5; let a = 0, b = path.length;
  while (a < b) { const c = (a + b) >> 1; if (path[c][0] <= t) a = c + 1; else b = c; }
  const p = path[a - 1], n = path[a]; if (!p) return n[1]; if (!n) return p[1];
  return p[1] + (n[1] - p[1]) * (t - p[0]) / Math.max(.001, n[0] - p[0]);
}
/** The path found for this part of a recording. Kept beside the clips, so cuts and undo never lose it. */
function pathOf(x, seg) { const mid = (seg.in + seg.out) / 2; return x.paths?.find(p => p.m === seg.m && mid >= p.from && mid <= p.to)?.path || x.paths?.find(p => p.m === seg.m && seg.out > p.from && seg.in < p.to)?.path; }
/** Where the picture sits behind the vertical frame, in percent. Must match `crop_filter` in engine.py. */
function placeAt(x, seg, t) {
  const m = media[seg.m], share = Math.min(1, m.height * TALL.w / TALL.h / m.width); if (share > .999) return 50;
  return clamp(pathAt(pathOf(x, seg), t) + (seg.shift || 0) / 100 - share / 2, 0, 1 - share) / (1 - share) * 100;
}
/** What the vertical frame shows of the recording at a second: its left edge and its width, 0 to 1. The whole width when no short is open. */
function shownPart(m, t) {
  const seg = short && (segs.find(s => s.m === m && t >= s.in && t <= s.out) || segs.find(s => s.m === m)); if (!seg) return { left: 0, wide: 1 };
  const wide = Math.min(1, media[m].height * TALL.w / TALL.h / media[m].width); return { left: placeAt(short, seg, t) / 100 * (1 - wide), wide };
}
function aim(node, seg, t) { node.style.objectPosition = short && seg ? `${placeAt(short, seg, t).toFixed(3)}% 50%` : ""; }

/** Find the speaker in the background and let the frame follow. One short at a time, so the computer stays quick. */
let line = Promise.resolve();
function followSpeaker(x) { if (following.has(x.id)) return; following.set(x.id, 0); drawShorts(); line = line.then(() => track(x)); }
async function track(x) {
  if (!shorts.includes(x)) return void following.delete(x.id);
  const by = {}, list = () => short === x ? segs : x.segs;
  for (const s of list()) (by[s.m] ??= []).push([s.in, s.out]);
  let faces = false; const paths = [];
  try {
    for (const [m, spans] of Object.entries(by)) {
      const got = await follow(await api("follow", { media: m, spans }), p => { following.set(x.id, p); drawShorts(); }); faces ||= got.faces;
      spans.forEach(([from, to], i) => paths.push({ m, from, to, path: got.paths[i] }));
    }
    x.paths = paths; if (!faces) toast("No face was found, so the middle of the picture is used. Move it with Position.");
    if (short === x) seek(head); save();
  } catch (e) { toast(e.message); } finally { following.delete(x.id); drawShorts(); }
}

/* ---------- opening and closing ---------- */
/** Put the timeline on screen back where it belongs before anything reads or saves it. */
function keepTimeline() { if (short) Object.assign(short, { segs, layers, subs }); }
function showTimeline(state) {
  pause(); ({ segs, layers, subs } = state); undoStack = state.undo || []; redoStack = state.redo || []; selected = picked = range = null; head = 0; spots = null; lastTurn = "";
  $("frame").classList.toggle("tall", !!short); $("shortBar").hidden = !short; $("short").hidden = !!short; $("framing").hidden = !short; $("export").textContent = short ? "Export short" : "Export"; $("zoom").value = 0;
  if (short) $("shortName").value = short.title; dropProposal(); draw(); seek(0); drawShorts();
}
function openShort(x) {
  if (short === x) return; if (short) closeShort(true); film = { segs, layers, subs, undo: undoStack, redo: redoStack }; short = x; showTimeline(x);
}
function closeShort(quiet) {
  if (!short) return; keepTimeline(); Object.assign(short, { undo: undoStack, redo: redoStack }); const back = film; short = film = null;
  if (quiet) ({ segs, layers, subs } = back), undoStack = back.undo, redoStack = back.redo; else showTimeline(back); save();
}
/** What is saved. Undo steps are not. */
function projectNow() {
  keepTimeline(); const main = short ? film : { segs, layers, subs };
  return { id: projectId, name: $("name").value, bin: [...bin], segs: main.segs, layers: main.layers, subs: main.subs, ideas, thumb: posters, shorts: shorts.map(({ undo, redo, ...kept }) => kept) };
}

/* ---------- making one ---------- */
/** A short from parts of the main timeline: [{seg, from, to}]. */
function makeShort(parts, title) {
  const list = []; // words come one by one, so join neighbours and keep the natural pauses between them
  for (const p of parts) { const last = list.at(-1); if (last && last.seg === p.seg && p.from >= last.from && p.from - last.to < 1.5) last.to = p.to; else list.push({ ...p }); }
  const clips = list.map(p => ({ shift: 0, ...segs.find(s => s.id === p.seg), id: uid(), in: p.from, out: p.to })).filter(s => len(s) > .04);
  if (!clips.length) return null;
  const heard = clips.every(s => media[s.m].transcript), x = { id: uid(), segs: clips, layers: [], take: true, subs: { ...SUBS, on: heard, style: "word", size: .075, y: .64 } };
  x.title = title || (heard && clips.flatMap(s => media[s.m].transcript.flatMap(l => l.words.filter(w => w[0] >= s.in - .05 && w[1] <= s.out + .05).map(w => w[2]))).slice(0, 6).join(" ").replace(/[.,!?…]+$/, "")) || `Short ${shorts.length + 1}`;
  shorts.push(x); followSpeaker(x); save(); return x;
}
$("short").onclick = () => {
  const words = wordSpans(), one = segs.find(s => s.id === selected), parts = words.length ? words : range ? spansOf(...range) : one && segs.length > 1 ? [{ seg: one.id, from: one.in, to: one.out }] : [];
  const long = parts.reduce((t, p) => t + p.to - p.from, 0);
  if (!parts.length) { if (document.body.dataset.layout !== "focus") openTab("shorts"); return toast("First drag over the clips on the timeline, or select words in the transcript."); }
  if (long > SHORT_LIMIT) return toast(`That is ${clock(long)}. A short can be up to 3 minutes, so select less.`);
  const x = makeShort(parts); getSelection().removeAllRanges(); if (!x) return toast("That part is too small.");
  if (document.body.dataset.layout !== "focus") openTab("shorts"); openShort(x);
};
$("shortBack").onclick = () => closeShort();
$("shortName").oninput = () => { if (short) { short.title = $("shortName").value; drawShorts(); save(); } };
$("safe").onclick = () => { const on = $("frame").classList.toggle("safe"); $("safe").setAttribute("aria-pressed", on); };
$("follow").onclick = () => { if (!short) return; change(s => ({ ...s, shift: 0 })); followSpeaker(short); };
$("frameSliders").append(slider("shift", "Position", -50, 50));

/* ---------- finding them ---------- */
const LENGTHS = { short: ["30 to 60 seconds", 30, 60], long: ["61 to 90 seconds", 61, 90] };
let wish = { length: "short", all: false }, finding = "";
/** Sentences of the main timeline: {id, from, to, text, words}. Seconds are timeline seconds. */
function sentences() {
  const out = []; let now = null;
  for (const l of lines()) for (const [a, b, word] of l.words) {
    const from = l.start + a - l.from, to = from + b - a;
    if (!now || now.done || from - now.to > .9 || now.words >= 45) out.push(now = { id: "S" + (out.length + 1), from, to, text: "", words: 0, gap: now ? from - now.to : 9 });
    now.text += (now.text ? " " : "") + word; now.to = Math.max(now.to, to); now.words++; now.done = /[.!?…]["»”)]*$/.test(word);
  }
  return out;
}
const HOOK = /\b(never|nobody|secret|mistake|truth|actually|imagine|worst|best|why|how|most people|the problem|wrong|nunca|ningu[eé]m|segredo|erro|verdade|imagin[ae]|pior|melhor|por que|como|o problema|errad[oa])\b|(?<!\p{L})(ніколи|ніхто|секрет|помилк\p{L}*|правда|насправді|уяв\p{L}*|найгірш\p{L}*|найкращ\p{L}*|чому|як|проблема|неправильно)(?!\p{L})/iu;
const LEAN = /^(and|but|so|because|or|then|also|e|mas|ent[aã]o|porque|ou|tamb[eé]m|і|й|та|але|бо|тому|або|також|тобто)(?!\p{L})/iu; // openings that lean on what came before
const FILLER = /(?<!\p{L})(um|uh|erm|you know|like i said|tipo|n[eé]|h[aã]|ну|ем|е-е|типу|коротше|значить)(?!\p{L})/giu;
/** Likely moments, found on this computer: windows of whole sentences, best first, spread over the recording. */
function likely(list, [, low, high], most = 20) {
  const loud = s => { const p = at(s.from), w = media[p.seg.m].wave || [], a = Math.floor(p.src * 20), part = w.slice(a, a + Math.max(1, Math.round((s.to - s.from) * 20))); return part.reduce((x, y) => x + y, 0) / (part.length || 1); };
  const level = list.map(loud), usual = level.slice().sort((a, b) => a - b)[level.length >> 1] || 1, all = [];
  list.forEach((s, i) => {
    let j = i; while (j + 1 < list.length && list[j + 1].to - s.from <= high) j++;
    while (j > i && !list[j].done && list[j - 1].to - s.from >= low) j--; // end on a full sentence if possible
    const long = list[j].to - s.from; if (long < low * .6 || long > high * 1.3) return;
    const part = list.slice(i, j + 1), text = part.map(x => x.text).join(" "), words = part.reduce((n, x) => n + x.words, 0), open = s.text;
    const score = (/\?/.test(open) ? 1.2 : 0) + (/\d/.test(open) ? .7 : 0) + (HOOK.test(open) ? 1 : 0) - (LEAN.test(open) ? 1 : 0) + Math.min(.6, s.gap * .4)
      + clamp(level.slice(i, j + 1).reduce((a, b) => a + b, 0) / part.length / usual - 1, -.5, .8) + clamp(words / long / 2.5 - 1, -.5, .4)
      + Math.min(.6, (text.match(/\?/g) || []).length * .2) - Math.min(1, (text.match(FILLER) || []).length / words * 12);
    all.push({ i, j, score });
  });
  const kept = [], end = list.at(-1)?.to || 1, crowd = {};
  for (const w of all.sort((a, b) => b.score - a.score)) {
    const zone = Math.floor(list[w.i].from / end * 10); // at most four from each tenth
    if (kept.length >= most || crowd[zone] >= 4 || kept.some(k => w.i <= k.j && w.j >= k.i)) continue;
    kept.push(w); crowd[zone] = (crowd[zone] || 0) + 1;
  }
  return kept;
}
/** What Claude gets: likely passages in full, and only the opening words of the rest. */
function shortsText() {
  const list = sentences(), kind = LENGTHS[wish.length], full = new Set(), rows = [];
  if (wish.all || (list.at(-1)?.to || 0) < 900) list.forEach((_, i) => full.add(i)); else for (const w of likely(list, kind)) for (let i = w.i; i <= w.j; i++) full.add(i);
  for (let i = 0; i < list.length; i++) {
    const s = list[i]; if (full.has(i)) { rows.push(`${s.id} ${Math.round(s.from)} ${s.text}`); continue; }
    let j = i; while (j + 1 < list.length && !full.has(j + 1) && list[j + 1].to - s.from <= kind[2]) j++;
    rows.push(`${s.id}-${list[j].id} ${Math.round(s.from)} ${s.text.split(" ").slice(0, 12).join(" ")} ...`); i = j;
  }
  return { list, text: `Length of each short: ${kind[0]}. Up to 10 shorts. The recording is ${Math.round(list.at(-1)?.to || 0)} seconds long.\nSentences (id, start second, words):\n${rows.join("\n")}` };
}
/** Check Claude's choices. Unknown sentences, overlaps, and wrong lengths are dropped. */
function checkShorts(found, list) {
  const place = new Map(list.map((s, i) => [s.id, i])), out = [];
  for (const f of found) {
    if (!f || typeof f !== "object") continue; const i = place.get(String(f.from).split("-")[0]); let j = place.get(String(f.to).split("-").at(-1)); if (i == null || j == null || j < i) continue;
    while (j > i && list[j].to - list[i].from > SHORT_LIMIT - 1) j--;
    const from = Math.max(0, list[i].from - .08), to = Math.min(list[j].to + .3, list[j + 1]?.from ?? total(), total());
    if (to - from < 5 || to - from > SHORT_LIMIT || out.some(o => from < o.to && to > o.from)) continue;
    out.push({ from, to, title: typeof f.title === "string" ? f.title.trim().slice(0, 100) : "", why: typeof f.why === "string" ? f.why.trim().slice(0, 160) : "" });
  }
  return out.slice(0, 10);
}
async function findShorts() {
  if (finding) return; closeShort(); const { list, text } = shortsText(), state = segs; finding = "Claude is choosing moments"; drawShorts();
  try {
    const got = await api("shorts", { text }); if (["login", "missing"].includes(got.kind)) return setUpClaude(); if (got.error) return toast(got.error + (HELP[got.kind] || ""));
    const note = used(got.usage); meter();
    if (short || segs !== state) return toast("The timeline changed while Claude was choosing. Please try again.");
    ideas = got.thumbnail.filter(t => typeof t === "string" && t.trim()).map(t => t.trim().slice(0, 60)).slice(0, 5);
    const picks = checkShorts(got.shorts, list); let quiet = {};
    if (picks.length) { finding = "Cutting long pauses"; drawShorts(); try { for (const m of new Set(segs.map(s => s.m))) if (media[m].audio) quiet[m] = (await api("analyze", { media: m, kind: "silence" })).silence; } catch { quiet = {}; } }
    if (short || segs !== state) return toast("The timeline changed while Claude was choosing. Please try again.");
    for (const p of picks) {
      const x = makeShort(spansOf(p.from, p.to), p.title); if (!x) continue; x.why = p.why;
      const next = cutSpans(x.segs, x.segs.flatMap(s => (quiet[s.m] || []).map(([from, to]) => ({ seg: s.id, from, to })))); if (total(next) > total(x.segs) * .5) x.segs = next;
    }
    save(); toast(picks.length ? `${picks.length} short${picks.length > 1 ? "s" : ""} found. ${note}.` : `No good moments were found. ${note}.`);
  } catch (e) { toast(e.message); } finally { finding = ""; drawShorts(); }
}
/** The block above the list: how long, how much to read, and what it costs. */
function finder() {
  if (short || !segs.length) return []; const heard = segs.every(s => media[s.m].transcript);
  if (!caps.claude) return []; if (!heard) return [el("div", { className: "finder" }, el("p", { className: "scope", textContent: "Claude can find the best moments. It reads the transcript, so make that first." }), el("button", { className: "add", textContent: "Go to the transcript", onclick: () => openTab("words") }))];
  if (finding) return [el("div", { className: "finder" }, el("p", { className: "scope", textContent: finding }), meterBar(null))];
  const long = el("select", { ariaLabel: "Length of each short" }, ...Object.entries(LENGTHS).map(([value, [textContent]]) => el("option", { value, textContent, selected: value === wish.length }))), all = el("input", { type: "checkbox", checked: wish.all });
  long.onchange = () => { wish.length = long.value; drawShorts(); }; all.onchange = () => { wish.all = all.checked; drawShorts(); };
  const go = el("button", { className: "primary", textContent: "Find shorts" }); go.onclick = findShorts;
  return [el("div", { className: "finder" }, long, el("label", { className: "whole" }, all, "Read every word"), go, el("p", { className: "meter", textContent: `About ${costOf().toLocaleString("en")} tokens to send, for up to 10 shorts` }))];
}
let cost = {};
function costOf() { if (cost.segs !== segs || cost.length !== wish.length || cost.all !== wish.all || cost.heard !== known.list) cost = { segs, ...wish, value: tokensOf(shortsText().text, 2000), heard: known.list }; return cost.value; }

/* ---------- the Shorts tab ---------- */
function shortNote(x) {
  const long = total(short === x ? segs : x.segs), part = following.get(x.id);
  if (part != null) return `Finding the speaker${part ? ` ${Math.round(part * 100)}%` : ""}`;
  return clock(long) + (long > SHORT_LIMIT ? ". Too long: YouTube allows 3 minutes" : "");
}
function drawShorts() {
  if ($("shorts").hidden) return;
  const cards = shorts.map(x => {
    const s = (short === x ? segs : x.segs)[0], t = s && s.in + Math.min(1, len(s) / 2), pic = el("img", { alt: "", loading: "lazy" });
    if (s && !media[s.m].missing) { pic.src = `/api/frame?m=${s.m}&at=${t.toFixed(1)}`; pic.style.objectPosition = `${placeAt(x, s, t)}% 50%`; }
    const take = el("input", { type: "checkbox", checked: x.take !== false, ariaLabel: "Export " + x.title }); take.onchange = () => { x.take = take.checked; save(); drawShorts(); };
    const open = el("button", { className: "open", title: "Open this short" }, pic, el("span", {}, el("b", { textContent: x.title || "Untitled" }), el("small", { textContent: shortNote(x) }), ...(x.why ? [el("small", { textContent: x.why })] : []))); open.onclick = () => openShort(x);
    const drop = el("button", { className: "icon", title: "Remove this short", ariaLabel: "Remove " + x.title }); drop.innerHTML = '<svg><use href="#i-close"/></svg>'; drop.onclick = () => dropShort(x);
    return el("div", { className: "shortcard" + (short === x ? " on" : "") }, take, open, drop);
  });
  const ready = shorts.filter(x => x.take !== false), go = el("button", { className: "primary", textContent: ready.length === 1 ? "Export 1 short" : `Export ${ready.length} shorts`, disabled: !ready.length }); go.onclick = () => exportShorts(ready);
  $("shorts").replaceChildren(...finder(), ...(shorts.length ? [...cards, go] : [el("p", { className: "empty", textContent: "To make one yourself, drag over the clips on the timeline or select words in the transcript, then press Make short. That uses no tokens." })]));
}
function dropShort(x) {
  dialog("Remove this short?", `"${x.title}" will be removed from the project. The recording is not changed.`, null, el("button", { className: "discard", textContent: "Keep it", onclick: () => $("dialog").close() }),
    el("button", { className: "primary", textContent: "Remove", onclick: () => { $("dialog").close(); if (short === x) closeShort(); shorts = shorts.filter(y => y !== x); save(); drawShorts(); } }));
}
/** Export the chosen shorts one after another. Each is shown for a moment, because captions are measured on its own timeline. */
async function exportShorts(list) {
  pause(); const want = await askExport(); if (!want) return;
  const back = short; closeShort(true); const items = [];
  try { for (const x of list) { openShort(x); items.push({ name: `${$("name").value} ${shorts.indexOf(x) + 1} ${x.title}`, segments: segs.map(s => ({ ...s, crop: pathOf(x, s) || [] })), tall: true, ...want, ...await layersForExport() }); } }
  finally { closeShort(!!back); if (back) openShort(back); }
  await exportAll(items);
}
