"use strict";
/* Projects: the window to start, open, copy, and remove them, and the sign that everything is saved.
   projects.py keeps the files. Opening another project loads the page again, so nothing of the old one stays behind. */

function showSaved(text) { $("savedText").textContent = text; $("saved").classList.toggle("bad", text === "Not saved"); }
$("saved").onclick = async () => { if (await saveNow()) toast("Saved. It also saves itself after every change, and your recordings are never changed."); };

const ago = when => {
  const s = Date.now() / 1000 - when, d = new Date(when * 1000), time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return s < 90 ? "Just now" : d.toDateString() === new Date().toDateString() ? `Today, ${time}` : s < 172800 && new Date(Date.now() - 864e5).toDateString() === d.toDateString() ? `Yesterday, ${time}` : d.toLocaleDateString();
};
async function changeProject(ask) {
  if (!await saveNow()) return;
  try { await api("projects", ask); $("sheet").close(); location.reload(); } catch (e) { toast(e.message); }
}
function projectCard(p, now) {
  const pic = el("i"), open = el("button", { className: "tile", title: now ? "This project is open" : "Open this project", onclick: () => now ? $("sheet").close() : changeProject({ do: "open", id: p.id }) }, pic,
    el("span", {}, el("b", { textContent: p.name }), el("small", { textContent: now ? "Open now" : ago(p.changed) }), el("small", { textContent: p.seconds ? `${clock(p.seconds)}${p.shorts ? `, ${p.shorts} short${p.shorts > 1 ? "s" : ""}` : ""}` : "Empty" })));
  if (p.picture) pic.style.backgroundImage = `url("/api/frame?m=${p.picture.m}&at=${p.picture.at.toFixed(1)}")`;
  return el("div", { className: "project" + (now ? " on" : "") }, open, el("div", { className: "row" },
    choice("text", "Copy", async () => { if (now && !await saveNow()) return; drawProjects(await api("projects", { do: "copy", id: p.id })); }), ...(now ? [] : [choice("text", "Remove", () => removeProject(p))])));
}
async function removeProject(p) {
  if (await confirmStep("Remove this project?", `"${p.name}" and its edits will be gone. The recordings and exported films stay on your computer.`, "Remove")) try { drawProjects(await api("projects", { do: "remove", id: p.id })); } catch (e) { toast(e.message); }
}
function drawProjects({ open, projects }) {
  const fresh = el("button", { className: "tile fresh", onclick: () => changeProject({ do: "new" }) }); fresh.innerHTML = '<i><svg><use href="#i-plus"/></svg></i>'; fresh.append(el("span", {}, el("b", { textContent: "New project" }), el("small", { textContent: "Start with an empty film" })));
  sheet("Projects", el("p", { textContent: "Each project keeps its own film, layers, and shorts. They are saved on this computer. Your recordings are never changed." }),
    el("div", { className: "tiles projects" }, el("div", { className: "project" }, fresh), ...projects.map(p => projectCard(p, p.id === open))));
}
async function openProjects() { pause(); if (await saveNow()) try { drawProjects(await api("projects", { do: "list" })); } catch (e) { toast(e.message); } }
$("projects").onclick = $("recent").onclick = openProjects;
/** On an empty start, point to the work from before. */
async function offerProjects() { try { const { projects, open } = await api("projects", { do: "list" }); $("recent").hidden = !projects.some(p => p.id !== open && p.seconds) || segs.length > 0; } catch { /* the Projects button is still there */ } }
