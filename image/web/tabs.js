/* The open pictures: the row of tabs, the quick change with Ctrl+Tab, and the window with all of them. */
import { opened, here, docOf, show, active, changed } from "./model.js";
import { picture } from "./render.js";
import { view, squares } from "./view.js";
import { SHORT, MODES, close, loose, touch, create, choose } from "./files.js";
import { $, el, icon, button, dialog, menu, shutMenu } from "./ui.js";

/* ---------- small pictures, drawn again only after a change ---------- */
const BIG = 320, TINY = 40, made = new WeakMap(); // entry -> { big, tiny, key }
const keyOf = doc => [doc.version, doc.mode, doc.width, doc.height].join();
const sheet = (w, h, from) => { const c = el("canvas", { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) }); if (from) { const d = c.getContext("2d"); d.imageSmoothingQuality = "high"; d.drawImage(from, 0, 0, c.width, c.height); } return c; };
function smallOf(e, now) {
  let m = made.get(e); if (!m) made.set(e, m = { big: null, tiny: sheet(TINY, TINY), key: null });
  const doc = docOf(e), key = keyOf(doc); if (!now || m.key === key) return m;
  const long = Math.max(doc.width, doc.height), k = Math.min(1, BIG / long), t = Math.min(1, TINY / long);
  m.key = key; m.big = sheet(doc.width * k, doc.height * k); const d = m.big.getContext("2d"), { width: w, height: h } = m.big; // clear places are seen as in the window
  d.fillStyle = squares(d); d.fillRect(0, 0, w, h); try { d.drawImage(picture(doc, { scale: k, quick: true }), 0, 0, w, h); } catch (error) { console.warn(error); } // without it, only the squares
  const tiny = sheet(doc.width * t, doc.height * t, m.big); m.tiny.width = tiny.width; m.tiny.height = tiny.height; m.tiny.getContext("2d").drawImage(tiny, 0, 0); return m;
}
const face = e => { const { big } = smallOf(e, true); return sheet(big.width, big.height, big); };
document.addEventListener("leaving", () => { const m = made.get(here()); if (m) m.key = null; }); // a picture that is left is drawn once more
let later = 0;
/** One picture at a time and only when nothing else happens, so that work never waits for them. */
function refresh() { clearTimeout(later); later = setTimeout(() => { const e = opened.find(o => made.get(o)?.key !== keyOf(docOf(o))); if (e) { smallOf(e, true); refresh(); } }, 250); }

/* ---------- names ---------- */
/** Cuts a name in two: what it shares with another open picture, and what tells them apart. */
export function parts(name, others) {
  let same = 0; for (const o of others) { let i = 0; while (i < name.length && name[i] === o[i]) i++; same = Math.max(same, i); }
  let cut = 0; for (let i = 1; i <= Math.min(same, name.length - 8); i++) if (/[\s_]/.test(name[i - 1])) cut = i;
  return cut < 6 ? ["", name] : [name.slice(0, cut), name.slice(cut)];
}
const partsOf = e => parts(docOf(e).name, opened.filter(o => o !== e).map(o => docOf(o).name));
const nameOf = e => { const [head, tail] = partsOf(e); return el("span", { class: "name" }, head && el("span", { class: "alike" }, head), el("span", { class: "own" }, tail)); };
const zoomOf = e => Math.round((e === here() ? view.zoom : e.view?.zoom || 1) * view.dpr * 1000) / 10;
const facts = e => { const d = docOf(e); return `${d.width} × ${d.height}, ${MODES[d.mode] || "RGB"}`; };
const UNSAVED = "Kept in this app, not yet saved as a file";

/* ---------- the row ---------- */
export function tabs() {
  $("tabs").replaceChildren(...opened.map(e => {
    const doc = docOf(e), on = e === here(), top = on ? active()?.name : null;
    return el("div", { class: "doc" + (on ? " on" : "") },
      el("button", { type: "button", role: "tab", "aria-selected": String(on), "aria-label": doc.name, title: `${doc.name}\n${facts(e)}, ${zoomOf(e)}%${loose(e) ? "\n" + UNSAVED : ""}`, onclick: () => show(e), ondblclick: () => rename(e) },
        smallOf(e).tiny, nameOf(e), el("span", { class: "rest" }, ` @ ${zoomOf(e)}% (`, top && el("span", { class: "top" }, top + ", "), `${SHORT[doc.mode]}/8)`), loose(e) && el("span", { class: "star" }, " *")),
      button("x", `Close ${doc.name}`, () => close(e), { class: "icon small" }));
  }));
  $("allTabs").hidden = opened.length < 2; $("allTabs").replaceChildren(String(opened.length), icon("down")); $("allTabs").setAttribute("aria-label", `All ${opened.length} open pictures`);
  squeeze(); $("tabs").querySelector(".on")?.scrollIntoView({ block: "nearest", inline: "nearest" }); refresh();
}
/** Too little room: the tabs get narrower, and only what tells the names apart stays. */
function squeeze() { const row = $("tabs"); row.classList.remove("tight"); if (row.scrollWidth > row.clientWidth) row.classList.add("tight"); }
new ResizeObserver(squeeze).observe($("tabrow"));

const entryAt = target => { const tab = target.closest?.(".doc"); return tab ? opened[[...$("tabs").children].indexOf(tab)] : null; };
$("tabs").addEventListener("wheel", e => { e.preventDefault(); $("tabs").scrollLeft += e.deltaX || e.deltaY; }, { passive: false });
$("tabs").addEventListener("auxclick", e => { const entry = entryAt(e.target); if (e.button === 1 && entry) close(entry); });
$("tabs").addEventListener("contextmenu", e => {
  e.preventDefault(); const entry = entryAt(e.target); if (!entry) return;
  menu({ x: e.clientX, y: e.clientY }, [["Close", () => close(entry)], ["Close Others", () => closeAll(entry), "", opened.length > 1], ["Close All", () => closeAll()], null, ["Rename...", () => rename(entry)], null, ["New...", () => create()], ["Open...", () => choose()]]);
});
export async function closeAll(but) { for (const e of [...opened]) if (e !== but) await close(e); }
/* A tab is moved by dragging it over its neighbor. */
let held = null;
$("tabs").addEventListener("pointerdown", e => { const entry = entryAt(e.target); if (!e.button && entry && !e.target.closest(".small")) held = { entry, x: e.clientX, moving: false }; });
addEventListener("pointermove", e => {
  if (!held) return; if (!e.buttons) { held = null; return; } if (!held.moving && Math.abs(e.clientX - held.x) < 6) return; held.moving = true;
  const at = opened.indexOf(held.entry), all = [...$("tabs").children], middle = i => { const r = all[i].getBoundingClientRect(); return r.left + r.width / 2; };
  let to = at; if (to > 0 && e.clientX < middle(to - 1)) to--; else if (to < all.length - 1 && e.clientX > middle(to + 1)) to++;
  if (at < 0) { held = null; return; } if (to !== at) { opened.splice(to, 0, opened.splice(at, 1)[0]); tabs(); }
});
addEventListener("pointerup", () => { held = null; });

async function rename(e) {
  const input = el("input", { value: docOf(e).name, "aria-label": "Name", class: "long", autofocus: true }), good = await dialog("Rename", close => [input, el("div", { class: "row end" }, el("button", { type: "button", class: "plain", onclick: () => close(false) }, "Cancel"), el("button", { type: "button", class: "primary", onclick: () => close(true) }, "OK"))], { class: "short" });
  if (good && input.value.trim()) { docOf(e).name = input.value.trim(); touch(e); changed("tabs"); }
}

/* ---------- Ctrl+Tab: while Ctrl is down all pictures are seen, letting go opens the chosen one ---------- */
const beside = (e, by) => opened[(opened.indexOf(e) + by + opened.length) % opened.length];
export function step(by) { if (opened.length > 1) show(beside(here(), by)); }
let quick = null; // { at, box }
const card = (e, on, onclick) => el("button", { type: "button", tabindex: -1, class: "card face" + (on ? " on" : ""), title: docOf(e).name, onclick }, face(e), nameOf(e), el("small", {}, facts(e)));
const mark = () => { for (const [i, c] of [...quick.box.children].entries()) { const on = opened[i] === quick.at; c.classList.toggle("on", on); if (on) c.scrollIntoView({ block: "nearest" }); } };
function finish(go) { if (!quick) return; const { at, box } = quick; quick = null; box.remove(); if (go && opened.includes(at)) show(at); }
addEventListener("keydown", e => {
  if (quick && e.key !== "Tab") {
    const by = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key]; e.preventDefault(); e.stopPropagation();
    if (by) { quick.at = beside(quick.at, by); mark(); } else if (e.key === "Escape") finish(false); return;
  }
  if (e.key !== "Tab" || !e.ctrlKey || e.altKey || document.querySelector("dialog[open]") || !$("wait").hidden) return;
  e.preventDefault(); e.stopPropagation(); if (opened.length < 2) return;
  if (!quick) { shutMenu(); quick = { at: here(), box: el("div", { id: "quick", class: "glass", "aria-hidden": "true" }, opened.map(o => card(o, false, () => { quick.at = o; finish(true); }))) }; document.body.append(quick.box); }
  quick.at = beside(quick.at, e.shiftKey ? -1 : 1); mark();
}, true);
addEventListener("keyup", e => { if (e.key === "Control") finish(true); }, true); addEventListener("blur", () => finish(false));

/* ---------- all of them in a window ---------- */
export function allOpen() {
  if (!opened.length) return;
  return dialog("Open pictures", shut => {
    let at = here(), seen = [];
    const find = el("input", { class: "long", placeholder: "Find by name", "aria-label": "Find by name", autofocus: true }), grid = el("div", { class: "cards open" });
    const go = e => { shut(); if (e) show(e); };
    const fill = () => {
      const words = find.value.toLowerCase().split(/\s+/).filter(Boolean); seen = opened.filter(e => words.every(w => docOf(e).name.toLowerCase().includes(w))); if (!seen.includes(at)) at = seen[0];
      grid.replaceChildren(...seen.map(e => el("div", { class: "card" + (e === at ? " on" : "") }, el("button", { type: "button", class: "face", title: docOf(e).name, "aria-label": docOf(e).name, onclick: () => go(e) }, face(e), nameOf(e), el("small", {}, facts(e)), loose(e) && el("small", { title: UNSAVED }, "Not saved as a file")),
        button("x", `Close ${docOf(e).name}`, async () => { await close(e); if (!opened.length) return shut(); fill(); find.focus(); }))));
      if (!seen.length) grid.append(el("p", {}, "No open picture has this name.")); grid.querySelector(".on")?.scrollIntoView({ block: "nearest" });
    };
    find.addEventListener("input", fill);
    find.addEventListener("keydown", e => {
      if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); if (at) go(at); return; }
      const wide = [...grid.children].filter(c => c.offsetTop === grid.firstElementChild.offsetTop).length, by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -wide, ArrowDown: wide }[e.key];
      if (!by || !seen.length) return; e.preventDefault(); const next = seen[seen.indexOf(at) + by]; if (next) { at = next; fill(); }
    });
    fill(); return [find, grid];
  }, { class: "wide" });
}
$("allTabs").onclick = allOpen;
