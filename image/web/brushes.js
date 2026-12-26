/* Brushes: the ready ones, those of the person, Photoshop's brush files, and the panels Brush Settings and Brushes.
   A brush: { name, size, soft, tip, bySize, byOpacity, mode, opacity, flow, smooth }. `tip` is explained in tips.js. What a brush does not say stays as it is.
   A group of brushes: { id, name, order, brushes }. The app keeps each one as a file in data/brushes, with its tips as small pictures. The ready ones have no file. */
import { state, newCanvas, tight } from "./model.js";
import { TOOLS, tool, settings, sampleStroke } from "./tools.js";
import { freshTip, tipOf, BEYOND } from "./tips.js";
import { seen } from "./commands.js";
import { wait, post } from "./files.js";
import { refresh } from "./view.js";
import { readBrushes } from "/shared/files/psd.js";
import { $, el, icon, button, slider, check, pull, menu, dialog, say } from "./ui.js";

/* ---------- the ready brushes, drawn here ---------- */
function dice(seed) { return () => { seed = seed + 0x6d2b79f5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
/** Cloudy noise from 0 to 1. `grain` is the size of its spots in pixels. */
function clouds(seed, w, h, grain) {
  const turn = dice(seed), W = Math.ceil(w / grain) + 2, spots = Float32Array.from({ length: W * (Math.ceil(h / grain) + 2) }, turn), ease = t => t * t * (3 - 2 * t);
  return (x, y) => { const u = x / grain, v = y / grain, i = Math.floor(u), j = Math.floor(v), a = ease(u - i), b = ease(v - j), at = (p, q) => spots[q * W + p]; return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b; };
}
const step = (low, high, v) => { const t = Math.min(1, Math.max(0, (v - low) / (high - low))); return t * t * (3 - 2 * t); };
function painted(id, size, shade) { const c = newCanvas(size, size), d = c.getContext("2d"), p = d.createImageData(size, size); for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) p.data[(y * size + x) * 4 + 3] = 255 * Math.min(1, Math.max(0, shade(x, y, (x + .5) / size * 2 - 1, (y + .5) / size * 2 - 1))); d.putImageData(p, 0, 0); return { id, w: size, h: size, alpha: c }; }
function dotted(id, size, draw) { const c = newCanvas(size, size); draw(c.getContext("2d"), dice(id.length * 77 + size), size); return { id, w: size, h: size, alpha: c }; }
const dot = (c, x, y, r, a = 1) => { c.globalAlpha = a; c.beginPath(); c.arc(x, y, Math.max(.3, r), 0, 7); c.fill(); };
const TIPS = {
  chalk: () => { const a = clouds(3, 120, 120, 5), b = clouds(4, 120, 120, 22); return painted("ready/chalk", 120, (x, y, u, v) => step(.4, .62, a(x, y) * .6 + b(x, y) * .55) * step(1, .82, Math.abs(u) + (b(y, x) - .5) * .3) * step(.62, .5, Math.abs(v) + (b(x, y) - .5) * .2)); },
  charcoal: () => { const a = clouds(8, 140, 140, 3), b = clouds(9, 140, 140, 13); return painted("ready/charcoal", 140, (x, y, u, v) => step(.42, .7, a(x, y) * .7 + b(x, y) * .4) * step(1, .35, Math.hypot(u, v * 1.7) + (b(y, x) - .5) * .5) * .9); },
  pencil: () => { const a = clouds(15, 64, 64, 4); return painted("ready/pencil", 64, (x, y, u, v) => step(.18, .72, a(x, y)) * step(1, .45, Math.hypot(u, v))); },
  ink: () => { const a = clouds(21, 100, 100, 14); return painted("ready/ink", 100, (x, y, u, v) => step(1, .93, Math.hypot(u, v) + a(x, y) * .16)); },
  bristles: () => dotted("ready/bristles", 160, (c, turn, s) => { for (let i = 0; i < 150; i++) { const y = turn() * 2 - 1; dot(c, s / 2 + (turn() - .5) * s * .16, s / 2 + y * s * .48, .6 + turn() * 2.4, .35 + turn() * .65); } }),
  water: () => { const a = clouds(33, 200, 200, 38), b = clouds(34, 200, 200, 9); return painted("ready/water", 200, (x, y, u, v) => { const r = Math.hypot(u, v) + (a(x, y) - .5) * .42 + (b(x, y) - .5) * .06; return step(.86, .8, r) * (.42 + .4 * step(.55, .82, r) + (b(y, x) - .5) * .18); }); },
  spatter: () => dotted("ready/spatter", 200, (c, turn, s) => { for (let i = 0; i < 95; i++) { const a = turn() * 7, r = turn() ** 1.5 * s * .47, big = turn() ** 4 * 9 * (1 - r / s); dot(c, s / 2 + Math.cos(a) * r, s / 2 + Math.sin(a) * r, 1 + big); } }),
  spray: () => dotted("ready/spray", 200, (c, turn, s) => { for (let i = 0; i < 900; i++) { const a = turn() * 7, r = Math.sqrt(-Math.log(1 - turn() * .97)) * s * .25; dot(c, s / 2 + Math.cos(a) * r, s / 2 + Math.sin(a) * r, .5 + turn() * .8, .3 + turn() * .6); } }),
  leaf: () => dotted("ready/leaf", 120, (c, turn, s) => { c.beginPath(); c.moveTo(s * .08, s * .5); c.bezierCurveTo(s * .3, s * .12, s * .72, s * .16, s * .94, s * .5); c.bezierCurveTo(s * .72, s * .84, s * .3, s * .88, s * .08, s * .5); c.fill(); c.globalCompositeOperation = "destination-out"; c.lineWidth = 2.5; c.beginPath(); c.moveTo(s * .16, s * .5); c.lineTo(s * .86, s * .5); for (const x of [.32, .48, .64]) { c.moveTo(s * x, s * .5); c.lineTo(s * (x + .12), s * .3); c.moveTo(s * x, s * .5); c.lineTo(s * (x + .12), s * .7); } c.stroke(); }),
};
const made = {}, ready = name => made[name] ||= TIPS[name](), pen = { control: "pen pressure", jitter: 0, steps: 25 }, off = jitter => ({ control: "off", jitter, steps: 25 }), along = { control: "direction", jitter: 0, steps: 25 };
/** A tip from only the parts that differ from the plain round one. */
export function tipWith({ shape, scatter, transfer, ...more } = {}) { const t = Object.assign(freshTip(), more); for (const [key, part] of Object.entries({ shape, scatter, transfer })) if (part) Object.assign(t[key], structuredClone(part), { on: part.on ?? true }); return t; }
const brush = (name, size, soft, tip, more) => ({ name, size, soft, bySize: false, byOpacity: false, opacity: 100, flow: 100, mode: "normal", ...more, tip: tipWith(tip) });
const READY = () => [
  { name: "General Brushes", brushes: [brush("Soft Round", 40, 100), brush("Hard Round", 20, 0), brush("Soft Round Pressure Size", 40, 100, {}, { bySize: true }), brush("Hard Round Pressure Size", 20, 0, {}, { bySize: true }), brush("Soft Round Pressure Opacity", 40, 100, {}, { byOpacity: true }), brush("Hard Round Pressure Opacity", 20, 0, {}, { byOpacity: true })] },
  { name: "Dry Media", brushes: [brush("Pencil", 6, 0, { sample: ready("pencil"), spacing: .12, shape: { angle: off(1), size: { ...pen, jitter: .12 } }, transfer: { flow: off(.35) } }), brush("Chalk", 44, 0, { sample: ready("chalk"), spacing: .08, shape: { angle: { ...along, jitter: .02 }, size: off(.12) }, transfer: { flow: off(.5) } }, { flow: 60 }), brush("Charcoal", 60, 0, { sample: ready("charcoal"), spacing: .07, shape: { angle: off(.5), size: off(.2) }, transfer: { opacity: pen, flow: off(.4) } }, { flow: 35 }), brush("Dry Brush", 60, 0, { sample: ready("bristles"), spacing: .02, shape: { angle: along } }, { flow: 45 })] },
  { name: "Wet Media", brushes: [brush("Ink", 14, 0, { sample: ready("ink"), spacing: .05, shape: { size: pen, least: .1, angle: off(.5) } }), brush("Flat Pen", 26, 0, { round: .18, angle: 40, spacing: .03 }), brush("Watercolor", 90, 0, { sample: ready("water"), spacing: .12, shape: { angle: off(1), size: off(.25) } }, { flow: 14 })] },
  { name: "Special Effects", brushes: [brush("Spatter", 90, 0, { sample: ready("spatter"), spacing: .35, shape: { angle: off(1), size: off(.5) } }), brush("Spray", 110, 0, { sample: ready("spray"), spacing: .12, shape: { angle: off(1) } }, { flow: 40 }), brush("Dots", 14, 0, { spacing: .6, shape: { size: off(.8) }, scatter: { amount: 2.2, both: true, count: 2 } }), brush("Leaves", 46, 0, { sample: ready("leaf"), spacing: .5, shape: { size: off(.6), angle: off(1), round: off(.4) }, scatter: { amount: .9, both: true, count: 1 } })] },
];

/* ---------- keeping them ---------- */
let groups = null, loading = null; const shut = new Set();
const id12 = () => crypto.randomUUID().replaceAll("-", "").slice(0, 12);
/** Every group: the ready ones first, then those of the person. */
export const allGroups = () => loading ||= (async () => {
  groups = READY(); let ids = []; try { ids = await (await fetch("/api/brushes")).json(); } catch { /* the ready ones are there */ }
  const kept = await Promise.all(ids.map(async id => { try { return await unpack(id, await (await fetch(`/api/brushes/${id}.json`)).json()); } catch (error) { console.warn(error); return null; } }));
  groups.push(...kept.filter(Boolean).sort((a, b) => a.order - b.order)); return groups;
})();
async function unpack(id, file) {
  const samples = {}; for (const [key, s] of Object.entries(file.samples)) { const shown = new Image(); shown.src = String(s.picture).startsWith("data:image/png;") ? s.picture : ""; await shown.decode(); const alpha = newCanvas(shown.width, shown.height); alpha.getContext("2d").drawImage(shown, 0, 0); samples[key] = { id: `${id}/${key}`, w: alpha.width, h: alpha.height, alpha }; }
  return { id, name: String(file.name), own: !!file.own, order: file.order || 0, brushes: file.brushes.map(b => ({ ...b, tip: tipWith({ ...b.tip, sample: samples[b.tip.sample] || null }) })) };
}
const url = canvas => new Promise(done => canvas.toBlob(b => { const r = new FileReader(); r.onload = () => done(r.result); r.readAsDataURL(b); }));
async function keep(group) {
  const samples = {}, names = new Map(); for (const { tip: { sample } } of group.brushes) if (sample && !names.has(sample.id)) { const key = String(names.size); names.set(sample.id, key); samples[key] = { picture: await url(sample.alpha) }; }
  const answer = await fetch(`/api/brushes/${group.id}.json`, { method: "PUT", body: JSON.stringify({ name: group.name, own: group.own, order: group.order, samples, brushes: group.brushes.map(b => ({ ...b, tip: { ...b.tip, sample: b.tip.sample ? names.get(b.tip.sample.id) : null } })) }) });
  if (!answer.ok) throw new Error("The brushes could not be saved."); drawn();
}
const safely = work => work.catch(error => { console.warn(error); say(error.message); });
async function mine() { await allGroups(); let g = groups.find(g => g.own); if (!g) { g = { id: id12(), name: "My Brushes", own: true, order: Date.now(), brushes: [] }; groups.push(g); } return g; }
async function add(b) { const g = await mine(); b.name = free(b.name, g.brushes); g.brushes.push(b); shut.delete(g.name); await keep(g); choose(b); say(`"${b.name}" is in My Brushes.`); }
const free = (name, list) => { let out = name, n = 2; while (list.some(b => b.name === out)) out = `${name} ${n++}`; return out; };
async function named(title, value) { const input = el("input", { value, class: "long", "aria-label": "Name", autofocus: true, maxlength: 80 }), good = await dialog(title, close => el("form", { onsubmit: e => { e.preventDefault(); close(true); } }, el("label", { class: "line" }, "Name:", input), el("div", { class: "row end" }, el("button", { type: "button", class: "plain", onclick: () => close(false) }, "Cancel"), el("button", { class: "primary" }, "OK"))), { class: "short" }); return good ? input.value.trim() || value : null; }

/** Edit, Define Brush Preset: dark places of the picture paint, white ones do not. */
export async function defineBrush() {
  let c = seen(); if (state.sel) c.getContext("2d", { willReadFrequently: true }); const d = c.getContext("2d"); if (state.sel) { d.globalCompositeOperation = "destination-in"; d.drawImage(state.sel, 0, 0); d.globalCompositeOperation = "source-over"; }
  const p = d.getImageData(0, 0, c.width, c.height), q = p.data; for (let i = 0; i < q.length; i += 4) { q[i + 3] = q[i + 3] * (255 - (.299 * q[i] + .587 * q[i + 1] + .114 * q[i + 2])) / 255; q[i] = q[i + 1] = q[i + 2] = 0; } d.putImageData(p, 0, 0);
  const cut = tight({ canvas: c, x: 0, y: 0 }); if (!cut.canvas) return say("There is nothing dark here to make a brush from."); c = cut.canvas; const most = Math.max(c.width, c.height); if (most > 2500) return say("The largest brush is 2500 pixels. Select a smaller part.");
  const name = await named("Brush Name", state.doc.name); if (name) safely(add({ name, size: most, soft: 0, bySize: false, byOpacity: false, tip: tipWith({ spacing: .25, sample: { id: `new/${id12()}`, w: c.width, h: c.height, alpha: c } }) }));
}
export async function newBrush() { const s = now(), name = await named("New Brush", "Brush"); if (name) safely(add({ name, size: s.size, soft: s.soft, tip: twin(s.tip), bySize: s.bySize, byOpacity: s.byOpacity, ...(s.flow ? { flow: s.flow, opacity: s.opacity, mode: s.mode } : {}) })); }

/* ---------- Photoshop's brush files ---------- */
const CONTROLS = ["off", "fade", "pen pressure"], ways = d => ({ control: [...CONTROLS, "direction", "initial direction"].includes(d?.control) ? d.control : "off", jitter: d?.jitter || 0, steps: d?.steps || 25 });
/** A brush of ag-psd as one of ours. */
export function fromAbr(b, samples) {
  const s = b.shape || {}, tip = tipWith({ angle: s.angle || 0, round: Math.max(.01, s.roundness ?? 1), spacing: s.spacing || b.spacing || .25, flipX: !!s.flipX, flipY: !!s.flipY, sample: samples.get(s.sampledData) || null }), d = b.shapeDynamics, c = b.scatter, t = b.transfer, o = b.toolOptions;
  if (d) tip.shape = { on: true, size: ways(d.sizeDynamics), least: d.minimumDiameter || 0, angle: ways(d.angleDynamics), round: ways(d.roundnessDynamics), leastRound: d.minimumRoundness ?? .25, flipX: d.flipX, flipY: d.flipY };
  if (c) tip.scatter = { on: true, amount: c.scatterDynamics?.jitter || 0, both: c.bothAxes, count: Math.max(1, Math.min(16, c.count || 1)), countJitter: c.countDynamics?.jitter || 0 }; if (t) tip.transfer = { on: true, opacity: ways(t.opacityDynamics), flow: ways(t.flowDynamics) };
  const out = { name: b.name || s.name || "Brush", size: Math.max(1, Math.min(2500, Math.round(s.size || 30))), soft: s.type === "computed" ? Math.round((1 - (s.hardness ?? 1)) * 100) : 0, tip, bySize: !!o?.usePressureOverridesSize, byOpacity: !!o?.usePressureOverridesOpacity };
  if (o?.type === "brush") Object.assign(out, { opacity: Math.max(1, o.opacity), flow: Math.max(1, o.flow) }, TOOLS.brush.fields.mode[o.mode] ? { mode: o.mode } : {}); return out;
}
export async function importBrushes(file) {
  const count = await wait(`Reading ${file.name}`, async () => {
    const { brushes, samples } = await readBrushes(new Uint8Array(await file.arrayBuffer())), id = id12(), tips = new Map();
    for (const s of samples) { const { w, h } = s.bounds, c = newCanvas(w, h), p = new ImageData(w, h); for (let i = 0; i < w * h; i++) p.data[i * 4 + 3] = s.alpha[i]; c.getContext("2d").putImageData(p, 0, 0); tips.set(s.id, { id: `${id}/${s.id}`, w, h, alpha: c }); }
    const list = brushes.length ? brushes : samples.map((s, i) => ({ name: `Brush ${i + 1}`, shape: { type: "sampled", size: Math.max(s.bounds.w, s.bounds.h), sampledData: s.id } })); if (!list.length) throw new Error("There are no brushes in this file.");
    await allGroups(); const name = free(file.name.replace(/\.abr$/i, ""), groups), parts = new Map(); for (const b of list) { const key = b.group?.length ? b.group.join(" / ") : name; if (!parts.has(key)) parts.set(key, []); parts.get(key).push(fromAbr(b, tips)); }
    let at = 0; for (const [key, brushes] of parts) { const g = { id: id12(), name: free(key, groups), order: Date.now() + at++, brushes }; await keep(g); groups.push(g); }
    return [list.length, list.filter(b => b.texture || b.dualBrush || b.colorDynamics || ["dynamic", "tips"].includes(b.shape?.type)).length];
  });
  drawn(); say(`${count[0]} ${count[0] === 1 ? "brush was" : "brushes were"} added.` + (count[1] ? ` ${count[1]} of them ${count[1] === 1 ? "looks" : "look"} simpler here: texture, dual brush, color dynamics, and bristles are not drawn.` : "")); document.dispatchEvent(new CustomEvent("panel", { detail: "brushes" }));
}
export function chooseFile() { const input = el("input", { type: "file", accept: ".abr", multiple: true }); input.addEventListener("change", async () => { for (const f of input.files) await safely(importBrushes(f)); }); input.click(); }

/* ---------- the brush in use ---------- */
/** The tool whose brush the panels change: the one in use, or the Brush Tool. */
const mineTool = () => TOOLS[tool.id].paint ? tool.id : "brush", now = () => settings[mineTool()];
const twin = t => ({ ...t, shape: structuredClone(t.shape), scatter: { ...t.scatter }, transfer: structuredClone(t.transfer) });
const told = () => { document.dispatchEvent(new Event("brush")); refresh(); };
export function choose(b) { const s = now(), { fields } = TOOLS[mineTool()]; Object.assign(s, { size: b.size, soft: b.soft, tip: twin(b.tip), bySize: !!b.bySize, byOpacity: !!b.byOpacity }); for (const k of ["mode", "opacity", "flow", "smooth"]) if (b[k] !== undefined && fields[k]) s[k] = b[k]; s.from = b; told(); }

/* ---------- how a brush looks ---------- */
/** A stroke of this brush, as large as it fits. */
/** How much wider a soft tip is than its size. */
const wider = b => b.tip.sample ? 1 : 1 + BEYOND * b.soft / 100;
function strokeOf(b, w, h) {
  const k = 2, size = Math.min(h * k * .62 / wider(b) / (b.tip.scatter.on ? 1 + b.tip.scatter.amount * .7 : 1), Math.max(2.5 * k, b.size * k * .62)), reach = size * wider(b) / 2 + 4, line = []; for (let i = 0; i <= 40; i++) { const u = i / 40; line.push([reach + u * (w * k - reach * 2), h * k / 2 - Math.sin(u * Math.PI * 2) * (h * k - size) * .3, Math.max(.05, Math.sin(Math.PI * u) ** .7)]); }
  const c = sampleStroke({ size, soft: b.soft, tip: b.tip, color: dark(), flow: (b.flow ?? 100) / 100, bySize: b.bySize, byOpacity: b.byOpacity }, line, w * k, h * k); c.style.width = `${w}px`; c.style.height = `${h}px`; return c;
}
/** The tip alone. */
function face(b, size) { const k = 2, c = newCanvas(size * k, size * k), d = c.getContext("2d"), r = Math.min((size * k - 2) / wider(b), Math.max(6, b.size * k)), t = tipOf({ ...b.tip, shape: null }, r, b.soft, dark()), z = r / t.size; d.translate(size, size); d.rotate(-b.tip.angle * Math.PI / 180); d.scale(z * (b.tip.flipX ? -1 : 1), z * b.tip.round * (b.tip.flipY ? -1 : 1)); d.drawImage(t.canvas, -t.canvas.width / 2, -t.canvas.height / 2); c.style.width = c.style.height = `${size}px`; return c; }
// a file may bring hundreds of brushes: each is drawn when it comes into sight
const dark = () => document.documentElement.dataset.theme === "dark" ? "#e8e8e8" : "#262626";
const eye = new IntersectionObserver(list => { for (const { target, isIntersecting } of list) if (isIntersecting) { eye.unobserve(target); target.replaceChildren(target.paint()); } }, { rootMargin: "150px" });
const later = (box, paint) => { box.paint = paint; eye.observe(box); return box; };

/** The list of all brushes, for the panel and for the picker. */
function shelf(manage) {
  const box = el("div", { class: "shelf" }), find = el("input", { type: "search", placeholder: "Search Brushes", "aria-label": "Search Brushes", oninput: () => show() });
  async function show() {
    await allGroups(); const text = find.value.trim().toLowerCase(), out = [];
    for (const g of groups) {
      const list = g.brushes.filter(b => !text || b.name.toLowerCase().includes(text)); if (!list.length) continue; const closed = shut.has(g.name) && !text;
      const head = el("button", { type: "button", class: "band", "aria-expanded": String(!closed), onclick: () => { if (shut.has(g.name)) shut.delete(g.name); else shut.add(g.name); show(); } }, icon("chevron"), g.name); if (manage && g.id) head.addEventListener("contextmenu", e => { e.preventDefault(); menu({ x: e.clientX, y: e.clientY }, [["Rename Group...", async () => { const n = await named("Group Name", g.name); if (n) { g.name = n; safely(keep(g)); } }], ["Delete Group...", () => dropGroup(g)]]); });
      out.push(head); if (closed) continue;
      for (const b of list) { const r = el("button", { type: "button", class: "brushrow", title: `${b.name}, ${b.size} px`, "aria-pressed": String(now().from === b), onclick: () => { choose(b); for (const x of box.querySelectorAll(".brushrow")) x.setAttribute("aria-pressed", String(x === r)); } }, later(el("i"), () => strokeOf(b, 118, 30)), el("span", {}, b.name)); if (manage && g.id) r.addEventListener("contextmenu", e => { e.preventDefault(); menu({ x: e.clientX, y: e.clientY }, [["Rename Brush...", async () => { const n = await named("Brush Name", b.name); if (n) { b.name = n; safely(keep(g)); } }], ["Delete Brush", () => { g.brushes = g.brushes.filter(x => x !== b); safely(g.brushes.length ? keep(g) : gone(g)); }]]); }); out.push(r); }
    }
    const top = box.scrollTop; box.replaceChildren(...(out.length ? out : [el("p", {}, "No brush has this name.")])); box.scrollTop = top;
  }
  show(); return Object.assign(el("div", { class: "brushes" }, find, box), { show });
}
async function gone(g) { await post("/api/brushes/delete", { id: g.id }); groups.splice(groups.indexOf(g), 1); drawn(); }
async function dropGroup(g) { const yes = await dialog(`Delete "${g.name}"?`, close => [el("p", {}, `Its ${g.brushes.length} brushes leave this app. This cannot be undone.`), el("div", { class: "row end" }, el("button", { type: "button", class: "plain", onclick: () => close(false) }, "Cancel"), el("button", { type: "button", class: "primary", onclick: () => close(true) }, "Delete"))], { class: "short" }); if (yes) safely(gone(g)); }

/* ---------- the panels ---------- */
export const brushMenu = () => [["New Brush Preset...", newBrush], ["Define Brush Preset from the Picture...", () => state.doc && defineBrush(), "", !!state.doc], null, ["Import Brushes...", chooseFile], null];
const drawn = () => { $("brushes")?.firstElementChild?.show?.(); };
export function brushesPanel() { const box = $("brushes"); if (!box.children.length) box.append(shelf(true), el("div", { class: "row foot" }, button("panels", "Brush Settings (F5)", () => document.dispatchEvent(new CustomEvent("panel", { detail: "tips" }))), button("folder", "Import Brushes (ABR)", chooseFile), button("plus", "Create new brush", newBrush))); else drawn(); }

const CONTROL = { off: "Off", fade: "Fade", "pen pressure": "Pen Pressure" }, TURN = { ...CONTROL, "initial direction": "Initial Direction", direction: "Direction" };
const PARTS = {
  shape: ["Shape Dynamics", [["jitter", "Size Jitter", "size"], ["control", CONTROL, "size"], ["part", "Minimum Diameter", "least"], ["jitter", "Angle Jitter", "angle"], ["control", TURN, "angle"], ["jitter", "Roundness Jitter", "round"], ["control", CONTROL, "round"], ["part", "Minimum Roundness", "leastRound"], ["check", "Flip X Jitter", "flipX"], ["check", "Flip Y Jitter", "flipY"]]],
  scatter: ["Scattering", [["part", "Scatter", "amount", 1000], ["check", "Both Axes", "both"], ["count", "Count", "count"], ["part", "Count Jitter", "countJitter"]]],
  transfer: ["Transfer", [["jitter", "Opacity Jitter", "opacity"], ["control", CONTROL, "opacity"], ["jitter", "Flow Jitter", "flow"], ["control", CONTROL, "flow"]]],
};
let openPart = "tip";
/** Brush Settings: which part is open, its sliders, and a stroke below. */
export function tipsPanel() {
  const box = $("tips"), s = now(), { tip } = s, view = el("div", { class: "sample" }), top = box.firstChild?.scrollTop || 0, line = () => view.replaceChildren(strokeOf(s, 268, 56)), live = () => { s.from = null; line(); told(); }, percent = (label, obj, key, most = 100, usual = 0) => slider(label, [0, most, usual, 1, "%"], obj[key] * 100, v => { obj[key] = v / 100; live(); });
  const head = (key, name) => { const on = openPart === key, part = tip[key], title = el("button", { type: "button", class: "band", "aria-expanded": String(on), onclick: () => { openPart = on ? "" : key; tipsPanel(); } }, name, icon("chevron")); return el("div", { class: "part" + (on ? " on" : "") }, part ? el("input", { type: "checkbox", "aria-label": `Use ${name}`, ...(part.on ? { checked: true } : {}), onchange: e => { part.on = e.target.checked; if (part.on) openPart = key; live(); tipsPanel(); } }) : el("i"), title); };
  const controls = ([kind, name, key, most], part) => {
    if (kind === "jitter") return percent(name, part[key], "jitter"); if (kind === "part") return percent(name, part, key, most); if (kind === "check") return check(name, part[key], v => { part[key] = v; live(); }); if (kind === "count") return slider(name, [1, 16, 1, 1, ""], part[key], v => { part[key] = v; live(); });
    const d = part[key]; return el("div", { class: "line" }, el("span", {}, "Control:"), pull(Object.entries(name), d.control, v => { d.control = v; live(); tipsPanel(); }, "Control"), d.control === "fade" && el("input", { type: "number", min: 1, max: 9999, value: d.steps, "aria-label": "Fade steps", onchange: e => { d.steps = Math.max(1, +e.target.value || 25); live(); } }));
  };
  const tips = () => { const out = [], had = new Set(); for (const b of (groups || []).flatMap(g => g.brushes)) { const { sample } = b.tip; if (sample && !had.has(sample.id)) { had.add(sample.id); out.push([b, sample]); } } const pickTip = (sample, size) => { tip.sample = sample; if (size) s.size = size; if (sample) s.soft = 0; live(); tipsPanel(); };
    return el("div", { class: "tipgrid" }, el("button", { type: "button", title: "Round", "aria-label": "Round", "aria-pressed": String(!tip.sample), onclick: () => pickTip(null) }, face({ size: 26, soft: 10, tip: freshTip() }, 30)), out.map(([b, sample]) => el("button", { type: "button", title: b.name, "aria-label": b.name, "aria-pressed": String(tip.sample?.id === sample.id), onclick: () => pickTip(sample, b.size) }, later(el("i"), () => face({ size: 30, soft: 0, tip: { ...freshTip(), sample } }, 30))))); };
  const inside = key => key === "tip" ? [tips(), slider("Size", [1, 2500, 40, 1, "px"], s.size, v => { s.size = v; live(); }), el("div", { class: "row" }, check("Flip X", tip.flipX, v => { tip.flipX = v; live(); }), check("Flip Y", tip.flipY, v => { tip.flipY = v; live(); })), slider("Angle", [-180, 180, 0, 1, "°"], tip.angle, v => { tip.angle = v; live(); }), slider("Roundness", [1, 100, 100, 1, "%"], tip.round * 100, v => { tip.round = v / 100; live(); }), !tip.sample && slider("Hardness", [0, 100, 60, 1, "%"], 100 - s.soft, v => { s.soft = 100 - v; live(); }), slider("Spacing", [1, 1000, 25, 1, "%"], tip.spacing * 100, v => { tip.spacing = v / 100; live(); })] : PARTS[key][1].map(c => controls(c, tip[key]));
  line(); const list = []; for (const [key, name] of [["tip", "Brush Tip Shape"], ...Object.entries(PARTS).map(([k, p]) => [k, p[0]])]) { list.push(head(key, name)); if (openPart === key) list.push(el("fieldset", { ...(tip[key] && !tip[key].on ? { disabled: true } : {}) }, ...inside(key).filter(Boolean))); }
  box.replaceChildren(el("div", { class: "parts" }, ...list), view, el("div", { class: "row foot" }, el("small", {}, TOOLS[mineTool()].name), el("span", { class: "gap" }), button("brush", "Brushes", () => document.dispatchEvent(new CustomEvent("panel", { detail: "brushes" }))), button("plus", "Create new brush", newBrush))); box.firstChild.scrollTop = top; if (!groups) allGroups().then(() => { if (!box.hidden) tipsPanel(); });
}

/* ---------- in the options bar, and at the pointer ---------- */
/** Size, hardness, and all brushes, in a small window at this place. */
export function pickBrush(at) {
  const s = now(); menu(at, []); const line = () => { sizes.replaceChildren(slider("Size", [1, 2500, 40, 1, "px"], s.size, v => { s.size = v; told(); }), ...(s.tip.sample ? [] : [slider("Hardness", [0, 100, 60, 1, "%"], 100 - s.soft, v => { s.soft = 100 - v; told(); })])); }, sizes = el("div"); line();
  const box = el("div", { class: "brush" }, sizes, shelf()); box.addEventListener("click", e => { if (e.target.closest(".brushrow")) line(); }); const m = document.querySelector(".menu"); m.append(box); const r = m.getBoundingClientRect(); if (r.bottom > innerHeight - 6) m.style.top = `${Math.max(6, innerHeight - 6 - r.height)}px`; if (r.right > innerWidth - 6) m.style.left = `${innerWidth - 6 - r.width}px`;
}
export function brushButton() { const s = now(), b = el("button", { type: "button", class: "tipnow", title: "Brush Preset picker", "aria-label": "Brush Preset picker", onclick: () => { const r = b.getBoundingClientRect(); pickBrush({ x: r.left, y: r.bottom + 4 }); } }, face(s, 22), el("small", {}, String(Math.round(s.size))), icon("down")); return b; }
