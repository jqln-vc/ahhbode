/* The slow loops over pixels, without canvases, so that they can run in the page and in the background (`background.js`).
   Each works on whole rows: d is RGBA of the picture, b the same place of a second picture or null, w the width in pixels. */
const light = (r, g, b) => .299 * r + .587 * g + .114 * b;

export const LOOPS = {
  /** Each pixel becomes the mean of its row, r to each side. Colors count as much as they are opaque. */
  rows(d, b, w, r) {
    const h = d.length / 4 / w, n = 2 * r + 1, line = new Float32Array(w * 4);
    for (let y = 0; y < h; y++) {
      const at = y * w * 4; for (let x = 0; x < w; x++) { const i = at + x * 4, a = d[i + 3]; line[x * 4] = d[i] * a; line[x * 4 + 1] = d[i + 1] * a; line[x * 4 + 2] = d[i + 2] * a; line[x * 4 + 3] = a; }
      let s0 = 0, s1 = 0, s2 = 0, s3 = 0; for (let k = -r; k <= r; k++) { const j = (k < 0 ? 0 : k) * 4; s0 += line[j]; s1 += line[j + 1]; s2 += line[j + 2]; s3 += line[j + 3]; }
      for (let x = 0; x < w; x++) { const i = at + x * 4; if (s3 > .5) { d[i] = s0 / s3; d[i + 1] = s1 / s3; d[i + 2] = s2 / s3; } d[i + 3] = s3 / n; const j = Math.min(w - 1, x + r + 1) * 4, q = Math.max(0, x - r) * 4; s0 += line[j] - line[q]; s1 += line[j + 1] - line[q + 1]; s2 += line[j + 2] - line[q + 2]; s3 += line[j + 3] - line[q + 3]; }
    }
  },
  high(d, b) { for (let i = 0; i < d.length; i += 4) { d[i] = 128 + d[i] - b[i]; d[i + 1] = 128 + d[i + 1] - b[i + 1]; d[i + 2] = 128 + d[i + 2] - b[i + 2]; } },
  sharpen(d, b, w, k, threshold) { for (let i = 0; i < d.length; i += 4) for (let c = i; c < i + 3; c++) { const by = d[c] - b[c]; if (by >= threshold || -by >= threshold) d[c] += by * k; } },
  /** How dark the surroundings are decides, so that small details keep their contrast. */
  shadows(d, b, w, s, h) {
    for (let i = 0; i < d.length; i += 4) {
      if (!d[i + 3]) continue;
      const around = light(b[i], b[i + 1], b[i + 2]) / 255, dark = Math.max(0, 1 - around * 2), bright = Math.max(0, around * 2 - 1), y = light(d[i], d[i + 1], d[i + 2]) / 255; if (y <= .004) continue;
      let to = y; if (s && dark) to = to ** (1 / (1 + 1.6 * s * dark)); if (h && bright) to = 1 - (1 - to) ** (1 / (1 + 1.6 * h * bright));
      const k = to / y; d[i] *= k; d[i + 1] *= k; d[i + 2] *= k;
    }
  },
  noise(d, b, w, amount, gaussian, grey) {
    let seed = 1; const next = () => (seed = seed * 16807 % 2147483647) / 2147483647, one = gaussian ? () => Math.sqrt(-2 * Math.log(next())) * Math.cos(2 * Math.PI * next()) * amount * .8 : () => (next() - .5) * amount * 1.6;
    for (let i = 0; i < d.length; i += 4) { const n = one(); d[i] += n; d[i + 1] += grey ? n : one(); d[i + 2] += grey ? n : one(); }
  },
  /** Everything that has nearly the color at (x, y) becomes black, the rest see-through. */
  similar(d, b, w, x, y, tolerance, near) {
    const h = d.length / 4 / w, at = (y * w + x) * 4, r = d[at], g = d[at + 1], bl = d[at + 2], a = d[at + 3], veil = Math.max(tolerance, 8), out = new Uint32Array(d.buffer, d.byteOffset, w * h), flags = new Uint8Array(w * h);
    // 1: like it, 2: chosen
    for (let i = 0, j = 0; j < flags.length; i += 4, j++) if (a < 8 ? d[i + 3] < 8 + tolerance : d[i + 3] > 8 && Math.abs(d[i] - r) <= tolerance && Math.abs(d[i + 1] - g) <= tolerance && Math.abs(d[i + 2] - bl) <= tolerance && Math.abs(d[i + 3] - a) <= veil) flags[j] = near ? 1 : 2;
    const stack = near ? [y * w + x] : [];
    while (stack.length) {
      let i = stack.pop(); if (flags[i] !== 1) continue;
      const row = i - i % w, end = row + w; while (i > row && flags[i - 1] === 1) i--;
      let up = false, down = false;
      for (; i < end && flags[i] === 1; i++) {
        flags[i] = 2;
        if (i >= w) { const v = flags[i - w] === 1; if (v && !up) stack.push(i - w); up = v; }
        if (i < w * (h - 1)) { const v = flags[i + w] === 1; if (v && !down) stack.push(i + w); down = v; }
      }
    }
    for (let j = 0; j < flags.length; j++) out[j] = flags[j] === 2 ? 0xff000000 : 0;
  },
};
/** These cannot be cut into strips: one pixel depends on pixels far away. */
export const WHOLE = new Set(["noise", "similar"]);
