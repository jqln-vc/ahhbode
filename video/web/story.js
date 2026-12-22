"use strict";
/* Movement and music: gentle zooms, music that gets quieter under speech, and a sample of the cleaner voice. */

/* ---------- zooms ---------- */
const ZOOMS = { push: "Slow push", punch: "Quick punch in", auto: "Gentle zooms" };
const newZoom = (style, more = {}) => ({ id: uid(), kind: "zoom", style, k: style === "auto" ? 1.08 : 1.18, x: .5, y: .38, move: "none", dur: 5, ...more });
function addZoom(style) { const { id, ...z } = newZoom(style); aimAtFace(addLayer(z).id); }
/** Look for the face where the zoom begins, and move the point there. */
async function aimAtFace(id) {
  const l = layers.find(l => l.id === id), x = l?.x, y = l?.y; if (!l) return;
  try { const { face } = await api("face", { media: l.m, at: l.s }), now = layers.find(l => l.id === id); if (face && now && now.x === x && now.y === y) { const { left, wide } = shownPart(l.m, l.s); [now.x, now.y] = [clamp((face[0] - left) / wide, 0, 1), face[1]]; draw(); save(); } } catch { /* the middle is a fine start */ }
}
/** One zoom as simple moves in timeline seconds: from, to, and how close at both ends. */
function zoomMoves(l, from, to) {
  if (l.style === "punch") return [{ from, to, k0: l.k, k1: l.k }];
  if (l.style === "push") { const back = Math.min(.7, (to - from) * .25); return [{ from, to: to - back, k0: 1, k1: l.k }, { from: to - back, to, k0: l.k, k1: 1 }]; }
  // Everywhere: a cut switches between near and far, which hides the jump. Inside a long shot the picture drifts.
  const shots = []; let t = 0, last = null;
  for (const s of segs) { const a = Math.max(from, t), b = Math.min(to, t + len(s)); if (b - a > .02) { if (last && last.m === s.m && Math.abs(last.out - s.in) < .05 && shots.length) shots.at(-1)[1] = b; else shots.push([a, b]); } last = s; t += len(s); }
  const out = []; let near = false;
  for (const [a, b] of shots) {
    const parts = Math.max(1, Math.floor((b - a) / 10)), step = (b - a) / parts;
    if (b - a < 6) out.push({ from: a, to: b, k0: near ? l.k : 1, k1: near ? l.k : 1 });
    else for (let i = 0; i < parts; i++) { out.push({ from: a + i * step, to: i === parts - 1 ? b : a + (i + 1) * step, k0: near ? l.k : 1, k1: near ? 1 : l.k }); near = !near; }
    near = !near;
  }
  return out;
}
/** Move the main picture closer. `zoom` in overlays.py does the same for the export. */
function zoomed(split) {
  const p = placed().filter(p => p.l.kind === "zoom" && head >= p.from - 1e-3 && head < p.to).sort((a, b) => a.from - b.from).at(-1);
  let css = "", origin = "";
  if (p && !(picked === p.l.id && gesture)) {
    const moves = zoomMoves(p.l, p.from, p.to), z = moves.find(z => head < z.to) || moves.at(-1), t = clamp((head - z.from) / (z.to - z.from), 0, 1), k = z.k0 + (z.k1 - z.k0) * t * t * (3 - 2 * t);
    const f = frameSize(), fit = split ? split[2] * f.w / (split[3] * f.h) / (f.w / f.h) : 1; // how much of the picture a narrower box shows
    css = `scale(${k})`; origin = `${((p.l.x - .5) / Math.min(1, fit) + .5) * 100}% ${((p.l.y - .5) * Math.max(1, fit) + .5) * 100}%`;
  }
  for (const n of $("base").children) { n.style.transform = css; n.style.transformOrigin = origin; }
}
/** The point a zoom moves to: a ring that can be dragged. */
function drawAim(n, l, on) { n.hidden = !on || playing || picked !== l.id; n.classList.add("on"); Object.assign(n.style, { left: l.x * 100 + "%", top: l.y * 100 + "%", zIndex: 80 }); }
function zoomParts(l, set) {
  const pick = k => set({ style: k, k: newZoom(k).k, ...(k === "auto" ? { ...anchor(0), dur: total() } : l.style === "auto" ? { ...anchor(head), dur: 5 } : {}) });
  return [choices(ZOOMS, l.style, pick), gauge("How close", Math.round((l.k - 1) * 100), 2, 80, v => touch(l, { k: 1 + v / 100 })),
    el("p", { className: "scope", textContent: l.style === "auto" ? "The picture changes a little at each cut and drifts slowly in between." : "Drag the ring on the preview to choose the point." })];
}

/* ---------- music ---------- */
const BEATS = 20; // loudness values a second, as in peaks.json
function addMusic(a, time = head, more = {}) { return addLayer({ kind: "music", name: a.name, asset: a.asset, length: a.duration, src: 0, volume: 40, duck: true, move: "none", dur: Math.min(a.duration, Math.max(1, total() - time)), ...more }, time); }
/** What counts as speech in a recording: clearly above its own background. */
function speechLevel(m) {
  if (m.level?.[0] === m.wave.length) return m.level[1];
  const sorted = [...m.wave].sort((a, b) => a - b), at = q => sorted[Math.floor(q * (sorted.length - 1))] || 0, quiet = at(.1), loud = at(.95), level = loud < .01 ? 9 : quiet + .2 * (loud - quiet);
  m.level = [m.wave.length, level]; return level;
}
let ducked = { key: null };
/** 1 where nobody speaks, falling to .25 under speech, for the whole film. It falls just before a sentence and rises slowly after it. */
function quietUnderSpeech() {
  const key = segs.map(s => [s.m, s.in, s.out, s.volume > 0, media[s.m].wave.length].join()).join(";"); if (ducked.key === key) return ducked.gain;
  const n = Math.ceil(total() * BEATS) + 1, target = new Float32Array(n).fill(1); let t = 0;
  for (const s of segs) {
    const m = media[s.m], level = speechLevel(m);
    if (s.volume > 0) for (let i = Math.floor(s.in * BEATS); i < s.out * BEATS; i++) if (m.wave[i] > level) { const c = Math.round((t - s.in) * BEATS) + i; target.fill(.25, Math.max(0, c - 7), Math.max(0, Math.min(n, c + 14))); }
    t += len(s);
  }
  const gain = new Float32Array(n); let now = target[0];
  for (let i = 0; i < n; i++) { now = target[i] < now ? Math.max(target[i], now - .13) : Math.min(target[i], now + .035); gain[i] = now; }
  ducked = { key, gain }; return gain;
}
function gainAt(l, from, to, time) {
  const fade = Math.min(clamp((time - from) / .8, 0, 1), clamp((to - time) / 1.5, 0, 1)); if (!l.duck) return fade;
  const g = quietUnderSpeech(), i = clamp(time * BEATS, 0, g.length - 1), a = Math.floor(i); return fade * (g[a] + ((g[a + 1] ?? g[a]) - g[a]) * (i - a));
}
/** The loudness of the music over time. The export multiplies the music with exactly these values. */
function musicGain(l, from, to) { return Array.from({ length: Math.ceil((to - from) * BEATS) + 1 }, (_, i) => Math.round(gainAt(l, from, to, from + i / BEATS) * 1000) / 1000); }
function playMusic(a, l, on, into) {
  if (!on || !playing) { if (!a.paused) a.pause(); return; }
  const p = placed().find(p => p.l === l), want = (l.src + Math.max(0, into)) % l.length; a.volume = clamp(l.volume / 100 * gainAt(l, p.from, p.to, head), 0, 1) * loud();
  if (Math.abs(a.currentTime - want) > .25) a.currentTime = want; if (a.paused) a.play().catch(() => {});
}
function musicParts(l, set) {
  const duck = el("input", { type: "checkbox", checked: l.duck, onchange: e => set({ duck: e.target.checked }) });
  return [el("p", { textContent: l.name }), gauge("Volume", l.volume, 0, 100, v => touch(l, { volume: v })), el("label", { className: "switch" }, duck, el("i"), el("span", {}, "Quieter while someone speaks")),
    gauge("Starts at second", Math.round(l.src * 10) / 10, 0, Math.max(1, Math.floor(l.length - 1)), v => touch(l, { src: v }), .1)];
}

/* ---------- cleaner voice ---------- */
let sample = null;
$("hear").onclick = () => {
  if (sample) { sample.pause(); sample = null; $("hear").textContent = "Hear 6 seconds of it"; return; }
  const spot = segs.length && at(clamp(head, 0, Math.max(0, total() - 1))); if (!spot || !media[spot.seg.m].audio) return toast("There is no sound here."); pause();
  const a = sample = new Audio(`/api/voice?m=${spot.seg.m}&at=${spot.src.toFixed(2)}`); a.volume = loud() || 1; $("hear").textContent = "Stop";
  a.onended = a.onerror = () => { if (sample === a) { sample = null; $("hear").textContent = "Hear 6 seconds of it"; } }; a.play().catch(() => {});
};
