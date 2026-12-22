"use strict";
/* Moving drawings by Claude, living photos, and music made on this computer.
   Claude writes a drawing once, as a short list of shapes. The page paints it, so moving it or using it again costs no tokens. */

const TURN = 4; // seconds after which every endless movement repeats
const HOWS = ["draw", "pop", "rise", "fade"];
/** Accept only shapes, colors, and numbers from Claude's answer. */
function readDrawing(raw) {
  const num = (v, low, high, or) => Number.isFinite(+v) && v !== null && v !== "" ? clamp(+v, low, high) : or, hex = v => /^#[0-9a-f]{6}$/i.test(v) ? v : null;
  const shapes = (Array.isArray(raw?.shapes) ? raw.shapes : []).slice(0, 60).flatMap(s => {
    const path = String(s?.path || ""); if (!/^\s*[Mm][\s\d.,+\-eMmLlHhVvCcSsQqTtAaZz]*$/.test(path) || path.length > 6000) return [];
    const fill = hex(s.fill), stroke = hex(s.stroke); if (!fill && !stroke) return [];
    return [{ path, fill, stroke, width: num(s.width, 1, 120, 10), in: num(s.in, 0, 5, 0), how: HOWS.includes(s.how) ? s.how : "fade", at: [num(s.at?.[0], -500, 1500, 500), num(s.at?.[1], -500, 1500, 500)], sway: num(s.sway, -45, 45, 0), spin: Math.round(num(s.spin, -4, 4, 0)), pulse: num(s.pulse, -40, 40, 0), float: num(s.float, -200, 200, 0) }];
  });
  if (!shapes.length) throw new Error("Claude's drawing could not be read. Please try again.");
  return { name: String(raw.name || "Drawing").slice(0, 40), shapes };
}
const shapesOf = new WeakMap();
function prepared(shapes) {
  if (!shapesOf.has(shapes)) shapesOf.set(shapes, shapes.map(s => { const p = document.createElementNS("http://www.w3.org/2000/svg", "path"); p.setAttribute("d", s.path); return { ...s, line: new Path2D(s.path), length: p.getTotalLength() }; }));
  return shapesOf.get(shapes);
}
/** Paint a drawing at a second after its start. The preview and the export both use this. */
function paintShapes(g, shapes, time, size) {
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, size, size); g.lineCap = g.lineJoin = "round";
  prepared(shapes).forEach((s, i) => {
    const t = clamp((time - s.in) / (s.how === "draw" ? .9 : .45), 0, 1); if (time < s.in) return;
    const ease = 1 - (1 - t) ** 3, wave = Math.sin(2 * Math.PI * (time / TURN + i * .13)), k = size / 1000, grow = (s.how === "pop" ? ease * (1 + .25 * Math.sin(Math.PI * t)) : 1) * (1 + s.pulse / 100 * wave);
    g.setTransform(k, 0, 0, k, 0, 0); g.translate(s.at[0], s.at[1] + s.float * wave + (s.how === "rise" ? 90 * (1 - ease) : 0)); g.rotate(s.sway * Math.PI / 180 * wave + s.spin * 2 * Math.PI * time / TURN); g.scale(grow, grow); g.translate(-s.at[0], -s.at[1]);
    g.globalAlpha = s.how === "draw" ? 1 : ease; g.setLineDash([]);
    if (s.fill) { if (s.how === "draw") g.globalAlpha = clamp(t * 3 - 2, 0, 1); g.fillStyle = s.fill; g.fill(s.line); g.globalAlpha = s.how === "draw" ? 1 : ease; }
    if (s.stroke) { if (s.how === "draw" && t < 1) g.setLineDash([s.length * ease, s.length + s.width * 2]); g.strokeStyle = s.stroke; g.lineWidth = s.width; g.stroke(s.line); }
  });
  g.globalAlpha = 1;
}
function paintDrawing(cv, l, time) {
  const size = Math.max(2, Math.round(l.w * shown.w * Math.min(2, devicePixelRatio || 1))); if (cv.width !== size) { cv.width = cv.height = size; cv.style.cssText = "width:100%;height:100%"; }
  paintShapes(cv.getContext("2d"), l.shapes, !playing && picked === l.id ? Math.max(time, 6) : time, size); // while it is being placed, show all of it
}
/** Every picture of a drawing for the export, sent as one file. */
async function drawingFrames(l, seconds, size) {
  const cv = el("canvas", { width: size, height: size }), g = cv.getContext("2d"), all = [], count = Math.ceil(seconds * 25) + 1;
  for (let i = 0; i < count; i++) { paintShapes(g, l.shapes, i / 25, size); all.push(await picture(cv)); }
  const res = await fetch("/api/frames", { method: "PUT", body: new Blob(all) }); if (!res.ok) throw new Error("The drawing could not be prepared."); return (await res.json()).asset;
}
const drawn = () => { try { return JSON.parse(localStorage.drawings || "[]"); } catch { return []; } };
const addDrawing = (d, time) => addLayer({ kind: "drawing", name: d.name, shapes: d.shapes, w: .3, x: .78, y: .35, move: "none", dur: 6 }, time);
function drawSheet() {
  const time = head, wish = el("input", { type: "text", maxLength: 300, placeholder: "For example: a paper boat on two waves", ariaLabel: "What should Claude draw?" }), note = el("p"), go = el("button", { className: "primary", textContent: "Draw" });
  const form = el("form", { className: "find" }, wish, go), tiles = el("div", { className: "tiles" });
  tiles.append(...drawn().map(d => { const cv = el("canvas", { width: 168, height: 168 }); paintShapes(cv.getContext("2d"), d.shapes, 6, 168); return el("button", { className: "tile sketch", onclick: () => { $("sheet").close(); addDrawing(d, time); } }, cv, el("span", { textContent: d.name })); }));
  note.textContent = caps.claude ? "This uses one short Claude answer. After that, the drawing is yours to move and use again without tokens." : "Claude Code is not installed here, so new drawings are not possible.";
  go.disabled = !caps.claude;
  form.onsubmit = async e => {
    e.preventDefault(); if (!wish.value.trim()) return; go.disabled = true; note.textContent = "Claude is drawing. This can take a minute.";
    try {
      const d = readDrawing((await api("draw", { wish: wish.value.trim() })).drawing);
      localStorage.drawings = JSON.stringify([d, ...drawn()].slice(0, 24)); $("sheet").close(); addDrawing(d, time);
    } catch (err) { note.textContent = err.message; go.disabled = false; }
  };
  sheet("What should Claude draw?", form, note, ...(tiles.children.length ? [el("h3", { textContent: "Drawn before" }), tiles] : [])); wish.focus();
}

/* ---------- living photos ---------- */
const reviving = new Map(); // picture: progress
function liveSwitch(l, set) {
  const part = reviving.get(l.asset), box = el("input", { type: "checkbox", checked: !!l.live, disabled: part != null });
  box.onchange = async () => {
    if (!box.checked) return set({ live: false }); if (l.clip) return set({ live: true });
    const id = l.id, asset = l.asset; reviving.set(asset, 0); drawPanel();
    try { const { clip } = await follow(await api("living", { asset }), p => { reviving.set(asset, p); if (picked === id) drawPanel(); }), now = layers.find(x => x.id === id); reviving.delete(asset); if (now) { touch(now, { live: true, clip }); settle(); } }
    catch (e) { reviving.delete(asset); toast(e.message); drawPanel(); }
  };
  return el("label", { className: "switch" }, box, el("i"), el("span", {}, "Bring it to life", el("small", { textContent: part == null ? "Near parts move more than far ones" : `Preparing ${Math.round(part * 100)}%` })));
}
/** Show the moving clip of a picture instead of the picture itself. */
function liveOn(n, l, into) {
  let v = n.querySelector("video"); if (!l.live || !l.clip) { v?.remove(); return; }
  if (!v) { v = el("video", { src: "/assets/" + l.clip, muted: true, loop: true, playsInline: true, preload: "auto" }); n.querySelector("img").after(v); }
  if (!v.duration) return; const want = Math.max(0, into) % v.duration, off = Math.abs(v.currentTime - want);
  if (playing) { if (off > .2 && off < v.duration - .2) v.currentTime = want; if (v.paused) v.play().catch(() => {}); } else { if (!v.paused) v.pause(); if (off > .03 && !v.seeking) v.currentTime = want; }
}

/* ---------- music ---------- */
function musicSheet() {
  const time = head, wish = el("input", { type: "text", maxLength: 300, placeholder: "For example: calm piano with soft strings", ariaLabel: "What should it sound like?" }), go = el("button", { className: "primary", textContent: "Make" }), note = el("p");
  const own = el("button", { className: "add", textContent: "Choose a file", onclick: () => { $("sheet").close(); chooseAsset("audio/*,.mp3,.m4a,.wav,.ogg,.opus,.flac"); } }), form = el("form", { className: "find" }, wish, go);
  const about = () => note.replaceChildren("This needs ACE-Step, a free program that makes music on this computer without tokens. ", el("a", { href: "https://github.com/ace-step/ACE-Step-1.5/blob/main/docs/en/INSTALL.md", target: "_blank", rel: "noreferrer", textContent: "How to get it" }), ". Start it with start_api_server.bat and keep its window open.");
  about();
  form.onsubmit = async e => {
    e.preventDefault(); if (!wish.value.trim()) return; go.disabled = true; note.textContent = "Asking ACE-Step";
    try {
      const job = await api("music", { words: wish.value.trim(), seconds: clamp(Math.ceil(total() - time), 10, 180) });
      if (job.absent) { about(); note.prepend(el("b", { textContent: "ACE-Step is not running. " })); go.disabled = false; return; }
      const got = await follow(job, p => { note.textContent = `Making music ${Math.round(p * 100)}%`; }); $("sheet").close(); addMusic(got, time);
    } catch (err) { note.textContent = err.message; go.disabled = false; }
  };
  sheet("Music", own, el("h3", { textContent: "Or make something new" }), form, note);
}
