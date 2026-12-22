/* Color work on the graphics chip, only for the screen: adjustment layers, the blend modes the browser does not have, and the print preview.
   The browser draws the layers on the chip anyway. Here the colors stay there too, instead of traveling to the processor and back.
   `shade(...)` gives a canvas with the result, or null when the chip cannot do it. Then `render.js` does the same with `adjust.js`, as it does for every export.
   The formulas are those of `adjust.js` and `render.js`. Change both together: "the graphics chip gives the same colors" in tests/page.cjs compares them. */
import { rgb } from "/shared/files/psd.js";
import { adjust, toHsl, SELECTIVE, RANGES } from "./adjust.js";

/** software: also use a chip that is only imitated, for tests. off: never use it. */
export const chip = { software: false, off: false };
let made = null, losses = 0; // { gl, canvas, programs, under, over, table, cube }

const VERTEX = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1., 0, 1); }`;
/* Colors go in as whole numbers from 0 to 255 and are rounded again at the end, as on the processor. */
const START = `#version 300 es
precision highp float; precision highp int; precision highp sampler3D;
uniform sampler2D under; out vec4 shown;
float light(vec3 c) { return dot(c, vec3(.299, .587, .114)); }
vec3 whole(vec4 c) { return c.a > 0. ? floor(clamp(c.rgb / c.a, 0., 1.) * 255. + .5) : vec3(0); }
float high(vec3 c) { return max(c.r, max(c.g, c.b)); }
float low(vec3 c) { return min(c.r, min(c.g, c.b)); }
vec3 fromHsl(float h, float s, float l) {
  h = mod(h, 360.) / 60.; float c = (1. - abs(2. * l - 1.)) * s, x = c * (1. - abs(mod(h, 2.) - 1.)), m = l - c / 2.; int k = int(h);
  return ((k == 0 ? vec3(c, x, 0) : k == 1 ? vec3(x, c, 0) : k == 2 ? vec3(0, c, x) : k == 3 ? vec3(0, x, c) : k == 4 ? vec3(x, 0, c) : vec3(c, 0, x)) + m) * 255.;
}
`;
const TABLE = "uniform sampler2D table; vec3 through(vec3 c) { return floor(vec3(texelFetch(table, ivec2(c.r, 0), 0).r, texelFetch(table, ivec2(c.g, 0), 0).g, texelFetch(table, ivec2(c.b, 0), 0).b) * 255. + .5); }\n";
/** An adjustment: `vec3 work(vec3 c)`. What it gives is opaque wherever something is below. */
const opaque = work => `${START}${work}
void main() { vec4 p = texelFetch(under, ivec2(gl_FragCoord.xy), 0); shown = p.a > 0. ? vec4(floor(clamp(work(whole(p)), 0., 255.) + .5) / 255., 1) : vec4(0); }`;
/** The same, but how opaque it is stays. */
const clear = work => `${START}${work}
void main() { vec4 p = texelFetch(under, ivec2(gl_FragCoord.xy), 0); shown = vec4(floor(clamp(work(whole(p)), 0., 255.) + .5) / 255. * p.a, p.a); }`;

const SHADERS = {
  table: opaque(TABLE + "vec3 work(vec3 c) { return through(c); }"),
  map: opaque(TABLE + "vec3 work(vec3 c) { return through(vec3(floor(light(c) + .5))); }"),
  balance: opaque(TABLE + "uniform float keep; vec3 work(vec3 c) { vec3 n = through(c); return n + keep * (light(c) - light(n)); }"),
  colorize: opaque("uniform vec3 tint; vec3 work(vec3 c) { float l = light(c) / 255., by = tint.z / 100.; return fromHsl(tint.x, tint.y / 100., by < 0. ? l * (1. + by) : l + (1. - l) * by); }"),
  hue: opaque(`uniform vec3 master, parts[6];
vec3 work(vec3 c) {
  c /= 255.; float top = high(c), bottom = low(c), away = top - bottom, h = 0., s = 0., l = (top + bottom) / 2.; vec3 by = master;
  if (away > 0.) { s = l > .5 ? away / (2. - top - bottom) : away / (top + bottom); h = (top == c.r ? (c.g - c.b) / away + (c.g < c.b ? 6. : 0.) : top == c.g ? (c.b - c.r) / away + 2. : (c.r - c.g) / away + 4.) * 60.; }
  if (s > 0.) for (int k = 0; k < 6; k++) { float far = abs(mod(h - float(k) * 60. + 540., 360.) - 180.); by += parts[k] * (far <= 15. ? 1. : far >= 45. ? 0. : (45. - far) / 30.); }
  s = by.y <= 0. ? s * (1. + max(-100., by.y) / 100.) : min(1., s / max(.01, 1. - min(100., by.y) / 100.));
  l = by.z < 0. ? l * (1. + max(-100., by.z) / 100.) : l + (1. - l) * min(100., by.z) / 100.;
  return fromHsl(h + by.x, s, l);
}`),
  selective: opaque(`uniform vec3 parts[9]; uniform float relative;
vec3 work(vec3 c) {
  float top = high(c), bottom = low(c), mid = c.r + c.g + c.b - top - bottom, up = top - mid, down = mid - bottom, w[9];
  w[0] = c.r == top ? up : 0.; w[1] = c.b == bottom ? down : 0.; w[2] = c.g == top ? up : 0.; w[3] = c.r == bottom ? down : 0.; w[4] = c.b == top ? up : 0.; w[5] = c.g == bottom ? down : 0.;
  w[6] = max(0., (bottom - 127.5) * 2.); w[7] = max(0., 255. - abs(top - 127.5) - abs(bottom - 127.5)); w[8] = max(0., (127.5 - top) * 2.);
  vec3 v = c / 255., room = mix(vec3(1), 1. - v, relative), sum = vec3(0); for (int k = 0; k < 9; k++) sum += clamp(parts[k] * room, -v, 1. - v) * w[k];
  return c + sum;
}`),
  vibrance: opaque(`uniform vec2 by;
vec3 work(vec3 c) { float top = high(c), sat = top > 0. ? (top - low(c)) / top : 0., y = light(c), skin = c.r > c.g && c.g > c.b ? .5 : 1.; return y + (c - y) * max(0., 1. + by.y + (by.x > 0. ? by.x * (1. - sat) * 1.2 * skin : by.x * .8)); }`),
  gray: opaque(`uniform float parts[6]; uniform vec3 tint;
vec3 work(vec3 c) {
  float top = high(c), bottom = low(c), mid = c.r + c.g + c.b - top - bottom; int first = c.r == top ? 0 : c.g == top ? 2 : 4, second = c.b == bottom ? 1 : c.r == bottom ? 3 : 5;
  float v = clamp(bottom + (top - mid) * parts[first] + (mid - bottom) * parts[second], 0., 255.); return tint.z > 0. ? fromHsl(tint.x, tint.y, v / 255.) : vec3(v);
}`),
  photo: opaque("uniform vec3 color; uniform float keep; vec3 work(vec3 c) { vec3 n = c * color; return n + keep * (light(c) - light(n)); }"),
  mixer: opaque("uniform vec4 parts[3]; vec3 work(vec3 c) { vec4 q = vec4(c, 1); return vec3(dot(q, parts[0]), dot(q, parts[1]), dot(q, parts[2])); }"),
  light: clear("vec3 work(vec3 c) { return vec3(light(c)); }"),
  /* The print preview: a cube of 33 steps, in six parts, as in shared/files/color.js. */
  ink: clear(`uniform sampler3D cube;
vec3 at(ivec3 p) { return texelFetch(cube, min(p, 32).bgr, 0).rgb * 255.; }
vec3 work(vec3 c) {
  vec3 q = c * 32. / 255.; ivec3 o = ivec3(q); vec3 f = q - vec3(o); ivec3 a, b; vec3 s; ivec3 x = ivec3(1, 0, 0), y = ivec3(0, 1, 0), z = ivec3(0, 0, 1);
  if (f.r >= f.g) { if (f.g >= f.b) { a = x; b = x + y; s = f.rgb; } else if (f.r >= f.b) { a = x; b = x + z; s = f.rbg; } else { a = z; b = x + z; s = f.brg; } }
  else if (f.r >= f.b) { a = y; b = x + y; s = f.grb; } else if (f.g >= f.b) { a = y; b = y + z; s = f.gbr; } else { a = z; b = y + z; s = f.bgr; }
  return at(o) * (1. - s.x) + at(o + a) * (s.x - s.y) + at(o + b) * (s.y - s.z) + at(o + 1) * s.z;
}`),
};
/** What the browser cannot mix itself, for one color channel: b is below, s is the layer. */
const MIX = {
  "linear burn": "b + s - 1.", "linear dodge": "b + s", "vivid light": "s <= .5 ? (s > 0. ? max(0., 1. - (1. - b) / (2. * s)) : b >= 1. ? 1. : 0.) : s < 1. ? min(1., b / (2. - 2. * s)) : b > 0. ? 1. : 0.",
  "linear light": "b + 2. * s - 1.", "pin light": "s < .5 ? min(b, 2. * s) : max(b, 2. * s - 1.)", "hard mix": "b + s >= .9999 ? 1. : 0.", subtract: "b - s", divide: "s > 0. ? b / s : b > 0. ? 1. : 0.",
};
const mixer = mode => `${START}uniform sampler2D over; uniform float alpha;
${MIX[mode] ? `float one(float b, float s) { return clamp(${MIX[mode]}, 0., 1.); }` : ""}
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy); vec4 p = texelFetch(under, at, 0), q = texelFetch(over, at, 0); float s = q.a * alpha, b = p.a; if (s <= 0.) { shown = p; return; }
  vec3 B = whole(p) / 255., S = whole(q) / 255.; ${MIX[mode] ? "vec3 m = vec3(one(B.r, S.r), one(B.g, S.g), one(B.b, S.b));" : `vec3 W = vec3(.3, .59, .11); vec3 m = dot(S, W) ${mode === "darker color" ? "<" : ">="} dot(B, W) ? S : B;`}
  shown = vec4(s * (1. - b) * S + s * b * m + (1. - s) * b * B, s + b - s * b);
}`;

function open() {
  const canvas = document.createElement("canvas"), gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, failIfMajorPerformanceCaveat: !chip.software });
  if (!gl) return null;
  canvas.addEventListener("webglcontextlost", () => { made = null; if (++losses > 2) chip.off = true; });
  const texture = (unit, kind = gl.TEXTURE_2D) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(kind, gl.createTexture()); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(kind, k, v); };
  texture(0); texture(1); texture(2); texture(3, gl.TEXTURE_3D); gl.bindVertexArray(gl.createVertexArray());
  return { gl, canvas, programs: new Map(), most: gl.getParameter(gl.MAX_TEXTURE_SIZE), cube: null };
}
function program({ gl, programs }, name, text) {
  if (programs.has(name)) return programs.get(name);
  const p = gl.createProgram(); for (const [kind, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, text]]) { const s = gl.createShader(kind); gl.shaderSource(s, source); gl.compileShader(s); gl.attachShader(p, s); }
  gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`${name}: ${gl.getAttachedShaders(p).map(s => gl.getShaderInfoLog(s)).join(" ")}`);
  const places = {}; for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const { name, type } = gl.getActiveUniform(p, i); places[name.replace("[0]", "")] = [gl.getUniformLocation(p, name), type]; }
  const one = { p, places }; programs.set(name, one); return one;
}
/** values: numbers and lists for the shader, `over` a second canvas, `table` 256 colors, `cube` the print colors. */
function run(name, text, under, values) {
  if (chip.off) return null;
  try {
    made ||= open(); if (!made) { chip.off = true; return null; }
    const { gl, canvas } = made, { width: w, height: h } = under; if (w > made.most || h > made.most) return null;
    if (canvas.width < w || canvas.height < h) { canvas.width = Math.max(canvas.width, w); canvas.height = Math.max(canvas.height, h); }
    const { p, places } = program(made, name, text), { over, table, cube, ...numbers } = values; gl.useProgram(p); gl.viewport(0, 0, w, h);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    const send = (unit, source) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source); }; send(0, under); if (over) send(1, over);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    if (table) { gl.activeTexture(gl.TEXTURE2); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, table); }
    if (cube && made.cube !== cube) { gl.activeTexture(gl.TEXTURE3); gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA, 33, 33, 33, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(cube.buffer, cube.byteOffset, cube.length)); made.cube = cube; }
    for (const [key, unit] of [["under", 0], ["over", 1], ["table", 2], ["cube", 3]]) if (places[key]) gl.uniform1i(places[key][0], unit);
    for (const [key, value] of Object.entries(numbers)) { const [place, type] = places[key], list = [value].flat(2); gl[`uniform${{ [gl.FLOAT]: 1, [gl.FLOAT_VEC2]: 2, [gl.FLOAT_VEC3]: 3, [gl.FLOAT_VEC4]: 4 }[type]}fv`](place, list); }
    gl.drawArrays(gl.TRIANGLES, 0, 3); if (gl.isContextLost()) return null;
    return c => c.drawImage(canvas, 0, canvas.height - h, w, h, 0, 0, w, h);
  } catch (error) { console.warn(error); chip.off = true; return null; }
}

/** What an adjustment does to each of the 256 steps, straight from `adjust.js`. */
const ramp = a => { const d = new Uint8ClampedArray(1024); for (let i = 0; i < 256; i++) { d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = i; d[i * 4 + 3] = 255; } adjust(d, a); return new Uint8Array(d.buffer); };
const three = p => [p?.hue || 0, p?.saturation || 0, p?.lightness || 0];
const KINDS = {
  "hue/saturation": a => a.colorize ? ["colorize", { tint: [a.colorization?.hue ?? 0, a.colorization?.saturation ?? 25, a.colorization?.lightness ?? 0] }] : ["hue", { master: three(a.master), parts: RANGES.map(([k]) => three(a[k])) }],
  "selective color": a => ["selective", { relative: +(a.mode !== "absolute"), parts: SELECTIVE.map(k => { const q = a[k] || {}, black = (q.k || 0) / 100; return ["c", "m", "y"].map(i => { const v = (q[i] || 0) / 100; return (-1 - v) * black - v; }); }) }],
  vibrance: a => ["vibrance", { by: [(a.vibrance || 0) / 100, (a.saturation || 0) / 100] }],
  "color balance": a => ["balance", { table: ramp({ ...a, preserveLuminosity: false }), keep: +(a.preserveLuminosity !== false) }],
  "black & white": a => { const [h, s] = a.useTint ? toHsl(...rgb(a.tintColor)) : [0, 0]; return ["gray", { parts: [a.reds ?? 40, a.yellows ?? 60, a.greens ?? 40, a.cyans ?? 60, a.blues ?? 20, a.magentas ?? 80].map(v => v / 100), tint: [h, s, a.useTint ? 1 : 0] }]; },
  "gradient map": a => a.colorStops?.length > 1 ? ["map", { table: ramp(a) }] : null,
  "photo filter": a => { const k = (a.density ?? 25) / (a.density > 1 ? 100 : 1); return ["photo", { color: rgb(a.color).map(v => 1 - k + k * v / 255), keep: +(a.preserveLuminosity !== false) }]; },
  "channel mixer": a => { const row = (p, i) => p ? [p.red / 100, p.green / 100, p.blue / 100, p.constant * 2.55] : [0, 1, 2, 3].map(k => +(k === i)); return ["mixer", { parts: [a.red, a.green, a.blue].map((p, i) => row(a.monochrome && a.gray || p, i)) }]; },
};
for (const k of ["brightness/contrast", "levels", "curves", "exposure", "invert", "posterize"]) KINDS[k] = a => ["table", { table: ramp(a) }];

/* Each gives a function that draws the result on a context, or null. Draw it before the next one is asked for: they share one canvas. */
export function shade(under, adjustment) { const kind = !chip.off && KINDS[adjustment.type]?.(adjustment); return kind ? run(kind[0], SHADERS[kind[0]], under, kind[1]) : null; } // threshold stays with the processor: a rounding would decide between black and white
export const shadeInk = (under, ink) => run("ink", SHADERS.ink, under, { cube: ink.cube() });
export const shadeGrey = under => run("light", SHADERS.light, under, {});
export const shadeBlend = (under, over, mode, alpha) => run(mode, mixer(mode), under, { over, alpha });
