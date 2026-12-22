"use strict";
/* Runs in the background, so that a large Photoshop file never freezes the page. psd.js is the only one to talk to it. */
importScripts("ag-psd/ag-psd.js");
agPsd.initializeCanvas((width, height) => new OffscreenCanvas(width, height));

const light = v => v <= 0 ? 0 : v >= 1 ? 255 : 255 * (v <= .0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - .055);
/** Eight bits per channel, whatever the file holds. 32 bits are linear light. */
function plain(picture) {
  const { data, width, height } = picture;
  if (data instanceof Uint8ClampedArray) return picture;
  if (data instanceof Uint8Array) return { width, height, data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.length) };
  const out = new Uint8ClampedArray(data.length);
  if (data instanceof Uint16Array) for (let i = 0; i < data.length; i++) out[i] = data[i] / 257;
  else for (let i = 0; i < data.length; i++) out[i] = i % 4 === 3 ? data[i] * 255 : light(data[i]);
  return { width, height, data: out };
}

function each(layers, work) { for (const layer of layers || []) { work(layer); each(layer.children, work); } }

/* Print files. ag-psd only knows one approximate profile, so it hands every CMYK picture to INK, which uses the profile inside
   the file. The inks of a picture travel with it, and pixels that nobody changed get exactly their old inks back. */
const color = import("./color.js");
const useInk = async profile => { const ink = await (await color).printer(profile); self.INK = { read: readInk, write: writeInk, ink }; return ink; };

function readInk(cmyk, rgb, removeMatte) {
  const from = cmyk.data, size = rgb.width * rgb.height, max = from instanceof Uint16Array ? 65535 : 255, data = new Uint8Array(size * 4), out = rgb.data, top = out instanceof Uint16Array ? 257 : 1;
  for (let i = 0, p = 0, q = 0; i < size; i++, p += 5, q += 4) {
    const a = from[p + 4], whole = removeMatte && a > 0 && a < max ? max / a : 1; // the finished picture is mixed with paper
    for (let c = 0; c < 4; c++) data[q + c] = Math.min(255, Math.round((1 - from[p + c] / max) * 255 * whole));
  }
  const seen = self.INK.ink.toScreen(data);
  for (let i = 0, p = 4; i < size * 4; i += 4, p += 5) { out[i] = seen[i] * top; out[i + 1] = seen[i + 1] * top; out[i + 2] = seen[i + 2] * top; out[i + 3] = max === 255 ? from[p] * top : top === 257 ? from[p] : from[p] / 257; }
  rgb.ink = data;
}

function writeInk(picture, matte, colors, alpha) {
  const { data, width, height, ink: old } = picture, ink = self.INK.ink.toInk(data);
  if (old) {
    const seen = self.INK.ink.toScreen(old.data);
    for (let y = Math.max(0, old.y); y < Math.min(height, old.y + old.height); y++) for (let x = Math.max(0, old.x); x < Math.min(width, old.x + old.width); x++) {
      const p = (y * width + x) * 4, q = ((y - old.y) * old.width + x - old.x) * 4, near = 1 + 255 / (data[p + 3] || 1); // a canvas rounds the colors of see-through pixels
      if (Math.abs(data[p] - seen[q]) <= near && Math.abs(data[p + 1] - seen[q + 1]) <= near && Math.abs(data[p + 2] - seen[q + 2]) <= near) for (let c = 0; c < 4; c++) ink[p + c] = old.data[q + c];
    }
  }
  for (let i = 0, p = 0; i < alpha.length; i++, p += 4) {
    const a = data[p + 3], part = matte && a > 0 && a < 255 ? a / 255 : 1;
    alpha[i] = a;
    for (let c = 0; c < 4; c++) colors[c][i] = 255 - Math.round(ink[p + c] * part);
  }
  return { colors, alpha };
}

async function read(bytes) {
  if (bytes[25] === 4) { // the color mode, in the header
    const { imageResources } = agPsd.readPsd(bytes, { skipLayerImageData: true, skipCompositeImageData: true, skipThumbnail: true, skipLinkedFilesData: true });
    await useInk(imageResources?.iccProfile);
  }
  const psd = agPsd.readPsd(bytes, { useImageData: true, useRawThumbnail: true, totalMemoryLimit: 6e9 });
  const move = new Set();
  const take = holder => {
    if (!holder?.imageData) return;
    const { ink } = holder.imageData;
    holder.imageData = plain(holder.imageData); move.add(holder.imageData.data.buffer);
    if (ink && (holder !== psd || !psd.children?.length)) { holder.ink = { data: ink, width: holder.imageData.width, height: holder.imageData.height }; move.add(ink.buffer); }
  };
  take(psd);
  each(psd.children, layer => { take(layer); take(layer.mask); take(layer.realMask); });
  return [psd, [...move]];
}

/** Leave out the empty border of a layer. */
function trim(layer) {
  const picture = layer.imageData;
  if (!picture) return;
  const { data, width, height, ink } = picture, dots = new Uint32Array(data.buffer, data.byteOffset, width * height), empty = i => !(dots[i] >>> 24);
  let top = 0, bottom = height, left = width, right = 0;
  const bare = y => { for (let x = 0, i = y * width; x < width; x++, i++) if (!empty(i)) return false; return true; };
  while (top < bottom && bare(top)) top++;
  while (bottom > top && bare(bottom - 1)) bottom--;
  for (let y = top; y < bottom; y++) { const row = y * width; for (let x = 0; x < left; x++) if (!empty(row + x)) { left = x; break; } for (let x = width - 1; x >= right; x--) if (!empty(row + x)) { right = x + 1; break; } }
  if (top >= bottom) { delete layer.imageData; layer.right = layer.left; layer.bottom = layer.top; return; }
  if (!top && !left && bottom === height && right === width) return;
  const w = right - left, h = bottom - top, out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) out.set(data.subarray(((y + top) * width + left) * 4, ((y + top) * width + right) * 4), y * w * 4);
  layer.imageData = { data: out, width: w, height: h, ink: ink && { ...ink, x: ink.x - left, y: ink.y - top } };
  Object.assign(layer, { left: layer.left + left, top: layer.top + top, right: layer.left + right, bottom: layer.top + bottom });
}

async function write({ psd, options, profile }) {
  if (psd.colorMode === 4) { const ink = await useInk(profile); psd.imageResources.iccProfile = ink.profile; }
  each(psd.children, trim);
  const bytes = agPsd.writePsdUint8Array(psd, { generateThumbnail: false, noBackground: true, ...options });
  return [bytes, [bytes.buffer]];
}

function brushes(bytes) { const found = agPsd.readAbr(bytes); return [{ brushes: found.brushes, samples: found.samples }, found.samples.map(s => s.alpha.buffer)]; }

let turn = Promise.resolve();
onmessage = ({ data: { id, task, value } }) => {
  turn = turn.then(async () => { // one file after the other, because INK belongs to one file
    try {
      const [result, move] = await { read, write, brushes }[task](value);
      postMessage({ id, result }, move);
    } catch (error) { postMessage({ id, error: String(error?.message || error) }); }
  });
};
