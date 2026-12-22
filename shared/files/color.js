/* Colors for print, with Little CMS. The screen always works in sRGB, and print colors are made when a file is written.

   const ink = await printer(profile)     profile: the bytes of a CMYK profile found in a file, or nothing for FOGRA39 coated
   ink.toInk(rgba)      four numbers for each pixel, 0 to 255, 255 is full ink. Pure black becomes black ink only, so text stays sharp.
   ink.toScreen(cmyk)   RGBA, opaque
   ink.preview(rgba)    changes RGBA in place to what the print will look like
   ink.cube()           the table behind it: RGBA for 33 steps of red, of green, of blue. Blue runs fastest
   ink.profile, ink.name   to put into a file, and to show

   Relative colorimetric, with black point compensation, as in the vector app. Works in a page and in a worker. */

const RGBA = 4 << 16 | 1 << 7 | 3 << 3 | 1, CMYK = 6 << 16 | 4 << 3 | 1, RELATIVE = 1, BLACK_POINT = 0x2000;
export const usual = new URL("color/ISOcoated_v2_300_bas.icc", import.meta.url);
let engine = null, standard = null;
const load = () => engine ||= import("./color/lcms.js").then(m => m.instantiate({ locateFile: () => new URL("color/lcms.wasm", import.meta.url).href }));

function open(cms, bytes) {
  const at = cms._malloc(bytes.length);
  cms.HEAPU8.set(bytes, at);
  const profile = cms._cmsOpenProfileFromMem(at, bytes.length);
  cms._free(at);
  return profile;
}

async function make(bytes) {
  const cms = await load(), paper = open(cms, bytes);
  if (!paper || cms.cmsGetColorSpaceASCII(paper) !== "CMYK") return null;
  const screen = cms.cmsCreate_sRGBProfile(), out = cms.cmsCreateTransform(screen, RGBA, paper, CMYK, RELATIVE, BLACK_POINT), back = cms.cmsCreateTransform(paper, CMYK, screen, RGBA, RELATIVE, BLACK_POINT);
  if (!out || !back) return null;
  const PART = 1 << 18, room = cms._malloc(PART * 8);
  const run = (transform, from, to) => {
    for (let i = 0, count = from.length / 4; i < count; i += PART) {
      const n = Math.min(PART, count - i);
      cms.HEAPU8.set(from.subarray(i * 4, (i + n) * 4), room);
      cms._cmsDoTransform(transform, room, room + PART * 4, n);
      to.set(cms.HEAPU8.subarray(room + PART * 4, room + (PART + n) * 4), i * 4);
    }
    return to;
  };
  const toInk = rgba => {
    const ink = run(out, rgba, new Uint8Array(rgba.length));
    for (let i = 0; i < rgba.length; i += 4) if (!(rgba[i] | rgba[i + 1] | rgba[i + 2])) { ink[i] = ink[i + 1] = ink[i + 2] = 0; ink[i + 3] = 255; }
    return ink;
  };
  const toScreen = cmyk => { const rgba = run(back, cmyk, new Uint8ClampedArray(cmyk.length)); for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255; return rgba; };
  let table = null;
  /** Through a table of 33 steps, because the preview has to follow every movement. */
  const N = 33, step = 255 / (N - 1), cube = () => {
    if (!table) {
      const grid = new Uint8ClampedArray(N ** 3 * 4);
      for (let r = 0, p = 0; r < N; r++) for (let g = 0; g < N; g++) for (let b = 0; b < N; b++, p += 4) { grid[p] = r * step; grid[p + 1] = g * step; grid[p + 2] = b * step; grid[p + 3] = 255; }
      table = toScreen(toInk(grid));
    }
    return table;
  };
  const preview = data => {
    cube();
    const X = N * N * 4, Y = N * 4, Z = 4;
    for (let i = 0; i < data.length; i += 4) {
      if (!data[i + 3]) continue;
      const r = data[i] / step, g = data[i + 1] / step, b = data[i + 2] / step, r0 = r | 0, g0 = g | 0, b0 = b | 0, fr = r - r0, fg = g - g0, fb = b - b0;
      const at = r0 * X + g0 * Y + b0 * Z, x = fr ? X : 0, y = fg ? Y : 0, z = fb ? Z : 0;
      // the six parts of a cube, so that only four corners are read
      let p1, p2, w0, w1, w2, w3;
      if (fr >= fg) { if (fg >= fb) { p1 = x; p2 = x + y; w0 = 1 - fr; w1 = fr - fg; w2 = fg - fb; w3 = fb; } else if (fr >= fb) { p1 = x; p2 = x + z; w0 = 1 - fr; w1 = fr - fb; w2 = fb - fg; w3 = fg; } else { p1 = z; p2 = x + z; w0 = 1 - fb; w1 = fb - fr; w2 = fr - fg; w3 = fg; } }
      else if (fr >= fb) { p1 = y; p2 = x + y; w0 = 1 - fg; w1 = fg - fr; w2 = fr - fb; w3 = fb; } else if (fg >= fb) { p1 = y; p2 = y + z; w0 = 1 - fg; w1 = fg - fb; w2 = fb - fr; w3 = fr; } else { p1 = z; p2 = y + z; w0 = 1 - fb; w1 = fb - fg; w2 = fg - fr; w3 = fr; }
      for (let c = 0; c < 3; c++) data[i + c] = table[at + c] * w0 + table[at + p1 + c] * w1 + table[at + p2 + c] * w2 + table[at + x + y + z + c] * w3;
    }
    return data;
  };
  return { toInk, toScreen, preview, cube, profile: bytes, name: cms.cmsGetProfileInfoASCII(paper, 0, "en", "US").replace(/\0.*$/s, "") };
}

export async function printer(profile) {
  if (profile) { const own = await make(profile); if (own) return own; } // damaged, or not for print: the usual one
  return standard ||= fetch(usual).then(answer => answer.arrayBuffer()).then(raw => make(new Uint8Array(raw)));
}
