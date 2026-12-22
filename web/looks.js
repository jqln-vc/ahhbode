"use strict";
/* Looks around the speaker. looks.py redraws the frames; the preview shows its small clip over the recording,
   and the export asks the same code for a full one. */

const LOOKS = { natural: "Title behind the speaker", island: "Color on the speaker", paper: "Paper cutout", outline: "Drawn outline", ribbon: "Voice ribbon" };
const TONES = { terracotta: "#b5573a", burgundy: "#6e1a2d", moss: "#66733f", blue: "#1d3557", caramel: "#c98a4b" };
const newLook = (look, more = {}) => ({ id: uid(), kind: "look", look, tone: look === "island" ? "blue" : look === "ribbon" ? "caramel" : "terracotta", style: "title", text: look === "natural" ? "Your title" : "", color: "white", size: short ? .14 : .24, x: .5, y: short ? .16 : .3, move: "none", dur: 5, ...more });

/** What the server needs to draw a look, with its words painted for a recording that is w points wide. */
async function lookFor(l, w) {
  const h = Math.round(w * media[l.m].height / media[l.m].width);
  const base = { kind: "look", style: l.look, color: TONES[l.tone], m: l.m, s: l.s }; if (!l.text.trim()) return base;
  // In a short, the words belong to the vertical frame as it stands when the look begins.
  const { left, wide } = shownPart(l.m, l.s), cv = paintText(l, w * wide, h), { asset } = await sendAsset(await picture(cv), "text.png");
  return { ...base, asset, x: left + l.x * wide, y: l.y, wide: cv.width / w, high: cv.height / h };
}

/* ---------- preview clips ---------- */
const clips = new Map(); // look and recording, as text: [{ from, to, url, at }]
let making = null, refused = null, lookTimer;
const lookKey = (l, m) => JSON.stringify([m, l.look, l.tone, l.text.trim() && [l.text, l.color, l.size, l.x, l.y], m === l.m && l.s, l.text.trim() && shownPart(l.m, l.s)]);
/** The parts of the recordings under a look, after cuts. */
function stretches(from, to) {
  const out = []; let t = 0;
  for (const s of segs) { const a = Math.max(from, t), b = Math.min(to, t + len(s)); if (b - a > .02) out.push({ m: s.m, from: s.in + a - t, to: s.in + b - t }); t += len(s); }
  return out;
}
const clipFor = (l, m, a, b) => clips.get(lookKey(l, m))?.find(c => c.from <= a + .01 && c.to >= b - .01);
const missing = () => placed().filter(p => p.l.kind === "look" && (p.l.look !== "natural" || p.l.text.trim())).flatMap(p => stretches(p.from, p.to).filter(r => !clipFor(p.l, r.m, r.from, r.to)).map(r => ({ l: p.l, ...r })));
/** Make what is missing, one clip at a time, shortly after the last change. */
function prepareLooks() {
  clearTimeout(lookTimer); if (making || refused || !missing().length) return;
  lookTimer = setTimeout(async () => {
    const next = !gesture && !making && missing()[0]; if (!next) return;
    const { l, m, from, to } = next, key = lookKey(l, m); making = { id: l.id, part: 0 }; drawLook();
    try {
      const look = await lookFor(l, 960);
      const got = await follow(await api("look", { media: m, from, to, look }), part => { if (making) making.part = part; drawLook(); });
      if (!clips.has(key)) clips.set(key, []); clips.get(key).push({ from, to, url: got.url, at: got.from });
    } catch (e) { refused = e.message; toast(e.message); drawPanel(); }
    making = null; drawLayers(); prepareLooks();
  }, 500);
}
function drawLook() {
  const v = $("lookVideo"), spot = segs.length && at(head), under = placed().filter(p => p.l.kind === "look" && head >= p.from - 1e-3 && head < p.to).sort((a, b) => a.from - b.from).at(-1);
  const clip = spot && under && clipFor(under.l, spot.seg.m, spot.src, spot.src);
  for (const { l } of placed()) if (l.kind === "look") nodes.get(l.id)?.classList.toggle("made", !gesture && l === under?.l && !!clip);
  $("lookNote").hidden = !making; if (making) $("lookNote").textContent = `Preparing the look ${Math.round(making.part * 100)}%`;
  // Open the next clip a little early, so it is there when its moment comes.
  const soon = clip || spot && placed().filter(p => p.l.kind === "look" && p.from > head && p.from < head + 3).map(p => { const s = at(p.from); return clipFor(p.l, s.seg.m, s.src, s.src); })[0];
  if (soon && v.dataset.url !== soon.url) { v.dataset.url = soon.url; v.src = soon.url; }
  v.hidden = !clip || v.readyState < 2; if (!clip) { if (!v.paused) v.pause(); if (soon && v.readyState && Math.abs(v.currentTime - (soon.from - soon.at)) > .1 && !v.seeking) v.currentTime = Math.max(0, soon.from - soon.at); return; }
  aim(v, spot.seg, spot.src); v.style.filter = `url(#look${"AB"[live]})`;
  const want = Math.max(0, spot.src - clip.at + .001), off = v.currentTime - want;
  if (playing) { if (Math.abs(off) > .15 && !v.seeking) v.currentTime = want; v.playbackRate = Math.abs(off) > .02 ? 1 - clamp(off, -.1, .1) : 1; if (v.paused) v.play().catch(() => {}); }
  else { if (!v.paused) v.pause(); if (Math.abs(off) > .01 && !v.seeking) v.currentTime = want; }
}
for (const name of ["loadeddata", "seeked"]) $("lookVideo").addEventListener(name, () => drawLook());

/* ---------- controls ---------- */
function lookParts(l, set) {
  const box = el("textarea", { value: l.text, rows: 2, maxLength: 200, placeholder: "Words behind the speaker", ariaLabel: "Words behind the speaker" }); box.oninput = () => touch(l, { text: box.value }); box.onchange = box.onblur = settle;
  const parts = [choices(LOOKS, l.look, k => set({ look: k, ...(k === "natural" && !l.text ? { text: "Your title" } : {}) }))];
  if (l.look !== "natural") parts.push(field("Color", choices(Object.fromEntries(Object.keys(TONES).map(k => [k, k[0].toUpperCase() + k.slice(1)])), l.tone, k => set({ tone: k }), "hues")));
  parts.push(field("Words behind the speaker", box));
  if (l.text) parts.push(field("Color of the words", hues(l.color, k => set({ color: k }))), gauge("Size", Math.round(l.size * 1000) / 10, 4, 60, v => touch(l, { size: v / 100 }), .5));
  if (refused) parts.push(el("p", { className: "scope", textContent: refused }), el("button", { className: "text", textContent: "Try again", onclick: () => { refused = null; draw(); } }));
  return parts;
}
const PERSON = '<path d="M50 14a9.5 11 0 0 1 9.5 11c0 6-3 10-5 12 9 2 17 6 19 21h-47c2-15 10-19 19-21-2-2-5-6-5-12A9.5 11 0 0 1 50 14z"';
const ART = {
  natural: `<rect width="100" height="58" fill="#2f4f7a"/><text x="50" y="34" text-anchor="middle" textLength="84" font-size="27" font-weight="700" fill="#fbf7f2">TITLE</text>${PERSON} fill="#e2a865"/>`,
  island: `<rect width="100" height="58" fill="#77808d"/><circle cx="82" cy="16" r="9" fill="#939ba6"/><path d="M0 44 26 26l30 32H0z" fill="#626b78"/>${PERSON} fill="#d9704c"/>`,
  paper: `<rect width="100" height="58" fill="#b5573a"/><circle cx="78" cy="20" r="19" fill="#6e1a2d"/><circle cx="14" cy="56" r="20" fill="#66733f"/>${PERSON} fill="#2f4f7a" stroke="#fbf7f2" stroke-width="5" paint-order="stroke" stroke-linejoin="round"/>`,
  ribbon: `<rect width="100" height="58" fill="#8d949c"/><path d="M0 22c18-16 30 14 50 0s34-10 50 4v10c-16-12-32-8-50 4S16 26 0 36z" fill="#6e1a2d"/><path d="M0 32c18-12 30 12 50 2s34-14 50 0v8c-16-10-32-6-50 4S16 34 0 44z" fill="#b5573a"/><path d="M0 14c18-8 30 14 50 4s34-8 50 0v6c-16-6-32-4-50 4S16 14 0 20z" fill="#1d3557"/>${PERSON} fill="#e2a865"/>`,
  outline: `<rect width="100" height="58" fill="#3c4450"/>${PERSON} fill="none" stroke="#d9704c" stroke-width="13"/>${PERSON} fill="#e2a865" stroke="#3c4450" stroke-width="9" paint-order="stroke"/>${PERSON} fill="none" stroke="#fbf7f2" stroke-width="1.5" stroke-dasharray="30 2"/>`,
};
/** The second part of the Looks tab. One click puts a look at the playhead. */
function speakerLooks() {
  if (!segs.length) return [];
  const tiles = Object.entries(LOOKS).map(([k, name]) => { const b = el("button", { className: "style", title: name }); b.innerHTML = `<svg viewBox="0 0 100 58" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${ART[k]}</svg>`; b.append(name); b.onclick = () => { const { id, ...look } = newLook(k); refused = null; addLayer(look); }; return b; });
  return [el("h3", { textContent: "Around the speaker" }), el("div", { className: "styles" }, ...tiles)];
}
