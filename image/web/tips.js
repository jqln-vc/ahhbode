/* The tips of the brushes: what one touch of a brush leaves behind.
   A tip: { angle, round, spacing, flipX, flipY, sample, shape, scatter, transfer }. Angle in degrees, everything else from 0 to 1.
     sample     null for a round tip, or { id, w, h, alpha }: a picture of the tip, alpha as a canvas
     shape      { on, size, angle, round, least, leastRound, flipX, flipY }
     scatter    { on, amount, both, count, countJitter }
     transfer   { on, opacity, flow }
   `size`, `angle`, `round`, `opacity`, and `flow` in there are { control, jitter, steps }. control: "off", "fade", "pen pressure", and for the angle "direction" or "initial direction". */
import { newCanvas } from "/shared/files/psd.js";
import { trail } from "./render.js";
import { outlines } from "./curves.js";

const steer = () => ({ control: "off", jitter: 0, steps: 25 });
export const freshTip = () => ({ angle: 0, round: 1, spacing: .1, flipX: false, flipY: false, sample: null, shape: { on: false, size: steer(), least: 0, angle: steer(), round: steer(), leastRound: .25, flipX: false, flipY: false }, scatter: { on: false, amount: 1, both: false, count: 1, countJitter: 0 }, transfer: { on: false, opacity: steer(), flow: steer() } });

/** How far the softest tip reaches past its circle, in parts of the radius. */
export const BEYOND = .6;
const sheets = new Map(), parts = color => [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
/** The tip in one color: { canvas, size }. `size` is how many pixels of the canvas are as long as the brush is wide. */
export function tipOf(tip, size, soft, color) {
  const jumping = tip.shape?.on, most = jumping ? 2 ** (Math.ceil(Math.log2(Math.max(4, size)) * 2) / 2) : size, key = `${tip.sample?.id || ""}|${Math.round(most * 100)}|${tip.sample ? 0 : soft}|${color}`; let made = sheets.get(key); if (made) return made;
  if (sheets.size > 40) sheets.clear(); const [R, G, B] = parts(color); let canvas;
  if (tip.sample) {
    const { w, h, alpha } = tip.sample, k = Math.min(1, most / Math.max(w, h)), W = Math.max(1, Math.ceil(w * k)), H = Math.max(1, Math.ceil(h * k)), c = newCanvas(W, H).getContext("2d"); let from = alpha, fw = w, fh = h;
    while (fw > W * 2 && fh > H * 2) { fw = Math.ceil(fw / 2); fh = Math.ceil(fh / 2); const half = newCanvas(fw, fh), d = half.getContext("2d"); d.imageSmoothingQuality = "high"; d.drawImage(from, 0, 0, fw, fh); from = half; } // by halves, so that fine hairs stay
    c.imageSmoothingQuality = "high"; c.drawImage(from, 0, 0, W, H); c.globalCompositeOperation = "source-in"; c.fillStyle = color; c.fillRect(0, 0, W, H); canvas = c.canvas; made = { canvas, size: Math.max(w, h) * k };
  } else {
    // a soft edge fades on both sides of the circle on the screen, as in Photoshop, so that a stroke is about as wide as the circle
    const far = 1 + BEYOND * soft / 100, s = Math.ceil(most * far) + 2, c = newCanvas(s, s).getContext("2d"), r = most / 2 * far, g = c.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, Math.max(.5, r)), hard = Math.min(.98, (1 - soft / 100) / far);
    g.addColorStop(0, `rgba(${R},${G},${B},1)`); g.addColorStop(hard, `rgba(${R},${G},${B},1)`); for (let i = 1; i <= 8; i++) { const t = i / 8; g.addColorStop(hard + (1 - hard) * t, `rgba(${R},${G},${B},${(1 - t * t * (3 - 2 * t)) ** 1.3})`); }
    c.fillStyle = g; c.fillRect(0, 0, s, s); made = { canvas: c.canvas, size: most };
  }
  sheets.set(key, made); return made;
}
/** The outline that shows where the brush is. r: half of its size on the screen. */
const edges = new WeakMap();
export function tipEdge(c, tip, x, y, r) {
  const a = -tip.angle * Math.PI / 180, C = Math.cos(a), S = Math.sin(a);
  if (!tip.sample) return c.ellipse(x, y, r, Math.max(1, r * tip.round), a, 0, 7);
  const { w, h, alpha } = tip.sample, most = Math.max(w, h); let line = edges.get(tip.sample);
  if (!line) { const k = Math.min(1, 160 / most), W = Math.max(1, Math.round(w * k)), H = Math.max(1, Math.round(h * k)), d = newCanvas(W, H).getContext("2d"); d.drawImage(alpha, 0, 0, W, H); const p = d.getImageData(0, 0, W, H).data; line = { k, W, H, paths: outlines((i, j) => p[(j * W + i) * 4 + 3] > 90, W, H, 1.2).slice(0, 60) }; edges.set(tip.sample, line); }
  const g = 2 * r / (most * line.k); for (const p of line.paths) trail(c, p, (px, py) => { const u = (px - line.W / 2) * g * (tip.flipX ? -1 : 1), v = (py - line.H / 2) * g * tip.round * (tip.flipY ? -1 : 1); return [x + C * u - S * v, y + S * u + C * v]; });
}
