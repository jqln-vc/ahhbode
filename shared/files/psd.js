/* Photoshop files (PSD and PSB) as a simple tree of layers, and back.

   const file = await readPsd(bytes)      { width, height, dpi, mode, bits, layers, composite, angle, notes, keep }
   const bytes = await writePsd(file)     Uint8Array
   const { brushes, samples } = await readBrushes(bytes)     Photoshop's brush files (ABR), as ag-psd names everything

   mode: "rgb", "cmyk", or "grey". Set it to choose what is written. Pictures are always sRGB on the screen. A print file keeps its
   own color profile, and pixels that were not changed keep their exact inks.

   paths      [{ name, work, paths }], the Paths panel: saved paths, and at most one with `work: true`, the work path. The inner `paths` is
              the same as in a layer, see below.

   Layers are listed from the bottom to the top. Each one has:
     name, kind, x, y, canvas (or null), opacity and fill (0 to 1), blend (Photoshop's names), visible, clip, locked
     mask      { canvas, x, y, outside, on, linked }: opaque where the layer shows. `outside`: whether it shows beyond the canvas.
     children, open    of a group
     text      { text, font, size, color, align, bold, italic, leading, tracking, matrix, runs }, sizes in pixels before `matrix`
               and, for several styles in one text, styleRuns and paragraphRuns: [{ length, style }], a style with the names of ag-psd.
               They win over the simple values. Leave them out to write a text with one style.
               warp: { style, value, perspective, perspectiveOther, rotate }, a bend as in Warp Text.
               path: { knots, open, start, flip }, a text on a path. Photoshop's way to store it is not known well enough, so it becomes
               a pixel layer there. The text is kept in the notes of the file (XMP), and readPsd finds it again.
     paths     (of a shape, and of any other layer with a vector mask)
               [{ open, operation, knots: [{ linked, points: [in x, in y, x, y, out x, out y] }] }] in pixels. A path without
               `operation` belongs to the one before it, like the hole of a letter. A shape also has
     linked    (of a smart object, when the file holds its content) { id, name, type, creator, data }, as ag-psd names it. Its `id` is that
               of keep.placedLayer, which also holds the smart filters. A changed filter needs a new keep.placedLayer.placed.
     paint     { type: "color", color } or a gradient or a pattern, and `line`, the stroke, both as ag-psd names them
     effects, adjustment    as ag-psd names them
     keep      everything else the file says about the layer. Written back as it was. Never change it.
   kind: "pixels", "group", "text", "shape", "fill", "adjustment", or "smart". When the pixels of a text, shape, fill, or
   smart layer were painted on, set its kind to "pixels", otherwise Photoshop would redraw it from the old description. */

const MODES = { 0: "grey", 1: "grey", 4: "cmyk" }, NUMBERS = { grey: 1, rgb: 3, cmyk: 4 };
let worker = null, count = 0;
const waiting = new Map();

function ask(task, value, move = []) {
  if (!worker) {
    worker = new Worker(new URL("psd-worker.js", import.meta.url));
    worker.onmessage = ({ data: { id, result, error } }) => { const [done, fail] = waiting.get(id); waiting.delete(id); error ? fail(new Error(error)) : done(result); };
    worker.onerror = event => { for (const [, fail] of waiting.values()) fail(new Error(event.message || "The file could not be processed.")); waiting.clear(); worker = null; };
  }
  return new Promise((done, fail) => { waiting.set(++count, [done, fail]); worker.postMessage({ id: count, task, value }, move); });
}

export function newCanvas(width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width)); canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

function toCanvas(picture) {
  if (!picture || !picture.width || !picture.height) return null;
  const canvas = newCanvas(picture.width, picture.height);
  canvas.getContext("2d").putImageData(new ImageData(picture.data, picture.width, picture.height), 0, 0);
  return canvas;
}
const pixels = canvas => { const { data, width, height } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height); return { data, width, height }; };

/** Grey values become opacity, so a mask can be used and painted like any picture. */
function maskIn(mask) {
  if (!mask) return null;
  const picture = mask.imageData, outside = (mask.defaultColor ?? 0) > 127;
  if (picture) for (let i = 0, d = picture.data; i < d.length; i += 4) { d[i + 3] = d[i]; d[i] = d[i + 1] = d[i + 2] = 0; }
  return { canvas: toCanvas(picture), x: mask.left || 0, y: mask.top || 0, outside, on: !mask.disabled, linked: !mask.positionRelativeToLayer };
}
function maskOut(mask, keep, move) {
  const { imageData, canvas, ...rest } = keep || {};
  const out = { ...rest, left: Math.round(mask.x), top: Math.round(mask.y), right: Math.round(mask.x), bottom: Math.round(mask.y), defaultColor: mask.outside ? 255 : 0, disabled: !mask.on, positionRelativeToLayer: !mask.linked };
  if (mask.canvas) {
    const picture = pixels(mask.canvas), d = picture.data;
    for (let i = 0; i < d.length; i += 4) { d[i] = d[i + 1] = d[i + 2] = d[i + 3]; d[i + 3] = 255; }
    Object.assign(out, { imageData: picture, right: out.left + picture.width, bottom: out.top + picture.height });
    move.push(d.buffer);
  }
  return out;
}

/** Any of Photoshop's ways to name a color, as [red, green, blue] from 0 to 255. */
export function rgb(color) {
  if (!color) return [0, 0, 0];
  const cut = v => Math.max(0, Math.min(255, Math.round(v)));
  if ("r" in color) return [color.r, color.g, color.b].map(cut);
  if ("fr" in color) return [color.fr, color.fg, color.fb].map(v => cut(v * 255));
  if ("c" in color) return [color.c, color.m, color.y].map(v => cut((255 - v) * (255 - color.k) / 255));
  if ("l" in color) {
    const y = (color.l * 100 + 16) / 116, back = t => t > 6 / 29 ? t ** 3 : 3 * (6 / 29) ** 2 * (t - 4 / 29);
    const X = .9643 * back(y + color.a * 128 / 500), Y = back(y), Z = .8251 * back(y - color.b * 128 / 200); // D50, to sRGB
    const gamma = v => cut(255 * (v <= .0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - .055));
    return [3.1339 * X - 1.6169 * Y - .4906 * Z, -.9788 * X + 1.9161 * Y + .0335 * Z, .0719 * X - .2290 * Y + 1.4052 * Z].map(gamma);
  }
  if ("h" in color) {
    const h = color.h * 6 % 6, s = color.s, v = color.b, f = n => { const k = (n + h) % 6; return cut(255 * v * (1 - s * Math.max(0, Math.min(k, 4 - k, 1)))); };
    return [f(5), f(3), f(1)];
  }
  if ("k" in color) return Array(3).fill(cut(255 - color.k));
  return [0, 0, 0];
}

const WARPS = ["arc", "arcLower", "arcUpper", "arch", "bulge", "shellLower", "shellUpper", "flag", "wave", "fish", "rise", "fisheye", "inflate", "squeeze", "twist"];
/** `warp`: a bend that can be drawn. `warped`: the file has another one, which it keeps. */
function bending(w) { const style = w?.style || "none"; return WARPS.includes(style) ? { warp: { style, value: w.value || 0, perspective: w.perspective || 0, perspectiveOther: w.perspectiveOther || 0, rotate: w.rotate || "horizontal" }, warped: false } : { warp: null, warped: style !== "none" }; }
const warpOut = text => text.warped || text.warp === undefined ? {} : { warp: text.warp || { style: "none", value: 0, perspective: 0, perspectiveOther: 0, rotate: "horizontal" } };
function textIn(text) {
  const style = { ...text.style, ...text.styleRuns?.[0]?.style }, size = style.fontSize || 12;
  const words = text.text.replace(/\r\n?|\u0003/g, "\n"), full = (runs, base) => (runs?.length ? runs : [{ length: words.length }]).map(r => ({ length: r.length, style: { ...base, ...r.style } }));
  return {
    text: words, styleRuns: full(text.styleRuns, text.style), paragraphRuns: full(text.paragraphStyleRuns, text.paragraphStyle), font: style.font?.name || "", size, color: rgb(style.fillColor),
    align: (text.paragraphStyleRuns?.[0]?.style.justification || text.paragraphStyle?.justification || "left").replace("justify-", ""),
    bold: !!style.fauxBold, italic: !!style.fauxItalic, leading: style.autoLeading === false && style.leading ? style.leading : size * 1.2,
    tracking: style.tracking || 0, matrix: text.transform || [1, 0, 0, 1, 0, 0], box: text.shapeType === "box" ? text.boxBounds : null,
    vertical: text.orientation === "vertical", ...bending(text.warp), runs: text.styleRuns?.length || 1,
  };
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function textOut(text, keep) {
  if (keep) {
    const before = textIn(keep), { matrix: m1, ...now } = text, { matrix: m2, ...was } = before;
    if (!now.styleRuns) { delete was.styleRuns; delete was.paragraphRuns; } // a text from an earlier version, or with one style
    if (same(now, was)) return [{ ...keep, transform: text.matrix }, same(m1, m2)];
  }
  if (text.styleRuns) { // several styles in one text
    const { bounds, boundingBox, textPath, style, paragraphStyle, ...rest } = keep || {}, list = runs => runs.map(r => ({ length: r.length, style: { ...r.style } }));
    return [{ antiAlias: "smooth", orientation: "horizontal", ...rest, ...warpOut(text), text: text.text, transform: text.matrix, shapeType: text.box ? "box" : "point", ...(text.box ? { boxBounds: text.box } : {}), style: { ...text.styleRuns[0].style }, styleRuns: list(text.styleRuns), paragraphStyle: { ...text.paragraphRuns[0].style }, paragraphStyleRuns: list(text.paragraphRuns) }, false];
  }
  const [r, g, b] = text.color, align = { left: "left", center: "center", right: "right", all: "justify-all" }[text.align] || "left";
  const first = { ...keep?.style, ...keep?.styleRuns?.[0]?.style };
  const { styleRuns, paragraphStyleRuns, bounds, boundingBox, textPath, ...rest } = keep || {};
  return [{
    antiAlias: "smooth", orientation: "horizontal", ...rest, text: text.text, transform: text.matrix,
    shapeType: text.box ? "box" : "point", ...(text.box ? { boxBounds: text.box } : {}),
    style: { ...first, font: { ...(first.font?.name === text.font ? first.font : {}), name: text.font }, fontSize: text.size, fauxBold: text.bold, fauxItalic: text.italic, autoLeading: false, leading: text.leading, tracking: text.tracking, fillColor: { r, g, b } },
    paragraphStyle: { ...keep?.paragraphStyle, ...paragraphStyleRuns?.[0]?.style, justification: align },
  }, false];
}

function layerIn(layer) {
  const { children, imageData, canvas, mask, realMask, name, left, top, right, bottom, opacity, fillOpacity, blendMode, hidden, clipping, opened,
    text, adjustment, effects, vectorMask, vectorFill, vectorStroke, ink, protected: held, transparencyProtected, ...keep } = layer;
  const kind = children ? "group" : adjustment ? "adjustment" : text ? "text" : layer.placedLayer ? "smart"
    : vectorFill || vectorStroke ? vectorMask ? "shape" : "fill" : "pixels";
  const node = {
    name: name ?? "Layer", kind, x: left || 0, y: top || 0, canvas: children ? null : toCanvas(imageData),
    opacity: opacity ?? 1, fill: fillOpacity ?? 1, blend: blendMode || (children ? "pass through" : "normal"), visible: !hidden, clip: !!clipping,
    locked: !!(held?.transparency && held?.composite && held?.position), mask: maskIn(mask), effects: effects || null,
    keep: { ...keep, protected: held, transparencyProtected },
  };
  if (ink) node.keep.ink = { ...ink, x: node.x, y: node.y };
  if (mask) node.keep.mask = { ...mask, imageData: undefined };
  if (realMask) { node.mask2 = maskIn(realMask); node.keep.realMask = { ...realMask, imageData: undefined }; }
  if (children) Object.assign(node, { children: children.map(layerIn), open: opened !== false });
  if (adjustment) node.adjustment = adjustment;
  if (text) { node.text = textIn(text); node.keep.text = text; }
  if (vectorMask) { const { paths, ...rest } = vectorMask; node.paths = paths; node.keep.vectorMask = rest; }
  if (vectorFill) node.paint = vectorFill;
  if (vectorStroke) node.line = vectorStroke;
  return node;
}

const REDRAWN = { text: ["text"], smart: ["placedLayer"] };
function layerOut(node, move, stale) {
  const keep = { ...node.keep };
  for (const [kind, names] of Object.entries(REDRAWN)) if (node.kind !== kind) for (const name of names) delete keep[name];
  const layer = { ...keep, name: node.name, opacity: node.opacity, fillOpacity: node.fill ?? 1, blendMode: node.blend, hidden: !node.visible, clipping: !!node.clip };
  delete layer.mask; delete layer.realMask; delete layer.vectorMask; delete layer.text; delete layer.ink;
  if (node.locked) layer.protected = { ...keep.protected, transparency: true, composite: true, position: true };
  else if (keep.protected?.transparency && keep.protected.composite && keep.protected.position) layer.protected = { ...keep.protected, transparency: false, composite: false, position: false };
  if (node.effects) layer.effects = node.effects;
  if (node.mask) layer.mask = maskOut(node.mask, keep.mask, move);
  if (node.mask2) layer.realMask = maskOut(node.mask2, keep.realMask, move);
  if (node.paths && (node.paths.length || node.kind !== "shape")) layer.vectorMask = { ...keep.vectorMask, paths: node.paths };
  if (node.kind === "shape" || node.kind === "fill") { if (node.paint) layer.vectorFill = node.paint; if (node.line) layer.vectorStroke = node.line; }
  if (node.kind === "group") return Object.assign(layer, { children: node.children.map(child => layerOut(child, move, stale)), opened: node.open !== false });
  if (node.kind === "adjustment") layer.adjustment = node.adjustment;
  if (node.kind === "text" && node.text.path) { delete layer.id; stale.lines.push([layer, node.text]); }
  else if (node.kind === "text") { const [text, unchanged] = textOut(node.text, keep.text); layer.text = text; if (!unchanged) stale.text = true; }
  layer.left = Math.round(node.x); layer.top = Math.round(node.y);
  if (node.canvas) { layer.imageData = pixels(node.canvas); move.push(layer.imageData.data.buffer); if (stale.ink && keep.ink) layer.imageData.ink = { ...keep.ink, x: Math.round(keep.ink.x) - layer.left, y: Math.round(keep.ink.y) - layer.top }; layer.right = layer.left + node.canvas.width; layer.bottom = layer.top + node.canvas.height; }
  return layer;
}

/* Text on a path: kept in the XMP of the file, with the number and the place of its pixel layer. When these differ, another program changed the layer, and it stays pixels. */
const NOTE = /<rdf:Description\b[^>]*\bahhbode:paths="([^"]*)"[^>]*(?:\/>|>\s*<\/rdf:Description>)|\sahhbode:paths="([^"]*)"|<ahhbode:paths>([^<]*)<\/ahhbode:paths>/g;
function notesIn(xmp) { try { const m = [...(xmp || "").matchAll(NOTE)][0], all = m ? JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(m[1] || m[2] || m[3]), c => c.charCodeAt(0)))) : []; return all.filter(t => t.text?.path?.knots?.length > 1 && typeof t.text.text === "string" && t.text.matrix?.length === 6); } catch { return []; } }
function pathTexts(xmp, layers, lines) {
  xmp = xmp?.replace(NOTE, ""); if (!lines.length) return xmp; let top = 0; (function walk(list) { for (const l of list) { top = Math.max(top, l.id || 0); walk(l.children || []); } })(layers);
  const all = lines.map(([l, text]) => { l.id = ++top; return { id: l.id, at: [l.left, l.top, (l.right ?? l.left) - l.left, (l.bottom ?? l.top) - l.top], text }; }), bytes = new TextEncoder().encode(JSON.stringify(all)); let raw = ""; for (const b of bytes) raw += String.fromCharCode(b);
  const note = `<rdf:Description rdf:about="" xmlns:ahhbode="urn:ahhbode:image" ahhbode:paths="${btoa(raw)}"/>`; if (xmp?.includes("</rdf:RDF>")) return xmp.replace("</rdf:RDF>", () => note + "</rdf:RDF>");
  return `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">${note}</rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;
}

/** What a person should know about this file, in plain sentences. */
function remarks(psd, layers) {
  const notes = [], all = [];
  (function walk(list) { for (const l of list) { all.push(l); walk(l.children || []); } })(layers);
  if (psd.colorMode === 4) notes.push("This is a print file (CMYK). The screen can only come close to its colors. Parts you do not change keep their exact inks.");
  if (psd.bitsPerChannel > 8) notes.push(`This file has ${psd.bitsPerChannel} bits per color. It will be saved with 8 bits.`);
  if (all.some(l => l.effects && ["bevel", "satin", "patternOverlay"].some(k => l.effects[k]?.enabled))) notes.push("Bevel, satin, and pattern effects are kept in the file but not shown here.");
  if (all.some(l => l.adjustment?.type === "color lookup")) notes.push("Color lookup layers are kept in the file but not shown here.");
  const lost = all.flatMap(l => l.keep?.placedLayer?.filter?.lost || []); if (lost.length) notes.push(`These smart filters are not known here: ${[...new Set(lost)].join(", ")}. The picture stays right, but they will be missing when you save the file from here.`);
  if (all.some(l => l.keep?.placedLayer?.filter?.list?.length && l.keep.placedLayer.filter.maskEnabled) && psd.filterEffectsMasks?.some(m => m.extra)) notes.push("This file may have a mask on its smart filters. It is not shown here, and it goes when you change these filters.");
  return notes;
}

const REASONS = [[/Color mode not supported: (\w+)/, m => `This file uses the color mode "${m[1]}", which cannot be opened yet. In Photoshop, choose Image, Mode, RGB Color, then save it again.`],
  [/Invalid signature|not a valid/i, () => "This is not a Photoshop file, or it is damaged."], [/memory/i, () => "This file is too large to open here."]];

export async function readPsd(bytes) {
  let psd;
  try { psd = await ask("read", bytes); } catch (error) {
    for (const [pattern, say] of REASONS) { const match = pattern.exec(error.message); if (match) throw new Error(say(match), { cause: error }); }
    throw new Error("This Photoshop file could not be read.", { cause: error });
  }
  const { children, imageData, canvas, ink, width, height, ...keep } = psd, composite = toCanvas(imageData);
  let layers = (children || []).map(layerIn);
  if (!layers.length && composite) layers = [{ name: "Background", kind: "pixels", x: 0, y: 0, canvas: composite, opacity: 1, fill: 1, blend: "normal", visible: true, clip: false, locked: false, mask: null, effects: null, keep: ink ? { ink: { ...ink, x: 0, y: 0 } } : {} }];
  const lines = notesIn(psd.imageResources?.xmpMetadata); (function find(list) { for (const n of list) { const t = n.kind === "pixels" && lines.find(l => l.id === n.keep.id); if (t && n.canvas && same([n.x, n.y, n.canvas.width, n.canvas.height], t.at)) { n.kind = "text"; n.text = t.text; } find(n.children || []); } })(layers);
  const files = new Map((psd.linkedFiles || []).map(f => [f.id, { ...f, ...(f.data ? { data: f.data.slice() } : {}) }])); (function link(list) { for (const n of list) { const f = n.kind === "smart" && files.get(n.keep.placedLayer.id); if (f) n.linked = f; link(n.children || []); } })(layers); if (files.size) keep.linkedFiles = [...files.values()]; keep.placedIds = []; (function ids(list) { for (const n of list) { if (n.kind === "smart") keep.placedIds.push(n.keep.placedLayer.id, n.keep.placedLayer.placed); ids(n.children || []); } })(layers);
  const res = psd.imageResources?.resolutionInfo, dpi = res ? res.horizontalResolution * (res.horizontalResolutionUnit === "PPCM" ? 2.54 : 1) : 72;
  const { workPath, savedPaths = [] } = psd.imageResources || {}, paths = [...savedPaths.map(p => ({ name: p.name, work: false, paths: p.paths, keep: p })), ...(workPath ? [{ name: "Work Path", work: true, paths: workPath.paths, keep: workPath }] : [])];
  return { width, height, dpi, mode: MODES[psd.colorMode] || "rgb", bits: psd.bitsPerChannel || 8, layers, paths, composite, angle: psd.imageResources?.globalAngle ?? 120, notes: remarks(psd, layers), keep };
}

/** `composite` is the finished picture. Other programs show it when they cannot draw the layers. */
export async function writePsd({ width, height, dpi = 72, mode = "rgb", layers, paths, composite, keep = {} }) {
  const number = NUMBERS[mode], same = keep.colorMode === number, move = [], stale = { ink: mode === "cmyk" && same, lines: [] }, { imageResources = {}, palette, placedIds = [], ...rest } = keep;
  const { thumbnail, thumbnailRaw, iccUntaggedProfile, iccProfile, ...resources } = imageResources;
  if (iccProfile && same) resources.iccProfile = iccProfile;
  if (paths) { // without a list of its own, the file keeps the paths it came with
    const out = p => { const { vectorOrigination, ...rest } = p.keep || {}; return { ...rest, ...(vectorOrigination && p.keep.paths === p.paths ? { vectorOrigination } : {}), paths: p.paths }; }, work = paths.find(p => p.work);
    resources.savedPaths = paths.filter(p => !p.work).map(p => ({ ...out(p), name: p.name })); delete resources.savedPathsOrigination; delete resources.pathSelectionState; delete resources.workPath;
    if (!resources.savedPaths.length) delete resources.savedPaths; if (work) resources.workPath = out(work);
    if (resources.clippingPath && !paths.some(p => !p.work && p.name === resources.clippingPath.name)) delete resources.clippingPath;
  }
  const psd = {
    ...rest, width, height, colorMode: number, channels: number, bitsPerChannel: 8,
    imageResources: { ...resources, resolutionInfo: { widthUnit: "Inches", heightUnit: "Inches", ...resources.resolutionInfo, horizontalResolution: dpi, verticalResolution: dpi, horizontalResolutionUnit: "PPI", verticalResolutionUnit: "PPI" } },
    children: layers.map(layer => layerOut(layer, move, stale)),
  };
  const linked = new Map((rest.linkedFiles || []).map(f => [f.id, f])), used = new Set(), placed = new Set(); (function find(list) { for (const n of list) { const p = n.kind === "smart" && n.keep?.placedLayer; if (p) { used.add(p.id); placed.add(p.placed); if (n.linked) linked.set(p.id, n.linked); } find(n.children || []); } })(layers);
  if (linked.size) { psd.linkedFiles = [...linked.values()].filter(f => used.has(f.id)); if (!psd.linkedFiles.length) delete psd.linkedFiles; } // files of layers that are gone would only make it larger
  if (rest.filterEffectsMasks) { psd.filterEffectsMasks = rest.filterEffectsMasks.filter(m => placed.has(m.id) || used.has(m.id) || !placedIds.includes(m.id)); if (!psd.filterEffectsMasks.length) delete psd.filterEffectsMasks; } // pictures of filters that were changed
  psd.imageResources.xmpMetadata = pathTexts(resources.xmpMetadata, psd.children, stale.lines); if (!psd.imageResources.xmpMetadata) delete psd.imageResources.xmpMetadata;
  if (composite) { psd.imageData = pixels(composite); move.push(psd.imageData.data.buffer); }
  return ask("write", { psd, profile: stale.ink ? iccProfile : null, options: { invalidateTextLayers: !!stale.text } }, [...new Set(move)]);
}

/** The brushes of a Photoshop brush file. `samples` are their tips: { id, bounds, alpha }. */
export async function readBrushes(bytes) {
  try { return await ask("brushes", bytes); } catch (error) { throw new Error("This brush file could not be read.", { cause: error }); }
}
