/* Small parts of the screen that every panel uses. */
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

/** Show a window. `build(close)` returns its contents. Resolves with what close was given. */
export function dialog(title, build, more = {}) {
  return new Promise(done => {
    const box = el("dialog", { class: "glass " + (more.class || ""), "aria-label": title }), close = value => { box.returnValue = ""; box.answer = value; box.close(); };
    box.append(el("header", {}, el("h2", {}, title), button("x", "Close", () => close())), el("div", { class: "body" }, build(close)));
    box.addEventListener("close", () => { box.remove(); done(box.answer); });
    if (!more.stay) box.addEventListener("pointerdown", e => { if (e.target === box) { const r = box.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close(); } });
    document.body.append(box); box.showModal(); box.querySelector("[autofocus]")?.focus();
  });
}
export const ask = (title, text, yes) => dialog(title, close => [el("p", {}, text), el("div", { class: "row end" }, el("button", { type: "button", class: "plain", onclick: () => close(false) }, "Cancel"), el("button", { type: "button", class: "primary", autofocus: true, onclick: () => close(true) }, yes))]);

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
export const choice = (options, value, onpick, label) => el("div", { class: "tabs", role: "group", "aria-label": label }, Object.entries(options).map(([key, name]) => el("button", { type: "button", "aria-pressed": String(key === value), onclick: e => { for (const b of e.currentTarget.parentNode.children) b.setAttribute("aria-pressed", String(b === e.currentTarget)); onpick(key); } }, name)));
export const toggle = (label, on, onpick, small) => el("label", { class: "switch" }, el("input", { type: "checkbox", ...(on ? { checked: true } : {}), onchange: e => onpick(e.target.checked) }), el("i"), el("span", {}, label, small && el("small", {}, small)));
export const pull = (options, value, onpick, label) => { const s = el("select", { "aria-label": label, onchange: () => onpick(s.value) }, options.map(o => Array.isArray(o) ? el("option", { value: o[0] }, o[1]) : o)); s.value = value; return s; };
export const swatch = (label, value, live, done) => el("label", { class: "swatch" }, el("input", { type: "color", value, "aria-label": label, oninput: e => live(e.target.value), onchange: e => done?.(e.target.value) }), el("span", {}, label));
export const hex = c => "#" + [c.r, c.g, c.b].map(v => Math.round(v).toString(16).padStart(2, "0")).join("");
export const unhex = h => ({ r: parseInt(h.slice(1, 3), 16), g: parseInt(h.slice(3, 5), 16), b: parseInt(h.slice(5, 7), 16) });

/** A small list of actions at a button. [name, work, hint] or null for a line. */
export function menu(at, items) {
  document.querySelector(".menu")?.remove();
  const box = el("div", { class: "menu glass", role: "menu" }, items.filter(i => i !== undefined).map(i => i ? el("button", { type: "button", role: "menuitem", disabled: i[3] === false, onclick: () => { box.remove(); i[1](); } }, i[0], i[2] && el("kbd", {}, i[2])) : el("hr")));
  document.body.append(box);
  const r = at.getBoundingClientRect ? at.getBoundingClientRect() : { left: at.x, right: at.x, top: at.y, bottom: at.y }, w = box.offsetWidth, h = box.offsetHeight;
  box.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left)) + "px"; box.style.top = (r.bottom + h + 8 < innerHeight ? r.bottom + 6 : Math.max(8, r.top - h - 6)) + "px";
  box.querySelector("button")?.focus({ preventScroll: true });
}
addEventListener("pointerdown", e => { if (!e.target.closest?.(".menu")) document.querySelector(".menu")?.remove(); }, true);
addEventListener("keydown", e => {
  const box = document.querySelector(".menu"); if (!box) return;
  const all = [...box.querySelectorAll("button:not(:disabled)")], i = all.indexOf(document.activeElement);
  if (e.key === "Escape") box.remove(); else if (e.key === "ArrowDown") all[(i + 1) % all.length].focus(); else if (e.key === "ArrowUp") all[(i - 1 + all.length) % all.length].focus(); else return;
  e.preventDefault(); e.stopPropagation();
}, true);
