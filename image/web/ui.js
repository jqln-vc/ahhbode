/* Small parts of the screen that every panel uses. */
import { pixelsOf } from "./units.js";
export const $ = id => document.getElementById(id);
export function el(tag, more = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(more)) if (key === "class") node.className = value; else if (key.startsWith("on")) node.addEventListener(key.slice(2), value); else if (value === true) node.setAttribute(key, ""); else if (value !== false && value != null) node.setAttribute(key, value);
  node.append(...children.flat().filter(c => c != null && c !== false)); return node;
}

const PATHS = {
  move: "M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3", marquee: "M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M11 4h2M11 20h2M4 11v2M20 11v2",
  wand: "M4 20L14 10M16.5 3v4M14.5 5h4M20 10v3M18.5 11.5h3M9 4v2M8 5h2M14 10l-1.6-1.6", crop: "M7 2v15h15M2 7h15v15", brush: "M20 4c-4 1-8.500 5-10.500 9l2.500 2.500C16 13.500 20 9 20 4zM9 14c-3 0-3.500 2.500-3.500 4 0 1-1 2-2 2 3 1.500 8 .5 8-3.500",
  eraser: "M8 20l-5-5L14 4l6 6-10 10H8zM9 9l6 6M12 20h9", blur: "M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11zM9.500 14.500a2.700 2.700 0 0 0 2.500 2.500", tone: "M12 7.500a4.500 4.500 0 1 0 .01 0zM12 7.500v9M12 2v2.500M12 19.500V22M2 12h2.500M19.500 12H22M5 5l1.700 1.700M17.300 17.300L19 19M5 19l1.700-1.700M17.300 6.700L19 5",
  clone: "M5 20h14M6 16h12v-2c0-1.500-1-2-3-2.500-1-.3-1-1.500-.500-2.500A3.300 3.300 0 1 0 9.500 9c.5 1 .5 2.200-.5 2.500-2 .5-3 1-3 2.500z", fill: "M11 3L3.500 10.500 11 18l7.500-7.500zM4 10.500h14M20.500 15c1 1.500 1.500 2.300 1.500 3.200a1.600 1.600 0 0 1-3.200 0c0-.9.700-1.700 1.700-3.200z",
  text: "M5 7V4h14v3M12 4v16M9 20h6", shape: "M4 10h10v10H4zM9 7a6 6 0 1 1 8 8", picker: "M14 6l4 4M12.500 7.500l4 4L8 20H4v-4zM15 5l1.500-1.500a2.100 2.100 0 0 1 3 0l1 1a2.100 2.100 0 0 1 0 3L19 9", hand: "M7 12V6.500a1.500 1.500 0 0 1 3 0V11M10 10V4.500a1.500 1.500 0 0 1 3 0V11M13 11V5.500a1.500 1.500 0 0 1 3 0V12M16 12V8.500a1.500 1.500 0 0 1 3 0V14c0 4-2.500 7-6.500 7-3 0-4.500-1.500-6-4l-2.500-4.200c-.8-1.500 1.200-2.600 2.200-1.300L7 13.500",
  box: "M4 7V5h2M9.500 5h5M18 5h2v2M20 10v4M20 17v2h-2M14.500 19h-5M6 19H4v-2M4 14v-4", oval: "M8 5.700A9 7.500 0 0 1 11 4.600M14 4.700a9 7.500 0 0 1 3.500 1.600M20 9a7 7 0 0 1 .6 4.500M19 16.500a9 7.500 0 0 1-3 2.300M13 19.500a9 7.500 0 0 1-4-.5M6 17.400a8 7 0 0 1-2.200-3M3.400 11.500A8 7 0 0 1 5 8",
  lasso: "M7.500 15.300C4.800 14.300 3 12.300 3 10c0-3.600 4-6 9-6s9 2.400 9 6-4 6-9 6c-1 0-2-.1-2.900-.3M9.200 16.500a2 2 0 1 1-3.900-.8 2 2 0 0 1 3.900.8zM7 18.500c.5 1.500 0 2.500-1.500 3", poly: "M7 15L3 6l9 3 8-6-1 13-9.500.6M9.200 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0zM7 19c.5 1 0 2-1.500 2.500",
  magic: "M8 21l-4.500-4.500L13 7l5.500 5.500L10 21H8zM8.500 11.500L14 17M18.500 2v4M16.500 4h4M21 7.500v2M20 8.500h2M12 2.500v2M11 3.500h2", gradient: "M3 6h18v12H3zM6.500 6v12M9.500 6v12M12 6v12M14 6v12", sharpen: "M12 3.500L20 20H4zM12 9v7", dodge: "M10 3a6 6 0 1 0 .01 0zM14 13.500l6 7", burn: "M5 13c0-3 2-4 3.500-4H15c3 0 4 2 4 4.500S17 19 14 19H9c-2.500 0-4-2.500-4-6zM8.500 9c-.5 2 .5 4 2.500 4s3-2 2-4M16.500 10l3-5",
  rect: "M4 6h16v12H4z", roundRect: "M7 6h10a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V9a3 3 0 0 1 3-3z", ellipse: "M12 6c5 0 8.500 2.700 8.500 6S17 18 12 18s-8.500-2.700-8.500-6S7 6 12 6z", line: "M4 20L20 4", zoom: "M10.500 4a6.500 6.500 0 1 0 .01 0zM15.500 15.500L21 21", screen: "M3 5h18v13H3zM9 21h6",
  newSel: "M5 5h14v14H5z", addSel: "M4 4h11v5h5v11H9v-5H4z", subSel: "M4 4h11v5H9v6H4zM12 12h8v8h-8z", bothSel: "M4 4h11v11H4zM9 9h11v11H9zM9 13l4-4M10.500 15L15 10.500", down: "M7 10l5 5 5-5", ban: "M12 4a8 8 0 1 0 .01 0zM6.300 6.300l11.400 11.400", fx: "M4 20c2 0 2.500-1.500 3-4l1.500-8C9 5.500 10 4 12 4M5.500 10.500H11M12.500 12l6 7M18.500 12l-6 7", reset: "M5 4v5h5M5.500 9A8 8 0 1 1 4 13", grip: "M8 5v14M12 5v14",
  alignL: "M4 3v18M7 6h12v4H7zM7 14h7v4H7z", alignC: "M12 3v18M5 6h14v4H5zM8 14h8v4H8z", alignR: "M20 3v18M5 6h12v4H5zM10 14h7v4h-7z", alignT: "M3 4h18M6 7h4v12H6zM14 7h4v7h-4z", alignM: "M3 12h18M6 5h4v14H6zM14 8h4v8h-4z", alignB: "M3 20h18M6 5h4v12H6zM14 10h4v7h-4z", spreadH: "M4 3v18M20 3v18M9.500 7h5v10h-5z", spreadV: "M3 4h18M3 20h18M7 9.500h10v5H7z",
  warp: "M4 19c5-5 11-5 16 0M8 6.500c3-1.500 5-1.500 8 0M12 5.500v8M10 13.500h4", penSize: "M20 4l-7 7M13 11l-3.500 1 2.500 2.500zM3 20c3-5 6-1 9-2s4-2 9-2", penOpacity: "M20 4l-7 7M13 11l-3.500 1 2.500 2.500zM4 17h3v3H4zM10 17h3v3h-3zM16 17h3v3h-3z",
  pen: "M4 20l2-8 7-5 4 4-5 7zM4 20l6-6M11.500 12.500a1.200 1.200 0 1 0 .01 0M13.500 6.500L16 4l4 4-2.500 2.500", freePen: "M3 21l1.500-5.500 5-3.500 3 3-3.500 5zM3 21l4-4M10.500 11.500L12 10l3 3-1.500 1.500M12 6c1-3 4-3.500 5-2s-1 3.500 1 4 3-1 3-1", addPoint: "M4 20l2-8 6-4.500 4 4L11.500 18zM4 20l5.500-5.500M18 3v6M15 6h6", lessPoint: "M4 20l2-8 6-4.500 4 4L11.500 18zM4 20l5.500-5.500M15 6h6", convert: "M5 18L12 5l7 13",
  arrow: "M7 3l11 10-5 .5 3 6.500-2.500 1-2.800-6.500L7 18z", direct: "M7 3l11 10-5 .5 3 6.500-2.500 1-2.800-6.500L7 18zM9 7.500v6", circle: "M12 5a7 7 0 1 0 .01 0zM8 9l7 7M7 12l5 5M11 8l5 5", ring: "M12 4a8 8 0 1 0 .01 0zM12 7a5 5 0 1 0 .01 0z", toPath: "M12 5C7 5 5 8 5 12s2 7 7 7 7-3 7-7-2-7-7-7zM10.500 3.500h3v3h-3zM10.500 17.500h3v3h-3zM3.500 10.500h3v3h-3zM17.500 10.500h3v3h-3z",
  textL: "M4 6h16M4 10h10M4 14h16M4 18h10", justL: "M4 6h16M4 10h16M4 14h16M4 18h9", justC: "M4 6h16M4 10h16M4 14h16M7.500 18h9", justR: "M4 6h16M4 10h16M4 14h16M11 18h9", justAll: "M4 6h16M4 10h16M4 14h16M4 18h16",
  fontSize: "M2.500 19L8 5l5.500 14M4.500 14.500h7M14.500 19l3.500-9 3.500 9M15.800 16h4.400", leading: "M4 10l3.500-7L11 10M5.200 8h4.600M4 21l3.500-7L11 21M5.200 19h4.600M17.500 4v16M17.500 4l-2 2.500M17.500 4l2 2.500M17.500 20l-2-2.500M17.500 20l2-2.500", kerning: "M2.500 5l4 12 4-12M13.500 17l4-12 4 12M14.800 13.500h5.400M13.500 3l-3 18", tracking: "M2.500 4l4 10 4-10M13.500 14l4-10 4 10M14.800 11h5.400M3 19h18M3 19l2.500-2M3 19l2.500 2M21 19l-2.500-2M21 19l-2.500 2",
  tall: "M10 7V4h11v3M15.500 4v16M13 20h5M5 4v16M5 4L3 6.500M5 4l2 2.500M5 20l-2-2.500M5 20l2-2.500", wide: "M6 6V3h12v3M12 3v11M10 14h4M4 19h16M4 19l2.500-2M4 19l2.500 2M20 19l-2.500-2M20 19l-2.500 2", baseline: "M2.500 20L7 8l4.500 12M4 16h6M14 11l3-8 3 8M15 8.500h4M17 21v-7M17 14l-2 2.500M17 14l2 2.500",
  indentL: "M4 4v16M9 6h11M9 10h8M9 14h11M9 18h8", indentR: "M20 4v16M4 6h11M7 10h8M4 14h11M7 18h8", firstLine: "M10 6h10M4 11h16M4 15h16M4 19h11M4 3.500v5M4 6h3", before: "M4 12h16M4 16h16M4 20h11M12 9V3M12 9l-2.500-2.500M12 9l2.500-2.500", after: "M4 4h16M4 8h16M4 12h11M12 15v6M12 15l-2.500 2.500M12 15l2.500 2.500", textC: "M4 6h16M7 10h10M4 14h16M7 18h10", textR: "M4 6h16M10 10h10M4 14h16M10 18h10", bold: "M7 4h6a4 4 0 0 1 0 8H7zM7 12h7a4 4 0 0 1 0 8H7z", italic: "M10 4h8M6 20h8M14.500 4l-5 16", flipH: "M12 3v18M9 7L3 17h6zM15 7l6 10h-6z", flipV: "M3 12h18M7 9L17 3v6zM7 15l10 6v-6z",
  sun: "M12 8a4 4 0 1 0 .01 0zM12 2.500v2M12 19.500v2M2.500 12h2M19.500 12h2M5.300 5.300l1.400 1.400M17.300 17.300l1.400 1.400M5.300 18.700l1.400-1.400M17.300 6.700l1.400-1.400", levels: "M3 18h18M5 18v-4M8 18v-8M11 18V6M14 18V9M17 18v-6M20 18v-2", curves: "M4 4h16v16H4zM4 20c8 0 8-16 16-16", exposure: "M4 4h16v16H4zM4 20L20 4M7 8h4M9 6v4M14 16h4", vibrance: "M4 6h16l-8 14z", hue: "M3 5h18v5H3zM3 14h18v5H3zM8 5v5M14 5v5M12 14v5", balance: "M12 4v16M8 20h8M5 7h14M5 7l-2.500 6h5zM19 7l-2.500 6h5z", bw: "M4 5h16v14H4zM12 5v14M15 8v8M17.500 8v8", photo: "M4 7h4l1.500-2h5L16 7h4v12H4zM12 9.500a3.500 3.500 0 1 0 .01 0", posterize: "M4 4h16v16H4zM4 16l12-12M4 10l6-6M10 20L20 10", threshold: "M4 4h16v16H4zM4 20h5V9h6v11", selective: "M4 4h16v16H4zM4 4l16 16M20 4L4 20", invert: "M4 4h16v16H4zM12 4a8 8 0 0 0 0 16",
  undo: "M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3", redo: "M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3", folder: "M3 6h6l2 2h10v11H3z", home: "M4 11l8-7 8 7M6 10v10h12V10M10 20v-6h4v6", theme: "M12 3a9 9 0 1 0 .01 0zM12 3v18a9 9 0 0 0 0-18", plus: "M12 5v14M5 12h14", x: "M6 6l12 12M18 6L6 18",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 .01 0", noeye: "M4 4l16 16M9.500 5.300A10 10 0 0 1 12 5c6 0 10 7 10 7a17 17 0 0 1-3 3.700M6.300 6.800A17 17 0 0 0 2 12s4 7 10 7a10 10 0 0 0 5-1.400", lock: "M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3", open: "M6 11h12v9H6zM8.500 11V7a3.500 3.500 0 0 1 6.800-1",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5", panels: "M4 5h16v14H4zM8 5v14M15 5v14", copy: "M9 9h11v11H9zM5 15H4V4h11v1", group: "M3 6h6l2 2h10v11H3zM8 13h8", mask: "M3 5h18v14H3zM12 9a3 3 0 1 0 .01 0", adjust: "M12 4a8 8 0 1 0 .01 0zM12 4v16M12 9l6-2M12 13h7.500M12 17l5 .5", merge: "M12 3v10M8 9l4 4 4-4M4 17h16M4 21h16", more: "M5 12h.01M12 12h.01M19 12h.01",
  chevron: "M9 6l6 6-6 6", clip: "M8 4v9a3 3 0 0 0 3 3h7M15 13l3 3-3 3", picture: "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.500 8.500h.01", size: "M4 9V4h5M20 15v5h-5M4 4l6 6M20 20l-6-6", swap: "M7 4L4 7l3 3M4 7h12M17 14l3 3-3 3M20 17H8", check: "M5 12l5 5L20 7", fit: "M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5", turn: "M20 4v5h-5M20 9a8 8 0 1 0 1 6", select: "M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4",
};
export function icon(name) { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"), p = document.createElementNS(s.namespaceURI, "path"); s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true"); p.setAttribute("d", PATHS[name]); s.append(p); return s; }
/** `word`: a short name, for people who chose words instead of icons. */
export const button = (name, title, onclick, more = {}, word) => el("button", { type: "button", class: "icon" + (word ? " named" : ""), title, "aria-label": title, onclick, ...more }, icon(name), word && el("span", {}, word));

let timer;
export function say(text, action, work) {
  $("toast").replaceChildren(text, ...(action ? [el("button", { type: "button", class: "text", onclick: () => { $("toast").hidden = true; work(); } }, action)] : []));
  $("toast").hidden = false; clearTimeout(timer); timer = setTimeout(() => { $("toast").hidden = true; }, action ? 9000 : 4500);
}

/** Show a window. `build(close)` returns its contents. Resolves with what close was given. It moves by its title, so the picture behind it can be seen. */
export function dialog(title, build, more = {}) {
  return new Promise(done => {
    const box = el("dialog", { class: "glass " + (more.class || ""), "aria-label": title }), close = value => { box.returnValue = ""; box.answer = value; box.close(); }, head = el("header", {}, el("h2", {}, title), button("x", "Close", () => close()));
    box.append(head, el("div", { class: "body" }, build(close)));
    let from = null;
    head.addEventListener("pointerdown", e => { if (e.target.closest("button")) return; const r = box.getBoundingClientRect(); from = [e.clientX - r.left, e.clientY - r.top]; head.setPointerCapture(e.pointerId); });
    head.addEventListener("pointermove", e => { if (from) Object.assign(box.style, { margin: 0, left: Math.max(60 - box.offsetWidth, Math.min(innerWidth - 60, e.clientX - from[0])) + "px", top: Math.max(0, Math.min(innerHeight - 40, e.clientY - from[1])) + "px" }); });
    head.addEventListener("pointerup", () => { from = null; });
    box.addEventListener("keydown", e => { if (e.key === "Enter" && e.target.matches("input:not([type=checkbox]), select")) { e.preventDefault(); e.target.blur(); box.querySelector(".primary")?.click(); } });
    box.addEventListener("close", () => { box.remove(); done(box.answer); });
    document.body.append(box); box.showModal(); (box.querySelector("[autofocus]") || box.querySelector(".body input, .body select"))?.focus();
    if (document.activeElement?.matches("input[type=number]")) document.activeElement.select();
  });
}
/** The row at the end of a window. */
export const oks = (close, yes = "OK", ...left) => el("div", { class: "row end" }, ...left, el("span", { class: "gap" }), el("button", { type: "button", class: "plain", onclick: () => close(false) }, "Cancel"), el("button", { type: "button", class: "primary", onclick: () => close(true) }, yes));
export const ask = (title, text, yes) => dialog(title, close => [el("p", {}, text), el("div", { class: "row end" }, el("button", { type: "button", class: "plain", onclick: () => close(false) }, "Cancel"), el("button", { type: "button", class: "primary", autofocus: true, onclick: () => close(true) }, yes))]);

/** A short field: name, number, and a slider that opens below while it is in use. The name can be dragged left and right.
    `code`: how the value is written and read, { text, read, step }, from units.js. */
export function mini(label, [least, most, usual, step = 1, unit = ""], value, live, done, code) {
  const box = el("input", { type: "text", inputmode: "decimal", "aria-label": label }), name = el("span", { class: "scrub" }, label), out = el("div", { class: "mini" + (code ? " length" : "") }, name, box);
  let now = value, over = null;
  const text = v => code ? code.text(v) : String(Math.round(v * 100) / 100) + unit, set = (v, how) => { now = Math.min(most, Math.max(least, code ? v : Math.round(v / step) * step)); box.value = text(now); over?.show(now); how?.(now); };
  box.value = text(value);
  const shut = () => { over?.remove(); over = null; };
  const open = () => { if (over || box.disabled) return; const r = box.getBoundingClientRect(), s = slider(label + ", slider", [least, most, usual, step], now, v => { now = v; box.value = text(v); live(v); }, v => { now = v; done?.(v); });
    over = Object.assign(el("div", { class: "drop glass" }, s.querySelector("input[type=range]")), { show: s.show }); over.addEventListener("pointerdown", e => { if (e.target === over) e.preventDefault(); }); document.body.append(over); over.style.left = Math.max(6, Math.min(innerWidth - 186, r.left - 60)) + "px"; over.style.top = (r.bottom + 44 < innerHeight ? r.bottom + 4 : r.top - 40) + "px"; };
  const by = () => code ? code.step() : step, read = () => { if (code && box.value === text(now)) return; const v = code ? code.read(box.value) ?? NaN : unit === " px" ? pixelsOf(box.value) : parseFloat(box.value.replace(",", ".")); if (Number.isFinite(v) && v !== now) { set(v, live); done?.(now); } else box.value = text(now); };
  box.addEventListener("focus", () => { box.select(); open(); }); box.addEventListener("click", open); box.addEventListener("change", read);
  box.addEventListener("blur", e => { read(); if (!over?.contains(e.relatedTarget)) shut(); else over.addEventListener("focusout", f => { if (f.relatedTarget !== box) shut(); }); });
  box.addEventListener("keydown", e => { const d = { ArrowUp: 1, ArrowDown: -1 }[e.key]; if (d) { e.preventDefault(); set(now + d * by() * (e.shiftKey ? 10 : 1), live); done?.(now); } if (e.key === "Enter") { read(); box.blur(); } if (e.key === "Escape") { box.value = text(now); box.blur(); } if (d || ["Enter", "Escape"].includes(e.key)) e.stopPropagation(); });
  let from = null; name.addEventListener("pointerdown", e => { from = [e.clientX, now]; name.setPointerCapture(e.pointerId); }); name.addEventListener("pointermove", e => { if (from) set(from[1] + (e.clientX - from[0]) * by(), live); }); name.addEventListener("pointerup", () => { if (from && now !== from[1]) done?.(now); from = null; });
  return Object.assign(out, { show: v => { now = v; box.value = text(v); } });
}

/** An icon and a field for a number or a word, as in Photoshop's Character panel. The icon can be dragged, arrows step, Shift steps by ten, and the list offers usual values.
    `value` is a number, a word of the list, or null when the chosen things differ. `from` returns the number to start with when there is none. */
export function combo(sign, label, { least, most, step = 1, unit = "", list = [], from }, value, live, done, back) {
  const box = el("input", { type: "text", "aria-label": label, autocomplete: "off", spellcheck: "false" }), name = el("span", { class: "scrub", title: label }, icon(sign)), words = list.filter(v => typeof v === "string"), out = el("div", { class: "combo" }, name, box);
  let now = value, said; const text = (v = now) => v === null || v === undefined ? "" : typeof v === "string" ? v === now && said || v : Math.round(v * 100) / 100 + unit, limit = v => Math.min(most, Math.max(least, Math.round(v * 100) / 100)), base = () => typeof now === "number" ? now : from?.() ?? 0;
  const set = v => { said = undefined; now = typeof v === "string" ? v : limit(v); box.value = text(); live(now); };
  const read = () => { if (box.value === text()) return; const typed = box.value.trim(), word = typed && words.find(w => w.toLowerCase().startsWith(typed.toLowerCase())), v = parseFloat(typed.replace(",", ".")); if (word) { set(word); done?.(); } else if (Number.isFinite(v)) { set(v); done?.(); } else box.value = text(); };
  if (list.length) out.append(button("down", label + ", list", e => { const r = e.currentTarget.getBoundingClientRect(); menu({ x: r.left - 70, y: r.bottom + 2 }, list.map(v => [typeof v === "string" ? v : v + unit, () => { set(v); done?.(); back?.(); }, "", true, v === now])); }, { class: "icon small", tabindex: -1 }));
  box.addEventListener("focus", () => box.select()); box.addEventListener("change", read);
  box.addEventListener("keydown", e => { const d = { ArrowUp: 1, ArrowDown: -1 }[e.key]; if (d) { e.preventDefault(); const v = parseFloat(box.value.replace(",", ".")); set((Number.isFinite(v) ? v : base()) + d * step * (e.shiftKey ? 10 : 1)); done?.(); box.select(); } if (e.key === "Enter") { e.preventDefault(); read(); box.blur(); back?.(); } if (e.key === "Escape") { box.value = text(); box.blur(); back?.(); } if (d || ["Enter", "Escape"].includes(e.key)) e.stopPropagation(); });
  let grip = null; name.addEventListener("pointerdown", e => { e.preventDefault(); grip = [e.clientX, base(), false]; name.setPointerCapture(e.pointerId); }); name.addEventListener("mousedown", e => e.preventDefault()); name.addEventListener("pointermove", e => { if (!grip || !grip[2] && Math.abs(e.clientX - grip[0]) < 2) return; grip[2] = true; set(grip[1] + Math.round((e.clientX - grip[0]) / 2) * step * (e.shiftKey ? 10 : 1)); }); for (const end of ["pointerup", "pointercancel"]) name.addEventListener(end, () => { if (grip?.[2]) done?.(); grip = null; });
  box.value = text(); return Object.assign(out, { show: (v, words) => { const typing = document.activeElement === box && box.value !== text(); now = v; said = words; if (!typing) { const all = document.activeElement === box, t = text(); if (box.value !== t) { box.value = t; if (all) box.select(); } } } });
}

/** A slider with a number that can also be typed. `live` while it moves, `done` afterwards. Double click brings the start value back. */
export function slider(label, [least, most, usual, step = 1, unit = ""], value, live, done, track) {
  const range = el("input", { type: "range", min: least, max: most, step, "aria-label": label }), box = el("input", { type: "number", min: least, max: most, step, "aria-label": label + ", number" });
  // for sizes, the lower half of the way goes to the small numbers
  const bent = least > 0 && most / least > 100, there = v => bent ? least + (most - least) * ((v - least) / (most - least)) ** (1 / 2.4) : v, back = v => bent ? Math.round((least + (most - least) * ((v - least) / (most - least)) ** 2.4) / step) * step : v;
  if (bent) range.step = "any";
  const show = v => { range.value = there(v); box.value = Math.round(v * 100) / 100; };
  show(value); if (track) range.style.setProperty("--t", track);
  range.addEventListener("input", () => { const v = back(+range.value); box.value = Math.round(v * 100) / 100; live(v); }); range.addEventListener("change", () => done?.(+box.value));
  range.addEventListener("dblclick", () => { show(usual); live(usual); done?.(usual); });
  box.addEventListener("change", () => { const v = Math.min(most, Math.max(least, +box.value || 0)); show(v); live(v); done?.(v); });
  return Object.assign(el("div", { class: "slider" }, el("span", {}, label), el("label", {}, box, unit && el("i", {}, unit.trim())), range), { show });
}
export const choice = (options, value, onpick, label) => el("div", { class: "tabs", role: "group", "aria-label": label }, Object.entries(options).map(([key, name]) => el("button", { type: "button", "aria-pressed": String(key === value), onclick: e => { for (const b of e.currentTarget.parentNode.children) b.setAttribute("aria-pressed", String(b === e.currentTarget)); onpick(key); }, ...(Array.isArray(name) ? { class: "icon small", title: name[1], "aria-label": name[1] } : {}) }, Array.isArray(name) ? icon(name[0]) : name)));
export const toggle = (label, on, onpick, small) => el("label", { class: "switch" }, el("input", { type: "checkbox", ...(on ? { checked: true } : {}), onchange: e => onpick(e.target.checked) }), el("i"), el("span", {}, label, small && el("small", {}, small)));
export const check = (label, on, onpick, title) => el("label", { class: "check", title }, el("input", { type: "checkbox", ...(on ? { checked: true } : {}), onchange: e => onpick(e.target.checked) }), el("span", {}, label));
export const pull = (options, value, onpick, label) => { const s = el("select", { "aria-label": label, onchange: () => onpick(s.value) }, options.map(o => Array.isArray(o) ? el("option", { value: o[0] }, o[1]) : o)); s.value = value; return s; };
export const hex = c => "#" + [c.r, c.g, c.b].map(v => Math.round(v).toString(16).padStart(2, "0")).join("");
export const unhex = h => ({ r: parseInt(h.slice(1, 3), 16), g: parseInt(h.slice(3, 5), 16), b: parseInt(h.slice(5, 7), 16) });

/* ---------- menus ----------
   An entry: [name, work, hint, possible, ticked]. `work` may be a list of entries, which opens to the side. null draws a line, undefined is left out. */
const lists = []; // the open menu and the ones to its side
export const shutMenu = (from = 0) => { for (const box of lists.splice(from)) box.remove(); if (!from) { bar?.querySelector("[aria-expanded=true]")?.setAttribute("aria-expanded", "false"); document.dispatchEvent(new Event("menu-shut")); } };
function sheet(items, depth) {
  const box = el("div", { class: "menu glass", role: "menu" }, items.filter(i => i !== undefined).map(i => {
    if (!i) return el("hr");
    const [name, work, hint, can, on] = i, more = Array.isArray(work), b = el("button", { type: "button", role: on === undefined ? "menuitem" : "menuitemcheckbox", disabled: can === false, ...(on === undefined ? {} : { "aria-checked": String(!!on) }), ...(more ? { "aria-haspopup": "menu" } : {}) }, el("i", {}, on && icon("check")), el("span", {}, name), more ? icon("chevron") : el("kbd", {}, hint || ""));
    const side = focus => { shutMenu(depth + 1); if (!more || b.disabled) return; const next = sheet(work, depth + 1), r = b.getBoundingClientRect(); lay(next, r.right - 2, r.top - 5, r.left + 2); if (focus) next.querySelector("button")?.focus({ preventScroll: true }); };
    b.addEventListener("pointerenter", () => { b.focus({ preventScroll: true }); side(); }); b.addEventListener("click", () => { if (more) return side(true); shutMenu(); work(); }); b.side = more ? side : null; return b;
  }));
  lists[depth] = box; document.body.append(box); return box;
}
function lay(box, x, y, other) { const w = box.offsetWidth, h = box.offsetHeight; if (x + w > innerWidth - 4) x = other === undefined ? innerWidth - w - 4 : other - w; box.style.left = Math.max(4, x) + "px"; box.style.top = Math.max(4, Math.min(innerHeight - h - 4, y)) + "px"; }
export function menu(at, items, keep) {
  shutMenu(); const box = sheet(items, 0), r = at.getBoundingClientRect ? at.getBoundingClientRect() : { left: at.x, right: at.x, top: at.y, bottom: at.y };
  lay(box, r.left, r.bottom + box.offsetHeight + 4 < innerHeight ? r.bottom + 1 : r.top - box.offsetHeight - 1); if (!keep) box.querySelector("button:not(:disabled)")?.focus({ preventScroll: true });
}
/** The line of menus on top. menus: { File: () => entries }. */
let bar = null;
export function menubar(place, menus) {
  bar = place; const open = b => { const items = menus[b.textContent](); menu(b, items, true); b.setAttribute("aria-expanded", "true"); };
  place.append(...Object.keys(menus).map(name => { const b = el("button", { type: "button", role: "menuitem", "aria-haspopup": "menu", "aria-expanded": "false" }, name); b.addEventListener("pointerdown", e => { e.stopPropagation(); if (b.getAttribute("aria-expanded") === "true") shutMenu(); else open(b); }); b.addEventListener("pointerenter", () => { if (place.querySelector("[aria-expanded=true]") && b.getAttribute("aria-expanded") !== "true") open(b); }); b.addEventListener("click", e => { if (!e.detail) { open(b); lists[0]?.querySelector("button")?.focus(); } }); return b; }));
}
addEventListener("pointerdown", e => { if (lists.length && !e.target.closest?.(".menu, #menus")) shutMenu(); }, true);
addEventListener("blur", () => { if (lists.length) shutMenu(); });
addEventListener("keydown", e => {
  if (!lists.length) return;
  const at = document.activeElement, depth = Math.max(0, lists.findIndex(l => l.contains(at))), all = [...lists[depth].querySelectorAll("button:not(:disabled)")], i = all.indexOf(at), step = d => { const line = bar && [...bar.children], k = line?.findIndex(b => b.getAttribute("aria-expanded") === "true"); if (k >= 0) { line[(k + d + line.length) % line.length].dispatchEvent(new PointerEvent("pointerenter")); lists[0]?.querySelector("button:not(:disabled)")?.focus(); } };
  if (e.key === "Escape") shutMenu(); else if (e.key === "ArrowDown") all[(i + 1) % all.length]?.focus(); else if (e.key === "ArrowUp") all[(i - 1 + all.length) % all.length]?.focus();
  else if (e.key === "ArrowRight") at.side ? at.side(true) : step(1); else if (e.key === "ArrowLeft") { if (depth) { const back = lists[depth - 1].querySelector(":focus, [aria-haspopup]:hover"); shutMenu(depth); (back || lists[depth - 1].querySelector("button")).focus(); } else step(-1); } else if (["Enter", " "].includes(e.key) && i >= 0) at.click(); else return;
  e.preventDefault(); e.stopPropagation();
}, true);
