/* PDF files, and Illustrator files (AI), which normally carry a PDF inside.

   const file = await openPages(bytes)      { kind: "pdf" or "ai", pages: [{ width, height }] in points, 72 to an inch }
   await file.layers(page)                  names of the file's own layers on that page, from the bottom to the top, or []
   await file.draw(page, { dpi, layer, paper })   a canvas. `layer`: one of the names' numbers. `paper`: white behind it.
   file.close() */
import * as pdf from "./pdfjs/pdf.min.mjs";
pdf.GlobalWorkerOptions.workerSrc = new URL("pdfjs/pdf.worker.min.mjs", import.meta.url).href;
const folder = name => new URL(`pdfjs/${name}/`, import.meta.url).href;
const { OPS } = pdf;

const text = (bytes, count) => new TextDecoder("latin1").decode(bytes.subarray(0, count));

/** For every step of a page, the layer it belongs to, or -1. */
function owners(list, ids) {
  const stack = [], out = new Int32Array(list.fnArray.length);
  for (let i = 0; i < out.length; i++) {
    const what = list.fnArray[i];
    if (what === OPS.beginMarkedContentProps) { const [tag, props] = list.argsArray[i]; stack.push(tag === "OC" ? ids.indexOf(props?.id) : -1); }
    else if (what === OPS.beginMarkedContent) stack.push(-1);
    out[i] = stack.find(n => n >= 0) ?? -1; // the outermost one
    if (what === OPS.endMarkedContent) stack.pop();
  }
  return out;
}
const PAINT = new Set(["stroke", "closeStroke", "fill", "eoFill", "fillStroke", "eoFillStroke", "closeFillStroke", "closeEOFillStroke", "showText", "showSpacedText", "nextLineShowText", "nextLineSetSpacingShowText",
  "shadingFill", "beginInlineImage", "paintImageMaskXObject", "paintImageMaskXObjectGroup", "paintImageXObject", "paintInlineImageXObject", "paintInlineImageXObjectGroup", "paintImageXObjectRepeat", "paintImageMaskXObjectRepeat", "paintSolidColorImageMask", "rawFillPath", "constructPath"].map(name => OPS[name]).filter(n => n !== undefined));

export async function openPages(bytes, password) {
  const head = text(bytes, 1024), ai = /Adobe Illustrator|%AI\d/.test(text(bytes, 65536));
  if (/^\s*%!PS/.test(head) || !head.includes("%PDF-")) throw new Error(/^\s*%!PS/.test(head)
    ? "This is an old Illustrator or EPS file, without a PDF inside. In Illustrator, save it again with \"Create PDF Compatible File\" switched on."
    : "This is not a PDF or Illustrator file, or it is damaged.");
  const secret = /AIPrivateData|AIMetaData/.test(text(bytes, bytes.length)); // before pdf.js takes the bytes away
  const task = pdf.getDocument({ data: bytes, password, cMapUrl: folder("cmaps"), cMapPacked: true, standardFontDataUrl: folder("standard_fonts"), wasmUrl: folder("wasm"), iccUrl: folder("iccs"), isEvalSupported: false });
  let doc;
  try { doc = await task.promise; } catch (error) {
    if (error?.name === "PasswordException") throw Object.assign(new Error("This file is locked with a password."), { locked: true });
    throw new Error("This file could not be read. It may be damaged.", { cause: error });
  }
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) { const { width, height } = (await doc.getPage(n)).getViewport({ scale: 1 }); pages.push({ width, height }); }
  const words = (await (await doc.getPage(1)).getTextContent()).items.map(item => item.str).join(" ");
  if (/saved without PDF Content/i.test(words)) { doc.loadingTask.destroy(); throw new Error("This Illustrator file was saved without a PDF inside, so only Illustrator can read it. In Illustrator, save it again with \"Create PDF Compatible File\" switched on."); }
  const metadata = await doc.getMetadata().catch(() => null), isAi = ai || /Illustrator/.test(metadata?.info?.Creator || "") && secret;

  const cache = new Map();
  async function known(number) {
    if (cache.has(number)) return cache.get(number);
    const page = await doc.getPage(number), config = await doc.getOptionalContentConfig(), list = await page.getOperatorList();
    const ids = [...config].map(([id]) => id), owner = owners(list, ids), used = [];
    let loose = false;
    for (let i = 0; i < owner.length; i++) if (PAINT.has(list.fnArray[i])) { if (owner[i] < 0) loose = true; else if (!used.includes(owner[i])) used.push(owner[i]); }
    const found = used.length > (loose ? 0 : 1) ? used.map(n => ({ n, name: config.getGroup(ids[n]).name || "Layer", visible: config.getGroup(ids[n]).visible })) : [];
    if (found.length && loose) found.unshift({ n: -1, name: "Not in a layer", visible: true });
    const entry = { page, owner, found };
    cache.set(number, entry);
    return entry;
  }

  return {
    kind: isAi ? "ai" : "pdf", pages,
    async layers(number) { return (await known(number)).found.map(({ name, visible }) => ({ name, visible })); },
    async draw(number, { dpi = 150, layer = null, paper = false } = {}) {
      const { page, owner, found } = await known(number), viewport = page.getViewport({ scale: dpi / 72 }), canvas = document.createElement("canvas");
      canvas.width = Math.round(viewport.width); canvas.height = Math.round(viewport.height);
      canvas.getContext("2d"); // first, because pdf.js would ask for one that cannot be see-through
      const options = { canvas, viewport, background: paper ? "#ffffff" : "rgba(0,0,0,0)", intent: "display" };
      if (layer !== null) {
        const wanted = found[layer].n, config = await doc.getOptionalContentConfig();
        for (const [id] of config) config.setVisibility(id, true);
        options.optionalContentConfigPromise = Promise.resolve(config);
        // leave out only what paints, so that colors, places, and cut-outs set earlier still count
        options.operationsFilter = (i, list) => !PAINT.has(list.fnArray[i]) || owner[i] === wanted || list.fnArray[i] === OPS.constructPath && list.argsArray[i][0] === OPS.endPath;
      }
      await page.render(options).promise;
      return canvas;
    },
    close() { doc.loadingTask.destroy(); },
  };
}
