"use strict";
/* Shorts: vertical clips cut from the recordings. Each one has its own small timeline, layers, and captions.
   While one is open, `short` (in app.js) holds it and the usual editor works on it. */

const TALL = { w: 1080, h: 1920 };
const SHORT_LIMIT = 180; // seconds, YouTube's limit: https://support.google.com/youtube/answer/15424877
let shorts = [], film = null; // film: the main timeline, kept here while a short is open
const following = new Map(); // short id: share done of finding the speaker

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
function aim(node, seg, t) { node.style.objectPosition = short && seg ? `${placeAt(short, seg, t).toFixed(3)}% 50%` : ""; }

/** Find the speaker in the background and let the frame follow. */
async function followSpeaker(x) {
  if (following.has(x.id)) return; const by = {}, list = () => short === x ? segs : x.segs; following.set(x.id, 0); drawShorts();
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
  return { name: $("name").value, segs: main.segs, layers: main.layers, subs: main.subs, shorts: shorts.map(({ undo, redo, ...kept }) => kept) };
}

/* ---------- making one ---------- */
/** A short from parts of the main timeline: [{seg, from, to}]. */
function makeShort(parts, title) {
  const list = []; // words come one by one, so join what touches
  for (const p of parts) { const last = list.at(-1); if (last && last.seg === p.seg && p.from - last.to < .02) last.to = p.to; else list.push({ ...p }); }
  const clips = list.map(p => ({ shift: 0, ...segs.find(s => s.id === p.seg), id: uid(), in: p.from, out: p.to })).filter(s => len(s) > .04);
  if (!clips.length) return null;
  const heard = clips.every(s => media[s.m].transcript), x = { id: uid(), segs: clips, layers: [], take: true, subs: { ...SUBS, on: heard, style: "word", size: .075, y: .64 } };
  x.title = title || (heard && clips.flatMap(s => media[s.m].transcript.flatMap(l => l.words.filter(w => w[0] >= s.in - .05 && w[1] <= s.out + .05).map(w => w[2]))).slice(0, 6).join(" ").replace(/[.,!?…]+$/, "")) || `Short ${shorts.length + 1}`;
  shorts.push(x); followSpeaker(x); save(); return x;
}
$("short").onclick = () => {
  const words = wordSpans(), one = segs.find(s => s.id === selected), parts = words.length ? words : range ? spansOf(...range) : one && segs.length > 1 ? [{ seg: one.id, from: one.in, to: one.out }] : [];
  const long = parts.reduce((t, p) => t + p.to - p.from, 0);
  if (!parts.length) { if (document.body.dataset.layout !== "focus") openTab("shorts"); return toast("First drag along the time ruler, or select words in the transcript."); }
  if (long > SHORT_LIMIT) return toast(`That is ${clock(long)}. A short can be up to 3 minutes, so select less.`);
  const x = makeShort(parts); getSelection().removeAllRanges(); if (!x) return toast("That part is too small.");
  if (document.body.dataset.layout !== "focus") openTab("shorts"); openShort(x);
};
$("shortBack").onclick = () => closeShort();
$("shortName").oninput = () => { if (short) { short.title = $("shortName").value; drawShorts(); save(); } };
$("safe").onclick = () => { const on = $("frame").classList.toggle("safe"); $("safe").setAttribute("aria-pressed", on); };
$("follow").onclick = () => { if (!short) return; change(s => ({ ...s, shift: 0 })); followSpeaker(short); };
$("frameSliders").append(slider("shift", "Position", -50, 50));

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
  $("shorts").replaceChildren(...(shorts.length ? [...cards, go] : [el("p", { className: "empty", textContent: "Vertical clips for TikTok and YouTube Shorts. Drag along the time ruler, or select words in the transcript, then press Make short. The frame follows the speaker. This uses no tokens." })]));
}
function dropShort(x) {
  dialog("Remove this short?", `"${x.title}" will be removed from the project. The recording is not changed.`, null, el("button", { className: "discard", textContent: "Keep it", onclick: () => $("dialog").close() }),
    el("button", { className: "primary", textContent: "Remove", onclick: () => { $("dialog").close(); if (short === x) closeShort(); shorts = shorts.filter(y => y !== x); save(); drawShorts(); } }));
}
/** Export the chosen shorts one after another. Each is shown for a moment, because captions are measured on its own timeline. */
async function exportShorts(list) {
  const back = short; closeShort(true); const items = [];
  try { for (const x of list) { openShort(x); items.push({ name: `${$("name").value} ${shorts.indexOf(x) + 1} ${x.title}`, segments: segs.map(s => ({ ...s, crop: pathOf(x, s) || [] })), tall: true, ...await layersForExport() }); } }
  finally { closeShort(!!back); if (back) openShort(back); }
  await exportAll(items);
}
