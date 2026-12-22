"use strict";
/* What lies over the video: captions, text, pictures, and a second video.
   Sizes and places are fractions of the frame, so the same layer fits any output size.
   A layer is tied to a moment of the recording, not of the timeline, so it stays with its words after cuts. */

const HUES = { white: "#fbf7f2", caramel: "#e2a865", terracotta: "#d9704c", burgundy: "#8c2540", moss: "#a3b565", blue: "#2f4f7a", dark: "#2a2a2b" };
const CAPTIONS = { fill: "Follow the voice", word: "Light up each word", build: "Word by word", quiet: "Quiet" };
const TEXTS = { title: "Title", name: "Name", quote: "Quote", chapter: "Chapter card" };
const MOVES = { fade: "Fade", rise: "Rise", slide: "Slide", none: "None" };
const PLACES = { corner: "Small, on top", side: "Side by side", full: "Speaker in the corner", cover: "Cover the speaker" };
const KINDS = { text: "Text", look: "Speaker look", zoom: "Zoom", music: "Music", drawing: "Drawing", picture: "Picture", video: "Video on top" };
const SUBS = { on: true, style: "fill", color: "caramel", size: .062, y: .93, second: "" };
const FRESH = {
  title: { size: .13, x: .5, y: .5, move: "rise" }, name: { size: .055, x: .22, y: .7, move: "slide" },
  quote: { size: .068, x: .5, y: .5, move: "fade" }, chapter: { size: .1, x: .5, y: .5, move: "fade" },
};
const MOVE_TIME = .35;

/** The same font files are used here and in the export. */
async function layerFonts() {
  await Promise.all([["Editor Text", "EditorText"], ["Editor Round", "EditorRound"], ["Editor Round Light", "EditorRoundLight"]]
    .map(async ([name, file]) => document.fonts.add(await new FontFace(name, `url(fonts/${file}.ttf)`).load())));
}

/* ---------- where and when ---------- */
function frameSize() {
  if (short) return TALL;
  const m = segs.length ? media[segs[0].m] : { width: 1280, height: 720 };
  return { w: m.width & ~1, h: m.height & ~1 };
}
let shown = { w: 1, h: 1 };
function fitFrame() {
  const box = $("screen"), f = frameSize(), k = Math.min(box.clientWidth / f.w, box.clientHeight / f.h);
  shown = { w: f.w * k, h: f.h * k };
  $("frame").style.cssText = `width:${shown.w}px;height:${shown.h}px`; $("frame").hidden = !segs.length; spots = null;
}
/** Timeline second of a layer. If its moment was cut, the next moment that is left. */
function whereIs(l) {
  let t = 0, next = null;
  for (const s of segs) {
    if (s.m === l.m) { if (l.s >= s.in - 1e-3 && l.s < s.out) return t + Math.max(0, l.s - s.in); if (s.in > l.s && (!next || s.in < next[0])) next = [s.in, t]; }
    t += len(s);
  }
  return next && next[1];
}
let spots = null;
/** Layers with their timeline seconds: [{l, from, to}]. */
function everywhere() {
  return spots ??= layers.flatMap(l => { const from = whereIs(l); return from == null ? [] : [{ l, from, to: Math.min(total(), from + l.dur) }]; });
}
/** The ones that are switched on. The preview, the looks, and the export use only these. */
const placed = () => everywhere().filter(p => !p.l.off);
function anchor(time) { const p = at(clamp(time, 0, Math.max(0, total() - .1))); return { m: p.seg.m, s: p.src }; }
function addLayer(props, time = head) {
  const l = { id: uid(), dur: 4, x: .5, y: .5, move: "fade", ...props, ...anchor(time) };
  picked = l.id; selected = null; commit({ layers: [...layers, l] }); openTab("adjust"); return l;
}
function turnLayer(l) { if (l) commit({ layers: layers.map(x => x === l ? { ...l, off: !l.off } : x) }); }
/** Select a layer and go to it. */
function pickLayer(l) {
  pause(); picked = l.id; selected = range = null; const p = everywhere().find(p => p.l === l);
  if (p && (head < p.from || head >= p.to)) seek(p.from + Math.min(.5, l.dur / 2)); draw(); openTab("adjust");
}
function dropLayer(id) { picked = null; commit({ layers: layers.filter(l => l.id !== id) }); }
const pickedLayer = () => layers.find(l => l.id === picked);

/* One gesture, such as a drag or a slider, is one step that can be undone. */
let gesture = null;
function touch(target, patch) { gesture ??= snapshot(); Object.assign(target, patch); spots = null; drawLayers(); }
function settle() { if (!gesture) return; remember(gesture); gesture = null; draw(); save(); }

/* ---------- text ---------- */
function wrap(g, text, room) {
  return text.split("\n").flatMap(row => {
    const out = [""];
    for (const word of row.split(/\s+/)) { const next = out.at(-1) ? out.at(-1) + " " + word : word; if (out.at(-1) && g.measureText(next).width > room) out.push(word); else out[out.length - 1] = next; }
    return out;
  });
}
/** Draw a text layer for a frame of W by H. The preview and the export both use this picture. */
function paintText(l, W, H) {
  const cv = el("canvas"), g = cv.getContext("2d"), U = Math.min(W, H), px = l.size * U, color = HUES[l.color] || HUES.white;
  const face = l.style === "quote" ? "Editor Round Light" : l.style === "name" ? "Editor Text" : "Editor Round", font = `${px}px "${face}"`;
  g.font = font; let rows = wrap(g, l.text || " ", W * (l.style === "quote" ? .66 : .86));
  if (l.style === "chapter") {
    cv.width = W; cv.height = H;
    const ground = l.color === "white" ? "burgundy" : l.color, ink = ground === "moss" || ground === "caramel" ? HUES.dark : HUES.white;
    g.fillStyle = HUES[ground]; g.fillRect(0, 0, W, H); g.fillStyle = "rgba(255,255,255,.09)";
    g.beginPath(); g.moveTo(W * .64, 0); g.bezierCurveTo(W * .56, H * .3, W * .82, H * .42, W * .7, H * .66); g.bezierCurveTo(W * .62, H * .84, W * .4, H * .82, W * .3, H); g.lineTo(W, H); g.lineTo(W, 0); g.fill();
    g.font = font; g.textAlign = "center"; g.fillStyle = ink; rows.forEach((r, i) => g.fillText(r, W / 2, H / 2 + (i - (rows.length - 1) / 2) * px * 1.3 + px * .35)); return cv;
  }
  const sizes = rows.map((_, i) => l.style === "name" && i ? px * .68 : px), small = `${px * .68}px "${face}"`;
  const widths = rows.map((r, i) => { g.font = sizes[i] === px ? font : small; return g.measureText(r).width; });
  const pad = px * .5, left = l.style === "name" ? px * .55 : 0, top = l.style === "quote" ? px * 1.1 : 0, high = sizes.reduce((a, b) => a + b * 1.28, 0);
  cv.width = Math.ceil(Math.max(...widths) + pad * 2 + left); cv.height = Math.ceil(high + top + pad * 2);
  g.shadowColor = l.color === "dark" || l.color === "burgundy" || l.color === "blue" ? "rgba(255,255,255,.35)" : "rgba(15,10,14,.6)"; g.shadowBlur = px * .16; g.shadowOffsetY = px * .03; g.fillStyle = color;
  if (l.style === "name") { g.save(); g.fillStyle = HUES.terracotta; g.beginPath(); g.roundRect(pad, pad + px * .08, px * .13, high - px * .1, px * .07); g.fill(); g.restore(); }
  if (l.style === "quote") { g.save(); g.fillStyle = HUES.terracotta; g.font = `${px * 2.2}px "Editor Round"`; g.textAlign = "center"; g.fillText("“", cv.width / 2, pad + px * 1.75); g.restore(); }
  g.textAlign = l.style === "name" ? "left" : "center"; let y = pad + top;
  rows.forEach((r, i) => { g.font = sizes[i] === px ? font : small; g.fillText(r, l.style === "name" ? pad + left : cv.width / 2, y + sizes[i] * .98); y += sizes[i] * 1.28; });
  return cv;
}

/* ---------- captions ---------- */
let grouped = { key: null, list: [] };
/** Share of the width that captions may use. In a vertical video, TikTok's buttons cover the right side. */
const roomFor = (w, h) => h > w ? .68 : .82;
const captionFont = px => `${px}px "Editor Text"`;
/** Short caption lines in timeline time, broken at pauses, at sentence ends, and where the frame is full. */
function captions() {
  if (!subs.on) return []; const list = lines(), { w, h } = frameSize(), key = [w, h, subs.size, subs.second].join();
  if (grouped.key === key && grouped.source === list) return grouped.list;
  const g = el("canvas").getContext("2d"), px = subs.size * Math.min(w, h), out = []; g.font = captionFont(px);
  for (const l of list) {
    const second = subs.second && media[l.seg.m].translations?.[subs.second]?.[media[l.seg.m].transcript.indexOf(l.line)], first = out.length; let now = null;
    for (const [a, b, word] of l.words) {
      const from = l.start + a - l.from, to = from + b - a, last = now?.words.at(-1);
      const full = now && g.measureText([...now.words.map(x => x[2]), word].join(" ")).width > w * roomFor(w, h);
      if (!now || full || now.words.length >= 9 || from - last[1] > .7 || /[.!?…]$/.test(last[2])) out.push(now = { from, words: [] });
      now.words.push([from, Math.max(from + .05, to), word]);
    }
    if (second) share(second, out.slice(first), g, w, h);
  }
  out.forEach((c, i) => { c.to = Math.min(out[i + 1]?.from ?? total(), c.words.at(-1)[1] + .5); });
  grouped = { key, source: list, list: out }; return out;
}
/** Spread a translated sentence over the caption lines of the original, by length. */
function share(text, parts, g, w, h) {
  const words = text.split(/\s+/), all = parts.reduce((n, p) => n + p.words.length, 0); let used = 0, done = 0;
  const px = parseFloat(g.font), font = g.font;
  g.font = captionFont(px * .58);
  for (const p of parts) { done += p.words.length; const end = p === parts.at(-1) ? words.length : Math.round(words.length * done / all); p.second = wrap(g, words.slice(used, end).join(" "), w * roomFor(w, h)).filter(Boolean); used = end; }
  g.font = font;
}
/** Where each line of a caption sits, in pixels of a W by H frame. `y` is the bottom of the text line. */
function captionLayout(c, W, H) {
  const px = subs.size * Math.min(W, H), small = px * .58, rows = c.second || [];
  return { px, small, y: subs.y * H - rows.length * small * 1.3, rows: rows.map((text, i) => ({ text, y: subs.y * H - (rows.length - 1 - i) * small * 1.3 })) };
}
const DESCENT = .3; // of Editor Text, so a line's bottom means the same here and in the export
function paintCaption(g, c, time, W, H) {
  const { px, small, y, rows } = captionLayout(c, W, H), accent = HUES[subs.color], text = c.words.map(w => w[2]).join(" ");
  g.font = captionFont(px); g.lineJoin = "round"; g.textAlign = "left"; const wide = g.measureText(text).width, x = (W - wide) / 2, base = y - px * DESCENT;
  const write = (color, stroke) => { if (stroke) { g.strokeStyle = HUES.burgundy; g.lineWidth = px * .15; g.strokeText(text, x, base); } g.fillStyle = color; g.fillText(text, x, base); };
  const clip = (a, b, fn) => { g.save(); g.beginPath(); g.rect(a, 0, b - a, H); g.clip(); fn(); g.restore(); };
  let before = ""; const spans = c.words.map(([from, to, word], i) => { const a = i ? x + g.measureText(before).width : x - px * .3; before += word + " "; return [a, i === c.words.length - 1 ? x + wide + px * .3 : x + g.measureText(before).width, from, to]; });
  if (subs.style === "quiet") { g.fillStyle = "rgba(20,14,20,.58)"; g.beginPath(); g.roundRect(x - px * .45, y - px * 1.42, wide + px * .9, px * 1.5, px * .4); g.fill(); write(HUES.white); }
  else if (subs.style === "build") clip(-9, Math.max(-9, ...spans.filter(s => s[2] <= time).map(s => s[1])), () => write(HUES.white, true));
  else {
    write(HUES.white, true);
    spans.forEach(([a, b, from], i) => {
      const until = spans[i + 1]?.[2] ?? spans[i][3];
      if (subs.style === "fill" && time >= from) clip(a, a + (b - a) * clamp((time - from) / (until - from), 0, 1), () => write(accent));
      if (subs.style === "word" && time >= from && time < (spans[i + 1]?.[2] ?? c.to)) clip(a, b, () => write(accent));
    });
  }
  g.font = captionFont(small); g.textAlign = "center";
  for (const r of rows) { g.strokeStyle = HUES.burgundy; g.lineWidth = small * .15; g.strokeText(r.text, W / 2, r.y - small * DESCENT); g.fillStyle = HUES.white; g.fillText(r.text, W / 2, r.y - small * DESCENT); }
}

/* ---------- on the preview ---------- */
const worded = l => l.kind === "text" || l.kind === "look"; // drawn by paintText
const nodes = new Map();
const ratioOf = l => l.kind === "drawing" ? 1 : l.kind === "video" ? media[l.media].height / media[l.media].width : l.high / l.wide;
/** Place of a picture or video: left, top, width, height as fractions, and the corner radius as a fraction of the shorter side. */
function boxOf(l) {
  const { w, h } = frameSize();
  if (l.place === "side") return [.5, 0, .5, 1, 0];
  if (l.place === "full" || l.place === "cover") return [0, 0, 1, 1, 0];
  const high = (l.shape === "round" ? l.w : l.w * ratioOf(l)) * w / h;
  return [l.x - l.w / 2, l.y - high / 2, l.w, high, l.shape === "round" ? .5 : l.shape === "soft" ? .09 : 0];
}
/** Where the main video goes while a second one shares the frame. */
function speakerBox(place) {
  const { w, h } = frameSize(), u = Math.min(w, h) * .34;
  if (place === "side") return [0, 0, .5, 1, 0];
  if (place === "full") return [1 - (u + .05 * Math.min(w, h)) / w, 1 - (u + .05 * Math.min(w, h)) / h, u / w, u / h, .5];
  return null;
}
function setBox(n, b) {
  const r = b[4] * Math.min(b[2] * shown.w, b[3] * shown.h);
  Object.assign(n.style, { left: b[0] * 100 + "%", top: b[1] * 100 + "%", width: b[2] * 100 + "%", height: b[3] * 100 + "%", borderRadius: r + "px" });
}
/** Opacity and shift at a moment. `layer_moves` in overlays.py does the same for the export. */
function motion(l, from, to, time) {
  if (l.move === "none") return [1, 0, 0];
  const a = clamp((time - from) / MOVE_TIME, 0, 1), b = clamp((to - time) / MOVE_TIME, 0, 1), away = (1 - a) ** 2;
  return [Math.min(a, b), l.move === "slide" ? -.06 * away : 0, l.move === "rise" ? .05 * away : 0];
}
function nodeFor(l) {
  let n = nodes.get(l.id); if (n) return n;
  n = el("div", { className: "layer" }); n.dataset.id = l.id;
  if (l.kind === "drawing") n.append(el("canvas"));
  if (l.kind === "picture") n.append(el("img", { src: "/assets/" + l.asset, alt: "", draggable: false }));
  if (l.kind === "video") n.append(el("video", { playsInline: true, preload: "auto" }));
  if (l.kind === "music") n.append(el("audio", { src: "/assets/" + l.asset, preload: "auto" }));
  if (l.kind === "zoom") n.classList.add("aim");
  n.append(el("b", { className: "grip" })); nodes.set(l.id, n); $("layers").append(n); return n;
}
function drawLayers() {
  const alive = new Set(placed().map(p => p.l.id)); let split = null;
  for (const [id, n] of nodes) if (!alive.has(id)) { n.querySelector("video,audio")?.pause(); n.remove(); nodes.delete(id); }
  placed().forEach(({ l, from, to }, order) => {
    if (!KINDS[l.kind]) return;
    const on = segs.length && head >= from - 1e-3 && (head < to || head === total() && to === total()), n = nodeFor(l); n.hidden = !on;
    if (l.kind === "music") return playMusic(n.querySelector("audio"), l, on, head - from);
    if (l.kind === "zoom") return drawAim(n, l, on);
    if (l.kind === "video") playAlong(n.querySelector("video"), l, on, head - from);
    if (l.kind === "look" && !l.text) n.hidden = true; if (n.hidden) return;
    n.classList.toggle("on", l.id === picked); const { x, y, ...own } = l, key = [shown.w, frameSize().w, JSON.stringify(worded(l) ? own : l)].join();
    if (l.kind === "drawing") paintDrawing(n.querySelector("canvas"), l, head - from);
    if (l.kind === "picture") liveOn(n, l, head - from);
    if (n.look !== key) {
      n.look = key; n.style.zIndex = l.place === "full" ? 0 : 2 + order;
      if (worded(l)) { const r = Math.min(2, devicePixelRatio || 1), cv = paintText(l, Math.round(shown.w * r), Math.round(shown.h * r)); cv.style.cssText = `width:${cv.width / r}px;height:${cv.height / r}px`; n.querySelector("canvas")?.remove(); n.prepend(cv); }
      else setBox(n, boxOf(l));
    }
    const [seen, dx, dy] = playing || l.id !== picked ? motion(l, from, to, head) : [1, 0, 0]; n.style.opacity = seen;
    if (worded(l)) { const card = l.style === "chapter"; n.style.left = (card ? 50 : l.x * 100) + "%"; n.style.top = (card ? 50 : l.y * 100) + "%"; }
    n.style.transform = `${worded(l) ? "translate(-50%,-50%) " : ""}translate(${dx * shown.w}px,${dy * shown.h}px)`;
    if (l.kind === "video") split = speakerBox(l.place) || split;
  });
  setBox($("base"), split || [0, 0, 1, 1, 0]); $("base").classList.toggle("cover", !!split);
  drawLook(); zoomed(split); drawCaptions();
}
let captionKey = "";
function drawCaptions() {
  const cv = $("subs"), c = captions().find(c => head >= c.from && head < c.to), r = Math.min(2, devicePixelRatio || 1), W = Math.round(shown.w * r), H = Math.round(shown.h * r);
  const key = c ? [head, W, JSON.stringify(subs), c.words[0], c.second].join() : ""; if (key === captionKey && cv.width === W) return;
  captionKey = key; if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; } const g = cv.getContext("2d"); g.clearRect(0, 0, W, H); if (c) paintCaption(g, c, head, W, H);
}
function playAlong(v, l, on, into) {
  const m = media[l.media], url = m?.preview ? `/media/${m.id}/${m.preview}` : ""; if (!url) return;
  if (v.dataset.url !== url) { v.dataset.url = url; v.src = url; }
  const want = clamp(l.src + Math.max(0, into), 0, m.duration - .05); v.volume = Math.min(1, l.volume / 100) * loud();
  if (on && playing && l.src + into < m.duration - .05) { if (Math.abs(v.currentTime - want) > .2) v.currentTime = want; if (v.paused) v.play().catch(() => {}); }
  else { if (!v.paused) v.pause(); if (Math.abs(v.currentTime - want) > .03 && !v.seeking) v.currentTime = want; }
}

/* Drag on the preview to place, drag the corner to resize. */
$("layers").onpointerdown = e => {
  const n = e.target.closest(".layer"); if (!n || e.button) return;
  const l = layers.find(x => x.id === n.dataset.id), x0 = e.clientX, y0 = e.clientY, was = { ...l }; pause();
  if (picked !== l.id) { picked = l.id; selected = null; range = null; draw(); openTab("adjust"); }
  if (l.place && l.place !== "corner" || l.style === "chapter") return;
  const grip = e.target.className === "grip";
  drag(e, ev => {
    const dx = (ev.clientX - x0) / shown.w, dy = (ev.clientY - y0) / shown.h;
    if (!grip) return touch(l, { x: snap(clamp(was.x + dx, 0, 1)), y: snap(clamp(was.y + dy, 0, 1)) });
    const box = n.getBoundingClientRect(), far = Math.hypot(ev.clientX - box.left - box.width / 2, ev.clientY - box.top - box.height / 2) / Math.hypot(x0 - box.left - box.width / 2, y0 - box.top - box.height / 2);
    touch(l, worded(l) ? { size: clamp(was.size * far, .02, .5) } : { w: clamp(was.w * far, .05, 1) });
  }, settle);
};
const snap = v => Math.abs(v - .5) < .012 ? .5 : v;

/* ---------- on the timeline ---------- */
const ROW = 25;
function laneName(l) { return l.kind === "drawing" ? l.name : l.kind === "zoom" ? ZOOMS[l.style] : l.kind === "look" ? LOOKS[l.look] + (l.text ? ": " + l.text.split("\n")[0] : "") : l.kind === "text" ? l.text.split("\n")[0] || "Text" : l.kind === "video" ? media[l.media].name : l.name || KINDS[l.kind]; }
function drawLane() {
  const rows = [], list = everywhere().slice().sort((a, b) => a.from - b.from);
  const chips = list.map(({ l, from, to }) => {
    let r = rows.findIndex(end => end <= from + 1e-3); if (r < 0) r = rows.length < 4 ? rows.push(0) - 1 : 3; rows[r] = to;
    const n = el("div", { className: `chip is-${l.kind}${l.id === picked ? " on" : ""}${l.off ? " off" : ""}`, title: KINDS[l.kind] + (l.off ? ", switched off" : "") }, el("u"), el("span", { textContent: laneName(l) }), el("u"));
    n.dataset.id = l.id; n.style.cssText = `left:${from * pps}px;width:${Math.max(8, (to - from) * pps - 2)}px;top:${r * ROW}px`; return n;
  });
  $("track").style.setProperty("--lane", rows.length ? rows.length * ROW + 4 + "px" : "0px"); $("lane").replaceChildren(...chips);
}
$("lane").onpointerdown = e => {
  const n = e.target.closest(".chip"); if (!n || e.button) return; e.stopPropagation();
  const l = layers.find(x => x.id === n.dataset.id), { from } = everywhere().find(p => p.l === l), was = { ...l }, x0 = e.clientX, edge = e.target.tagName === "U" ? (e.target === n.firstChild ? -1 : 1) : 0; pause();
  drag(e, ev => {
    const d = (ev.clientX - x0) / pps;
    if (edge > 0) touch(l, { dur: clamp(was.dur + d, .3, total() - from) });
    else { const t = clamp(from + d, 0, edge ? from + was.dur - .3 : total() - .3); touch(l, { ...anchor(t), ...(edge ? { dur: was.dur + from - t, ...(l.src != null ? { src: Math.max(0, was.src + t - from) } : {}) } : {}) }); }
    drawLane();
  }, moved => {
    if (!moved) { if (picked !== l.id) return pickLayer(l); picked = null; return draw(); }
    picked = l.id; selected = range = null; settle(); openTab("adjust");
  });
};

/* ---------- panel of the selected layer ---------- */
const field = (label, node) => el("label", { className: "field" }, el("span", { textContent: label }), node);
/** A small switch without a text of its own. */
function toggle(on, name, run) { return el("label", { className: "switch bare", title: on ? "Switch off" : "Switch on" }, el("input", { type: "checkbox", checked: on, ariaLabel: name, onchange: run }), el("i")); }
/** A row of choices. `now` is the chosen key. */
function choices(options, now, onpick, cls = "") {
  const box = el("div", { className: "choices " + cls });
  box.append(...Object.entries(options).map(([k, name]) => { const b = el("button", { type: "button", textContent: name, title: name }); b.setAttribute("aria-pressed", k === now); if (cls === "hues") b.style.background = HUES[k]; b.onclick = () => onpick(k); return b; })); return box;
}
const hues = (now, onpick, keys = Object.keys(HUES)) => choices(Object.fromEntries(keys.map(k => [k, k[0].toUpperCase() + k.slice(1)])), now, onpick, "hues");
function gauge(label, value, min, max, onmove, step = 1) {
  const out = el("output", { textContent: value }), input = el("input", { type: "range", min, max, step, value });
  input.oninput = () => { out.textContent = input.value; onmove(+input.value); }; input.onchange = settle;
  return el("label", { className: "slider" }, el("span", { textContent: label }), out, input);
}
function drawLayerPanel() {
  const l = pickedLayer(); $("layerPane").hidden = !l; $("clipPane").hidden = !!l; if (!l) return false;
  if (gesture) return true; // the person is still typing or dragging
  const set = patch => { touch(l, patch); settle(); }, parts = [];
  if (l.kind === "text") {
    const box = el("textarea", { value: l.text, rows: 3, maxLength: 400, ariaLabel: "Text" }); box.oninput = () => touch(l, { text: box.value }); box.onchange = box.onblur = settle;
    parts.push(box, choices(TEXTS, l.style, k => set({ style: k, ...FRESH[k] })), field("Color", hues(l.color, k => set({ color: k }))), gauge("Size", Math.round(l.size * 1000) / 10, 2, 40, v => touch(l, { size: v / 100 }), .5));
  }
  if (l.kind === "look") parts.push(...lookParts(l, set));
  if (l.kind === "zoom") parts.push(...zoomParts(l, set));
  if (l.kind === "music") parts.push(...musicParts(l, set));
  if (l.kind === "video") parts.push(field("Arrange", choices(PLACES, l.place, k => set({ place: k }))));
  if (l.kind === "picture") parts.push(field("Arrange", choices({ corner: "Place freely", cover: "Fill the frame" }, l.place, k => set({ place: k }))));
  if (l.kind === "drawing") parts.push(gauge("Size", Math.round(l.w * 100), 5, 100, v => touch(l, { w: v / 100 })));
  if (l.kind === "picture") parts.push(liveSwitch(l, set));
  if (l.place === "corner") parts.push(field("Shape", choices({ none: "Square", soft: "Soft corners", round: "Round" }, l.shape, k => set({ shape: k }))), gauge("Size", Math.round(l.w * 100), 5, 100, v => touch(l, { w: v / 100 })));
  if (l.kind === "video") parts.push(gauge("Its volume", l.volume, 0, 200, v => touch(l, { volume: v })), gauge("Starts at second", Math.round(l.src * 10) / 10, 0, Math.floor(media[l.media].duration), v => touch(l, { src: v }), .1));
  if ("text picture video drawing".includes(l.kind)) parts.push(field("Entrance", choices(MOVES, l.move, k => set({ move: k }))));
  parts.push(gauge("Seconds", Math.round(l.dur * 10) / 10, .5, Math.max(10, Math.ceil(l.dur * 1.5)), v => touch(l, { dur: v }), .1));
  if (l.credit) parts.push(el("p", { className: "scope" }, "Photo: ", el("a", { href: l.link, target: "_blank", rel: "noreferrer", textContent: l.credit })));
  $("layerPane").replaceChildren(el("div", { className: "row headline" }, el("span", { textContent: KINDS[l.kind] }), toggle(!l.off, `Show ${laneName(l)}`, () => turnLayer(l))), ...parts, el("div", { className: "row" }, el("button", { className: "text", textContent: "Remove", onclick: () => dropLayer(l.id) }), el("button", { className: "text", textContent: "Done", onclick: () => { settle(); picked = null; draw(); } })));
  return true;
}

/* ---------- the Looks tab ---------- */
function drawLooks() {
  const set = patch => commit({ subs: { ...SUBS, ...subs, ...patch } }), heard = segs.length && segs.every(s => media[s.m].transcript);
  const parts = [el("h3", {}, "Captions", el("button", { className: "text", textContent: subs.on ? "Turn off" : "", hidden: !subs.on, onclick: () => set({ on: false }) }))];
  if (!heard) parts.push(el("p", { className: "scope", textContent: "Captions use the transcript. Make it once and pick a style here." }), el("button", { className: "add", textContent: "Go to the transcript", disabled: !segs.length, onclick: () => { if (document.body.dataset.layout === "focus") layout("classic"); openTab("words"); } }));
  else {
    parts.push(el("div", { className: "styles" }, ...Object.entries(CAPTIONS).map(([k, name]) => { const b = el("button", { className: "style" }, el("i", { className: "cap " + k }, el("b", { textContent: "Your " }), el("em", { textContent: "words" }), el("b", { textContent: " here" })), name); b.setAttribute("aria-pressed", subs.on && subs.style === k); b.onclick = () => set({ on: true, style: k }); return b; })));
    if (subs.on) parts.push(field("Color", hues(subs.color, k => set({ color: k }), ["caramel", "terracotta", "moss", "white"])),
      gauge("Size", Math.round(subs.size * 1000) / 10, 3, 14, v => touch(subs, { size: v / 100 }), .1), gauge("Height", Math.round((1 - subs.y) * 100), 1, 90, v => touch(subs, { y: 1 - v / 100 })), secondLanguage(set));
  }
  $("looks").replaceChildren(...parts, ...speakerLooks());
}
const LANGUAGES = { "": "None", uk: "Ukrainian", en: "English", pt: "Portuguese" };
function secondLanguage(set) {
  const pick = el("select", {}, ...Object.entries(LANGUAGES).map(([value, textContent]) => el("option", { value, textContent, selected: value === subs.second })));
  pick.onchange = async () => {
    const lang = pick.value, need = [...new Set(segs.map(s => s.m))].filter(m => lang && !media[m].translations?.[lang]);
    pick.disabled = true;
    try { for (const m of need) media[m].translations = (await follow(await api("translate", { media: m, to: lang }), p => toast(`Translating on your computer ${Math.round(p * 100)}%`))).translations; set({ second: lang }); }
    catch (e) { toast(e.message); drawLooks(); }
  };
  return field("Second language", pick);
}

/* ---------- the Add menu ---------- */
const MENU = [
  ["Text", "Titles, names, quotes, and chapter cards", () => addLayer({ kind: "text", style: "title", text: "Your title", color: "white", ...FRESH.title })],
  ["Picture", "From this computer", () => chooseAsset("image/png,image/jpeg,image/webp")],
  ["Stock picture or video", "Free from Pexels", () => stock()],
  ["Video on top", "In a corner, side by side, or full", () => videoOnTop()],
  ["Zoom", "A slow push, a quick punch in, or gentle zooms everywhere", () => addZoom("push")],
  ["Music", "Your own or newly made, quieter while you speak", () => musicSheet()],
  ["Drawing", "Claude draws what you describe, and it moves", () => drawSheet()],
  ["Captions and speaker looks", "Words in time, title behind you, paper cutout", () => { openTab("looks"); }],
];
function closeMenu() { $("menu").hidden = true; $("more").setAttribute("aria-expanded", "false"); }
$("more").onclick = e => {
  e.stopPropagation(); if (!$("menu").hidden) return closeMenu();
  $("menu").replaceChildren(...MENU.map(([name, note, run]) => { const b = el("button", { onclick: () => { closeMenu(); run(); } }, name, el("small", { textContent: note })); b.setAttribute("role", "menuitem"); return b; }));
  const r = $("more").getBoundingClientRect(), side = $("rail").contains($("more")); $("menu").hidden = false;
  $("menu").style.cssText = side ? `left:${r.right + 14}px;top:${Math.max(10, Math.min(r.top, innerHeight - $("menu").offsetHeight - 10))}px` : `left:${r.left}px;bottom:${innerHeight - r.top + 8}px`; $("more").setAttribute("aria-expanded", "true"); $("menu").firstChild.focus();
};
addEventListener("pointerdown", e => { if (!$("menu").contains(e.target) && !$("more").contains(e.target)) closeMenu(); });
$("menu").onkeydown = e => {
  const kids = [...$("menu").children], i = kids.indexOf(document.activeElement), step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (step) { e.preventDefault(); kids.at((i + step) % kids.length).focus(); } if (e.key === "Escape") { closeMenu(); $("more").focus(); } e.stopPropagation();
};
async function sendAsset(blob, name) {
  const res = await fetch("/api/asset?name=" + encodeURIComponent(name), { method: "PUT", body: blob }), data = await res.json();
  if (!res.ok) throw new Error(data.error || "This file could not be opened."); return data;
}
let assetTime = 0;
function chooseAsset(accept) { assetTime = head; $("asset").accept = accept; $("asset").value = ""; $("asset").click(); }
$("asset").onchange = async e => { for (const f of e.target.files) try { await dropAsset(f, assetTime); } catch (err) { toast(err.message); } };
async function dropAsset(f, time = head) {
  if (!segs.length) return toast("Add a video first."); if (/\.(mp3|m4a|wav|aac|ogg|opus|flac)$/i.test(f.name)) return addMusic(await sendAsset(f, f.name), time); if (!f.type.startsWith("image/")) return toast("This kind of file cannot be added here.");
  addPicture(await sendAsset(f, f.name), time);
}
function addPicture(a, time, more = {}) { return addLayer({ kind: "picture", name: a.name, asset: a.asset, wide: a.width, high: a.height, place: "corner", shape: "soft", w: Math.min(.36, .7 * frameSize().h / frameSize().w * a.width / a.height), x: .74, y: .4, ...more }, time); }
function addVideo(m, time = head, more = {}) { return addLayer({ kind: "video", media: m.id, src: 0, place: "corner", shape: "round", w: .24 * Math.min(1, frameSize().h / frameSize().w * 1.6), x: .84, y: .74, volume: 0, dur: Math.min(m.duration, 10), ...more }, time); }
function sheet(title, ...kids) {
  $("sheet").replaceChildren(el("h2", { textContent: title }), ...kids, el("div", { className: "row" }, el("button", { className: "discard", textContent: "Close", onclick: () => $("sheet").close() }))); if (!$("sheet").open) $("sheet").showModal();
}
function videoOnTop() {
  const take = m => { $("sheet").close(); addVideo(m); };
  const cards = mine().filter(m => !m.missing).map(m => { const pic = el("i"); if (m.strip) pic.style.backgroundImage = `url(/media/${m.id}/${m.strip})`; return el("button", { className: "tile", onclick: () => take(m) }, pic, el("span", { textContent: m.name })); });
  const open = el("button", { className: "add", textContent: "Open another video", onclick: async () => { try { const got = await api("pick", {}); if (got.fallback) return toast("Drop the video on the window first, then choose it here."); for (const m of got.media) { if (!media[m.id]) await enlist(m); drawBin(); take(media[m.id]); } } catch (e) { toast(e.message); } } });
  sheet("Choose the video to put on top", el("div", { className: "tiles" }, ...cards), open);
}
async function stock() {
  const time = head, state = await api("stock"), tiles = el("div", { className: "tiles" }), note = el("p");
  const key = el("input", { type: "password", placeholder: "Pexels key", ariaLabel: "Pexels key", hidden: state.key });
  const find = el("input", { type: "search", placeholder: "What should it show?", ariaLabel: "What should it show?" }), kind = el("select", { ariaLabel: "Kind" }, el("option", { value: "photos", textContent: "Photos" }), el("option", { value: "videos", textContent: "Videos" }));
  const form = el("form", { className: "find" }, key, find, kind, el("button", { className: "primary", textContent: "Search" }));
  if (!state.key) note.append("Pexels is free but asks for a personal key once. ", el("a", { href: "https://www.pexels.com/api/", target: "_blank", rel: "noreferrer", textContent: "Get one here" }), ". It is kept only on this computer.");
  form.onsubmit = async e => {
    e.preventDefault(); if (!find.value.trim()) return; tiles.replaceChildren(el("p", { textContent: "Searching" }));
    try {
      const got = await api("stock", { find: find.value.trim(), kind: kind.value, key: key.value.trim() || undefined }); key.hidden = true; note.replaceChildren();
      tiles.replaceChildren(...got.found.map(p => { const i = el("i"); i.style.backgroundImage = `url("${p.small}")`; return el("button", { className: "tile", onclick: () => get(p) }, i, el("span", { textContent: p.by })); }), ...(got.found.length ? [] : [el("p", { textContent: "Nothing was found. Try other words." })]));
    } catch (err) { tiles.replaceChildren(el("p", { textContent: err.message })); }
  };
  const get = async p => {
    tiles.replaceChildren(el("p", { textContent: "Downloading" }));
    try {
      const got = await follow(await api("stock", { get: p.file, name: `Pexels ${p.id}` })); $("sheet").close();
      if (got.media) { await enlist(got.media); drawBin(); addVideo(media[got.media.id], time, { place: "cover", credit: p.by, link: p.link }); } else addPicture(got, time, { credit: p.by, link: p.link });
    } catch (err) { tiles.replaceChildren(el("p", { textContent: err.message })); }
  };
  sheet("Free pictures and videos", note, form, tiles, el("p", {}, el("a", { href: "https://www.pexels.com", target: "_blank", rel: "noreferrer", textContent: "Photos and videos provided by Pexels" }))); (state.key ? find : key).focus();
}

/* ---------- export and Claude ---------- */
const picture = cv => new Promise(yes => cv.toBlob(yes, "image/png"));
/** Everything over the video, in timeline seconds, ready to draw for a frame of w by h. */
async function layersForExport({ w, h } = frameSize()) {
  const out = [];
  for (const { l, from, to } of placed()) {
    if (l.kind === "look") { out.push({ from, to, ...await lookFor(l, media[l.m].width) }); continue; }
    if (l.kind === "zoom") { out.push(...zoomMoves(l, from, to).map(z => ({ ...z, kind: "zoom", x: l.x, y: l.y }))); continue; }
    if (l.kind === "music") { out.push({ kind: "music", from, to, asset: l.asset, src: l.src, volume: l.volume, gain: musicGain(l, from, to) }); continue; }
    const base = { from, to, move: l.move };
    if (l.kind === "text") {
      const cv = paintText(l, w, h), card = l.style === "chapter", a = await sendAsset(await picture(cv), "text.png");
      out.push({ ...base, kind: "picture", asset: a.asset, box: [(card ? .5 : l.x) - cv.width / w / 2, (card ? .5 : l.y) - cv.height / h / 2, cv.width / w, cv.height / h, 0] });
    } else if (l.kind === "picture") out.push({ ...base, kind: "picture", asset: l.asset, clip: l.live && l.clip, box: boxOf(l) });
    else if (l.kind === "drawing") out.push({ ...base, kind: "frames", asset: await drawingFrames(l, Math.min(to - from, 60), Math.round(l.w * w)), box: boxOf(l) });
    else if (l.kind === "video") out.push({ ...base, kind: "video", media: l.media, src: l.src, volume: l.volume, box: boxOf(l), speaker: speakerBox(l.place) });
  }
  const g = el("canvas").getContext("2d");
  const captionList = captions().map(c => { const p = captionLayout(c, w, h); g.font = captionFont(p.px); return { from: c.from, to: c.to, words: c.words, y: p.y, wide: g.measureText(c.words.map(x => x[2]).join(" ")).width, rows: p.rows }; });
  return { layers: out, captions: captionList.length ? { style: subs.style, color: HUES[subs.color], px: subs.size * Math.min(w, h), lines: captionList } : null };
}
/** Layer edits that Claude suggested, checked. Returns [sentence, change] or null. */
function readLayerOp(o, byId) {
  if (o.op === "captions" && (o.style in CAPTIONS || o.on === false)) return [o.on === false ? "Turn captions off" : `Captions: ${CAPTIONS[o.style].toLowerCase()}`, () => ({ subs: { ...SUBS, ...subs, on: o.on !== false, ...(o.style ? { style: o.style } : {}) } })];
  const line = byId.get(o.at);
  if (o.op === "text" && line && typeof o.text === "string" && o.text.trim() && o.style in TEXTS) {
    const text = o.text.trim().slice(0, 200), l = { id: uid(), kind: "text", style: o.style, text, color: "white", dur: clamp(+o.seconds || 4, 1, 20), ...FRESH[o.style], m: line.seg.m, s: Math.max(line.from, line.seg.in) };
    return [`${TEXTS[o.style]} at ${clock(line.start)}: ${text}`, () => ({ layers: [...layers, l] })];
  }
  if (o.op === "zoom" && (o.style === "auto" || line && o.style in ZOOMS)) {
    const l = newZoom(o.style, o.style === "auto" ? { ...anchor(0), dur: total() } : { dur: clamp(+o.seconds || 5, .5, 60), m: line.seg.m, s: Math.max(line.from, line.seg.in) });
    return [o.style === "auto" ? "Gentle zooms in the whole film" : `${ZOOMS[o.style]} at ${clock(line.start)}`, () => { setTimeout(() => aimAtFace(l.id)); return { layers: [...layers, l] }; }];
  }
  if (o.op === "look" && line && o.style in LOOKS && (o.style !== "natural" || o.text)) {
    const l = newLook(o.style, { text: String(o.text || "").trim().slice(0, 60), dur: clamp(+o.seconds || 5, 1, 60), m: line.seg.m, s: Math.max(line.from, line.seg.in) });
    return [`${LOOKS[o.style]} at ${clock(line.start)}${l.text ? ": " + l.text : ""}`, () => ({ layers: [...layers, l] })];
  }
  return null;
}
