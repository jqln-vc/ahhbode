/* Changes to colors. `adjust` is what an adjustment layer does; the names and numbers are Photoshop's, so files keep their meaning.
   `FILTERS` change the pixels of a layer for good. All of them work in place on RGBA from 0 to 255 and leave transparency alone. */
import { rgb } from "/shared/files/psd.js";
import { now } from "./background.js";

const cut = v => v < 0 ? 0 : v > 255 ? 255 : v;
const table = f => { const t = new Uint8ClampedArray(256); for (let i = 0; i < 256; i++) t[i] = f(i); return t; };
const chain = (...tables) => table(i => tables.reduce((v, t) => t[v], i));
function apply(d, r, g = r, b = r) { for (let i = 0; i < d.length; i += 4) { d[i] = r[d[i]]; d[i + 1] = g[d[i + 1]]; d[i + 2] = b[d[i + 2]]; } }
const light = (r, g, b) => .299 * r + .587 * g + .114 * b;

export function toHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (!d) return [0, 0, l];
  const s = l > .5 ? d / (2 - max - min) : d / (max + min);
  return [(max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60, s, l];
}
function fromHsl(h, s, l) {
  h = ((h % 360) + 360) % 360 / 60;
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(h % 2 - 1)), m = l - c / 2, [r, g, b] = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][h | 0];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

/** A smooth line through the points, as in Curves. */
export function curve(points) {
  const p = [...points].sort((a, b) => a.input - b.input), n = p.length;
  if (n < 2) return table(i => i);
  const x = p.map(q => q.input), y = p.map(q => q.output), y2 = Array(n).fill(0), u = Array(n).fill(0);
  for (let i = 1; i < n - 1; i++) {
    const s = (x[i] - x[i - 1]) / (x[i + 1] - x[i - 1] || 1), q = s * y2[i - 1] + 2;
    y2[i] = (s - 1) / q;
    u[i] = (6 * ((y[i + 1] - y[i]) / (x[i + 1] - x[i] || 1) - (y[i] - y[i - 1]) / (x[i] - x[i - 1] || 1)) / (x[i + 1] - x[i - 1] || 1) - s * u[i - 1]) / q;
  }
  for (let i = n - 2; i >= 0; i--) y2[i] = y2[i] * y2[i + 1] + u[i];
  return table(v => {
    if (v <= x[0]) return y[0];
    if (v >= x[n - 1]) return y[n - 1];
    let k = 1; while (x[k] < v) k++;
    const h = x[k] - x[k - 1], a = (x[k] - v) / h, b = 1 - a;
    return cut(a * y[k - 1] + b * y[k] + ((a ** 3 - a) * y2[k - 1] + (b ** 3 - b) * y2[k]) * h * h / 6);
  });
}

function brightness({ brightness: b = 0, contrast: c = 0, useLegacy }) {
  if (useLegacy) { const f = c >= 100 ? 1e6 : (100 + c) / (c > 0 ? 100 - c : 100); return table(v => (v - 127.5) * f + 127.5 + b); }
  // black and white stay; the middle moves
  const power = 2 ** (-b / 110), s = c / 100;
  return table(v => {
    const t = (v / 255) ** power, bent = t < .5 ? 2 * t * t : 1 - 2 * (1 - t) ** 2;
    return 255 * (s >= 0 ? t + (bent - t) * s : t + (.5 - t) * -s * .8);
  });
}
const levels = ({ shadowInput: a = 0, highlightInput: b = 255, shadowOutput: c = 0, highlightOutput: d = 255, midtoneInput: m = 1 }) => table(v => c + (d - c) * (cut((v - a) / Math.max(1, b - a) * 255) / 255) ** (1 / (m || 1)));

export const RANGES = [["reds", 0], ["yellows", 60], ["greens", 120], ["cyans", 180], ["blues", 240], ["magentas", 300]];
/** Here and below, no small lists for single pixels: making them took most of the time. */
function hue(d, a) {
  const { hue: H = 0, saturation: S = 25, lightness: L = 0 } = a.colorization || {}, one = !!a.colorize, master = a.master || {}, parts = one ? [] : RANGES.filter(([name]) => { const p = a[name]; return p && (p.hue || p.saturation || p.lightness); });
  const count = parts.length, at = parts.map(p => p[1]), hs = parts.map(([n]) => a[n].hue), ss = parts.map(([n]) => a[n].saturation), ls = parts.map(([n]) => a[n].lightness);
  for (let i = 0; i < d.length; i += 4) {
    let h = H, s = S / 100, l;
    if (one) { l = light(d[i], d[i + 1], d[i + 2]) / 255; l = L < 0 ? l * (1 + L / 100) : l + (1 - l) * L / 100; }
    else {
      const r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255, max = r > g ? r > b ? r : b : g > b ? g : b, min = r < g ? r < b ? r : b : g < b ? g : b, away = max - min;
      let dh = master.hue || 0, ds = master.saturation || 0, dl = master.lightness || 0; l = (max + min) / 2; h = s = 0;
      if (away) { s = l > .5 ? away / (2 - max - min) : away / (max + min); h = (max === r ? (g - b) / away + (g < b ? 6 : 0) : max === g ? (b - r) / away + 2 : (r - g) / away + 4) * 60; }
      if (s) for (let k = 0; k < count; k++) {
        const far = Math.abs(((h - at[k]) % 360 + 540) % 360 - 180), w = far <= 15 ? 1 : far >= 45 ? 0 : (45 - far) / 30;
        dh += hs[k] * w; ds += ss[k] * w; dl += ls[k] * w;
      }
      s = ds <= 0 ? s * (1 + Math.max(-100, ds) / 100) : Math.min(1, s / Math.max(.01, 1 - Math.min(100, ds) / 100));
      l = dl < 0 ? l * (1 + Math.max(-100, dl) / 100) : l + (1 - l) * Math.min(100, dl) / 100; h += dh;
    }
    while (h < 0) h += 360; while (h >= 360) h -= 360; h /= 60;
    const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(h % 2 - 1)), m = l - c / 2, side = h | 0;
    d[i] = ((side === 0 || side === 5 ? c : side === 1 || side === 4 ? x : 0) + m) * 255;
    d[i + 1] = ((side === 1 || side === 2 ? c : side === 0 || side === 3 ? x : 0) + m) * 255;
    d[i + 2] = ((side === 3 || side === 4 ? c : side === 2 || side === 5 ? x : 0) + m) * 255;
  }
}

const NONE = { c: 0, m: 0, y: 0, k: 0 };
export const SELECTIVE = ["reds", "yellows", "greens", "cyans", "blues", "magentas", "whites", "neutrals", "blacks"];
/** Selective color: each group of colors gets more or less of the four inks. */
function selective(d, a) {
  const relative = a.mode !== "absolute", groups = SELECTIVE.map(name => { const p = { ...NONE, ...a[name] }; return p.c || p.m || p.y || p.k ? [p.c / 100, p.m / 100, p.y / 100, p.k / 100] : null; });
  if (!groups.some(Boolean)) return;
  const used = groups.map((p, n) => p ? n : -1).filter(n => n >= 0), count = used.length, weight = new Float64Array(9), key = new Float64Array(count * 3);
  used.forEach((n, k) => { const p = groups[n]; for (let c = 0; c < 3; c++) key[k * 3 + c] = (-1 - p[c]) * p[3] - p[c]; });
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2], max = r > g ? r > b ? r : b : g > b ? g : b, min = r < g ? r < b ? r : b : g < b ? g : b, mid = r + g + b - max - min, up = max - mid, low = mid - min;
    weight[0] = r === max ? up : 0; weight[1] = b === min ? low : 0; weight[2] = g === max ? up : 0; weight[3] = r === min ? low : 0; weight[4] = b === max ? up : 0; weight[5] = g === min ? low : 0;
    weight[6] = min > 127.5 ? (min - 127.5) * 2 : 0; weight[7] = 255 - Math.abs(max - 127.5) - Math.abs(min - 127.5); weight[8] = max < 127.5 ? (127.5 - max) * 2 : 0;
    for (let c = 0; c < 3; c++) {
      const v = d[i + c] / 255, room = relative ? 1 - v : 1; let sum = 0;
      for (let k = 0; k < count; k++) {
        const w = weight[used[k]]; if (w <= 0) continue;
        let change = key[k * 3 + c] * room; if (change > 1 - v) change = 1 - v; if (change < -v) change = -v; sum += change * w;
      }
      d[i + c] = d[i + c] + sum;
    }
  }
}

function balance(d, a) {
  const part = name => { const p = a[name] || {}; return [p.cyanRed || 0, p.magentaGreen || 0, p.yellowBlue || 0]; }, low = part("shadows"), mid = part("midtones"), high = part("highlights");
  const t = [0, 1, 2].map(c => table(v => { const x = v / 255; return v + low[c] * .7 * (1 - x) ** 2 + mid[c] * .7 * 4 * x * (1 - x) * .8 + high[c] * .7 * x * x; }));
  for (let i = 0; i < d.length; i += 4) {
    const before = light(d[i], d[i + 1], d[i + 2]);
    let r = t[0][d[i]], g = t[1][d[i + 1]], b = t[2][d[i + 2]];
    if (a.preserveLuminosity !== false) { const more = before - light(r, g, b); r += more; g += more; b += more; }
    d[i] = r; d[i + 1] = g; d[i + 2] = b;
  }
}

function vibrance(d, a) {
  const v = (a.vibrance || 0) / 100, s = (a.saturation || 0) / 100;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2], max = Math.max(r, g, b), sat = max ? (max - Math.min(r, g, b)) / max : 0, y = light(r, g, b);
    const skin = r > g && g > b ? .5 : 1, k = Math.max(0, 1 + s + (v > 0 ? v * (1 - sat) * 1.2 * skin : v * .8));
    d[i] = y + (r - y) * k; d[i + 1] = y + (g - y) * k; d[i + 2] = y + (b - y) * k;
  }
}

function blackWhite(d, a) {
  const w = [a.reds ?? 40, a.yellows ?? 60, a.greens ?? 40, a.cyans ?? 60, a.blues ?? 20, a.magentas ?? 80].map(v => v / 100), tint = a.useTint ? toHsl(...rgb(a.tintColor)) : null;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2], max = Math.max(r, g, b), min = Math.min(r, g, b), mid = r + g + b - max - min;
    const first = r === max ? 0 : g === max ? 2 : 4, second = b === min ? 1 : r === min ? 3 : 5; // the pure color, then the mixed one
    const v = cut(min + (max - mid) * w[first] + (mid - min) * w[second]);
    if (tint) { const [p, q, s] = fromHsl(tint[0], tint[1], v / 255); d[i] = p; d[i + 1] = q; d[i + 2] = s; } else d[i] = d[i + 1] = d[i + 2] = v;
  }
}

function gradientMap(d, a) {
  const stops = (a.colorStops || []).map(s => [s.location > 1 ? s.location / 4096 : s.location, rgb(s.color)]).sort((p, q) => p[0] - q[0]);
  if (stops.length < 2) return;
  const t = [0, 1, 2].map(c => table(v => {
    const x = a.reverse ? 1 - v / 255 : v / 255; let k = 1;
    while (k < stops.length - 1 && stops[k][0] < x) k++;
    const [p, q] = [stops[k - 1], stops[k]], f = Math.max(0, Math.min(1, (x - p[0]) / (q[0] - p[0] || 1)));
    return p[1][c] + (q[1][c] - p[1][c]) * f;
  }));
  for (let i = 0; i < d.length; i += 4) { const v = Math.round(light(d[i], d[i + 1], d[i + 2])); d[i] = t[0][v]; d[i + 1] = t[1][v]; d[i + 2] = t[2][v]; }
}

export function adjust(d, a) {
  switch (a.type) {
    case "brightness/contrast": return apply(d, brightness(a));
    case "levels": { const [all, ...each] = a.channels || [], t = all ? levels(all) : table(v => v); return apply(d, ...[0, 1, 2].map(c => each[c] ? chain(levels(each[c]), t) : t)); }
    case "curves": { const [all, ...each] = a.channels || [], t = all ? curve(all) : table(v => v); return apply(d, ...[0, 1, 2].map(c => each[c]?.length ? chain(curve(each[c]), t) : t)); }
    case "exposure": return apply(d, table(v => 255 * Math.max(0, ((v / 255) ** 2.2 * 2 ** (a.exposure || 0) + (a.offset || 0))) ** (1 / 2.2 / (a.gamma || 1))));
    case "hue/saturation": return hue(d, a);
    case "selective color": return selective(d, a);
    case "vibrance": return vibrance(d, a);
    case "color balance": return balance(d, a);
    case "black & white": return blackWhite(d, a);
    case "gradient map": return gradientMap(d, a);
    case "invert": return apply(d, table(v => 255 - v));
    case "posterize": { const n = Math.max(2, a.levels || 4); return apply(d, table(v => Math.min(n - 1, Math.floor(v / 256 * n)) / (n - 1) * 255)); }
    case "threshold": { const at = a.level ?? 128; for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = light(d[i], d[i + 1], d[i + 2]) >= at ? 255 : 0; return; }
    case "photo filter": {
      const c = rgb(a.color), k = (a.density ?? 25) / (a.density > 1 ? 100 : 1);
      const [kr, kg, kb] = c.map(v => 1 - k + k * v / 255);
      for (let i = 0; i < d.length; i += 4) { const y = light(d[i], d[i + 1], d[i + 2]), r = d[i] * kr, g = d[i + 1] * kg, b = d[i + 2] * kb, more = a.preserveLuminosity === false ? 0 : y - light(r, g, b); d[i] = r + more; d[i + 1] = g + more; d[i + 2] = b + more; }
      return;
    }
    case "channel mixer": {
      const row = p => p ? [p.red / 100, p.green / 100, p.blue / 100, p.constant * 2.55] : null, grey = a.monochrome && row(a.gray), rows = grey ? [grey, grey, grey] : [row(a.red) || [1, 0, 0, 0], row(a.green) || [0, 1, 0, 0], row(a.blue) || [0, 0, 1, 0]];
      for (let i = 0; i < d.length; i += 4) { const r = d[i], g = d[i + 1], b = d[i + 2]; for (let j = 0; j < 3; j++) d[i + j] = r * rows[j][0] + g * rows[j][1] + b * rows[j][2] + rows[j][3]; }
    }
  }
}

export function grey(d) { for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = light(d[i], d[i + 1], d[i + 2]); }

/** Dodge (amount above 0) and burn (below 0) for one kind of tone, as a table. */
export const tones = (range, amount) => table(v => {
  const x = v / 255, a = Math.abs(amount);
  if (range === "highlights") return 255 * (amount > 0 ? x * (1 + a / 3) : x * (1 - a / 3));
  if (range === "shadows") return 255 * (amount > 0 ? a / 3 + x * (1 - a / 3) : (x - a / 3) / (1 - a / 3));
  return 255 * x ** (amount > 0 ? 1 / (1 + a) : 1 + a);
});

/** The picture with a wide border that repeats its outermost pixels. */
function edged(canvas, pad) {
  const { width: w, height: h } = canvas, sheet = document.createElement("canvas"), s = sheet.getContext("2d"); sheet.width = w + 2 * pad; sheet.height = h + 2 * pad; s.imageSmoothingEnabled = false;
  for (const [x, y, dx, dy] of [[0, 0, 0, 0], [w - 1, 0, pad + w, 0], [0, h - 1, 0, pad + h], [w - 1, h - 1, pad + w, pad + h]]) s.drawImage(canvas, x, y, 1, 1, dx, dy, pad, pad);
  s.drawImage(canvas, 0, 0, w, 1, pad, 0, w, pad); s.drawImage(canvas, 0, h - 1, w, 1, pad, pad + h, w, pad); s.drawImage(canvas, 0, 0, 1, h, 0, pad, pad, h); s.drawImage(canvas, w - 1, 0, 1, h, pad + w, pad, pad, h);
  s.drawImage(canvas, pad, pad); return sheet;
}
/** The picture, made soft by the graphics card. Its edge does not turn see-through, because the border pixels continue outside. */
export function blurred(canvas, radius) {
  const pad = Math.ceil(radius * 2.5), out = document.createElement("canvas"), c = out.getContext("2d"); out.width = canvas.width; out.height = canvas.height;
  c.filter = `blur(${radius}px)`; c.drawImage(edged(canvas, pad), -pad, -pad); return out;
}
const data = canvas => canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);

/** A step for `background.js`, and the picture after it. */
function* loop(name, canvas, second, ...more) { const p = data(canvas); yield [name, p, second && data(second), ...more]; return paint(p); }
const rows = (canvas, radius) => { const r = Math.max(0, Math.min(canvas.width - 1, Math.round(radius))); return loop("rows", canvas, null, r); };
function turned(canvas, angle, w, h) { const out = document.createElement("canvas"), c = out.getContext("2d"); out.width = w; out.height = h; c.imageSmoothingQuality = "high"; c.translate(w / 2, h / 2); c.rotate(angle); c.drawImage(canvas, -canvas.width / 2, -canvas.height / 2); return out; }
const px = value => ({ units: "Pixels", value }), size = v => v?.value ?? v;
/** `smart`: how a Photoshop file writes the filter, `to` it and `from` it. Without it, the filter only works on pixels. `reach`: how far it goes beyond the edge. */
export const FILTERS = {
  blur: { name: "Gaussian Blur", fields: { radius: ["Radius", .5, 100, 6, .5] }, reach: v => v.radius * 3, smart: { type: "gaussian blur", to: v => ({ radius: px(v.radius) }), from: f => ({ radius: size(f.radius) }) }, * steps(canvas, { radius }) { return blurred(canvas, radius); } },
  box: { name: "Box Blur", fields: { radius: ["Radius", 1, 500, 10, 1] }, reach: v => v.radius, smart: { type: "box blur", to: v => ({ radius: px(v.radius) }), from: f => ({ radius: size(f.radius) }) }, * steps(canvas, { radius }) { const { width: w, height: h } = canvas, side = Math.PI / 2; return turned(yield* rows(turned(yield* rows(canvas, radius), side, h, w), radius), -side, w, h); } },
  motion: { name: "Motion Blur", fields: { angle: ["Angle", -90, 90, 0, 1, "°"], distance: ["Distance", 1, 999, 20, 1] }, reach: v => v.distance / 2 + 1, smart: { type: "motion blur", to: v => ({ angle: v.angle, distance: px(v.distance) }), from: f => ({ angle: f.angle, distance: size(f.distance) }) }, * steps(canvas, { angle, distance }) {
    if (!angle) return yield* rows(canvas, distance / 2); const { width: w, height: h } = canvas, a = angle * Math.PI / 180, W = Math.ceil(Math.abs(w * Math.cos(a)) + Math.abs(h * Math.sin(a))) + 2, H = Math.ceil(Math.abs(w * Math.sin(a)) + Math.abs(h * Math.cos(a))) + 2; const pad = Math.ceil(distance / 2) + 2, R = 2 * pad; return turned(yield* rows(turned(edged(canvas, pad), a, W + R, H + R), distance / 2), -a, w, h);
  } },
  high: { name: "High Pass", fields: { radius: ["Radius", .5, 250, 10, .5] }, smart: { type: "high pass", to: v => ({ radius: px(v.radius) }), from: f => ({ radius: size(f.radius) }) }, * steps(canvas, { radius }) { return yield* loop("high", canvas, blurred(canvas, radius)); } },
  sharpen: { name: "Unsharp Mask", fields: { amount: ["Amount", 1, 500, 80, 1, "%"], radius: ["Radius", .1, 250, 1.5, .1], threshold: ["Threshold", 0, 255, 0, 1] }, smart: { type: "unsharp mask", to: v => ({ amount: v.amount / 100, radius: px(v.radius), threshold: v.threshold }), from: f => ({ amount: f.amount * 100, radius: size(f.radius), threshold: f.threshold || 0 }) }, * steps(canvas, { amount, radius, threshold = 0 }) { return yield* loop("sharpen", canvas, blurred(canvas, radius), amount / 100, threshold); } },
  shadows: { name: "Shadows/Highlights", fields: { shadows: ["Shadows", 0, 100, 35, 1], highlights: ["Highlights", 0, 100, 0, 1], radius: ["Radius", 2, 100, 30, 1] }, * steps(canvas, { shadows, highlights, radius }) { return yield* loop("shadows", canvas, blurred(canvas, radius), shadows / 100, highlights / 100); } },
  noise: { name: "Add Noise", fields: { amount: ["Amount", .1, 400, 12, .1, "%"], spread: ["Distribution", { uniform: "Uniform", gaussian: "Gaussian" }], grey: ["Monochromatic", true] }, smart: { type: "add noise", to: v => ({ amount: v.amount / 100, distribution: v.spread, monochromatic: v.grey, randomSeed: 1 }), from: f => ({ amount: f.amount * 100, spread: f.distribution, grey: !!f.monochromatic }) }, * steps(canvas, { amount, spread, grey }) { return yield* loop("noise", canvas, null, amount, spread === "gaussian", grey); } },
};
/** A filter at once. For the same in the background: later(kind.steps(canvas, values)). */
export const run = (kind, canvas, values) => now(kind.steps(canvas, values));
function paint(picture) { const out = document.createElement("canvas"); out.width = picture.width; out.height = picture.height; out.getContext("2d").putImageData(picture, 0, 0); return out; }
