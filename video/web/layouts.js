"use strict";
/* Layouts: how the same panels and tools are arranged. "Studio" moves the tools into a strip at the left and the selection's tools into a bar
   on top, as in Photoshop and Illustrator. The buttons themselves are moved, so each exists once and works the same everywhere. */

const TOOLBAR = document.querySelector(".timeline .tools"), HOME = [...TOOLBAR.children];
/** Tools of the strip. A line separates the groups. */
const RAIL = [["add2", "more"], ["split", "cutLeft", "cutRight", "cut"], ["hush"], ["short", "poster"]];
const LAYOUTS = [...document.querySelectorAll(".layouts button")].map(b => b.dataset.layout);

function layout(name) {
  if (!LAYOUTS.includes(name)) name = "classic";
  const studio = name === "studio", main = document.querySelector("main"), left = $("left"), right = $("right");
  document.body.dataset.layout = name; localStorage.layout = name; showPanels(true);
  for (const b of document.querySelectorAll(".layouts button")) b.setAttribute("aria-pressed", b.dataset.layout === name);
  for (const id of ["options", "rail", "dock"]) $(id).hidden = !studio;
  TOOLBAR.append(...HOME); $("rail").replaceChildren(); main.prepend(left); main.append(right);
  if (studio) {
    $("rail").append(...RAIL.flatMap((ids, i) => [...(i ? [el("hr")] : []), ...ids.map($)]));
    $("options").append(...HOME.filter(b => b.classList.contains("part")), $("hint"), document.querySelector(".timeline .zoom")); $("dock").append(right, left);
  }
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

/** The bar on top in "Studio": what is selected, and what is most often done with it. */
function drawOptions() {
  $("icons").title = `Buttons: ${ICONS[chosen.icons]}. Click for the next`;
  if (document.body.dataset.layout !== "studio") return;
  const l = pickedLayer(), press = (id, text = $(id).textContent) => choice("text", text, () => $(id).click());
  $("chosenName").textContent = !segs.length ? "No video yet" : range ? "Selected part" : l ? laneName(l) : selected ? `Clip ${segs.findIndex(s => s.id === selected) + 1}` : "Whole film";
  $("quick").replaceChildren(...(!segs.length || range ? [] : l ? [choice("text", l.off ? "Switch on" : "Switch off", () => turnLayer(l)), press("cut", "Delete")] : [press("balance"), press("level"), press("silent"), press("reset")]));
}
