"use strict";
/* The Layers tab: everything that is in the film, from top to bottom. What lies over the video can be switched off and on. */

const MANY = 60; // clips shown at most, because removing silence can leave hundreds
/** What was changed on a clip, in words. */
function changesOf(s) {
  const color = COLOR.filter(([k]) => s.color[k]).map(([, name]) => name);
  return [...color, ...(s.volume === 0 ? ["Muted"] : s.volume !== 100 ? [`Volume ${s.volume}%`] : []), ...(s.denoise ? ["Cleaner voice"] : [])].join(", ");
}
function overviewRow(kind, name, notes, on, onpick, onturn) {
  const open = el("button", { className: "open", onclick: onpick }, el("i", { className: `dot is-${kind}` }), el("span", {}, el("b", { textContent: name }), ...notes.filter(Boolean).map(textContent => el("small", { textContent }))));
  return el("div", { className: "item" + (on === false ? " off" : "") }, open, ...(onturn ? [toggle(on, `Show ${name}`, onturn)] : []));
}
function drawOverview() {
  if ($("overview").hidden) return;
  if (!segs.length) return $("overview").replaceChildren(el("p", { className: "empty", textContent: "Everything you put into the film is listed here." }));
  const over = everywhere().slice().sort((a, b) => a.from - b.from).map(({ l, from, to }) => {
    const row = overviewRow(l.kind, laneName(l), [`${KINDS[l.kind]}, ${clock(from)} to ${clock(to)}`], !l.off, () => pickLayer(l), () => turnLayer(l)); row.classList.toggle("on", l.id === picked); return row;
  });
  if (subs.style) over.unshift(overviewRow("captions", "Captions", [`${CAPTIONS[subs.style]}, whole film`], !!subs.on, () => { picked = null; draw(); openTab("looks"); }, () => commit({ subs: { ...subs, on: !subs.on } })));
  let t = 0; const clips = segs.slice(0, MANY).map((s, i) => {
    const from = t; t += len(s);
    const row = overviewRow("clip", media[s.m].name, [`Clip ${i + 1}, ${clock(from)} to ${clock(t)}`, changesOf(s)], undefined, () => { pause(); selected = s.id; picked = range = null; seek(from); draw(); openTab("adjust"); }); row.classList.toggle("on", s.id === selected); return row;
  });
  $("overview").replaceChildren(el("h3", { textContent: "Over the video" }), ...(over.length ? over : [el("p", { className: "scope", textContent: "Nothing yet. \"Add\" above the timeline puts text, pictures, music, and more here." })]),
    el("h3", { textContent: "Video" }), ...clips, ...(segs.length > MANY ? [el("p", { className: "scope", textContent: `And ${segs.length - MANY} more clips on the timeline.` })] : []));
}
