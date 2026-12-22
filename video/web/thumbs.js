"use strict";
/* Thumbnails: a good moment, ready designs, and tools to move, cut out, and write. All drawn here, with no tokens.
   A version is plain data (see `freshThumb`), so it can be saved, copied, undone, and compared. */

const SHAPES = { wide: { w: 3840, h: 2160 }, tall: { w: 2160, h: 3840 } }; // sizes from https://support.google.com/youtube/answer/72431
const DESIGNS = { plain: "Whole picture", glow: "Soft background", shape: "Color shape", sticker: "Sticker", behind: "Words behind", split: "Curve", card: "Framed" };
const CUTS = ["glow", "shape", "sticker", "behind"]; // designs with the person cut out
const PAINTS = { terracotta: ["#1d3557", "#6e1a2d", "#c4623f", "#f0a582"], moss: ["#22301c", "#1d3557", "#7d8c4c", "#cfdc9a"], burgundy: ["#4a1020", "#b5573a", "#94304a", "#f6b8a4"], blue: ["#6e1a2d", "#1d3557", "#3f6ea6", "#a9cdf2"], caramel: ["#2a2a2b", "#4a2f23", "#c98a4b", "#ffe08a"] }; // background from, background to, shape, light tone for words
const FONTS = { round: ["Rounded", "900", "Nunito", 1], tall: ["Narrow", "700", "Oswald", 1.12], wide: ["Wide", "800", "Unbounded", .82], elegant: ["Elegant", "900", "Playfair Display", 1], hand: ["Handwritten", "700", "Caveat", 1.25], soft: ["Soft", "700", "Comfortaa", .96] }; // name, weight, family, size beside the others
const AROUND = { clear: "As it is", blur: "Blurred", dark: "Darker", grey: "Grey" };
const EFFECTS = { shadow: "Shadow", outline: "Outline", box: "Box", none: "None" };
const MOST = 8; // versions kept for one video
let posters = {}; // saved in the project: {"main" or short id: {list: [version], now}}
let poster = null, desk = null; // the version on screen, and what belongs only to the open window
const goodOnes = new Map(), stills = new Map(), things = new Map(); // found moments and loaded pictures, kept while the editor is open

const partsKey = () => JSON.stringify(segs.map(s => [s.m, s.in, s.out]));
const loadPicture = src => new Promise((yes, no) => { const i = new Image(); i.onload = () => yes(i); i.onerror = () => no(new Error("The picture could not be shown.")); i.src = src; });
const board = (w, h) => { const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
const freshWords = text => ({ text, font: "round", size: 100, x: 0, y: 0, color: "#fffaf3", last: true, effect: "shadow", align: "left", caps: false, tilt: 0 });
const freshThumb = (shape, pick, text) => ({ id: uid(), shape, pick, design: "plain", paint: "terracotta", swap: false, screen: false, around: "clear", edits: [], pic: { x: 0, y: 0, s: 1 }, who: { x: 0, y: 0, s: 1 }, words: [freshWords(text)] });
const needsCut = x => CUTS.includes(x.design) || x.design === "plain" && x.around !== "clear";

/* ---------- pictures ---------- */
/** The chosen moment in high quality: {whole, mask, panel}. The mask is made only when something needs it. */
function pictureOf(pick, cut) {
  const color = (segs.find(s => s.m === pick.m && pick.at >= s.in && pick.at <= s.out) || segs[0])?.color || {}, key = JSON.stringify([pick.m, pick.at, color, cut]);
  if (!stills.has(key)) {
    const work = (async () => {
      const got = await follow(await api("still", { media: pick.m, at: pick.at, color, cut })), [whole, mask] = await Promise.all([loadPicture(got.whole), got.mask && loadPicture(got.mask)]), [a, b, c, d] = got.panel;
      return { whole, mask, panel: { x: a, y: b, w: c - a, h: d - b }, cuts: new Map() };
    })();
    stills.set(key, work); work.then(pic => work.done = pic).catch(() => stills.delete(key)); if (stills.size > 12) stills.delete(stills.keys().next().value);
  }
  return stills.get(key);
}
/** The picture for a version, with everything the person clicked on. */
async function gather(x, cut = needsCut(x)) {
  const pic = await pictureOf(x.pick, cut);
  await Promise.all(x.edits.filter(e => e.file && !things.has(e.file)).map(async e => things.set(e.file, await loadPicture(e.file))));
  return pic;
}
/** What is kept, as one mask: the speaker, then every click and brush stroke in order. */
function maskOf(x, pic) {
  const c = board(pic.mask.naturalWidth, pic.mask.naturalHeight), pen = c.getContext("2d"), W = c.width, H = c.height; pen.drawImage(pic.mask, 0, 0);
  for (const e of x.edits) {
    pen.globalCompositeOperation = e.keep ? "source-over" : "destination-out";
    if (e.none) { pen.clearRect(0, 0, W, H); continue; }
    if (e.file) { if (things.has(e.file)) pen.drawImage(things.get(e.file), 0, 0, W, H); continue; }
    pen.lineCap = pen.lineJoin = "round"; pen.lineWidth = e.r * 2 * H; pen.strokeStyle = "#fff"; pen.beginPath(); e.path.forEach(([a, b], i) => i ? pen.lineTo(a * W, b * H) : pen.moveTo(a * W, b * H)); if (e.path.length === 1) pen.lineTo(e.path[0][0] * W + .1, e.path[0][1] * H); pen.stroke();
  }
  return c;
}
/** The kept part of the picture, cropped: {board, box} with box in fractions of the whole picture. Null if nothing is kept. */
function cutOf(x, pic) {
  if (!pic.mask) return null; const key = JSON.stringify(x.edits); if (pic.cuts.has(key)) return pic.cuts.get(key);
  const mask = maskOf(x, pic), W = mask.width, H = mask.height, small = board(240, 240 * H / W), look = small.getContext("2d", { willReadFrequently: true }); look.drawImage(mask, 0, 0, small.width, small.height);
  const data = look.getImageData(0, 0, small.width, small.height).data; let l = 1e9, t = 1e9, r = -1, b = -1;
  for (let i = 3, n = 0; i < data.length; i += 4, n++) if (data[i] > 60) { const px = n % small.width, py = (n / small.width) | 0; l = Math.min(l, px); r = Math.max(r, px); t = Math.min(t, py); b = Math.max(b, py); }
  let made = null;
  if (r >= 0) {
    const box = { x: Math.max(0, l / small.width - .002), y: Math.max(0, t / small.height - .002) }; box.w = Math.min(1, (r + 1) / small.width + .002) - box.x; box.h = Math.min(1, (b + 1) / small.height + .002) - box.y;
    const c = board(box.w * W, box.h * H), pen = c.getContext("2d"), put = img => pen.drawImage(img, -box.x * W, -box.y * H, W, H); put(pic.whole); pen.globalCompositeOperation = "destination-in"; put(mask); made = { board: c, box };
  }
  pic.cuts.set(key, made); if (pic.cuts.size > 6) pic.cuts.delete(pic.cuts.keys().next().value); return made;
}

/* ---------- drawing ---------- */
const blend = (a, b, share) => "#" + [1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - share) + parseInt(b.slice(i, i + 2), 16) * share).toString(16).padStart(2, "0")).join("");
const paintOf = x => PAINTS[x.paint] || [blend(x.paint, "#0c1020", .78), blend(x.paint, "#0c1020", .5), x.paint, blend(x.paint, "#ffffff", .62)];
/** Break the words into lines and find the largest letters that fit the box. */
function fitWords(pen, t, wide, high, most) {
  const typed = (t.caps ? t.text.toLocaleUpperCase() : t.text).split("\n").map(r => r.trim()).filter(Boolean), [, weight, family, scale] = FONTS[t.font] || FONTS.round; if (!typed.length) return { lines: [], size: 0 };
  const font = size => { pen.font = `${weight} ${size * scale}px "${family}", Nunito, sans-serif`; };
  const wrap = () => typed.flatMap(row => { const out = [""]; for (const w of row.split(/\s+/)) { const longer = (out.at(-1) + " " + w).trim(); if (out.at(-1) && pen.measureText(longer).width > wide) out.push(w); else out[out.length - 1] = longer; } return out; });
  for (let size = most; ; size *= .95) { font(size); const lines = wrap(); if (size < most * .15 || lines.length * size * 1.2 <= high && lines.every(l => pen.measureText(l).width <= wide)) { size *= t.size / 100; font(size); return { lines, size, wide: Math.max(...lines.map(l => pen.measureText(l).width)) }; } }
}
/** Draw one block of words and return where it is. `area` is where the design puts it before anyone moves it. */
function writeWords(pen, t, area, paint, W, H) {
  const { lines, size, wide } = fitWords(pen, t, area.w, area.h, area.most); if (!lines.length) return null;
  const step = size * 1.2, high = lines.length * step, x = (area.align === "center" ? area.x + (area.w - wide) / 2 : area.x) + t.x * W, y = area.y + (area.top ? 0 : (area.h - high) / 2) + t.y * H;
  pen.save(); pen.translate(x + wide / 2, y + high / 2); pen.rotate(t.tilt * Math.PI / 180); pen.translate(-wide / 2, -high / 2); pen.textBaseline = "middle"; pen.lineJoin = "round";
  const align = area.align || t.align, at = l => align === "center" ? (wide - pen.measureText(l).width) / 2 : align === "right" ? wide - pen.measureText(l).width : 0;
  if (t.effect === "box") { pen.fillStyle = paint[2]; lines.forEach((l, i) => { const w = pen.measureText(l).width; pen.beginPath(); pen.roundRect(at(l) - size * .24, i * step - size * .02, w + size * .48, step * 1.03, size * .2); pen.fill(); }); }
  lines.forEach((l, i) => {
    const last = t.last && lines.length > 1 && i === lines.length - 1, place = [l, at(l), (i + .54) * step]; pen.fillStyle = last ? (t.effect === "box" ? blend(paint[3], "#ffffff", .3) : paint[3]) : t.color;
    if (t.effect === "outline") { pen.strokeStyle = parseInt(pen.fillStyle.slice(1, 3), 16) + parseInt(pen.fillStyle.slice(3, 5), 16) > 200 ? "#14141c" : "#fffaf3"; pen.lineWidth = size * .2; pen.strokeText(...place); }
    if (t.effect === "shadow") { pen.shadowColor = "rgba(8,8,18,.6)"; pen.shadowBlur = size * .22; pen.shadowOffsetY = size * .04; }
    pen.fillText(...place); pen.shadowColor = "transparent"; pen.shadowBlur = pen.shadowOffsetY = 0;
  });
  pen.restore(); return { x, y, w: wide, h: high, tilt: t.tilt };
}
/** The design as one picture. Returns the parts that can be moved, topmost last: [{id, x, y, w, h, tilt}] in pixels. */
function drawThumbnail(canvas, x, pic) {
  const W = canvas.width, H = canvas.height, tall = H > W, pen = canvas.getContext("2d"), paint = paintOf(x), { whole, panel } = pic, parts = [];
  const iw = whole.naturalWidth, ih = whole.naturalHeight, full = { x: 0, y: 0, w: 1, h: 1 }, src = x.screen ? full : panel, narrow = src.w * iw / (src.h * ih) < W / H * .75;
  const face = { x: clamp((x.pick.x - src.x) / src.w, 0, 1), y: clamp((x.pick.y - src.y) / src.h, 0, 1) }, cut = needsCut(x) ? cutOf(x, pic) : null;
  const beside = x.design === "plain" && !tall && !narrow && face.x < .5, right = beside !== x.swap, side = right ? 1 - .73 : .73; // right: the words are on the right
  pen.reset(); pen.imageSmoothingQuality = "high";
  const slope = (a, b) => { const g = pen.createLinearGradient(0, 0, W, H); g.addColorStop(0, a); g.addColorStop(1, b); pen.fillStyle = g; pen.fillRect(0, 0, W, H); };
  /** The picture without its bars, blurred, over everything. */
  const haze = light => {
    const small = board(tall ? 270 : 480, tall ? 480 : 270), s = small.getContext("2d"), k = Math.max(small.width / (panel.w * iw), small.height / (panel.h * ih)) * 1.35; s.filter = `blur(26px) brightness(${light}) saturate(1.25)`; // blurred small, so 4K stays quick
    s.drawImage(whole, panel.x * iw, panel.y * ih, panel.w * iw, panel.h * ih, (small.width - panel.w * iw * k) / 2, (small.height - panel.h * ih * k) / 2, panel.w * iw * k, panel.h * ih * k); pen.drawImage(small, 0, 0, W, H);
  };
  /** The picture inside a frame, movable. `fit` shows all of it instead of filling the frame. */
  const picture = (f, fit, aimAt = { x: .5, y: .45 }) => {
    const sw = src.w * iw, sh = src.h * ih, k = (fit ? Math.min(f.w / sw, f.h / sh) : Math.max(f.w / sw, f.h / sh)) * x.pic.s, w = sw * k, h = sh * k;
    let px = (fit ? f.x + (f.w - w) / 2 : f.x + f.w * aimAt.x - w * face.x), py = (fit ? f.y + (f.h - h) / 2 : f.y + f.h * aimAt.y - h * face.y);
    if (!fit) { if (w >= f.w) px = clamp(px, f.x + f.w - w, f.x); if (h >= f.h) py = clamp(py, f.y + f.h - h, f.y); }
    px += x.pic.x * W; py += x.pic.y * H;
    if (!fit) { if (w >= f.w) px = clamp(px, f.x + f.w - w, f.x); if (h >= f.h) py = clamp(py, f.y + f.h - h, f.y); }
    return { x: px, y: py, w, h, k };
  };
  const lay = p => pen.drawImage(whole, src.x * iw, src.y * ih, src.w * iw, src.h * ih, p.x, p.y, p.w, p.h);
  /** The person on the lower edge. If a narrow picture cut an arm off, that side stands at the edge of the thumbnail. */
  const person = (big, mid) => {
    if (!cut) return; const { board: s, box } = cut; let h = H * big, w = h * s.width / s.height; const widest = W * (tall ? 1.02 : .66); if (w > widest) { h *= widest / w; w = widest; }
    h *= x.who.s; w *= x.who.s; const near = .012, offL = box.x - panel.x < near, offR = panel.x + panel.w - box.x - box.w < near, bars = panel.w < .98; let px = W * mid - w / 2;
    if (bars && !tall && mid > .6 && offR) px = Math.max(px, W * 1.005 - w); if (bars && !tall && mid < .4 && offL) px = Math.min(px, -W * .005);
    px += x.who.x * W; const py = H - h * (panel.y + panel.h - box.y - box.h < near ? .985 : 1) + x.who.y * H;
    if (x.design === "sticker") { // a white edge, drawn small first and grown
      const e = W * (tall ? .013 : .008), k = Math.min(1, 900 / h), ring = board((w + 4 * e) * k, (h + 4 * e) * k), r = ring.getContext("2d"); for (let a = 0; a < 28; a++) r.drawImage(s, (2 * e + Math.cos(a * Math.PI / 14) * e) * k, (2 * e + Math.sin(a * Math.PI / 14) * e) * k, w * k, h * k);
      r.globalCompositeOperation = "source-in"; r.fillStyle = "#fffaf3"; r.fillRect(0, 0, ring.width, ring.height); pen.save(); pen.shadowColor = "rgba(8,8,18,.5)"; pen.shadowBlur = W * .015; pen.drawImage(ring, px - 2 * e, py - 2 * e, w + 4 * e, h + 4 * e); pen.restore(); pen.drawImage(s, px, py, w, h);
    } else { pen.save(); pen.shadowColor = "rgba(8,8,18,.55)"; pen.shadowBlur = W * .02; pen.drawImage(s, px, py, w, h); pen.restore(); }
    parts.push({ id: "who", x: px, y: py, w, h });
  };
  let area = tall ? { x: W * .07, w: W * .8, y: H * .11, h: H * .24, most: W * .15, top: true } : { x: right ? W * .54 : W * .05, w: W * .43, y: H * .1, h: H * .76, most: H * .19 };
  const first = () => { const t = x.words[0], p = t && writeWords(pen, t, area, paint, W, H); if (p) parts.push({ id: 0, ...p }); };
  if (x.design === "plain") {
    haze(.55); const f = { x: 0, y: 0, w: W, h: H }, p = narrow && !tall ? picture({ x: right ? 0 : W * .5, y: 0, w: W * .5, h: H }, true) : picture(f, false, { x: .5, y: tall ? .44 : .46 });
    pen.save(); pen.filter = !cut && x.around !== "clear" || x.around === "clear" ? "none" : { blur: `blur(${W * .008}px)`, dark: "brightness(.38)", grey: "grayscale(1) brightness(.62)" }[x.around]; if (x.around === "blur" && cut) { pen.beginPath(); pen.rect(p.x, p.y, p.w, p.h); pen.clip(); } lay(p); pen.restore();
    if (cut && x.around !== "clear") { const { box, board: s } = cut, X = v => p.x + (v - src.x) / src.w * p.w, Y = v => p.y + (v - src.y) / src.h * p.h; pen.drawImage(s, X(box.x), Y(box.y), box.w / src.w * p.w, box.h / src.h * p.h); }
    if (tall) area = { ...area, y: H * .54, top: false }; else area.w = W * .42; parts.push({ id: "pic", ...p });
    if (x.words[0]?.text.trim() && !(narrow && !tall)) { const g = tall ? pen.createLinearGradient(0, H * .42, 0, H * .72) : pen.createLinearGradient(right ? W : 0, 0, right ? W * .3 : W * .7, 0); g.addColorStop(0, tall ? "rgba(10,12,24,0)" : "rgba(10,12,24,.82)"); g.addColorStop(1, tall ? "rgba(10,12,24,.8)" : "rgba(10,12,24,0)"); pen.fillStyle = g; pen.fillRect(0, 0, W, H); }
  } else if (x.design === "glow") { haze(.62); person(tall ? .64 : .95, tall ? .5 : side); } else if (x.design === "shape") {
    slope(paint[0], paint[1]); pen.fillStyle = paint[2]; pen.beginPath(); pen.arc(tall ? W / 2 : W * side, tall ? H * .7 : H * .56, Math.min(W, H) * (tall ? .5 : .48), 0, 7); pen.fill(); person(tall ? .64 : .95, tall ? .5 : side);
  } else if (x.design === "sticker") {
    const cx = tall ? W / 2 : W * side, cy = tall ? H * .66 : H * .58, far = W + H; pen.fillStyle = paint[2]; pen.fillRect(0, 0, W, H); pen.fillStyle = blend(paint[2], paint[1], .45);
    for (let i = 0; i < 14; i++) { const a = i * Math.PI / 7 + .1; pen.beginPath(); pen.moveTo(cx, cy); pen.lineTo(cx + Math.cos(a) * far, cy + Math.sin(a) * far); pen.lineTo(cx + Math.cos(a + Math.PI / 14) * far, cy + Math.sin(a + Math.PI / 14) * far); pen.fill(); } person(tall ? .62 : .92, tall ? .5 : side);
  } else if (x.design === "behind") {
    const g = pen.createRadialGradient(W / 2, H * .55, 0, W / 2, H * .55, Math.max(W, H) * .62); g.addColorStop(0, paint[2]); g.addColorStop(1, paint[0]); pen.fillStyle = g; pen.fillRect(0, 0, W, H);
    area = tall ? { x: W * .04, w: W * .92, y: H * .1, h: H * .34, most: W * .3, align: "center", top: true } : { x: W * .03, w: W * .94, y: H * .05, h: H * .62, most: H * .5, align: "center", top: true }; first(); person(tall ? .6 : .8, .5);
  } else if (x.design === "split") {
    const wave = m => { const c = m => right ? W - m : m; pen.beginPath(); if (tall) { pen.moveTo(0, H * (.36 + m)); pen.bezierCurveTo(W * .35, H * (.28 + m), W * .6, H * (.46 + m), W, H * (.37 + m)); pen.lineTo(W, H); pen.lineTo(0, H); } else { pen.moveTo(c(W * (.55 + m)), 0); pen.bezierCurveTo(c(W * (.42 + m)), H * .36, c(W * (.62 + m)), H * .64, c(W * (.48 + m)), H); pen.lineTo(c(W), H); pen.lineTo(c(W), 0); } pen.closePath(); };
    slope(paint[0], paint[1]); wave(-.022); pen.fillStyle = paint[2]; pen.fill(); const f = tall ? { x: 0, y: H * .32, w: W, h: H * .68 } : { x: right ? 0 : W * .46, y: 0, w: W * .54, h: H }, p = picture(f, false, { x: .5, y: .42 });
    pen.save(); wave(0); pen.clip(); haze(.5); lay(p); pen.restore(); parts.push({ id: "pic", ...p, hold: f }); area = tall ? { ...area, h: H * .19, y: H * .08 } : { ...area, w: W * .38, x: right ? W * .57 : W * .05 };
  } else {
    slope(paint[1], paint[0]); const ratio = clamp(src.w * iw / (src.h * ih), .62, 1.5), h = tall ? Math.min(H * .56, W * .82 / ratio) : Math.min(H * .84, W * .46 / ratio), w = h * ratio, f = { x: -w / 2, y: -h / 2, w, h }, p = picture(f, false, { x: .5, y: .42 }), cx = tall ? W / 2 : W * (right ? .26 : .74), cy = tall ? H * .66 : H / 2, turn = (right ? 1 : -1) * .045, r = Math.min(w, h) * .06, rim = Math.min(W, H) * .016;
    pen.save(); pen.translate(cx, cy); pen.rotate(-turn * 1.6); pen.fillStyle = paint[2]; pen.beginPath(); pen.roundRect(-w / 2 - rim, -h / 2 - rim, w + 2 * rim, h + 2 * rim, r + rim); pen.fill(); pen.rotate(turn * 2.6);
    pen.shadowColor = "rgba(8,8,18,.5)"; pen.shadowBlur = W * .02; pen.fillStyle = "#fffaf3"; pen.beginPath(); pen.roundRect(-w / 2 - rim, -h / 2 - rim, w + 2 * rim, h + 2 * rim, r + rim); pen.fill(); pen.shadowColor = "transparent"; pen.beginPath(); pen.roundRect(f.x, f.y, w, h, r); pen.clip(); lay(p); pen.restore();
    parts.push({ id: "pic", x: cx - w / 2, y: cy - h / 2, w, h, hold: true });
  }
  // TikTok and Shorts cover the lower part and the right edge, so words on a tall picture stay in the middle band or on top.
  if (x.design !== "behind") first();
  x.words.slice(1).forEach((t, i) => { const p = writeWords(pen, t, { x: W * .07, w: W * .45, y: H * (.8 - i * .12), h: H * .14, most: Math.min(W, H) * .1 }, paint, W, H); if (p) parts.push({ id: i + 1, ...p }); });
  return parts;
}
const wordFonts = x => Promise.all(x.words.map(t => { const [, weight, family] = FONTS[t.font] || FONTS.round; return document.fonts.load(`${weight} 40px "${family}"`, t.text + "aя"); }));

/* ---------- one step back ---------- */
const deskState = () => JSON.stringify(posters[desk.owner]);
/** Call before a change. Dragging, typing, and sliders call it once, when they begin. */
function markThumb() { const s = deskState(); if (desk.undo.at(-1) !== s) desk.undo.push(s); if (desk.undo.length > 60) desk.undo.shift(); desk.redo = []; save(); undoButtons(); }
function undoButtons() { if ($("tUndo")) { $("tUndo").disabled = !desk.undo.length; $("tRedo").disabled = !desk.redo.length; } }
function stepThumb(from, to) { if (!from.length) return; let s = from.pop(); const now = deskState(); if (s === now && from.length) s = from.pop(); to.push(now); posters[desk.owner] = JSON.parse(s); choosePoster(posters[desk.owner].now); save(); }
function change1(patch) { markThumb(); Object.assign(poster, patch); drawThumbs(); }
function choosePoster(i) { const p = posters[desk.owner]; p.now = clamp(i, 0, p.list.length - 1); poster = p.list[p.now]; desk.on = 0; desk.compare = false; drawThumbs(); }

/* ---------- the preview ---------- */
let drawing = 0, tileTimer;
/** Draw the preview. Only the newest request may reach the screen. */
async function showThumbnail() {
  const mine = ++drawing, x = poster, canvas = $("tCanvas"), cutting = desk.tab === "cut", cut = cutting || needsCut(x); if (!canvas) return;
  const say = text => { if ($("tWait")) $("tWait").textContent = text; }, note = setTimeout(() => { if (mine === drawing) say(cut ? "Finding the person" : "Getting the picture"); }, 150);
  try {
    const [pic] = await Promise.all([gather(x, cut), wordFonts(x)]); if (mine !== drawing || poster !== x) return;
    desk.pic = pic; if (cutting) drawKept(canvas, x, pic); else desk.parts = drawThumbnail(canvas, x, pic); say(desk.busy || ""); showGrip();
    if ($("tScreen")) $("tScreen").hidden = pic.panel.w > .97 && pic.panel.h > .97 || cutting === false && x.design !== "plain" && x.design !== "split" && x.design !== "card";
    if (cut && !cutting && !cutOf(x, pic)) say("Nothing is cut out here. Choose it under Cutout."); clearTimeout(tileTimer); tileTimer = setTimeout(drawTiles, 180);
  } catch (e) {
    if (mine !== drawing || poster !== x) return; say(""); tell(e.message);
    if (cutting) { desk.tab = "design"; drawThumbs(); } else if (cut) { x.design = "plain"; x.around = "clear"; drawThumbs(); }
  } finally { clearTimeout(note); }
}
/** The Cutout view: what is kept in full color, the rest dark. */
function drawKept(canvas, x, pic) {
  const pen = canvas.getContext("2d"), a = desk.screen ? { x: 0, y: 0, w: 1, h: 1 } : pic.panel, iw = pic.whole.naturalWidth, ih = pic.whole.naturalHeight, ratio = a.w * iw / (a.h * ih);
  canvas.width = ratio > 1.4 ? 1280 : 900 * ratio; canvas.height = canvas.width / ratio; const W = canvas.width, H = canvas.height, all = [-a.x / a.w * W, -a.y / a.h * H, W / a.w, H / a.h], cut = cutOf(x, pic);
  pen.filter = "brightness(.3) grayscale(.6)"; pen.drawImage(pic.whole, ...all); pen.filter = "none"; if (cut) pen.drawImage(cut.board, all[0] + cut.box.x * all[2], all[1] + cut.box.y * all[3], cut.box.w * all[2], cut.box.h * all[3]);
  desk.area = a; desk.parts = [];
}
/** Small live pictures: every design with this moment and these words, and every version. */
async function drawTiles() {
  if (!poster || !desk.pic || !$("thumbs").open) return; const x = poster;
  if (desk.pic.mask) localStorage.cutsPeople = "1"; else if (localStorage.cutsPeople) try { const pic = await gather(x, true); if (poster !== x || !$("thumbs").open) return; desk.pic = pic; } catch { return; } // only once the part for it is here, so nothing is asked
  for (const c of document.querySelectorAll("#tDesigns canvas")) { const x = { ...poster, design: c.dataset.design, around: "clear" }; if (x.design !== poster.design) Object.assign(x, { pic: { x: 0, y: 0, s: 1 }, who: { x: 0, y: 0, s: 1 }, words: poster.words.map(t => ({ ...t, x: 0, y: 0 })) }); drawThumbnail(c, x, desk.pic); }
  drawVersions();
}
async function drawVersions(selector = "#tVersions canvas") {
  const list = posters[desk.owner].list; let missing = false;
  for (const c of document.querySelectorAll(selector)) { const x = list.find(v => v.id === c.dataset.id); if (!x) continue; try { const [pic] = await Promise.all([gather(x), wordFonts(x)]); if (c.isConnected) drawThumbnail(c, x, pic); } catch { missing = true; } }
  if (missing && desk?.compare) tell("Some versions could not be drawn, because a part they need was not downloaded.");
}

/* ---------- moving things ---------- */
const partOn = () => desk.parts?.find(p => p.id === desk.on);
/** The dashed frame around the chosen part. It lies over the canvas, so it is never saved. */
function showGrip() {
  const g = $("tGrip"), c = $("tCanvas"), p = desk.tab !== "cut" && partOn(); if (!g) return; g.hidden = !p; if (!p) return;
  const k = c.clientWidth / c.width; Object.assign(g.style, { left: c.offsetLeft + p.x * k + "px", top: c.offsetTop + p.y * k + "px", width: p.w * k + "px", height: p.h * k + "px", transform: p.tilt ? `rotate(${p.tilt}deg)` : "" });
}
const spotOf = (e, c) => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
const targetOf = id => id === "pic" ? poster.pic : id === "who" ? poster.who : poster.words[id];
const scaleOf = id => typeof id === "number" ? "size" : "s";
const limit = (id, v) => typeof id === "number" ? clamp(v, 25, 400) : clamp(v, .3, 6);
function grab(e) {
  if (e.button) return; const c = $("tCanvas"); if (desk.tab === "cut") return paintCut(e);
  const from = spotOf(e, c), grip = e.target.id === "tCorner"; e.preventDefault();
  if (!grip) { const [px, py] = [from[0] * c.width, from[1] * c.height], hit = desk.parts?.findLast(p => typeof p.id === "number" && px > p.x && px < p.x + p.w && py > p.y && py < p.y + p.h) || desk.parts?.findLast(p => px > p.x && px < p.x + p.w && py > p.y && py < p.y + p.h) || desk.parts?.find(p => p.id === "pic"); const next = hit ? hit.id : null; if (next !== desk.on) { desk.on = next; if (typeof next === "number" && desk.tab !== "words") desk.tab = "words"; else if (typeof next !== "number" && desk.tab === "words") desk.tab = "design"; drawSide(); showGrip(); } }
  const id = desk.on, p = partOn(); if (!p) return; const t = targetOf(id), start = { ...t }, mid = [(p.x + p.w / 2) / c.width, (p.y + p.h / 2) / c.height], reach = Math.hypot(from[0] - mid[0], (from[1] - mid[1]) * c.height / c.width) || .01; let begun = false;
  const move = m => {
    const now = spotOf(m, c), dx = now[0] - from[0], dy = now[1] - from[1]; if (!begun && Math.hypot(dx, dy) < .004) return; if (!begun) { begun = true; markThumb(); }
    if (grip) t[scaleOf(id)] = limit(id, start[scaleOf(id)] * Math.hypot(now[0] - mid[0], (now[1] - mid[1]) * c.height / c.width) / reach);
    else { t.x = start.x + dx; t.y = start.y + dy; if (typeof id === "number" && !m.altKey) { if (Math.abs(mid[0] + dx - .5) < .012) t.x = start.x + .5 - mid[0]; if (Math.abs(mid[1] + dy - .5) < .015) t.y = start.y + .5 - mid[1]; } }
    showThumbnail(); syncSize();
  };
  const stop = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", stop); removeEventListener("pointercancel", stop); if (begun) save(); };
  addEventListener("pointermove", move); addEventListener("pointerup", stop); addEventListener("pointercancel", stop);
}
let wheelTimer;
function wheelThumb(e) {
  e.preventDefault(); if (desk.tab === "cut") return; const id = desk.on ?? desk.parts?.[0]?.id; if (id == null || !targetOf(id)) return; if (!wheelTimer) markThumb(); clearTimeout(wheelTimer); wheelTimer = setTimeout(() => { wheelTimer = 0; save(); }, 400);
  const t = targetOf(id), key = scaleOf(id); t[key] = limit(id, t[key] * Math.exp(-e.deltaY * .0012)); showThumbnail(); syncSize();
}
function syncSize() { const s = $("tSize"), t = desk.on != null && targetOf(desk.on); if (s && t) s.value = Math.log2(typeof desk.on === "number" ? t.size / 100 : t.s) * 100; }

/* ---------- cutting out ---------- */
function paintCut(e) {
  const c = $("tCanvas"), a = desk.area; if (!a || desk.busy) return; e.preventDefault(); const real = m => { const [x, y] = spotOf(m, c); return [clamp(a.x + x * a.w, 0, 1), clamp(a.y + y * a.h, 0, 1)].map(v => Math.round(v * 1e4) / 1e4); };
  if (desk.tool === "click") return void clickThing(...real(e));
  markThumb(); const stroke = { keep: desk.keep, r: desk.brush / 1000 * a.h, path: [real(e)] }; poster.edits.push(stroke); desk.pic.cuts.clear(); showThumbnail();
  const move = m => { stroke.path.push(real(m)); desk.pic.cuts.clear(); showThumbnail(); }, stop = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", stop); removeEventListener("pointercancel", stop); drawSide(); save(); };
  addEventListener("pointermove", move); addEventListener("pointerup", stop); addEventListener("pointercancel", stop);
}
async function clickThing(px, py) {
  const x = poster, keep = desk.keep; desk.busy = "Finding what is there"; $("tWait").textContent = desk.busy;
  try { const got = await follow(await api("thing", { media: x.pick.m, at: x.pick.at, x: px, y: py })); if (poster !== x) return; things.set(got.mask, await loadPicture(got.mask)); if (poster !== x) return; markThumb(); x.edits.push({ keep, file: got.mask }); drawSide(); }
  catch (e) { tell(e.message); } finally { if (desk) { desk.busy = ""; if ($("tWait")) $("tWait").textContent = ""; showThumbnail(); } }
}

/* ---------- the window ---------- */
let tellTimer;
/** A short message inside this window. The usual one would lie behind it. */
function tell(text) { const n = $("tNote"); if (!n) return toast(text); n.textContent = text; n.hidden = false; clearTimeout(tellTimer); tellTimer = setTimeout(() => { n.hidden = true; }, 4200); }
function segmented(label, options, now, set) {
  return el("div", { className: "choice", role: "group", ariaLabel: label }, ...Object.entries(options).map(([key, textContent]) => { const b = el("button", { textContent, onclick: () => set(key) }); b.setAttribute("aria-pressed", key === String(now)); return b; }));
}
const plainButton = (textContent, onclick, more = {}) => el("button", { className: "text", textContent, onclick, ...more });
/** A slider that is one undo step however far it is dragged. */
function dial(label, min, max, value, set, id = "") {
  const s = el("input", { type: "range", min, max, id, ariaLabel: label }); s.value = value; let held = false; s.oninput = () => { if (!held) { held = true; markThumb(); } set(+s.value); showThumbnail(); }; s.onchange = () => { held = false; save(); }; return el("label", { className: "zoom" }, label, s);
}
function colorRow(label, colors, now, set) {
  const row = el("div", { className: "paints", role: "group", ariaLabel: label }, ...Object.entries(colors).map(([key, look]) => { const b = el("button", { title: key[0] === "#" ? label : key[0].toUpperCase() + key.slice(1), ariaLabel: key, onclick: () => set(key) }); b.style.background = look; b.setAttribute("aria-pressed", key === now); return b; }));
  const own = el("input", { type: "color", title: "Your own color", ariaLabel: "Your own color", value: /^#\w{6}$/.test(now) ? now : "#c4623f" }); own.onchange = () => set(own.value); const wrap = el("label", { className: "own", title: "Your own color" }, own); if (!(now in colors)) { wrap.classList.add("on"); wrap.style.background = now; } row.append(wrap); return row;
}
const sizeRow = label => { const t = targetOf(desk.on); return t ? dial(label, -170, 230, Math.log2(typeof desk.on === "number" ? t.size / 100 : t.s) * 100, v => { t[scaleOf(desk.on)] = limit(desk.on, 2 ** (v / 100) * (typeof desk.on === "number" ? 100 : 1)); }, "tSize") : null; };
function designSide() {
  const x = poster, tall = x.shape === "tall", id = CUTS.includes(x.design) ? "who" : "pic"; if (typeof desk.on === "number" || desk.on == null) desk.on = id; if (desk.on !== id) desk.on = id;
  const tiles = el("div", { id: "tDesigns" }, ...Object.entries(DESIGNS).map(([key, name]) => { const c = el("canvas", { width: tall ? 135 : 240, height: tall ? 240 : 135 }); c.dataset.design = key; const b = el("button", { onclick: () => { if (key === x.design) return; change1({ design: key, pic: { x: 0, y: 0, s: 1 }, who: { x: 0, y: 0, s: 1 }, words: x.words.map(t => ({ ...t, x: 0, y: 0 })) }); } }, c, el("span", { textContent: name })); b.setAttribute("aria-pressed", key === x.design); return b; }));
  const flip = plainButton("Swap sides", () => change1({ swap: !x.swap })); flip.hidden = tall || x.design === "behind";
  return [tiles, ...(x.design === "plain" ? [el("h3", { textContent: "Around the person" }), segmented("Around the person", AROUND, x.around, around => change1({ around }))] : []), ...(x.design === "glow" ? [] : [el("h3", { textContent: "Color" })]), ...(x.design === "glow" ? [] : [colorRow("Color", Object.fromEntries(Object.entries(PAINTS).map(([k, p]) => [k, `linear-gradient(135deg, ${p[2]} 50%, ${p[3]} 50%)`])), x.paint, paint => change1({ paint }))]),
    sizeRow(id === "who" ? "Person" : "Picture"), el("div", { className: "row" }, el("p", { className: "scope", textContent: id === "who" ? "Drag the person to move them." : "Drag the picture to choose a part." }), flip)].filter(Boolean);
}
function cutSide() {
  const x = poster, brush = el("label", { className: "zoom" }, "Brush", el("input", { type: "range", min: 8, max: 120, value: desk.brush, ariaLabel: "Brush size", oninput: e => desk.brush = +e.target.value })); brush.hidden = desk.tool !== "brush";
  return [el("p", { className: "scope", textContent: "In color: what is cut out and in focus. Dark: what is left out." }), segmented("Tool", { click: "Click a thing", brush: "Brush" }, desk.tool, tool => { desk.tool = tool; drawSide(); }), segmented("Keep or remove", { true: "Keep", false: "Remove" }, desk.keep, keep => { desk.keep = keep === "true"; drawSide(); }), brush,
    el("p", { className: "scope", textContent: desk.tool === "click" ? `Click a person or a thing to ${desk.keep ? "keep" : "remove"} it.` : `Paint over what you want to ${desk.keep ? "keep" : "remove"}.` }),
    el("div", { className: "row" }, plainButton("Only the speaker", () => change1({ edits: [] }), { disabled: !x.edits.length }), plainButton("Start empty", () => change1({ edits: [{ none: true, keep: true }] }))),
    ...(needsCut(x) ? [] : [el("p", { className: "scope", textContent: "This design shows the whole picture. Choose another design, or something for \"Around the person\", to use the cutout." })])];
}
function wordsSide() {
  const x = poster; if (typeof desk.on !== "number") desk.on = 0; desk.on = Math.min(desk.on, x.words.length - 1); const i = desk.on, t = x.words[i], put = patch => { markThumb(); Object.assign(t, patch); drawSide(); showThumbnail(); };
  const add = plainButton("Add more words", () => { markThumb(); x.words.push({ ...freshWords("New words"), font: x.words[0]?.font || "round", last: false }); desk.on = x.words.length - 1; drawSide(); showThumbnail(); }); add.hidden = x.words.length >= 5; if (!t) return [add];
  const words = el("textarea", { rows: 2, value: t.text, placeholder: "Two to five words work best", maxLength: 120, ariaLabel: "Words on the thumbnail" }); let typing = false; words.oninput = () => { if (!typing) { typing = true; markThumb(); } t.text = words.value; showThumbnail(); }; words.onchange = () => { typing = false; save(); };
  const hints = [...new Set([short?.title, ...ideas].filter(Boolean))].slice(0, 4), check = (label, key) => { const c = el("input", { type: "checkbox", checked: t[key] }); c.onchange = () => put({ [key]: c.checked }); return el("label", { className: "whole" }, c, label); }, paint = paintOf(x);
  const fonts = el("div", { id: "tFonts" }, ...Object.entries(FONTS).map(([key, [name, weight, family]]) => { const b = el("button", { textContent: name, onclick: () => put({ font: key }) }); b.style.font = `${weight} 14px "${family}"`; b.setAttribute("aria-pressed", key === t.font); return b; }));
  return [words, ...(hints.length && i === 0 ? [el("div", { className: "hints" }, ...hints.map(textContent => el("button", { textContent, onclick: () => put({ text: textContent }) })))] : []), fonts,
    colorRow("Color of the words", Object.fromEntries(["#fffaf3", "#14141c", "#ffd84d", paint[3], paint[2]].map(c => [c, c])), t.color, color => put({ color })), segmented("Effect", EFFECTS, t.effect, effect => put({ effect })),
    segmented("Lines", { left: "Left", center: "Middle", right: "Right" }, t.align, align => put({ align })), sizeRow("Size"), dial("Tilt", -20, 20, t.tilt, v => { t.tilt = Math.abs(v) < 2 ? 0 : v; }), el("div", { className: "row" }, check("Capitals", "caps"), check("Color the last line", "last")),
    el("div", { className: "row" }, add, plainButton("Remove", () => { markThumb(); x.words.splice(i, 1); desk.on = 0; drawSide(); showThumbnail(); }, { hidden: x.words.length < 2 }))].filter(Boolean);
}
function drawSide() {
  const side = $("tSide"); if (!side) return; const top = side.scrollTop, cutting = desk.tab === "cut", screen = plainButton((cutting ? desk.screen : poster.screen) ? "Show only the picture" : "Show the whole screen", () => { if (!cutting) return change1({ screen: !poster.screen, pic: { x: 0, y: 0, s: 1 } }); desk.screen = !desk.screen; drawThumbs(); }, { id: "tScreen", hidden: true, title: "The recording has dark bars beside the picture" });
  side.replaceChildren(...{ design: designSide, cut: cutSide, words: wordsSide }[desk.tab](), ...(desk.tab === "words" ? [] : [screen])); side.scrollTop = top; for (const b of $("tTabs").children) b.setAttribute("aria-pressed", b.dataset.tab === desk.tab); $("tCanvas").style.cursor = desk.tab === "cut" ? "crosshair" : "grab"; undoButtons();
}
function setTab(tab) { desk.tab = tab; drawThumbs(); }
function drawThumbs() {
  if (desk.compare) return drawCompare(); const x = poster, p = posters[desk.owner], size = SHAPES[x.shape], tall = x.shape === "tall";
  const canvas = el("canvas", { id: "tCanvas", width: size.w / 3, height: size.h / 3 }), grip = el("div", { id: "tGrip", hidden: true }, el("i", { id: "tCorner", title: "Drag to change the size" })), view = el("div", { className: "thumbView", id: "tView" }, canvas, grip, el("p", { id: "tWait", role: "status" })); view.onpointerdown = grab; view.addEventListener("wheel", wheelThumb, { passive: false });
  const tabs = segmented("Tools", { design: "Design", cut: "Cutout", words: "Words" }, desk.tab, setTab); tabs.id = "tTabs"; [...tabs.children].forEach((b, i) => b.dataset.tab = ["design", "cut", "words"][i]);
  const icon = (id, name, use, act) => { const b = el("button", { className: "icon", id, title: name, ariaLabel: name, onclick: act }); b.innerHTML = `<svg><use href="#${use}"/></svg>`; return b; };
  const note = $("tNote") || el("p", { id: "tNote", role: "status", hidden: true });
  $("thumbs").replaceChildren(note,
    el("div", { className: "thumbTop" }, el("h2", { textContent: "Thumbnail" }), el("div", { className: "row" }, icon("tUndo", "Undo (Ctrl+Z)", "i-undo", () => stepThumb(desk.undo, desk.redo)), icon("tRedo", "Redo (Ctrl+Shift+Z)", "i-redo", () => stepThumb(desk.redo, desk.undo)), plainButton("Reset", resetThumb, { title: "Back to the plain start. The words stay." }), segmented("Shape", { wide: "Video", tall: "Short" }, x.shape, shape => change1({ shape, pic: { x: 0, y: 0, s: 1 }, who: { x: 0, y: 0, s: 1 }, words: x.words.map(t => ({ ...t, x: 0, y: 0 })) })))),
    el("div", { className: "thumbBody" }, view, el("div", { className: "thumbSide" }, tabs, el("div", { id: "tSide" }))), el("div", { id: "tFrames" }),
    el("div", { className: "thumbFoot" }, el("div", { id: "tVersions" }, ...p.list.map((v, i) => versionTile(v, i)), plainButton("Try another version", copyThumb, { className: "add", title: "Keeps this one and opens a copy to change", hidden: p.list.length >= MOST })),
      el("div", { className: "row" }, el("button", { className: "discard", textContent: "Close", onclick: () => $("thumbs").close() }), el("button", { className: "discard", textContent: "Compare", hidden: p.list.length < 2, onclick: () => { desk.compare = true; drawThumbs(); } }), el("button", { className: "primary", textContent: "Save thumbnail", onclick: () => saveThumbs([poster]) }))));
  $("thumbs").classList.toggle("tall", tall); drawSide(); drawFrames(); showThumbnail();
}
function versionTile(v, i) { const tall = v.shape === "tall", c = el("canvas", { width: tall ? 68 : 160, height: tall ? 120 : 90 }); c.dataset.id = v.id; const b = el("button", { className: "vTile", title: `Version ${i + 1}`, ariaLabel: `Version ${i + 1}`, onclick: () => choosePoster(i) }, c); b.setAttribute("aria-pressed", v === poster); return b; }
function copyThumb() { markThumb(); const p = posters[desk.owner]; p.list.splice(p.now + 1, 0, { ...JSON.parse(JSON.stringify(poster)), id: uid() }); const tab = desk.tab; choosePoster(p.now + 1); desk.tab = tab; tell("The version before is kept. Change this one, then press Compare."); }
/** Back to the plain start: same moment, same words. Undo brings everything back. */
function resetThumb() { markThumb(); const p = posters[desk.owner], clean = freshThumb(poster.shape, poster.pick, poster.words[0]?.text || ""); clean.id = poster.id; p.list[p.now] = poster = clean; desk.on = null; desk.tab = "design"; drawThumbs(); tell("Everything is back to the start. Undo brings it back."); }
/** All versions beside each other, large and as small as people see them on a phone. */
function drawCompare() {
  const p = posters[desk.owner]; desk.save ??= new Set([poster.id]);
  const save1 = el("button", { className: "primary" }), count = () => { const n = p.list.filter(v => desk.save.has(v.id)).length; save1.textContent = n === 1 ? "Save 1 thumbnail" : `Save ${n} thumbnails`; save1.disabled = !n; }; save1.onclick = () => saveThumbs(p.list.filter(v => desk.save.has(v.id)));
  const card = (v, i) => {
    const s = SHAPES[v.shape], tall = v.shape === "tall", k = tall ? 6 : 4, big = el("canvas", { width: s.w / k, height: s.h / k }), tiny = el("canvas", { className: "tiny", width: tall ? 108 : 336, height: tall ? 192 : 189, title: "As small as in a list of videos" }), take = el("input", { type: "checkbox", checked: desk.save.has(v.id) }); big.dataset.id = tiny.dataset.id = v.id; take.onchange = () => { take.checked ? desk.save.add(v.id) : desk.save.delete(v.id); count(); };
    return el("div", { className: "vCard" + (tall ? " tall" : "") }, el("button", { title: "Change this version", ariaLabel: `Change version ${i + 1}`, onclick: () => choosePoster(i) }, big), el("div", { className: "row" }, tiny, el("div", {}, el("label", { className: "whole" }, take, `Version ${i + 1}`), el("div", { className: "row" }, plainButton("Change", () => choosePoster(i)), plainButton("Remove", () => { markThumb(); p.list.splice(i, 1); p.now = clamp(p.now, 0, p.list.length - 1); poster = p.list[p.now]; if (p.list.length < 2) desk.compare = false; drawThumbs(); }, { hidden: p.list.length < 2 })))));
  };
  $("thumbs").classList.remove("tall"); $("thumbs").replaceChildren($("tNote"), el("div", { className: "thumbTop" }, el("h2", { textContent: "Compare" }), el("p", { className: "scope", textContent: p.list.every(v => v.shape === "wide") ? "YouTube can test up to three thumbnails and keep the best one." : "" })), el("div", { id: "tCompare" }, ...p.list.map(card)),
    el("div", { className: "row" }, el("button", { className: "discard", textContent: "Back", onclick: () => { desk.compare = false; drawThumbs(); } }), save1)); count(); drawVersions("#tCompare canvas");
}
/** The picture at the playhead, and nine good moments beside it. */
function drawFrames() {
  if (!$("tFrames")) return; const found = goodOnes.get(desk.key), list = [desk.here, ...(found?.list || [])], same = f => f.m === poster.pick.m && Math.abs(f.at - poster.pick.at) < .005;
  if (!list.some(same)) list.unshift(poster.pick);
  $("tFrames").replaceChildren(...list.map(f => {
    const playhead = f === desk.here, b = el("button", { title: playhead ? "The picture at the playhead" : clock(f.at), onclick: () => { if (same(f)) return; markThumb(); poster.pick = f; poster.edits = []; desk.touched = true; drawFrames(); drawSide(); showThumbnail(); } }, el("img", { alt: playhead ? "The picture at the playhead" : `Moment at ${clock(f.at)}`, src: `/api/frame?m=${f.m}&at=${f.at}` })); b.setAttribute("aria-pressed", same(f)); return b;
  }), ...(found?.list ? [] : [el("p", { className: "scope", id: "tSearch", textContent: "Looking for good moments" })]));
}
async function findMoments(key, fresh) {
  if (goodOnes.has(key)) return; const entry = { list: null }; goodOnes.set(key, entry);
  try {
    entry.list = await follow(await api("moments", { segments: segs }), p => { if ($("tSearch") && desk?.key === key) $("tSearch").textContent = `Looking for good moments ${Math.round(p * 100)}%`; });
    if (desk?.key !== key || !$("thumbs").open) return; if (fresh && !desk.touched && !desk.undo.length && entry.list[0]) { poster.pick = entry.list[0]; showThumbnail(); } drawFrames();
  } catch (e) { goodOnes.delete(key); if (desk?.key === key) { if ($("tSearch")) $("tSearch").textContent = "Good moments could not be found. The playhead picture still works."; tell(e.message); } }
}
$("poster").onclick = () => {
  if (!segs.length) return toast("Add a video first."); pause();
  const p = at(Math.min(head, total() - .05)), here = { m: p.seg.m, at: Math.round(p.src * 100) / 100, x: .5, y: .4, h: .3 }, key = partsKey(), known = goodOnes.get(key)?.list, owner = short?.id || "main";
  const name = $("name").value, text = short?.title || ideas[0] || (name === "Untitled film" ? "" : name), kept = posters[owner]; if (kept) kept.list = kept.list.filter(v => media[v.pick.m]);
  const fresh = !kept?.list.length; if (fresh) posters[owner] = { list: [freshThumb(short ? "tall" : "wide", known?.[0] || here, text)], now: 0 };
  desk = { owner, here, key, tab: "design", tool: "click", keep: true, brush: 40, on: null, parts: [], undo: [], redo: [], touched: false, compare: false, busy: "", screen: false }; poster = posters[owner].list[posters[owner].now] || posters[owner].list[0];
  $("thumbs").showModal(); drawThumbs(); findMoments(key, fresh);
};
/** Keys stay in this window. Otherwise Space would play the video behind it, and Delete would cut a clip. */
addEventListener("keydown", e => {
  if (!$("thumbs").open || $("dialog").open) return; e.stopPropagation(); if (e.target.matches("textarea")) return; const key = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey, t = desk.on != null && desk.tab !== "cut" && !desk.compare && targetOf(desk.on);
  if (ctrl && key === "z") { e.preventDefault(); return e.shiftKey ? stepThumb(desk.redo, desk.undo) : stepThumb(desk.undo, desk.redo); } if (ctrl && key === "y") { e.preventDefault(); return stepThumb(desk.redo, desk.undo); }
  const go = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[key]; if (go && t && !e.target.matches("input")) { e.preventDefault(); if (!e.repeat) markThumb(); t.x += go[0] * .005; t.y += go[1] * .005; showThumbnail(); save(); }
  if ((key === "delete" || key === "backspace") && typeof desk.on === "number" && desk.tab === "words" && poster.words.length > 1) { e.preventDefault(); markThumb(); poster.words.splice(desk.on, 1); desk.on = 0; drawSide(); showThumbnail(); }
}, true);
addEventListener("resize", () => { if ($("thumbs").open) showGrip(); });

/* ---------- saving ---------- */
async function saveThumbs(list) {
  const ready = [], base = short ? short.title : $("name").value, all = posters[desk.owner].list, close = el("button", { className: "discard", textContent: "Close", onclick: () => $("dialog").close() });
  try {
    for (const x of list) {
      const [pic] = await Promise.all([gather(x), wordFonts(x)]), size = SHAPES[x.shape]; dialog("Saving", "Drawing in full size.", ready.length / list.length);
      const canvas = board(size.w, size.h); drawThumbnail(canvas, x, pic); const blob = await new Promise(r => canvas.toBlob(r, "image/jpeg", .92)); if (!blob) throw new Error("The picture could not be saved.");
      const name = `${base} thumbnail${all.length > 1 ? " " + (all.indexOf(x) + 1) : ""}.jpg`, res = await fetch("/api/thumbnail?name=" + encodeURIComponent(name), { method: "PUT", body: blob }), got = await res.json(); if (!res.ok) throw new Error(got.error); ready.push(got);
    }
    dialog(ready.length > 1 ? "Your thumbnails are ready" : "Your thumbnail is ready", ready.map(r => r.path).join("\n"), null, close, ...(ready.length === 1 ? [el("a", { className: "primary", textContent: "Save a copy", href: "/exports/" + encodeURIComponent(ready[0].name) })] : []));
  } catch (e) { dialog("The thumbnail was not saved", [e.message, ...(ready.length ? ["These are ready:", ...ready.map(r => r.path)] : [])].join("\n"), null, close); }
}
