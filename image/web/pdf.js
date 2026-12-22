/* Writes a picture as a PDF page: in screen colors, in grey, or in print colors with their profile.
   Every layer that a PDF can mix in the same way stays a layer of its own. PDF 1.7, ISO 32000-1: https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf */
import { picture } from "./render.js";
import { printer } from "/shared/files/color.js";

const BLEND = { normal: "Normal", "pass through": "Normal", multiply: "Multiply", screen: "Screen", overlay: "Overlay", darken: "Darken", lighten: "Lighten", "color dodge": "ColorDodge", "color burn": "ColorBurn", "hard light": "HardLight", "soft light": "SoftLight",
  difference: "Difference", exclusion: "Exclusion", hue: "Hue", saturation: "Saturation", color: "Color", luminosity: "Luminosity" };
const squeeze = async bytes => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer());
const words = text => "<FEFF" + [...Array(text.length)].map((_, i) => text.charCodeAt(i).toString(16).padStart(4, "0")).join("").toUpperCase() + ">";
const inner = node => node.children?.some(n => n.visible && (n.kind === "adjustment" || !["normal", "pass through"].includes(n.blend) || inner(n)));
/** Whether the layer looks the same when a PDF reader puts it on the ones below. Glows and shadows mix with what is below them. */
const simple = (node, mode) => node.kind !== "adjustment" && (mode === "rgb" ? node.blend in BLEND : ["normal", "pass through"].includes(node.blend))
  && !(node.blend === "pass through" && inner(node)) && !["dropShadow", "outerGlow"].some(k => [].concat(node.effects?.[k] || []).some(e => e.enabled && e.blendMode !== "normal"));

/** The layers from the bottom to the top, each with those clipped to it. What cannot stay apart is one picture at the bottom. */
export function sheets(doc, mode) {
  const units = [];
  for (const node of doc.layers) if (node.clip && units.length) units.at(-1).push(node); else units.push([node]);
  const seen = units.filter(([base]) => base.visible); let from = 0;
  seen.forEach(([base], i) => { if (!simple(base, mode)) from = i + 1; });
  return [...(from ? [{ name: from > 1 ? "Picture" : seen[0][0].name, nodes: seen.slice(0, from).flat(), blend: "normal", opacity: 1 }] : []),
    ...seen.slice(from).map(([base, ...rest]) => ({ name: base.name, nodes: [{ ...base, blend: base.blend === "pass through" ? base.blend : "normal", opacity: 1 }, ...rest], blend: base.blend, opacity: base.opacity }))];
}

export async function writePdf(doc, { mode = doc.mode, layers = true, paper = false, title = "" } = {}) {
  const { width: W, height: H } = doc, points = v => +(v * 72 / doc.dpi).toFixed(3), parts = [], places = []; let length = 0;
  const add = part => { const raw = typeof part === "string" ? new TextEncoder().encode(part) : part; parts.push(raw); length += raw.length; };
  let count = 0; const next = () => ++count;
  const write = (id, body, stream) => { places[id] = length; add(`${id} 0 obj\n${body}\n`); if (stream) { add("stream\n"); add(stream); add("\nendstream\n"); } add("endobj\n"); };
  add("%PDF-1.7\n"); add(new Uint8Array([37, 226, 227, 207, 211, 10]));
  const catalog = next(), tree = next(), page = next(), content = next(), info = next(), ink = mode === "cmyk" ? await printer(doc.keep?.colorMode === 4 ? doc.keep.imageResources?.iccProfile : null) : null;
  let space = mode === "grey" ? "/DeviceGray" : "/DeviceRGB", output = "";
  if (ink) {
    const id = next(), raw = await squeeze(ink.profile); write(id, `<< /N 4 /Alternate /DeviceCMYK /Filter /FlateDecode /Length ${raw.length} >>`, raw); space = `[/ICCBased ${id} 0 R]`;
    output = ` /OutputIntents [<< /Type /OutputIntent /S /GTS_PDFX /OutputConditionIdentifier ${words(ink.name)} /Info ${words(ink.name)} /DestOutputProfile ${id} 0 R >>]`;
  }
  const image = async (raw, w, h, colors, more = "") => { const id = next(), z = await squeeze(raw); write(id, `<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /BitsPerComponent 8 /ColorSpace ${colors} /Filter /FlateDecode /Length ${z.length}${more} >>`, z); return id; };
  const list = layers ? sheets(doc, mode) : [{ name: "Picture", nodes: doc.layers, blend: "normal", opacity: 1 }], images = [], states = [], groups = []; let draw = "";
  if (paper) draw += (mode === "grey" ? "1 g" : mode === "cmyk" ? "0 0 0 0 k" : "1 1 1 rg") + ` 0 0 ${points(W)} ${points(H)} re f\n`;
  for (const sheet of list) {
    const all = picture({ ...doc, mode: mode === "grey" ? "grey" : "rgb" }, { nodes: sheet.nodes }).getContext("2d").getImageData(0, 0, W, H), dots = new Uint32Array(all.data.buffer);
    let top = H, bottom = -1, left = W, right = -1, clear = false;
    for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) { const a = dots[i] >>> 24; if (a < 255) clear = true; if (a) { if (y < top) top = y; bottom = y; if (x < left) left = x; if (x > right) right = x; } }
    if (bottom < 0) continue;
    const w = right - left + 1, h = bottom - top + 1, rgba = new Uint8ClampedArray(w * h * 4), alpha = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) rgba.set(all.data.subarray(((top + y) * W + left) * 4, ((top + y) * W + left + w) * 4), y * w * 4);
    for (let i = 0; i < alpha.length; i++) alpha[i] = rgba[i * 4 + 3];
    const n = mode === "grey" ? 1 : 3; let raw;
    if (ink) raw = ink.toInk(rgba); else { raw = new Uint8Array(w * h * n); for (let i = 0, p = 0; i < rgba.length; i += 4) for (let k = 0; k < n; k++) raw[p++] = rgba[i + k]; }
    const soft = clear ? ` /SMask ${await image(alpha, w, h, "/DeviceGray")} 0 R` : "", id = await image(raw, w, h, space, soft), k = images.push(id) - 1;
    states.push(`/G${k} << /ca ${+sheet.opacity.toFixed(4)} /BM /${BLEND[sheet.blend]} >>`);
    let open = "", shut = "";
    if (list.length > 1) { const group = next(); write(group, `<< /Type /OCG /Name ${words(sheet.name)} >>`); groups.push(group); open = `/OC /L${k} BDC `; shut = " EMC"; }
    draw += `${open}q /G${k} gs ${points(w)} 0 0 ${points(h)} ${points(left)} ${points(H - top - h)} cm /I${k} Do Q${shut}\n`;
  }
  const code = new TextEncoder().encode(draw), refs = groups.map(id => `${id} 0 R`), base = mode === "grey" ? "/DeviceGray" : mode === "cmyk" ? "/DeviceCMYK" : "/DeviceRGB";
  write(content, `<< /Length ${code.length} >>`, code);
  write(page, `<< /Type /Page /Parent ${tree} 0 R /MediaBox [0 0 ${points(W)} ${points(H)}] /Contents ${content} 0 R /Group << /S /Transparency /CS ${base} /I true >> /Resources << /XObject << ${images.map((id, k) => `/I${k} ${id} 0 R`).join(" ")} >> /ExtGState << ${states.join(" ")} >>${groups.length ? ` /Properties << ${groups.map((id, k) => `/L${k} ${id} 0 R`).join(" ")} >>` : ""} >> >>`);
  write(tree, `<< /Type /Pages /Kids [${page} 0 R] /Count 1 >>`);
  write(info, `<< /Title ${words(title)} /Creator (Ahhbode Image) >>`);
  write(catalog, `<< /Type /Catalog /Pages ${tree} 0 R${output}${groups.length ? ` /OCProperties << /OCGs [${refs.join(" ")}] /D << /Order [${[...refs].reverse().join(" ")}] /ON [${refs.join(" ")}] >> >>` : ""} >>`);
  const start = length; let table = `xref\n0 ${count + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= count; i++) table += String(places[i]).padStart(10, "0") + " 00000 n \n";
  add(`${table}trailer\n<< /Size ${count + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${start}\n%%EOF\n`);
  return new Blob(parts, { type: "application/pdf" });
}
