"use strict";
/* Layouts: how the same panels and tools are arranged. Studio (studio.js) also moves buttons to other places. The buttons themselves are moved,
   so each exists once and works the same everywhere. */

const TOOLBAR = document.querySelector(".timeline .tools"), HOME = [...TOOLBAR.children];
const LAYOUTS = [...document.querySelectorAll(".layouts button")].map(b => b.dataset.layout);

function layout(name) {
  if (!LAYOUTS.includes(name)) name = "classic";
  const studio = name === "studio", main = document.querySelector("main"), left = $("left"), right = $("right");
  document.body.dataset.layout = name; localStorage.layout = name; showPanels(true);
  for (const b of document.querySelectorAll(".layouts button")) b.setAttribute("aria-pressed", b.dataset.layout === name);
  for (const id of ["options", "rail", "dock", "menus", "docline", "status"]) $(id).hidden = !studio;
  TOOLBAR.append(...HOME); leaveStudio(); main.prepend(left); main.append(right);
  if (studio) enterStudio();
  openTab({ script: "words", studio: "overview" }[name] || "clips"); draw();
}
document.querySelector(".layouts").onclick = e => { const b = e.target.closest("button"); if (b) layout(b.dataset.layout); };

/** Only the picture and the timeline, or everything again. */
function showPanels(on) {
  document.body.toggleAttribute("data-bare", !on); $("bare").setAttribute("aria-pressed", !on);
  const text = on ? "Hide the panels" : "Show the panels"; $("bare").title = `${text} (Ctrl+\\)`; $("bare").ariaLabel = text;
}
$("bare").onclick = () => { showPanels(document.body.hasAttribute("data-bare")); draw(); };

/** The next of the three ways to show buttons. The theme window has the same choice. */
$("icons").onclick = () => { const all = Object.keys(ICONS), next = all[(all.indexOf(chosen.icons) + 1) % all.length]; setLook({ icons: next }, $("themes").hidden); toast(ICONS[next]); };
