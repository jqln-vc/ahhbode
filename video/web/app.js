"use strict";
const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const uid = () => Math.random().toString(36).slice(2, 9);
const clock = s => { s = Math.max(0, s) + 1e-6; return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`; };
const fine = s => `${clock(s)}.${Math.floor((Math.max(0, s) + 1e-6) * 10) % 10}`;

const NEUTRAL = { brightness: 0, contrast: 0, saturation: 0, temperature: 0, tint: 0 };
const COLOR = [["brightness", "Brightness"], ["contrast", "Contrast"], ["saturation", "Saturation"],
  ["temperature", "Warmth", "linear-gradient(90deg,#6f93c4,#8b8178,#dd9a55)"], ["tint", "Tint", "linear-gradient(90deg,#7f9a5a,#8b8178,#b0618a)"]];
const media = {};
let segs = [], selected = null, range = null, head = 0, playing = false, pps = 40;
let layers = [], subs = { on: false }, picked = null; // what lies over the video, see layers.js
let projectId = null, bin = new Set(); // recordings that belong to this project, also when they are not in the film
let short = null; // the open short, or null for the main timeline, see shorts.js
let undoStack = [], redoStack = [], proposal = null, caps = {}, spent = { calls: 0, tokens: 0 }, lastTurn = "";

/* ---------- server ---------- */
async function api(path, body) {
  const res = await fetch("/api/" + path, body ? { method: "POST", body: JSON.stringify(body) } : {}).catch(() => { throw new Error("The editor does not answer. Keep this window open and open the editor again."); });
  const data = await res.json();
  if (Array.isArray(data.need)) { await agree(data.need); return api(path, body); }
  if (!res.ok) throw new Error(data.error || "Something went wrong.");
  return data;
}
/** Some features need files once. Ask first, then download and go on. */
function agree(need) {
  return new Promise((yes, no) => {
    const stop = () => { $("dialog").close(); no(new Error("Nothing was downloaded.")); };
    const go = el("button", { className: "primary", textContent: "Download" }), later = el("button", { className: "discard", textContent: "Not now", onclick: stop });
    go.onclick = async () => {
      dialog("Downloading", "This is needed only once.", 0);
      try { await follow(await api("models", { names: need.map(n => n.name) }), p => $("dBar").style.width = p * 100 + "%"); $("dialog").close(); yes(); } catch (e) { $("dialog").close(); no(e); }
    };
    dialog("A one-time download is needed", need.map(n => `${n.label}: ${n.size}, from ${n.from}.`).join("\n") + "\nAfter that it works without the internet and uses no tokens.", null, later, go);
  });
}
async function follow(job, onProgress) {
  while (job.state === "running") {
    await new Promise(r => setTimeout(r, 400));
    job = await api("job/" + job.id);
    onProgress?.(job.progress);
  }
  if (job.state === "failed") throw new Error(job.error);
  return job.result;
}
let toastTimer;
function toast(text) { $("toast").textContent = text; $("toast").classList.add("on"); clearTimeout(toastTimer); toastTimer = setTimeout(() => $("toast").classList.remove("on"), 3800); }
let saveTimer, saves = Promise.resolve();
function save() { clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 500); showSaved("Saving"); }
/** Save at once, after any save still under way. Resolves to true when the project is on disk. */
function saveNow() {
  clearTimeout(saveTimer); saveTimer = 0;
  return saves = saves.then(async () => {
    try { projectId = (await api("project", projectNow())).id; if (!saveTimer) showSaved("Saved"); return true; }
    catch (e) { showSaved("Not saved"); toast(`The project could not be saved. ${e.message}`); return false; }
  });
}
/* Closing the window right after a change must not lose it. */
addEventListener("beforeunload", e => { if ($("saved").classList.contains("bad")) e.preventDefault(); });
addEventListener("pagehide", () => { if (saveTimer) navigator.sendBeacon("/api/project", JSON.stringify(projectNow())); });

/* ---------- timeline model: pure functions on lists of segments ---------- */
const len = s => s.out - s.in;
const total = (list = segs) => list.reduce((t, s) => t + len(s), 0);
const startOf = (seg, list = segs) => { let t = 0; for (const s of list) { if (s.id === seg.id) return t; t += len(s); } return 0; };
function at(time, list = segs) {
  let t = 0;
  for (const seg of list) { if (time < t + len(seg) - 1e-4) return { seg, start: t, src: seg.in + Math.max(0, time - t) }; t += len(seg); }
  const seg = list.at(-1); return seg && { seg, start: t - len(seg), src: seg.out };
}
/** Timeline seconds to spans of source video: {seg, from, to}. */
function spansOf(a, b, list = segs) {
  const out = []; let t = 0;
  for (const s of list) { const from = Math.max(a, t), to = Math.min(b, t + len(s)); if (to - from > 1e-3) out.push({ seg: s.id, from: s.in + from - t, to: s.in + to - t }); t += len(s); }
  return out;
}
function cutSpans(list, spans) {
  return list.flatMap(s => {
    let parts = [[s.in, s.out]];
    for (const c of spans) if (c.seg === s.id)
      parts = parts.flatMap(([a, b]) => c.to <= a || c.from >= b ? [[a, b]] : [[a, c.from], [c.to, b]]);
    return parts.filter(([a, b]) => b - a > 0.04).map(([a, b], i) => ({ ...s, id: i ? uid() : s.id, in: a, out: b }));
  });
}
const snapshot = () => JSON.stringify({ segs, layers, subs });
function remember(state = snapshot()) { undoStack.push(state); if (undoStack.length > 200) undoStack.shift(); redoStack = []; }
/** New clips, or with an object also new layers or captions: one step that can be undone. */
function commit(next, keepRange) { remember(); restore({ segs, layers, subs, ...(Array.isArray(next) ? { segs: next } : next) }, keepRange || !Array.isArray(next)); }
function restore(state, keepRange) {
  pause(); ({ segs, layers, subs } = state); if (!keepRange) range = null;
  if (!segs.some(s => s.id === selected)) selected = null;
  if (!layers.some(l => l.id === picked)) picked = null;
  dropProposal(); draw(); seek(Math.min(head, total())); save();
}
function undo() { if (undoStack.length) { redoStack.push(snapshot()); restore(JSON.parse(undoStack.pop())); } }
function redo() { if (redoStack.length) { undoStack.push(snapshot()); restore(JSON.parse(redoStack.pop())); } }

/* ---------- player: two videos, the hidden one waits at the next cut ---------- */
const players = ["A", "B"].map(k => ({ v: $("video" + k), matrix: document.querySelector(`#look${k} feColorMatrix`), seg: null, gain: null }));
let live = 0, audio = null, master = null, stopAt = null;
/* How loud the person listens. This never changes the film: that is `volume` of a clip or a layer. */
const listen = { volume: clamp(+(localStorage.listen ?? 1), 0, 1), mute: localStorage.mute === "yes" };
const loud = () => listen.mute ? 0 : listen.volume;
function hear(change) {
  Object.assign(listen, change); localStorage.listen = listen.volume; localStorage.mute = listen.mute ? "yes" : "no";
  if (master) master.gain.value = loud(); players.forEach(dress); drawListen(); if (segs.length) drawLayers();
  if (!localStorage.listenTold) { localStorage.listenTold = "yes"; toast("This changes only what you hear now. The film's own sound is under Adjust."); }
}
function drawListen() {
  const off = !loud(); $("loudness").value = loud(); $("loudness").style.setProperty("--t", filled(loud()));
  $("mute").querySelector("use").setAttribute("href", off ? "#i-mute" : "#i-sound"); $("mute").setAttribute("aria-pressed", off); $("mute").title = off ? "Sound on (M)" : "Mute while you watch (M)"; $("mute").setAttribute("aria-label", off ? "Sound on" : "Mute");
}
/** The filled part of a slider's track. */
const filled = share => `linear-gradient(90deg,var(--button) ${share * 100}%,var(--rail) ${share * 100}%)`;
/** Same matrix as `color_matrix` in engine.py, so preview and export match. */
function colorMatrix(c) {
  const t = c.temperature / 100, n = c.tint / 100, g = [1 + .25 * t, 1 - .15 * n, 1 - .25 * t];
  const s = 1 + c.saturation / 100, k = 1 + c.contrast / 200, o = .5 * (1 - k) + c.brightness / 400, l = [.2126, .7152, .0722];
  return [0, 1, 2].map(i => [...[0, 1, 2].map(j => k * ((1 - s) * l[j] + (i === j ? s : 0)) * g[j]), 0, o].join(" ")).join(" ") + " 0 0 0 1 0";
}
function dress(p) {
  if (!p.seg) return;
  p.matrix.setAttribute("values", colorMatrix(p.seg.color));
  if (p === players[live]) $("still").style.filter = `url(#look${"AB"[live]})`;
  if (p.gain) p.gain.gain.value = p.seg.volume / 100; else p.v.volume = Math.min(1, p.seg.volume / 100) * loud();
}
let stillTimer;
/** While a recording has no playable preview yet, show single pictures from it instead. */
function still(seg, src) {
  const on = !!seg && !media[seg.m].preview; $("still").hidden = !on; if (!on) return;
  clearTimeout(stillTimer); stillTimer = setTimeout(() => { const url = `/api/frame?m=${seg.m}&at=${src.toFixed(2)}`; if (!$("still").src.endsWith(url)) $("still").src = url; }, 120);
}
function load(p, seg, src) {
  const m = media[seg.m], url = `/media/${m.id}/${m.preview}`; aim(p.v, seg, src);
  if (p === players[live]) { still(seg, src); aim($("still"), seg, src); }
  if (!m.preview) { p.seg = seg; return dress(p); }
  if (p.url !== url) { p.url = url; p.v.src = url; }
  p.seg = seg;
  if (Math.abs(p.v.currentTime - src) > 0.02) p.v.currentTime = src;
  dress(p);
}
function show(i) { live = i; players.forEach((p, k) => p.v.classList.toggle("on", k === i && !!segs.length)); }
function standby() {
  const next = segs[segs.findIndex(s => s.id === players[live].seg?.id) + 1], p = players[1 - live];
  if (next) load(p, next, next.in); else p.seg = null;
}
function seek(time) {
  head = clamp(time, 0, total());
  const spot = at(head);
  if (spot) { load(players[live], spot.seg, Math.min(spot.src, spot.seg.out - 0.02)); show(live); if (playing) { players[live].v.play().catch(() => {}); standby(); } }
  else { players.forEach(p => { p.v.pause(); p.seg = null; }); show(live); still(null); }
  drawHead();
}
function play() {
  if (!segs.length) return;
  if (segs.some(s => !media[s.m].preview)) return toast("Playback starts when the light preview is ready. You can already cut and adjust.");
  if (!audio) {
    audio = new AudioContext(); master = audio.createGain(); master.gain.value = loud(); master.connect(audio.destination);
    for (const p of players) { p.gain = audio.createGain(); p.v.volume = 1; audio.createMediaElementSource(p.v).connect(p.gain).connect(master); dress(p); }
  }
  audio.resume(); playing = true;
  seek(head >= total() - 0.06 ? 0 : head); playIcon(); requestAnimationFrame(tick);
}
function pause() { playing = false; stopAt = null; players.forEach(p => p.v.pause()); playIcon(); }
function playIcon() { $("play").querySelector("use").setAttribute("href", playing ? "#i-pause" : "#i-play"); $("play").setAttribute("aria-label", playing ? "Pause" : "Play"); if (segs.length) drawLayers(); }
function tick() {
  if (!playing) return;
  const p = players[live], i = segs.findIndex(s => s.id === p.seg?.id);
  if (i < 0) return pause();
  const seg = segs[i]; aim(p.v, seg, p.v.currentTime);
  if (p.v.currentTime >= seg.out - 0.012 || p.v.ended) {
    if (i === segs.length - 1) { head = total(); drawHead(); return pause(); }
    const n = players[1 - live];
    if (n.seg?.id !== segs[i + 1].id) load(n, segs[i + 1], segs[i + 1].in);
    n.v.play().catch(() => {}); show(1 - live); p.v.pause(); standby();
  } else if (!p.v.seeking) { head = startOf(seg) + clamp(p.v.currentTime - seg.in, 0, len(seg)); drawHead(true); if (stopAt != null && head >= stopAt) return pause(); }
  requestAnimationFrame(tick);
}

/* ---------- drawing ---------- */
const PAD = 12;
function fit() { return Math.max(.02, ($("scroll").clientWidth - PAD * 2 - 24) / Math.max(1, total())); }
function draw() {
  const base = fit(); pps = base * Math.pow(Math.max(1, 160 / base), $("zoom").value / 100);
  $("track").style.width = Math.max($("scroll").clientWidth, total() * pps + PAD * 2) + "px";
  fitFrame(); drawLane(); drawStrip();
  $("welcome").hidden = segs.length > 0;
  $("total").textContent = fine(total());
  $("undo").disabled = !undoStack.length; $("redo").disabled = !redoStack.length;
  for (const id of ["split", "cutLeft", "cutRight", "hush", "export", "play", "start", "backward", "forward", "progress", "full", "balance", "level", "silent", "reset", "more", "short"]) $(id).disabled = !segs.length;
  drawRuler(); drawRange(); drawMarks(); drawPanel(); if (!$("looks").hidden && !gesture) drawLooks(); drawWords(); drawHead(); drawContext(); drawShorts();
  $("compare").hidden = !altered(); if (!altered()) raw(false);
  drawBin(); drawOverview(); prepareLooks();
}
/** Is there anything that makes the film look different from the recording? */
const altered = () => placed().length > 0 || subs.on || segs.some(s => Object.values(s.color).some(v => v));
/** Only the visible part is drawn, so an hour with hundreds of cuts stays smooth. */
function drawStrip() {
  const box = $("scroll"), a = box.scrollLeft - 500, b = box.scrollLeft + box.clientWidth + 500, H = $("strip").clientHeight - 2, nodes = []; let t = 0;
  for (const s of segs) { const x = t * pps, w = len(s) * pps; if (x + w > a && x < b) nodes.push(drawSeg(s, t, H, Math.max(0, a - x), Math.min(w, b - x))); t += len(s); }
  $("strip").replaceChildren(...nodes); clipNodes = new Map(nodes.map(n => [n.key, n]));
}
let clipNodes = new Map();
/** A clip that looks as before keeps its picture and only moves. */
function drawSeg(s, t, H, from, to) {
  const m = media[s.m], key = [s.id, s.in, s.out, s.volume, s.m, m.name, m.duration, m.shown, m.pic?.complete && m.pic.src, m.pic?.naturalWidth, m.wave.length, s.id === selected, pps, from, to, H, devicePixelRatio].join("|");
  const n = clipNodes.get(key) || Object.assign(newSeg(s, H, from, to), { key }); n.className = n.look; n.style.cssText = `left:${t * pps}px;width:${n.wide}px`; return n;
}
function newSeg(s, H, from, to) {
  const tiny = len(s) * pps < 12, w = Math.max(1, len(s) * pps - (tiny ? 0 : 2)), m = media[s.m], ratio = Math.min(2, devicePixelRatio || 1);
  const cv = el("canvas"), g = cv.getContext("2d"), cw = Math.max(1, Math.min(w, to) - from), wave = 34, top = H - wave;
  cv.width = cw * ratio; cv.height = H * ratio; cv.style.cssText = `width:${cw}px;height:${H}px;margin-left:${from}px`; g.scale(ratio, ratio);
  if (m.pic?.complete && m.pic.naturalWidth) {
    const tile = m.pic.naturalWidth / m.shown, tw = top * tile / m.pic.naturalHeight;
    for (let x = -(from % tw); x < cw; x += tw) {
      const k = clamp(Math.floor((s.in + (from + x + tw / 2) / pps) / m.duration * m.shown), 0, m.shown - 1);
      g.drawImage(m.pic, k * tile, 0, tile, m.pic.naturalHeight, x, 0, tw, top);
    }
  }
  g.fillStyle = "#4d5a2b"; g.fillRect(0, top, cw, wave); g.fillStyle = "#dbe6b4";
  for (let x = 0; x < cw; x += 3) {
    const a = Math.floor((s.in + (from + x) / pps) * 20), b = Math.max(a + 1, Math.floor((s.in + (from + x + 3) / pps) * 20));
    let peak = 0; for (let i = a; i < b; i++) peak = Math.max(peak, m.wave[i] || 0);
    const h = Math.max(1, Math.min(1, peak * s.volume / 100) * (wave - 8)); g.fillRect(x, top + (wave - h) / 2, 2, h);
  }
  const n = el("div", { className: "seg" + (tiny ? " tiny" : "") + (s.id === selected ? " on" : ""), title: m.name }, cv, el("u"), el("u"));
  n.dataset.id = s.id; return Object.assign(n, { look: n.className, wide: w });
}
function drawRuler() {
  const cv = $("ruler"), W = $("scroll").clientWidth, ratio = devicePixelRatio || 1, off = $("scroll").scrollLeft;
  cv.width = W * ratio; cv.height = 26 * ratio; cv.style.width = W + "px"; cv.style.height = "26px";
  const g = cv.getContext("2d"); g.scale(ratio, ratio); g.font = "700 11px Nunito"; g.fillStyle = getComputedStyle(cv).color;
  const step = [.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600].find(s => s * pps > 70) || 1200;
  for (let t = Math.floor(off / pps / step) * step; t * pps - off < W; t += step) {
    const x = t * pps + PAD - off; g.fillRect(x, 19, 1, 7); g.fillText(step < 1 ? fine(t) : clock(t), x + 5, 17);
    for (let k = 1; k < 5; k++) g.fillRect(x + k * step * pps / 5, 23, 1, 3);
  }
}
function drawHead(follow) {
  const x = head * pps + PAD; $("head").style.left = x + "px"; $("now").textContent = fine(head); $("progress").max = total() || 1; $("progress").value = head; $("progress").style.setProperty("--t", filled(head / (total() || 1))); drawLayers();
  const box = $("scroll"); if (follow && (x > box.scrollLeft + box.clientWidth - 40 || x < box.scrollLeft)) box.scrollLeft = x - 80;
  let a = 0, b = spoken.length; while (a < b) { const c = (a + b) >> 1; if (spoken[c].t <= head + .02) a = c + 1; else b = c; }
  const word = spoken[a - 1]?.node; if (word !== lit) { lit?.classList.remove("on"); word?.classList.add("on"); lit = word; if (playing && word && !$("words").hidden) word.scrollIntoView({ block: "nearest" }); }
  if (!playing) drawHint();
}
function drawRange() {
  $("range").hidden = !range; document.body.classList.toggle("picking", !!range); $("cut").disabled = !range && !selected && !picked;
  if (range) $("range").style.cssText = `left:${range[0] * pps + PAD}px;width:${(range[1] - range[0]) * pps}px`;
  drawHint();
}
function drawHint() {
  $("hint").textContent = !segs.length ? "" : range ? `${fine(range[0])} to ${fine(range[1])}, ${fine(range[1] - range[0])} long` : picked || selected && segs.length > 1 ? "Drag the edges to trim, or drag it to move it" : selected ? "Drag the edges to trim" : "Drag over the clips to select a part";
}
function drawMarks() {
  const spans = proposal?.spans || [];
  $("marks").replaceChildren(...spans.flatMap(c => {
    const s = segs.find(x => x.id === c.seg); if (!s) return [];
    const a = Math.max(c.from, s.in), b = Math.min(c.to, s.out); if (b <= a) return [];
    const n = el("i"); n.style.cssText = `left:${(startOf(s) + a - s.in) * pps + PAD}px;width:${(b - a) * pps}px`; return [n];
  }));
}
const wait = left => left == null ? "" : left < 60 ? `, about ${Math.max(1, left)} s left` : `, about ${Math.round(left / 60)} min left`;
const STEPS = { preview: "Making a light preview", sound: "Reading the sound", pictures: "Making thumbnails" };
/** What is still running for a recording, most important first: [text, share done]. */
function doing(m) {
  for (const k of ["preview", "sound", "pictures"]) {
    const w = m.work?.[k]; if (!w) continue;
    if (w.error) return [k === "preview" ? "The preview could not be made" : "Some of this file could not be read", null];
    return [`${STEPS[k]}${w.progress ? ` ${Math.round(w.progress * 100)}%` : ""}${wait(w.left)}`, w.progress];
  }
  return null;
}
function meterBar(share) { const i = el("i"), b = el("div", { className: "bar" + (share ? "" : " busy") }, i); if (share) i.style.width = share * 100 + "%"; return b; }
/** Everything that uses a recording: clips, shorts, and videos on top. */
const main = () => short ? film.segs : segs;
const uses = id => [...main(), ...shorts.flatMap(x => x.segs)].some(s => s.m === id) || [...layers, ...(film?.layers || []), ...shorts.flatMap(x => x.layers || [])].some(l => l.media === id);
const mine = () => Object.values(media).filter(m => bin.has(m.id) || uses(m.id));
/** Clips that show exactly the same part of a recording as an earlier one. */
const repeated = id => { const seen = new Set(); return main().filter(s => { const k = `${s.m} ${s.in} ${s.out}`, again = seen.has(k); seen.add(k); return again && s.m === id; }); };
function addClip(m) { closeShort(); const at = total(); commit([...segs, segment(m)]); seek(at); toast("Added at the end of the film."); }
/** Show where a recording is in the film. It is added only when it is not there yet. */
function findClip(m) {
  closeShort(); const s = segs.find(s => s.m === m.id); if (!s) return addClip(m);
  pause(); selected = s.id; picked = range = null; if (at(head)?.seg.m !== m.id) seek(startOf(s)); draw();
}
function drawBin() {
  $("bin").replaceChildren(...mine().map(m => {
    const pic = el("div", { className: "pic" }), now = doing(m); if (m.strip) pic.style.backgroundImage = `url(/media/${m.id}/${m.strip})`;
    const count = main().filter(s => s.m === m.id).length, twice = repeated(m.id);
    const b = el("button", { className: "open", title: m.missing ? "Find this recording" : count ? "Show it in the film" : "Add to the film" }, pic,
      el("div", { className: "meta" }, el("b", { textContent: m.name }), el("small", { textContent: m.missing ? "This file was moved. Click to find it." : `${clock(m.duration)}  ·  ${m.width} × ${m.height}` }),
        ...(m.missing ? [] : [el("small", { textContent: count ? `In the film${count > 1 ? `, ${count} clips` : ""}` : "Not in the film" })]),
        ...(now && !m.missing ? [el("small", { className: "now", textContent: now[0] }), ...(now[1] == null ? [] : [meterBar(now[1])])] : [])));
    b.onclick = () => m.missing ? relink(m) : findClip(m);
    const small = (icon, title, run) => { const n = el("button", { className: "icon", title, ariaLabel: `${title}: ${m.name}`, onclick: run }); n.innerHTML = `<svg><use href="#${icon}"/></svg>`; return n; };
    const tools = el("div", { className: "cardTools" }, ...(m.missing ? [] : [small("i-plus", count ? "Add it again at the end" : "Add to the film", () => addClip(m))]),
      ...(uses(m.id) ? [] : [small("i-close", "Take out of this project", () => { bin.delete(m.id); drawBin(); save(); toast("Taken out of the project. The recording is still on your computer."); })]));
    const fix = twice.length ? [el("button", { className: "text", textContent: `The same part is in ${twice.length + 1} times. Keep one`, onclick: () => { closeShort(); const extra = new Set(twice.map(s => s.id)); commit(segs.filter(s => !extra.has(s.id))); toast("The repeats are gone. Undo brings them back."); } })] : [];
    return el("div", { className: "card" + (m.missing ? " missing" : "") }, b, tools, ...fix);
  }));
  drawWait();
}
/** The note over the preview while a light copy is being made. */
function drawWait() {
  const m = segs.map(s => media[s.m]).find(m => !m.preview && !m.missing), now = m && doing(m); $("wait").hidden = !now || !m.work?.preview;
  if (now) $("wait").replaceChildren(el("b", { textContent: now[0] }), el("span", { textContent: "This format needs a light copy to play. You can already cut, adjust, and transcribe." }), ...(now[1] == null ? [] : [meterBar(now[1])]));
}

/* ---------- transcript ---------- */
/** Transcript lines still on the timeline, numbered in playing order. */
let known = { segs: null, list: [] }, spoken = [], lit = null;
function lines() {
  if (known.segs === segs) return known.list;
  const out = []; known = { segs, list: out }; let at0 = 0;
  for (const s of segs) { for (const line of media[s.m].transcript || []) {
    if (line.end < s.in - 1 || line.start > s.out + 1) continue;
    const words = line.words.filter(w => (w[0] + w[1]) / 2 >= s.in && (w[0] + w[1]) / 2 < s.out); if (!words.length) continue;
    const next = line.words[line.words.indexOf(words.at(-1)) + 1];
    out.push({ id: "L" + (out.length + 1), seg: s, line, words, start: at0 + Math.max(0, words[0][0] - s.in), from: words[0][0], to: next ? next[0] : words.at(-1)[1], text: words.map(w => w[2]).join(" ") });
  } at0 += len(s); }
  return out;
}
const findWords = el("input", { type: "search", placeholder: "Find words", ariaLabel: "Find words" }), findBar = el("div", { className: "hintbar" }, "Select words and press Delete to cut them from the video.", findWords);
let wordRows = [], wordList = null; // what stands in the transcript: { p, line, first, count, to, at }, one for each of lines()
const showFound = () => { const q = findWords.value.trim().toLowerCase(); wordRows.forEach((r, i) => r.p.hidden = !!q && !wordList[i].text.toLowerCase().includes(q)); };
findWords.oninput = showFound;
function wordRow(l) {
  const time = el("small"), p = el("p", {}, time), nodes = l.words.map((w, i) => { const n = el("span", { textContent: w[2] }); Object.assign(n.dataset, { from: w[0], to: l.words[i + 1]?.[0] ?? l.to }); p.append(n, " "); return n; });
  return { p, time, nodes, line: l.line, first: l.words[0], count: l.words.length, to: l.to, at: "" };
}
/** An hour has thousands of words, so only the lines that changed are made again. */
function drawWords() {
  const box = $("words"), empty = (...inside) => { wordRows = []; wordList = lit = null; spoken = []; box.replaceChildren(el("div", { className: "empty" }, ...inside)); };
  if (box.contains(getSelection().anchorNode)) getSelection().removeAllRanges();
  const used = [...new Set(segs.map(s => s.m))], missing = used.filter(m => !media[m].transcript);
  if (!segs.length) return empty("Add a video to see its words here.");
  if (missing.length) {
    const pick = el("select", {}, ...[["", "Detect"], ["uk", "Ukrainian"], ["en", "English"], ["pt", "Portuguese"]].map(([value, textContent]) => el("option", { value, textContent })));
    const go = el("button", { className: "primary", textContent: "Transcribe" }); go.onclick = () => transcribe(missing, go, pick.value);
    return empty("Turn the speech into text, then cut the video by deleting words. This runs on your computer and uses no tokens.", el("label", {}, "Spoken language", pick), go);
  }
  const list = lines(); if (!list.length) return empty("No speech was found."); if (list === wordList) return;
  const old = new Map(); for (const r of wordRows) old.has(r.line) ? old.get(r.line).push(r) : old.set(r.line, [r]);
  wordRows = list.map(l => { const same = old.get(l.line) || [], i = same.findIndex(r => r.first === l.words[0] && r.count === l.words.length && r.to === l.to); return i < 0 ? wordRow(l) : same.splice(i, 1)[0]; });
  // many changed lines are quicker to write while they are not on the page
  if (!findBar.isConnected || list.filter((l, i) => wordRows[i].at !== clock(l.start)).length > 60) box.replaceChildren(findBar); else for (const gone of old.values()) for (const r of gone) r.p.remove();
  spoken = []; wordList = list; let next = findBar.nextSibling; const late = [];
  list.forEach((l, i) => {
    const r = wordRows[i], at = clock(l.start); if (r.at !== at) r.time.textContent = r.at = at; if (r.seg !== l.seg.id) r.p.dataset.seg = r.seg = l.seg.id;
    r.nodes.forEach((node, k) => spoken.push({ t: l.start + l.words[k][0] - l.from, node })); if (r.p === next) next = next.nextSibling; else if (next) box.insertBefore(r.p, next); else late.push(r.p);
  });
  box.append(...late);
  showFound();
}
/** Films are inside the editor's folder when it came from GitHub. */
const keepNote = () => caps.inside ? "\n\nThis is inside the editor's folder. Save a copy somewhere else before you ever delete that folder." : "";
/** A long step with a bar in the window. The person can close it only when it has finished. */
async function longStep(title, text, job) { dialog(title, text, 0); await follow(job, p => $("dBar").style.width = p * 100 + "%"); $("dialog").close(); }
const choice = (name, text, run) => el("button", { className: name, textContent: text, onclick: run });
/** Resolves to true or false. Escape counts as no. */
function confirmStep(title, text, yes) {
  return new Promise(done => { const end = v => { $("dialog").onclose = null; $("dialog").close(); done(v); };
    dialog(title, text, null, choice("discard", "Not now", () => end(false)), choice("primary", yes, () => end(true))); $("dialog").onclose = () => done(false); });
}
/** Speech to text is large, so it is downloaded once, after asking. */
async function speechReady(language) {
  const { need } = await api("speech", { language }); if (!need) return true;
  const size = need > 1e9 ? `${(need / 1e9).toFixed(1)} GB` : `${Math.round(need / 1e6)} MB`;
  if (!await confirmStep("Get speech to text", `This downloads ${size}, once for this language. After that it works without internet, and your recordings never leave this computer.`, "Download")) return false;
  try { await longStep("Getting speech to text", "You can keep this window open and do something else. If it stops, it continues where it was.", await api("speech", { language, get: true })); return true; }
  catch (e) { dialog("The download did not finish", e.message, null, choice("discard", "Close", () => $("dialog").close())); return false; }
}
async function transcribe(ids, button, language) {
  try { if (!await speechReady(language)) return; } catch (e) { return toast(e.message); }
  button.disabled = true; button.textContent = "Listening";
  try { for (const id of ids) Object.assign(media[id], { translations: {} }, await follow(await api("transcribe", { media: id, language }), p => button.textContent = p ? `Listening ${Math.round(p * 100)}%` : "Listening")); }
  catch (e) { toast(e.message); }
  known.segs = null; drawWords(); drawContext(); drawLayers();
}
function wordSpans() {
  const pick = getSelection(); if (pick.isCollapsed || !$("words").contains(pick.anchorNode)) return [];
  const all = [...$("words").querySelectorAll("p span")].filter(n => pick.containsNode(n, true));
  return all.map(n => ({ seg: n.parentNode.dataset.seg, from: +n.dataset.from, to: +n.dataset.to }));
}
$("words").onclick = e => { const n = e.target.closest("p span"); if (n && getSelection().isCollapsed) { const s = segs.find(x => x.id === n.parentNode.dataset.seg); seek(startOf(s) + Math.max(0, +n.dataset.from - s.in)); } };

/* ---------- adjustments ---------- */
const targets = () => selected ? segs.filter(s => s.id === selected) : segs;
const inputs = {};
function slider(key, label, min, max, tint) {
  const input = el("input", { type: "range", min, max }), out = el("output"); if (tint) input.style.setProperty("--t", tint);
  let before = null;
  input.oninput = () => { before ??= snapshot(); set(key, +input.value); out.textContent = input.value; };
  input.onchange = () => { if (before) { remember(before); before = null; } draw(); save(); };
  input.ondblclick = () => { input.value = key === "volume" ? 100 : 0; input.oninput(); input.onchange(); };
  inputs[key] = { input, out }; return el("label", { className: "slider", title: "Double-click to reset" }, el("span", { textContent: label }), out, input);
}
function set(key, value) { for (const s of targets()) if (key in NEUTRAL) s.color = { ...s.color, [key]: value }; else s[key] = value; players.forEach(p => { p.seg = segs.find(s => s.id === p.seg?.id) || null; dress(p); if (p.seg && key === "shift") aim(p.v, p.seg, p.v.currentTime); }); }
$("colorSliders").append(...COLOR.map(([k, l, t]) => slider(k, l, -100, 100, t)));
$("soundSliders").append(slider("volume", "Volume", 0, 200));
function drawPanel() {
  drawOptions();
  if (drawLayerPanel()) return;
  const s = targets()[0] || { color: NEUTRAL, volume: 100 }, i = segs.indexOf(s);
  $("scope").textContent = selected ? `Clip ${i + 1} of ${segs.length}` : "All clips. Select one to adjust it alone.";
  for (const [k, { input, out }] of Object.entries(inputs)) { input.value = k in NEUTRAL ? s.color[k] : s[k] ?? 0; out.textContent = input.value; input.disabled = !segs.length; }
  $("silent").textContent = targets().length && targets().every(s => s.volume === 0) ? "Sound on" : "Mute";
  $("denoise").checked = !!s.denoise; $("denoise").disabled = !segs.length;
}
const change = fn => { const ids = new Set(targets().map(s => s.id)); commit(segs.map(s => ids.has(s.id) ? fn(s) : s), true); };
$("denoise").onchange = e => change(s => ({ ...s, denoise: e.target.checked }));
$("silent").onclick = () => { const off = targets().every(s => s.volume === 0); change(s => ({ ...s, volume: off ? 100 : 0 })); toast(off ? "The sound is back." : `${selected ? "This clip" : "The film"} has no sound now, also when exported.`); };
$("reset").onclick = () => change(s => ({ ...s, color: { ...NEUTRAL }, volume: 100, denoise: false, shift: 0 }));
/** Free tools. They run on this computer. Returns a sentence for the person. */
async function auto(kind) {
  const list = targets(), ids = [...new Set(list.map(s => s.m))], found = {};
  for (const m of ids) found[m] = await api("analyze", { media: m, kind });
  if (kind === "silence") {
    const spans = list.flatMap(s => found[s.m].silence.map(([from, to]) => ({ seg: s.id, from, to }))), next = cutSpans(segs, spans), gone = total() - total(next);
    if (gone < .1) return "No silent parts were found.";
    if (!next.length) return "The whole video is silent, so nothing was cut.";
    const one = selected; commit(next); return `Removed ${gone.toFixed(1)} seconds of silence${one ? " from the selected clip" : ""}.`;
  }
  change(s => kind === "balance" ? { ...s, color: { ...s.color, ...found[s.m] } } : { ...s, volume: found[s.m].volume });
  return kind === "balance" ? "White balance corrected." : "Volume leveled.";
}
async function press(button, kind) { button.disabled = true; toast({ silence: "Listening for silent parts", level: "Measuring the volume", balance: "Checking the colors" }[kind]); try { toast(await auto(kind)); } catch (e) { toast(e.message); } button.disabled = !segs.length; }
$("balance").onclick = e => press(e.currentTarget, "balance"); $("level").onclick = e => press(e.currentTarget, "level"); $("hush").onclick = e => press(e.currentTarget, "silence");

/* ---------- editing ---------- */
const segment = m => ({ id: uid(), m: m.id, in: 0, out: m.duration, color: { ...NEUTRAL }, volume: 100, denoise: false });
function split() {
  const spot = at(head); if (!spot || spot.src - spot.seg.in < .05 || spot.seg.out - spot.src < .05) return toast("Move the playhead inside a clip first.");
  commit(segs.flatMap(s => s.id === spot.seg.id ? [{ ...s, out: spot.src }, { ...s, id: uid(), in: spot.src }] : [s]));
}
/** Like CapCut's Q and W: drop the part of this clip before or after the playhead, and close the gap. */
function trimAt(left) {
  const spot = at(head); if (!spot || spot.src - spot.seg.in < .05 || spot.seg.out - spot.src < .05) return toast("Move the playhead inside a clip first.");
  const start = startOf(spot.seg);
  commit(segs.map(s => s.id === spot.seg.id ? { ...s, [left ? "in" : "out"]: spot.src } : s)); if (left) seek(start);
}
function zoomBy(step) { const z = $("zoom"); z.value = +z.value + step; z.oninput(); }
function remove() {
  if (picked) return dropLayer(picked);
  const words = wordSpans();
  if (words.length) { getSelection().removeAllRanges(); return commit(cutSpans(segs, words)); }
  if (range) { const a = range[0]; commit(cutSpans(segs, spansOf(...range))); return seek(a); }
  if (selected) commit(segs.filter(s => s.id !== selected));
}
/** Keep the selected part and drop the rest, with what lies over the rest. */
function keepOnly() {
  if (!range) return; const [a, b] = range, over = everywhere().filter(p => p.to > a && p.from < b).map(p => p.l);
  range = null; commit({ segs: cutSpans(segs, [...spansOf(0, a), ...spansOf(b, total())]), layers: layers.filter(l => over.includes(l)) }); seek(0);
}
function playRange() { if (!range) return; const [a, b] = range; pause(); seek(a); play(); if (playing) stopAt = b; }
/** Move one edge of the selected part to the playhead. */
function mark(end) { if (!segs.length) return; pause(); const [a, b] = range || [0, total()], next = end ? [Math.min(a, head), head] : [head, b > head ? b : total()]; if (end && a >= head) next[0] = 0; if (next[1] - next[0] < .05) return; range = next; selected = picked = null; draw(); }
$("keepOnly").onclick = keepOnly; $("cutOut").onclick = remove; $("playRange").onclick = playRange; $("unpick").onclick = () => { range = null; draw(); };
$("split").onclick = split; $("cutLeft").onclick = () => trimAt(true); $("cutRight").onclick = () => trimAt(false); $("cut").onclick = remove; $("undo").onclick = undo; $("redo").onclick = redo;
$("play").onclick = () => playing ? pause() : play(); $("start").onclick = () => seek(0); $("backward").onclick = () => seek(head - 5); $("forward").onclick = () => seek(head + 5);
$("progress").oninput = () => seekSoon(+$("progress").value); $("loudness").oninput = () => hear({ volume: +$("loudness").value, mute: false });
$("progress").onchange = $("loudness").onchange = e => e.target.blur(); // so Space and the arrow keys work on the film again
$("mute").onclick = () => hear(loud() ? { mute: true } : { mute: false, volume: listen.volume || 1 });
$("full").onclick = () => document.fullscreenElement ? document.exitFullscreen() : document.querySelector(".stage").requestFullscreen?.().catch(() => toast("Full screen is not available here."));
document.addEventListener("fullscreenchange", () => { const on = !!document.fullscreenElement; $("full").querySelector("use").setAttribute("href", on ? "#i-small" : "#i-full"); $("full").title = on ? "Leave full screen (F)" : "Full screen (F)"; draw(); });
$("zoom").oninput = () => { draw(); $("scroll").scrollLeft = head * pps - $("scroll").clientWidth / 2; };
let queued = false, dragging = false;
$("scroll").onscroll = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; drawRuler(); if (!dragging) drawStrip(); }); } }; addEventListener("resize", () => { if (document.readyState !== "loading") draw(); });
/* Compare: hold to see the recording as it was filmed, or click to switch between the two. */
function raw(on) { $("screen").classList.toggle("raw", on); $("compare").textContent = on ? "Back to yours" : "Compare"; $("compare").setAttribute("aria-pressed", on); }
let pressed = 0;
$("compare").onpointerdown = () => { pressed = $("screen").classList.contains("raw") ? 0 : performance.now(); if (pressed) raw(true); };
$("compare").onclick = e => { if (!e.detail) raw(!$("screen").classList.contains("raw")); else if (!pressed || performance.now() - pressed > 350) raw(false); };
$("compare").onpointerleave = e => { if (e.buttons) raw(false); };

/** Follow the pointer until it is released. */
function drag(e, move, done) {
  e.preventDefault(); dragging = true; const x0 = e.clientX; let moved = false;
  const mv = ev => { if (Math.abs(ev.clientX - x0) > 3) moved = true; if (moved) move(ev); };
  const up = ev => { dragging = false; removeEventListener("pointermove", mv); removeEventListener("pointerup", up); removeEventListener("pointercancel", up); done(moved, ev); };
  addEventListener("pointermove", mv); addEventListener("pointerup", up); addEventListener("pointercancel", up);
}
const timeAt = ev => clamp((ev.clientX - $("strip").getBoundingClientRect().left) / pps, 0, total());
let wanted = null;
/** Seek at most once for each picture on the screen. */
function seekSoon(time) { if (wanted == null) requestAnimationFrame(() => { const t = wanted; wanted = null; seek(t); }); wanted = time; }
/** Drag on from here and call `move` with the time under the pointer. Near the left or right end, the timeline moves along. */
function dragTime(e, move, done) {
  let last = null; const box = $("scroll");
  const slide = () => {
    if (!last) return; const r = box.getBoundingClientRect(), by = last.clientX < r.left + 20 ? -12 : last.clientX > r.right - 20 ? 12 : 0, was = box.scrollLeft;
    if (by) { box.scrollLeft += by; if (box.scrollLeft !== was) move(timeAt(last)); } requestAnimationFrame(slide);
  };
  drag(e, ev => { const first = !last; last = ev; move(timeAt(ev)); if (first) slide(); }, (moved, ev) => { last = null; done(moved, ev); });
  dragging = false; // the clips stay in place, so new ones may be drawn while the timeline moves
}
/** Select from second `a` to the pointer. `click` runs when the pointer did not move. */
function selectFrom(e, a, click) {
  pause();
  dragTime(e, b => { range = [Math.min(a, b), Math.max(a, b)]; selected = picked = null; drawRange(); seekSoon(b); }, (moved, ev) => {
    if (!moved) return click?.(ev); wanted = null; if (range && range[1] - range[0] < .05) range = null; if (range) head = range[0]; draw(); seek(head);
  });
}
$("ruler").onpointerdown = e => { if (!segs.length || e.button) return; pause(); seek(timeAt(e)); dragTime(e, seekSoon, () => {}); };
$("track").onpointerdown = e => { if (e.target === $("track") && segs.length && !e.button) selectFrom(e, timeAt(e), ev => { selected = picked = range = null; seek(timeAt(ev)); draw(); }); };
$("range").onpointerdown = e => { if (e.target.tagName === "U" && !e.button) selectFrom(e, range[e.target === $("range").firstElementChild ? 1 : 0]); };
$("strip").onpointerdown = e => {
  const node = e.target.closest(".seg"); if (!node || e.button) return;
  const click = ev => { selected = selected === s.id ? null : s.id; range = picked = null; seek(timeAt(ev)); draw(); }, i = segs.findIndex(s => s.id === node.dataset.id), s = segs[i], x0 = e.clientX;
  if (e.target.tagName === "U") {
    const left = e.target === node.querySelector("u"), before = segs; let next = segs; pause();
    return drag(e, ev => {
      const d = (ev.clientX - x0) / pps, n = { ...s };
      if (left) n.in = clamp(s.in + d, 0, s.out - .1); else n.out = clamp(s.out + d, s.in + .1, media[s.m].duration);
      next = before.map(q => q.id === s.id ? n : q);
      node.style.width = Math.max(3, len(n) * pps - 2) + "px"; if (left) node.style.left = startOf(s, before) * pps + (n.in - s.in) * pps + "px";
      $("hint").textContent = `${fine(len(n))} long`; load(players[live], n, left ? n.in : n.out - .03);
    }, moved => { if (moved) { selected = s.id; commit(next); } });
  }
  if (selected !== s.id || segs.length < 2) return selectFrom(e, timeAt(e), click); // only a selected clip moves
  drag(e, ev => { node.classList.add("drag"); node.style.transform = `translateX(${ev.clientX - x0}px)`; }, (moved, ev) => {
    if (!moved) return click(ev);
    const rest = segs.filter(q => q !== s), mid = startOf(s) + len(s) / 2 + (ev.clientX - x0) / pps; let t = 0, k = 0;
    for (const q of rest) { if (mid > t + len(q) / 2) k++; t += len(q); }
    if (k === i) return draw(); selected = s.id; commit([...rest.slice(0, k), s, ...rest.slice(k)]);
  });
};
addEventListener("keydown", e => {
  if (e.target.matches("textarea, select, input:not([type=range]):not([type=checkbox])") || document.querySelector("dialog[open]")) return;
  const ctrl = e.ctrlKey || e.metaKey, key = e.key.toLowerCase();
  if (ctrl && key === "z") { e.preventDefault(); return e.shiftKey ? redo() : undo(); }
  if (ctrl && key === "y") { e.preventDefault(); return redo(); }
  if (ctrl && key === "s") { e.preventDefault(); return $("saved").click(); }
  const press = ctrl && { b: "split", e: "export", i: "add2" }[key];
  if (press) { e.preventDefault(); return $(press).click(); }
  if (ctrl && key === "\\") { e.preventDefault(); return $("bare").click(); }
  if (ctrl && "+=-".includes(key)) { e.preventDefault(); return zoomBy(key === "-" ? -10 : 10); }
  if (ctrl || e.altKey) return;
  if (key === " " && !e.target.matches("button, input:not([type=range])")) { e.preventDefault(); playing ? pause() : play(); }
  else if (key === "q" || key === "w") trimAt(key === "q");
  else if (key === "i" || key === "o") mark(key === "o");
  else if (key === "m") $("mute").click();
  else if (key === "f") $("full").click();
  else if (key === "v" && picked) turnLayer(pickedLayer());
  else if (key === "delete" || key === "backspace") { e.preventDefault(); remove(); }
  else if (key === "escape") { range = selected = picked = null; draw(); }
  else if ((key === "arrowleft" || key === "arrowright") && !e.target.matches("input,[role=tab]")) { e.preventDefault(); pause(); seek(head + (key === "arrowleft" ? -1 : 1) * (e.shiftKey ? 1 : 1 / 30)); }
});

/* ---------- import and export ---------- */
/** Message in the clip panel and over the empty preview while a file is being opened. */
function opening(text, share) {
  const on = text != null; for (const id of ["add", "add2", "welcome"]) $(id).disabled = on;
  $("opening").replaceChildren(...(on ? [el("b", { textContent: text }), meterBar(share)] : [])); $("opening").hidden = !on || segs.length === 0;
  $("welcome").classList.toggle("busy", on); $("wTitle").textContent = on ? text : "Drop a recording here"; $("wText").textContent = on ? "" : "or click to choose a video";
  $("wBar").replaceChildren(...(on ? [meterBar(share)] : []));
}
/** Put new recordings on the timeline at once. Everything else arrives while the person works. */
async function place(list) {
  closeShort();
  for (const m of list) {
    if (!media[m.id]) await enlist(m); bin.add(m.id);
    if (segs.some(s => s.m === m.id)) { findClip(media[m.id]); toast("This video is already in the film. The plus on its card adds it again."); } else commit([...segs, segment(media[m.id])]);
  }
  drawBin();
}
/** The system's file window: the recording is opened where it is, with no copy. */
async function choose() {
  opening("Choose a recording in the window that opened");
  try {
    const got = await api("pick", {}); opening(null);
    if (got.fallback) return $("file").click();
    await place(got.media);
  } catch (e) { toast(e.message); } finally { opening(null); }
}
async function relink(m) {
  try { const got = await api("pick", { relink: m.id }); if (got.media) { const fresh = got.media[0]; Object.assign(m, fresh); drawBin(); watch(m); if (!m.preview) check(m); players.forEach(p => p.url = null); draw(); seek(head); } }
  catch (e) { toast(e.message); }
}
const mb = n => n > 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.round(n / 1e6)} MB`;
/** Dropped files: use the original when it can be found, otherwise copy it, and say how far the copy is. */
async function bringIn(files) {
  for (const f of files) {
    try {
      if (/^(image|audio)\//.test(f.type)) { await dropAsset(f); continue; }
      opening(`Opening ${f.name}`);
      const found = await api("find", { name: f.name, size: f.size, modified: f.lastModified });
      const list = found.media.length ? found.media : [await new Promise((yes, no) => {
        const x = new XMLHttpRequest(), began = performance.now(); x.open("PUT", "/api/import?name=" + encodeURIComponent(f.name));
        x.upload.onprogress = e => { const s = (performance.now() - began) / 1000, left = Math.round(s * (e.total - e.loaded) / e.loaded); opening(`Copying ${mb(e.loaded)} of ${mb(e.total)}${s > 1 ? wait(left) : ""}`, e.loaded / e.total); };
        x.onload = () => { let d = {}; try { d = JSON.parse(x.response); } catch {} x.status === 200 ? yes(d) : no(new Error(d.error || "This video could not be opened.")); };
        x.onerror = () => no(new Error("The copy was interrupted.")); x.send(f);
      })];
      opening(null); await place(list);
    } catch (e) { toast(e.message || "This video could not be opened."); }
  }
  opening(null);
}
async function pictures(m) {
  if (!m.strip || m.strip === m.stripSeen) return; const name = m.strip, pic = new Image(); pic.src = `/media/${m.id}/${name}`;
  await pic.decode().catch(() => {}); m.pic = pic; m.shown = m.thumbs; m.stripSeen = name;
}
async function soundOf(m) { if (m.peaks && !m.wave.length) m.wave = await (await fetch(`/media/${m.id}/peaks.json`)).json(); }
async function enlist(m) {
  m.wave = []; media[m.id] = m; await Promise.all([pictures(m), soundOf(m)]);
  if (!m.missing) { watch(m); if (!m.preview) check(m); } return m;
}
/** Can this browser play the original, and jump inside it? If so, no copy is needed at all. */
function check(m) {
  if (m.work?.preview || m.light) return;
  const v = el("video", { muted: true, preload: "auto" }); let settled = false;
  const answer = async ok => {
    if (settled) return; settled = true; clearTimeout(timer); v.removeAttribute("src"); v.load();
    try { Object.assign(m, await api("playable", { media: m.id, ok })); } catch (e) { return toast(e.message); }
    drawBin(); if (ok) { drawWait(); seek(head); } else watch(m);
  };
  const timer = setTimeout(() => answer(false), 8000);
  v.onerror = () => answer(false);
  v.onloadeddata = () => { if (!v.videoWidth) return answer(false); v.onseeked = () => answer(true); v.currentTime = m.duration / 2; };
  v.src = `/media/${m.id}/original`;
}
/** Follow the background steps and show each result as soon as it exists. */
async function watch(m) {
  if (m.watched) return; m.watched = true;
  try {
    while (Object.values(m.work || {}).some(w => !w.error)) {
      await new Promise(r => setTimeout(r, 500));
      const had = m.preview, strip = m.strip, wave = m.wave.length; Object.assign(m, await api("media/" + m.id));
      await Promise.all([pictures(m), soundOf(m)]);
      if (!dragging && (m.strip !== strip || m.wave.length !== wave)) drawStrip();
      if (!had && m.preview && !playing) seek(head);
      if ($("bin").matches(":active")) drawWait(); else drawBin();
    }
  } catch {} finally { m.watched = false; }
}
$("add").onclick = $("add2").onclick = $("welcome").onclick = choose;
$("file").onchange = e => { bringIn([...e.target.files]); e.target.value = ""; };
addEventListener("dragover", e => { e.preventDefault(); document.body.classList.add("over"); });
addEventListener("dragleave", e => { if (!e.relatedTarget) document.body.classList.remove("over"); });
addEventListener("drop", e => { e.preventDefault(); document.body.classList.remove("over"); bringIn([...e.dataTransfer.files]); });
function dialog(title, text, progress, ...buttons) {
  $("dTitle").textContent = title; $("dText").textContent = text; $("dBar").parentElement.hidden = progress == null; $("dBar").style.width = (progress || 0) * 100 + "%";
  $("dRow").replaceChildren(...buttons); if (!$("dialog").open) $("dialog").showModal();
}
$("dialog").oncancel = e => { e.preventDefault(); $("dRow").querySelector(".discard")?.click(); };
/** The file types of FORMATS in engine.py, in the words of the person who picks one. */
const EXPORTS = {
  mp4: ["Video", "MP4, H.264. Works everywhere. Best for YouTube and TikTok."],
  small: ["Smaller video", "MP4, H.265. Takes longer to make. Older devices may not play it."],
  edit: ["For another editor", "MOV, ProRes. Very large, keeps the most detail."],
  sound: ["Only the sound", "MP3, for a podcast or a voice message."] };
/** Ask for a file type and a size, with the last answer already chosen. Returns null when closed. */
function askExport(size) {
  return new Promise(done => {
    let kind = localStorage.exportKind in EXPORTS ? localStorage.exportKind : "mp4", answer = null;
    const short = size && Math.min(size.w, size.h), name = n => `${n}p${n === 2160 ? " (4K)" : ""}`;
    const pick = el("select", {}, ...(size ? [el("option", { value: 0, textContent: `Same as the recording, ${size.w} x ${size.h}` }), ...[2160, 1440, 1080, 720].filter(n => n < short).map(n => el("option", { value: n, textContent: name(n) }))] : []));
    if ([...pick.options].some(o => o.value === localStorage.exportSize)) pick.value = localStorage.exportSize;
    const row = el("label", { className: "field" }, "Size", pick);
    const cards = Object.entries(EXPORTS).map(([k, [title, text]]) => { const b = el("button", { onclick: () => { kind = k; show(); } }, el("b", { textContent: title }), el("small", { textContent: text })); b.dataset.kind = k; return b; });
    const show = () => { cards.forEach(b => b.setAttribute("aria-pressed", b.dataset.kind === kind)); row.hidden = pick.options.length < 2 || kind === "sound"; };
    const go = choice("primary", "Export", () => {
      const n = +pick.value, k = n / short, even = v => Math.round(v * k / 2) * 2;
      localStorage.exportKind = kind; if (size) localStorage.exportSize = pick.value;
      answer = { kind, ...(size && n ? { frame: { w: even(size.w), h: even(size.h) } } : {}) }; $("sheet").close();
    });
    sheet("Export", el("div", { className: "kinds" }, ...cards), row); $("sheet").querySelector(".row").append(go); show(); go.focus();
    $("sheet").addEventListener("close", () => done(answer), { once: true });
  });
}
/** Export one or more videos, one after another: [{name, segments, layers, captions, tall, kind, frame}]. */
async function exportAll(items) {
  pause(); const close = el("button", { className: "discard", textContent: "Close", onclick: () => $("dialog").close() }), ready = [];
  dialog("Exporting", "Your original recordings are not changed.", 0);
  try {
    for (const [i, item] of items.entries()) {
      const job = await api("export", item), began = performance.now(), which = items.length > 1 ? `Video ${i + 1} of ${items.length}, ` : "";
      ready.push(await follow(job, p => { const s = (performance.now() - began) / 1000; $("dBar").style.width = (i + p) / items.length * 100 + "%"; $("dText").textContent = `${which}${Math.round(p * 100)}%${p > .02 && s > 3 ? wait(Math.round(s * (1 - p) / p)) : ""}. Using the ${job.device}. Your original recordings are not changed.`; }));
    }
    const one = ready.length === 1 ? ready[0] : null;
    dialog(one ? `Your ${items[0].kind === "sound" ? "sound" : "video"} is ready` : `Your ${ready.length} files are ready`, (one ? one.path : ready.map(r => r.path).join("\n")) + keepNote(), null, close, ...(one ? [el("a", { className: "primary", textContent: "Save a copy", href: "/exports/" + encodeURIComponent(one.name) })] : []));
  } catch (e) { dialog("The export did not finish", [e.message, ...(ready.length ? ["These are ready:", ...ready.map(r => r.path)] : [])].join("\n"), null, close); }
}
$("export").onclick = async () => {
  if (short) return exportShorts([short]);
  pause(); const want = await askExport(frameSize()); if (!want) return;
  try { await exportAll([{ name: $("name").value, segments: segs, ...want, ...await layersForExport(want.frame) }]); } catch (e) { toast(e.message); }
};
$("name").oninput = save;

/* ---------- assistant ---------- */
/** Requests simple enough to do here, with no tokens. Whole short sentences only. */
const nudge = (key, by) => () => { change(s => key in NEUTRAL ? { ...s, color: { ...s.color, [key]: clamp(s.color[key] + by, -100, 100) } } : { ...s, volume: clamp(s.volume + by, 0, 200) }); return "Done."; };
const LOCAL = [
  [/^(remove|cut|delete)( all)?( the)? (silences?|silent parts|pauses)$/, () => auto("silence")],
  [/^(auto |fix |correct )(the )?(white balance|colou?r balance|balance)$/, () => auto("balance")],
  [/^(auto level|level|normali[sz]e)( the)?( volume| sound| audio)?$/, () => auto("level")],
  [/^(make it |a (bit|little) )?brighter$/, nudge("brightness", 15)], [/^(make it |a (bit|little) )?darker$/, nudge("brightness", -15)],
  [/^(make it |a (bit|little) )?warmer$/, nudge("temperature", 15)], [/^(make it |a (bit|little) )?(cooler|colder)$/, nudge("temperature", -15)],
  [/^(more|add) contrast$/, nudge("contrast", 15)], [/^less contrast$/, nudge("contrast", -15)],
  [/^(make it |a (bit|little) )?louder$/, nudge("volume", 25)], [/^(make it |a (bit|little) )?quieter$/, nudge("volume", -25)],
  [/^undo( that)?$/, () => { if (!undoStack.length) return "There is nothing to undo."; undo(); return "Undone."; }],
  [/^(trim|cut|remove) (the )?(first|last) (\d+(?:\.\d+)?) ?(s|secs?|seconds?)$/, m => {
    const n = +m[4]; if (n >= total()) return "That is longer than the video."; const T = total();
    commit(cutSpans(segs, m[3] === "first" ? spansOf(0, n) : spansOf(T - n, T))); return `Removed the ${m[3]} ${n} seconds.`;
  }],
];
const seeFrames = () => !!$("frames")?.checked;
const FALSE_STARTS = "Cut the false starts and repeated takes. Keep the best version of each.";
const RESTART = /start again|start over|once more|take two|sorry|\bще раз|спочатку|вибач|пробач|перепрошую|de novo|desculp|recome[cç]|repetir/i;
/** Find passages that look repeated, on this computer, so an hour of speech is not sent to fix a few lines. */
function repeats(list) {
  const bags = list.map(l => l.text.toLowerCase().match(/[\p{L}\p{N}']+/gu) || []), keep = new Set();
  bags.forEach((a, i) => {
    let last = RESTART.test(list[i].text) ? i + 1 : 0;
    for (let j = i + 1; j <= i + 3 && j < bags.length; j++) {
      const b = bags[j]; if (a.length < 2 || b.length < 2) continue;
      const other = new Set(b), same = a.filter(w => other.has(w)).length / Math.min(a.length, b.length);
      if (a[0] === b[0] && a[1] === b[1] && a.length > 2 || same >= .6 && a.length > 3) last = j;
    }
    if (last) for (let k = Math.max(0, i - 1); k <= Math.min(list.length - 1, last + 1); k++) keep.add(k);
  });
  return list.filter((_, i) => keep.has(i));
}
function buildText(ask) {
  const all = lines(), scope = range ? all.filter(l => l.start < range[1] && l.start + l.to - l.from > range[0]) : all, local = ask === FALSE_STARTS, picked = local ? repeats(scope) : scope, first = targets()[0];
  const said = new Set(segs.filter(s => media[s.m].transcript).map(s => s.m)).size;
  const facts = [`Timeline: ${total().toFixed(1)} s, ${segs.length} clip(s).`,
    range ? `Selected part: ${range[0].toFixed(1)} to ${range[1].toFixed(1)} s. The request is about this part.` : "",
    `Current sliders: ${JSON.stringify({ ...first.color, volume: first.volume })}.`,
    picked.length ? `Transcript (id${picked.length > 60 ? "" : ", timeline second"}, words):\n` + (local ? "Only passages that look repeated are included.\n" : "") + picked.map(l => `${l.id} ${picked.length > 60 ? "" : l.start.toFixed(1) + " "}${l.text}`).join("\n") : said ? "No speech in this part." : "Transcript: not made yet. The person can create it for free in the Transcript tab.",
    seeFrames() ? "The image shows up to nine frames in order, left to right, top to bottom, evenly spaced over the part." : "",
    lastTurn, `Request: ${ask}`];
  return { text: facts.filter(Boolean).join("\n"), lines: all, empty: local && said && !picked.length };
}
function shots() { const [a, b] = range || [0, total()]; return Array.from({ length: 9 }, (_, i) => at(a + (b - a) * (i + .5) / 9)).map(p => ({ m: p.seg.m, at: p.src })); }
/** Rough: about 4 characters per token in Latin script, about 2.2 in Cyrillic. */
const tokensOf = (t, rules) => { const wide = (t.match(/[^\x00-\x7f]/g) || []).length; return Math.round(((t.length - wide + rules) / 4 + wide / 2.2) / 50) * 50; };
const estimate = ask => tokensOf(buildText(ask).text, 3400) + (seeFrames() ? 700 : 0);
/** Count what a request used, and say it. */
function used(u) { spent.calls++; spent.tokens += u.input + u.cached + u.output; return `${(u.input + u.cached).toLocaleString("en")} tokens in, ${u.output.toLocaleString("en")} out`; }
const HELP = { limit: "\nEverything except Claude still works: trimming, color, sound, transcript cuts, and export.", missing: "\nThe editor still works without it." };
function say(text, mine, note) { const n = el("div", { className: "msg" + (mine ? " me" : "") }, text); if (note) n.append(el("small", { textContent: note })); $("log").append(n); $("log").scrollTop = 1e6; return n; }
function drawContext() {
  const keep = seeFrames(), box = el("input", { type: "checkbox", id: "frames", checked: keep }); box.onchange = meter;
  $("context").replaceChildren(...(range ? [el("span", { textContent: `${fine(range[0])} to ${fine(range[1])}` })] : []), el("label", {}, box, "Let Claude see frames")); meter();
}
function meter() {
  const ask = $("prompt").value.trim(), free = ask && LOCAL.some(([r]) => r.test(tidy(ask))), sofar = spent.calls ? `${spent.tokens.toLocaleString("en")} tokens used so far` : "No tokens used so far";
  $("meter").textContent = !ask || !segs.length ? sofar : free ? "This edit uses no tokens" : `About ${estimate(ask).toLocaleString("en")} tokens to send${estimate(ask) > 8000 && !range ? ". Select a part to send less" : ""}  ·  ${sofar}`;
}
const tidy = t => t.toLowerCase().replace(/[.!?\s]+$/, "").replace(/^please /, "").trim();
$("prompt").oninput = meter; $("prompt").onkeydown = e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("form").requestSubmit(); } };
let busy = false;
async function submit(ask) {
  if (!ask || busy) return; if (!segs.length) return toast("Add a video first.");
  busy = true; $("prompt").value = ""; say(ask, true); let wait;
  try {
    for (const [rule, run] of LOCAL) { const m = tidy(ask).match(rule); if (m) return void say(await run(m), false, "No tokens used"); }
    dropProposal(); wait = say("Thinking"); wait.classList.add("wait");
    const built = buildText(ask), state = segs, sel = selected;
    if (built.empty) { wait.remove(); return void say("No repeated takes were found.", false, "No tokens used"); }
    const answer = await api("chat", { text: built.text, shots: seeFrames() ? shots() : null }); wait.remove();
    if (answer.error) {
      const n = say(answer.kind === "login" ? "Claude needs you to sign in." : answer.error + (HELP[answer.kind] || "")); if (["login", "missing"].includes(answer.kind)) offerClaude(n);
      return;
    }
    const note = used(answer.usage);
    if (segs !== state || selected !== sel) return void say("The timeline changed while Claude was answering, so this suggestion was set aside. Please ask again.", false, note);
    offer(read(answer.ops, built.lines), answer.reply, note, ask);
  } catch (e) { wait?.remove(); say(e.message); }
  finally { busy = false; meter(); }
}
$("form").onsubmit = e => { e.preventDefault(); submit($("prompt").value.trim()); };
/** Connect the person's own Claude account with two buttons and no terminal. */
function offerClaude(n) { n.append(el("div", { className: "row" }, el("button", { className: "accept", textContent: "Set up Claude", onclick: setUpClaude }))); $("log").scrollTop = 1e6; }
async function setUpClaude() {
  const close = choice("discard", "Close", () => $("dialog").close());
  try {
    let state = await api("claude", {});
    if (!state.installed) {
      if (!await confirmStep("Get Claude Code", "The chat uses Claude Code, a program made by Anthropic. This downloads it from Anthropic and installs it for you. Anthropic's terms apply.", "Download and install")) return;
      await longStep("Getting Claude Code", "This can take a few minutes.", await api("claude", { do: "install" })); state = await api("claude", {});
    }
    if (!state.signed_in) {
      if (!await confirmStep("Sign in to Claude", "Your browser opens Anthropic's page. Sign in there with your Claude account. The editor never sees your password.", "Open the sign-in page")) return;
      await api("claude", { do: "login" }); let waiting = true;
      dialog("Waiting for your sign-in", "Finish in the browser, then come back here. This window notices by itself.", null, choice("discard", "Cancel", () => $("dialog").close())); $("dialog").onclose = () => waiting = false;
      for (const end = Date.now() + 6e5; waiting && !state.signed_in && Date.now() < end;) { await new Promise(r => setTimeout(r, 2500)); state = await api("claude", {}); }
      $("dialog").onclose = null;
      if (!state.signed_in) { await api("claude", { do: "cancel" }); if (waiting) dialog("The sign-in did not finish", "Nothing was changed. You can try again from the chat.", null, close); return; }
    }
    caps.claude = true; drawShorts(); dialog("Claude is ready", "Describe the edit you want in the chat.", null, close);
  } catch (e) { dialog("Claude could not be set up", e.message, null, close); }
}
/** Check Claude's operations. Anything unknown or out of range is ignored. */
function read(ops, list) {
  const spans = [], look = {}, autos = [], steps = [], adds = [], byId = new Map(list.map(l => [l.id, l]));
  const span = l => ({ seg: l.seg.id, from: l.from, to: l.to }), num = v => typeof v === "number" && isFinite(v);
  for (const o of ops) {
    if (!o || typeof o !== "object") continue;
    const over = readLayerOp(o, byId); if (over) { steps.push(over[0]); adds.push(over[1]); continue; }
    const ids = Array.isArray(o.ids) ? o.ids.flatMap(i => { const m = /^L(\d+)-L?(\d+)$/.exec(i); return m ? list.slice(Math.max(0, m[1] - 1), +m[2]) : byId.get(i) || []; }) : [];
    if (o.op === "remove_lines" && ids.length) { spans.push(...ids.map(span)); steps.push(`Cut ${ids.length} transcript line${ids.length > 1 ? "s" : ""}`); }
    else if (o.op === "keep_only" && ids.length) {
      const keep = ids.map(span), rest = cutSpans(segs.map(s => ({ ...s, key: s.id })), keep);
      spans.push(...rest.map(s => ({ seg: s.key, from: s.in, to: s.out }))); steps.push(`Keep ${ids.length} transcript line${ids.length > 1 ? "s" : ""}, cut the rest`);
    } else if (o.op === "remove_range" && num(o.from) && num(o.to) && o.to > o.from && o.from < total()) { spans.push(...spansOf(o.from, o.to)); steps.push(`Cut ${fine(o.from)} to ${fine(Math.min(o.to, total()))}`); }
    else if (o.op === "adjust") for (const k of [...Object.keys(NEUTRAL), "volume"]) if (num(o[k])) { look[k] = k === "volume" ? clamp(Math.round(o[k]), 0, 200) : clamp(Math.round(o[k]), -100, 100); steps.push(`${k === "temperature" ? "Warmth" : k[0].toUpperCase() + k.slice(1)} to ${look[k]}`); }
    if (o.op === "auto" && ["silence", "balance", "level"].includes(o.kind)) { autos.push(o.kind); steps.push({ silence: "Remove silence", balance: "Correct white balance", level: "Level the volume" }[o.kind]); }
  }
  return { spans, look, autos, steps, adds };
}
function offer(p, reply, note, ask) {
  const n = say(reply || (p.steps.length ? "Here is a suggestion." : "No change is needed."), false, note);
  lastTurn = `Previous request: ${ask.slice(0, 200)}. Suggested: ${p.steps.join("; ").slice(0, 300) || "nothing"}. Not applied.`;
  if (!p.steps.length) return;
  const next = cutSpans(segs, p.spans), gone = total() - total(next);
  if (!next.length) return void say("That would cut the whole video, so it was not offered.");
  const yes = el("button", { className: "accept", textContent: "Apply" }), no = el("button", { className: "discard", textContent: "Discard" }), row = el("div", { className: "row" }, yes, no);
  n.insertBefore(el("ul", {}, ...p.steps.map(s => el("li", { textContent: s })), ...(gone > .05 ? [el("li", { textContent: `${gone.toFixed(1)} seconds shorter` })] : [])), n.lastChild); n.append(row); $("log").scrollTop = 1e6;
  proposal = { ...p, row }; drawMarks();
  no.onclick = dropProposal;
  yes.onclick = async () => {
    const ids = new Set(targets().map(s => s.id)), { volume, ...color } = p.look; proposal = null; row.remove();
    commit(cutSpans(segs.map(s => ids.has(s.id) ? { ...s, color: { ...s.color, ...color }, volume: volume ?? s.volume } : s), p.spans));
    for (const add of p.adds) restore({ segs, layers, subs, ...add() }, true);
    try { for (const kind of p.autos) await auto(kind); } catch (e) { toast(e.message); }
    lastTurn = lastTurn.replace("Not applied.", "Applied."); toast("Applied. Undo brings it back.");
  };
}
function dropProposal() { proposal?.row.remove(); proposal = null; $("marks").replaceChildren(); }
$("chips").append(...[["Remove silence", "Remove silence"], ["Auto level", "Auto level"], ["Cut false starts", FALSE_STARTS], ["Tighten the story", "Make this tighter. Cut what repeats or wanders, and keep the meaning."]].map(([t, ask]) => el("button", { type: "button", textContent: t, onclick: () => submit(ask) })));

/* ---------- look ---------- */
function openTab(name) { document.querySelector(`[data-tab=${name}]`).click(); }
function theme(name) { document.documentElement.dataset.theme = name; localStorage.theme = name; drawRuler(); }
$("theme").onclick = openThemes;

/* ---------- tabs and start ---------- */
for (const bar of document.querySelectorAll(".tabs")) bar.onclick = e => { const b = e.target.closest("[data-tab]"); if (!b) return; for (const t of bar.children) { t.setAttribute("aria-selected", t === b); $(t.dataset.tab).hidden = t !== b; } if (b.dataset.tab === "looks") drawLooks(); if (b.dataset.tab === "shorts") drawShorts(); if (b.dataset.tab === "overview") drawOverview(); if (b.dataset.tab === "ask" && e.isTrusted) $("prompt").focus(); };
drawListen(); theme(localStorage.theme || (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark"));
async function begin() {
  caps = await api("state"); await layerFonts(); await document.fonts.ready;
  // Projects from before there were several have no list of their own recordings, so they show all of them.
  const saved = caps.project, used = saved && new Set(JSON.stringify([saved.segs, saved.layers, saved.shorts, saved.thumb]).match(/"(m|media)":"\w+"/g)?.map(x => x.split('"')[3]));
  projectId = saved?.id || null; if (saved?.bin) bin = new Set(saved.bin); else caps.media.forEach(m => bin.add(m.id));
  for (const m of caps.media) if (bin.has(m.id) || used?.has(m.id)) await enlist(m);
  if (caps.project) { $("name").value = caps.project.name; segs = caps.project.segs.filter(s => media[s.m]); layers = caps.project.layers || []; subs = caps.project.subs || subs; ideas = caps.project.ideas || []; posters = caps.project.thumb || {}; shorts = (caps.project.shorts || []).map(x => ({ ...x, segs: x.segs.filter(s => media[s.m]) })).filter(x => x.segs.length); }
  const hello = say(caps.claude ? "Tell me what to change. Simple edits happen on your computer. I ask Claude only when judgment is needed, and nothing changes until you apply it." : "Simple edits work now. For edits that need judgment, connect your Claude account. The rest of the editor works without it."); if (!caps.claude) offerClaude(hello);
  drawBin(); layout(localStorage.layout || "classic"); seek(0); showSaved("Saved"); if (!segs.length) offerProjects();
}
