"use strict";
/* Thumbnails: a good moment of the speaker, three designs, and a few words. All drawn here, with no tokens. */

const SHAPES = { wide: { w: 3840, h: 2160, label: "Video" }, tall: { w: 2160, h: 3840, label: "Short" } }; // sizes from https://support.google.com/youtube/answer/72431
const DESIGNS = { glow: "Soft background", shape: "Color shape", plain: "Whole picture" };
const PAINTS = { terracotta: ["#1d3557", "#6e1a2d", "#c4623f", "#f0a582"], moss: ["#22301c", "#1d3557", "#7d8c4c", "#cfdc9a"], burgundy: ["#4a1020", "#b5573a", "#94304a", "#f6b8a4"], blue: ["#6e1a2d", "#1d3557", "#3f6ea6", "#a9cdf2"] }; // background from, background to, shape, last line
let poster = null; // the open thumbnail: {shape, design, paint, text, size, swap, pick}
const goodOnes = new Map(), stills = new Map(); // found moments, and loaded pictures, kept while the editor is open

const partsKey = () => JSON.stringify(segs.map(s => [s.m, s.in, s.out]));
const loadPicture = src => new Promise((yes, no) => { const i = new Image(); i.onload = () => yes(i); i.onerror = () => no(new Error("The picture could not be shown.")); i.src = src; });
/** The chosen moment in high quality: {whole, person}. The person is cut out only when a design needs it. */
function pictureOf(pick, cut) {
  const color = (segs.find(s => s.m === pick.m && pick.at >= s.in && pick.at <= s.out) || segs[0])?.color || {}, key = JSON.stringify([pick.m, pick.at, color, cut]);
  if (!stills.has(key)) {
    const work = (async () => { const got = await follow(await api("still", { media: pick.m, at: pick.at, color, cut })); return { whole: await loadPicture(got.whole), person: got.person && await loadPicture(got.person) }; })();
    stills.set(key, work); work.catch(() => stills.delete(key));
    if (stills.size > 12) stills.delete(stills.keys().next().value);
  }
  return stills.get(key);
}

/* ---------- drawing ---------- */
/** Break the words into lines and find the largest letters that fit the box. */
function fitWords(pen, text, wide, high, most) {
  const typed = text.split("\n").map(t => t.trim()).filter(Boolean); if (!typed.length) return { lines: [], size: 0 };
  const font = size => { pen.font = `900 ${size}px Nunito, sans-serif`; };
  const wrap = () => typed.flatMap(row => { const out = [""]; for (const w of row.split(/\s+/)) { const longer = (out.at(-1) + " " + w).trim(); if (out.at(-1) && pen.measureText(longer).width > wide) out.push(w); else out[out.length - 1] = longer; } return out; });
  for (let size = most; ; size *= .95) { font(size); const lines = wrap(); if (size < most * .15 || lines.length * size * 1.2 <= high && lines.every(l => pen.measureText(l).width <= wide)) return { lines, size }; }
}
function drawThumbnail(canvas, x, pic) {
  const W = canvas.width, H = canvas.height, tall = H > W, pen = canvas.getContext("2d"), paint = PAINTS[x.paint], { whole, person } = pic;
  const faceLeft = x.design === "plain" && !tall && x.pick.x < .5, right = faceLeft !== x.swap; // right: the words are on the right
  pen.reset(); pen.imageSmoothingQuality = "high";
  const cover = (grow, cx, cy = .5) => { const k = Math.max(W / whole.width, H / whole.height) * grow, w = whole.width * k, h = whole.height * k; pen.drawImage(whole, clamp(W / 2 - w * cx, W - w, 0), clamp(H / 2 - h * cy, H - h, 0), w, h); };
  if (x.design === "plain") {
    cover(x.size / 100, x.pick.x, tall ? x.pick.y + .06 : x.pick.y + .04);
    const dark = tall ? pen.createLinearGradient(0, H * .42, 0, H * .72) : pen.createLinearGradient(right ? W : 0, 0, right ? W * .3 : W * .7, 0);
    dark.addColorStop(0, tall ? "rgba(10,12,24,0)" : "rgba(10,12,24,.82)"); dark.addColorStop(1, tall ? "rgba(10,12,24,.8)" : "rgba(10,12,24,0)"); if (x.text.trim()) { pen.fillStyle = dark; pen.fillRect(0, 0, W, H); }
  } else {
    if (x.design === "glow") {
      const small = document.createElement("canvas"); small.width = tall ? 270 : 480; small.height = tall ? 480 : 270; const s = small.getContext("2d"); // blurred small, so 4K stays quick
      s.filter = "blur(26px) brightness(.62) saturate(1.25)"; const k = Math.max(small.width / whole.width, small.height / whole.height) * 1.35; s.drawImage(whole, (small.width - whole.width * k) / 2, (small.height - whole.height * k) / 2, whole.width * k, whole.height * k); pen.drawImage(small, 0, 0, W, H);
    } else {
      const g = pen.createLinearGradient(0, 0, W, H); g.addColorStop(0, paint[0]); g.addColorStop(1, paint[1]); pen.fillStyle = g; pen.fillRect(0, 0, W, H);
      pen.fillStyle = paint[2]; pen.beginPath(); pen.arc(tall ? W / 2 : W * (right ? .27 : .73), tall ? H * .7 : H * .56, Math.min(W, H) * (tall ? .5 : .48), 0, 7); pen.fill();
    }
    // The person stands on the lower edge. A little may leave the picture at the side, never at the top.
    let h = (tall ? H * .64 : H * .95) * x.size / 100, w = h * person.width / person.height; const widest = W * (tall ? 1.02 : .66) * x.size / 100; if (w > widest) { h *= widest / w; w = widest; }
    pen.save(); pen.shadowColor = "rgba(8,8,18,.55)"; pen.shadowBlur = W * .02; pen.drawImage(person, tall ? (W - w) / 2 : W * (right ? .27 : .73) - w / 2, H - h, w, h); pen.restore();
  }
  // TikTok and Shorts cover the lower part and the right edge, so words on a tall picture stay in the middle band or on top.
  const low = tall && x.design === "plain", box = tall ? { x: W * .07, w: W * .8, y: low ? H * .54 : H * .11, h: H * .24 } : { x: right ? W * .54 : W * .05, w: W * (x.design === "plain" ? .42 : .43), y: H * .1, h: H * .76 };
  const { lines, size } = fitWords(pen, x.text, box.w, box.h, tall ? W * .15 : H * .19), top = box.y + (tall && !low ? 0 : (box.h - lines.length * size * 1.2) / 2);
  pen.textBaseline = "middle"; pen.shadowColor = "rgba(8,8,18,.6)"; pen.shadowBlur = size * .22; pen.shadowOffsetY = size * .04; pen.lineJoin = "round";
  lines.forEach((l, i) => { pen.fillStyle = lines.length > 1 && i === lines.length - 1 ? paint[3] : "#fffaf3"; pen.fillText(l, box.x, top + (i + .55) * size * 1.2); });
}

/* ---------- the window ---------- */
let drawing = 0;
/** Draw the preview. Only the newest request may reach the screen. */
async function showThumbnail() {
  const mine = ++drawing, x = poster, canvas = $("tCanvas"), cut = x.design !== "plain"; if (!canvas) return;
  const note = setTimeout(() => { if (mine === drawing) $("tWait").textContent = cut ? "Cutting out the person" : "Getting the picture"; }, 150);
  try {
    const [pic] = await Promise.all([pictureOf(x.pick, cut), document.fonts.load("900 40px Nunito", x.text + "aя")]);
    if (mine === drawing) { drawThumbnail(canvas, x, pic); $("tWait").textContent = ""; }
  } catch (e) {
    if (mine !== drawing || poster !== x) return; $("tWait").textContent = ""; toast(e.message);
    if (cut) { x.design = "plain"; drawThumbs(); }
  } finally { clearTimeout(note); }
}
function segmented(label, options, now, set) {
  return el("div", { className: "choice", role: "group", ariaLabel: label }, ...Object.entries(options).map(([key, textContent]) => { const b = el("button", { textContent, onclick: () => set(key) }); b.setAttribute("aria-pressed", key === now); return b; }));
}
function drawThumbs() {
  const x = poster, size = SHAPES[x.shape], tall = x.shape === "tall", put = patch => { Object.assign(x, patch); drawThumbs(); };
  const canvas = el("canvas", { id: "tCanvas", width: size.w / 3, height: size.h / 3 });
  const words = el("textarea", { rows: 3, value: x.text, placeholder: "Two to five words work best", maxLength: 120, ariaLabel: "Words on the thumbnail" }); words.oninput = () => { x.text = words.value; showThumbnail(); };
  const hints = [...new Set([short?.title, ...ideas].filter(Boolean))].slice(0, 5);
  const grow = el("input", { type: "range", min: 70, max: 160, value: x.size, ariaLabel: "Size" }); if (x.design === "plain") grow.min = 100; grow.value = x.size; grow.oninput = () => { x.size = +grow.value; showThumbnail(); };
  const colors = el("div", { className: "paints", role: "group", ariaLabel: "Color" }, ...Object.entries(PAINTS).map(([key, p]) => { const b = el("button", { title: key[0].toUpperCase() + key.slice(1), ariaLabel: key, onclick: () => put({ paint: key }) }); b.style.background = `linear-gradient(135deg, ${p[2]} 50%, ${p[3]} 50%)`; b.setAttribute("aria-pressed", key === x.paint); return b; }));
  const flip = el("button", { className: "text", textContent: "Swap sides", onclick: () => put({ swap: !x.swap }) }); flip.hidden = tall;
  $("thumbs").replaceChildren(
    el("div", { className: "thumbTop" }, el("h2", { textContent: "Thumbnail" }), segmented("Shape", { wide: "Video", tall: "Short" }, x.shape, shape => put({ shape }))),
    el("div", { className: "thumbBody" },
      el("div", { className: "thumbView" + (tall ? " tall" : "") }, canvas, el("p", { id: "tWait", role: "status" })),
      el("div", { className: "thumbSide" }, el("h3", { textContent: "Design" }), segmented("Design", DESIGNS, x.design, design => put({ design, size: 100 })), el("div", { className: "row" }, colors, flip),
        el("h3", { textContent: "Words" }), words, ...(hints.length ? [el("div", { className: "hints" }, ...hints.map(textContent => el("button", { textContent, onclick: () => put({ text: textContent }) })))] : []),
        el("label", { className: "zoom" }, "Size", grow))),
    el("div", { id: "tFrames" }),
    el("div", { className: "row" }, el("button", { className: "discard", textContent: "Close", onclick: () => $("thumbs").close() }), el("button", { className: "discard", textContent: "Save three versions", title: "One of each design, for YouTube's test and compare", onclick: () => saveThumbs(Object.keys(DESIGNS)) }), el("button", { className: "primary", textContent: "Save thumbnail", onclick: () => saveThumbs([x.design]) })));
  drawFrames(); showThumbnail();
}
/** The picture at the playhead, and nine good moments beside it. */
function drawFrames() {
  if (!$("tFrames")) return; const found = goodOnes.get(poster.key), list = [poster.here, ...(found?.list || [])];
  $("tFrames").replaceChildren(...list.map((f, i) => {
    const b = el("button", { title: i ? clock(f.at) : "The picture at the playhead", onclick: () => { poster.pick = f; poster.touched = true; drawFrames(); showThumbnail(); } }, el("img", { alt: i ? `Moment at ${clock(f.at)}` : "The picture at the playhead", src: `/api/frame?m=${f.m}&at=${f.at}` })); b.setAttribute("aria-pressed", f === poster.pick); return b;
  }), ...(found?.list ? [] : [el("p", { className: "scope", id: "tSearch", textContent: "Looking for good moments" })]));
}
async function findMoments(key) {
  if (goodOnes.has(key)) return; const entry = { list: null }; goodOnes.set(key, entry);
  try {
    entry.list = await follow(await api("moments", { segments: segs }), p => { if ($("tSearch") && poster?.key === key) $("tSearch").textContent = `Looking for good moments ${Math.round(p * 100)}%`; });
    if (poster?.key !== key) return; if (!poster.touched && poster.pick === poster.here && entry.list[0]) { poster.pick = entry.list[0]; showThumbnail(); } drawFrames();
  } catch (e) { goodOnes.delete(key); if (poster?.key === key) { if ($("tSearch")) $("tSearch").textContent = "Good moments could not be found. The playhead picture still works."; toast(e.message); } }
}
$("poster").onclick = () => {
  if (!segs.length) return toast("Add a video first."); pause();
  const p = at(Math.min(head, total() - .05)), here = { m: p.seg.m, at: Math.round(p.src * 100) / 100, x: .5, y: .4, h: .3 }, key = partsKey(), known = goodOnes.get(key)?.list;
  const name = $("name").value, text = short?.title || ideas[0] || (name === "Untitled film" ? "" : name);
  poster = { shape: short ? "tall" : "wide", design: "plain", paint: "terracotta", size: 100, swap: false, ...(poster?.owner === (short?.id || "main") ? { ...poster } : { text }), owner: short?.id || "main", here, key, pick: known?.[0] || here, touched: false };
  $("thumbs").showModal(); drawThumbs(); findMoments(key);
};

/* ---------- saving ---------- */
async function saveThumbs(designs) {
  const x = { ...poster }, ready = [], size = SHAPES[x.shape], close = el("button", { className: "discard", textContent: "Close", onclick: () => $("dialog").close() });
  try {
    await document.fonts.load("900 40px Nunito", x.text + "aя");
    for (const design of designs) {
      const pic = await pictureOf(x.pick, design !== "plain"); dialog("Saving", "Drawing in full size.", ready.length / designs.length);
      const canvas = el("canvas", { width: size.w, height: size.h }); drawThumbnail(canvas, { ...x, design, size: design === x.design ? x.size : 100 }, pic);
      const blob = await new Promise(r => canvas.toBlob(r, "image/jpeg", .92)); if (!blob) throw new Error("The picture could not be saved.");
      const name = `${short ? short.title : $("name").value} thumbnail${designs.length > 1 ? " " + (ready.length + 1) : ""}.jpg`;
      const res = await fetch("/api/thumbnail?name=" + encodeURIComponent(name), { method: "PUT", body: blob }), got = await res.json(); if (!res.ok) throw new Error(got.error); ready.push(got);
    }
    dialog(ready.length > 1 ? "Your thumbnails are ready" : "Your thumbnail is ready", ready.map(r => r.path).join("\n"), null, close, ...(ready.length === 1 ? [el("a", { className: "primary", textContent: "Save a copy", href: "/exports/" + encodeURIComponent(ready[0].name) })] : []));
  } catch (e) { dialog("The thumbnail was not saved", [e.message, ...(ready.length ? ["These are ready:", ...ready.map(r => r.path)] : [])].join("\n"), null, close); }
}
