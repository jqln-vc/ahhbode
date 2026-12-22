"use strict";
/* Image Trace. A traced picture is a group that remembers its picture and its settings in `trace`: { picture, set }.
   The settings can change until "Expand". The work is done by tracing.py. */

const TRACE_PRESETS = { auto: "Auto", highPhoto: "High Fidelity Photo", lowPhoto: "Low Fidelity Photo", three: "3 Colors", six: "6 Colors", sixteen: "16 Colors", greys: "Shades of Gray", logo: "Black and White Logo", sketch: "Sketched Art", silhouettes: "Silhouettes", lines: "Line Art", technical: "Technical Drawing" };
const TRACE_MODES = { color: "Color", grey: "Grayscale", bw: "Black and White", lines: "Lines along the Middle" };
const LOOKS = { ink: "a drawing in one color on paper", drawing: "a drawing in several colors on paper", flat: "flat artwork", photo: "a photograph" };
let traceSet = { preset: "auto" }, tracing = 0;

const tracedOne = () => { const all = doc ? picked() : []; return all.length === 1 && (all[0].trace || all[0].type === "image") ? all[0] : null; };
const drawnFrom = (r, picture) => {
  const m = mul([picture.w / r.w, 0, 0, picture.h / r.h, 0, 0], picture.m), grow = scaleOf(m);
  return r.shapes.map(s => ({ id: newId(), type: "path", shape: moveShape(s.shape, m), opacity: 1, ...(s.stroke ? { fill: null, stroke: { rgb: s.stroke }, width: r3(s.width * grow), cap: "round", join: "round" } : { fill: { rgb: s.fill }, stroke: null }) }));
};
/** Traces a picture, or a traced one again. A quick coarse result comes first. */
const traceIt = attempt(async (n, set = traceSet) => {
  if (!n) return note("Choose a picture first."); const turn = ++tracing, id = n.trace ? n.id : newId(), picture = n.trace ? n.trace.picture : n, before = doc; let target = n.id, shown = null;
  note("Finding the shapes.", true); await settled();
  try {
    for (const side of [900, 2000]) {
      const r = await api("trace", { key, src: picture.src, set, side }); if (turn !== tracing || doc !== (shown || before)) return;
      if (!r.shapes.length) { doc = before; draw(); return note("No shapes were found. Try another preset, or less noise."); }
      const group = { id, type: "group", name: "Image Trace", opacity: picture.opacity ?? 1, ...(picture.blend ? { blend: picture.blend } : {}), children: drawnFrom(r, picture), trace: { picture, set: { ...r.set, preset: set.preset || "auto" }, looks: r.looks, points: r.points, colors: r.colors, count: r.shapes.length } };
      const next = withLayers(remap(before.layers, x => x.id === target ? group : x));
      if (side === 900) { doc = shown = next; choose([id]); panelsShown = ""; draw(); } else { doc = before; choose([id]); panelsShown = ""; commit(next, "", before); }
    }
    note(""); showPanel("trace");
  } catch (e) { if (doc === shown) { doc = before; draw(); } throw e; }
});
/** A click on Undo, or any other change while it works, stops the finer result. */
function expandTrace() { const ids = new Set(picked().filter(n => n.trace).map(n => n.id)); if (!ids.size) return note("Choose a traced picture first."); commit(patched(ids, n => { const { trace, ...rest } = n; return rest; })); }
function releaseTrace() { const n = tracedOne(); if (!n?.trace) return note("Choose a traced picture first."); commit(withLayers(remap(doc.layers, x => x.id === n.id ? n.trace.picture : x))); choose([n.trace.picture.id]); draw(); }
/** The picture itself, for as long as the button is held. */
function showSource(n) {
  const p = n.trace.picture; extra = () => [svg("image", { href: `/drawings/${key}/${p.src}`, width: p.w, height: p.h, preserveAspectRatio: "none", transform: matrix(mul(p.m, [view.z, 0, 0, view.z, view.x, view.y])) })]; drawOver();
  addEventListener("pointerup", () => { extra = null; drawOver(); }, { once: true });
}
let traceTimer = 0, traceNext = null; // settings that were just changed: { id, set }
function traceRows() {
  const n = tracedOne(), live = n?.trace, now = live ? (traceNext?.id === n.id ? traceNext.set : live.set) : traceSet;
  const change = patch => { const set = { ...now, ...patch, preset: "own" }; traceSet = set; if (live) { traceNext = { id: n.id, set }; clearTimeout(traceTimer); traceTimer = setTimeout(() => { const x = tracedOne(); traceNext = null; if (x?.id === n.id) traceIt(x, set); }, 350); } else { panelsShown = ""; draw(); } };
  const preset = pickOne({ ...TRACE_PRESETS, ...(now.preset === "own" ? { own: "Custom" } : {}) }, now.preset || "auto", k => { if (k === "own") return; traceSet = { preset: k }; if (live) traceIt(n, traceSet); else { panelsShown = ""; draw(); } }, "Preset");
  const tick = (name, k, title) => el("label", { className: "tick", title }, el("input", { type: "checkbox", checked: !!now[k], onchange: e => change({ [k]: e.target.checked }) }), name);
  const paper = ["bw", "lines"].includes(now.kind), rows = [line(el("span", { className: "grow", textContent: "Preset" }), preset)];
  if (!live) return [...rows, line(wordButton("Trace", () => traceIt(n))), hint("Works for photographs, artwork, and scans or phone pictures of drawings. \"Auto\" finds out which one it is. Everything stays on this computer.")];
  return [...rows, line(el("span", { className: "grow", textContent: "Mode" }), pickOne(TRACE_MODES, now.kind, k => change({ kind: k }), "Mode")),
    ...(paper ? [slider("Threshold", now.threshold || 0, 0, 255, v => change({ threshold: v }), "")] : [slider("Colors", now.colors || live.colors, 2, 64, v => change({ colors: v }))]),
    slider("Paths", now.paths, 0, 100, v => change({ paths: v }), " %"), slider("Corners", now.corners, 0, 100, v => change({ corners: v }), " %"), slider("Noise", now.noise, 1, 100, v => change({ noise: v }), " px"),
    tick("Ignore White", "white", "White areas become empty"), tick("Clean Paper", "light", "Evens out shadows and yellow light on a scan or a phone picture of paper"), ...(now.kind === "bw" ? [tick("Fill Holes", "fill", "Only the outer shape stays")] : []),
    hint([live.looks ? `Looks like ${LOOKS[live.looks]}.` : "", `Paths: ${live.count}. Anchors: ${live.points}. Colors: ${live.colors}.`, paper && !now.threshold ? "Threshold 0 finds the limit by itself." : ""].filter(Boolean).join(" ")),
    line((b => { b.onpointerdown = () => showSource(n); return b; })(wordButton("Hold for Source Image", () => {})), wordButton("Expand", expandTrace, "The settings are fixed, and it becomes a normal group"), wordButton("Release", releaseTrace, "Back to the picture"))];
}
