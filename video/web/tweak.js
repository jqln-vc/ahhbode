"use strict";
/* The person's own version of the editor. Loaded first, so it also notices when another file is broken. */
let broken = "", again = false;
const tellServer = async error => again || fetch("/api/tweak", { method: "POST", body: JSON.stringify({ do: "loaded", error }) }).catch(() => {});
/* A file of the page that did not arrive: load the page once more, and say so only when that did not help. */
addEventListener("error", e => {
  if (e.target.tagName !== "SCRIPT" || broken) return;
  const file = e.target.src.split("/").pop();
  if (sessionStorage.again) { broken = `${file} could not be loaded`; return tellServer(broken); }
  sessionStorage.again = file; again = true; location.reload();
}, true);
addEventListener("error", e => { if (e.message && !broken) { broken = `${e.message} (${(e.filename || "").split("/").pop()}:${e.lineno})`; tellServer(broken); } });
addEventListener("unhandledrejection", e => { if (!broken) { broken = String(e.reason?.stack || e.reason); tellServer(broken); } });

/** Say it at once, because a half-loaded editor may not be able to save. */
const incomplete = () => dialog("A part of the editor did not open", `Please close this window and get the newest version before you edit. Your saved projects are not touched.\n\n${broken}`, null, choice("discard", "Close", () => $("dialog").close()));
/** The page has opened. The first moments count too, because pictures and layers are still being drawn. */
async function opened(error) {
  if (again) return;
  if (error) { broken ||= String(error.stack || error); await tellServer(broken); return incomplete(); }
  await new Promise(r => setTimeout(r, 1200)); if (broken) return incomplete();
  await tellServer(""); sessionStorage.removeItem("again");
  const now = await api("tweak", {}); if (!now.on) return;
  const button = el("button", { className: "text", id: "tweak", textContent: "Change the editor itself", title: "Your Claude can change how this program looks and works" });
  button.onclick = () => tweakSheet().catch(e => toast(e.message)); $("ask").append(button);
  if (now.notice) { await api("tweak", { do: "read" }); dialog("The editor went back", now.notice, null, choice("primary", "Continue", () => $("dialog").close())); }
  else if (now.newer && localStorage.newerSeen !== now.use) { localStorage.newerSeen = now.use; toast("A newer editor was installed. Open the Claude tab, then \"Change the editor itself\"."); }
}

async function tweakSheet() {
  const now = await api("tweak", {}), close = () => $("sheet").close();
  const wish = el("textarea", { rows: 4, maxLength: 4000, placeholder: "For example: make the timeline taller, or add a button that jumps to the next cut", ariaLabel: "The change you want" });
  const past = [{ id: null, title: "As it was installed" }, ...now.made.map(m => ({ id: m.id, title: m.wishes.at(-1), when: m.when }))].reverse();
  const row = v => el("div", { className: "version" }, el("span", {}, v.title, ...(v.when ? [el("small", { textContent: new Date(v.when * 1000).toLocaleString() })] : [])),
    v.id === now.use ? el("small", { textContent: "In use" }) : choice("discard", "Use this", () => useVersion(v.id).catch(e => toast(e.message))));
  $("sheet").replaceChildren(el("h2", { textContent: "Change the editor itself" }),
    el("p", { textContent: "Describe in your own words what should look or work differently. Your Claude changes a copy, the editor checks it, and you can always go back. Your projects and recordings are not touched. This uses more tokens than an edit in the chat." }),
    ...(now.newer ? [el("p", { textContent: "A newer editor was installed. You are still using your own version. Use \"As it was installed\" for the new one, or let Claude repeat your changes on it." }),
      choice("discard", "Repeat my changes on the new editor", () => makeChange("", true))] : []),
    wish, el("div", { className: "row" }, choice("discard", "Close", close), choice("primary", "Ask Claude", () => wish.value.trim() ? makeChange(wish.value.trim()) : wish.focus())),
    ...(now.made.length ? [el("h3", { textContent: "Versions" }), ...past.map(row)] : []));
  if (!$("sheet").open) $("sheet").showModal();
}
async function makeChange(wish, fresh = false) {
  const done = (title, text, ...more) => dialog(title, text, null, choice("discard", "Close", () => $("dialog").close()), ...more);
  $("sheet").close();
  try {
    const claude = await api("claude", {}); if (!claude.signed_in) return setUpClaude();
    dialog("Claude is changing a copy of the editor", "This can take several minutes. The editor you are using stays as it is.", 0);
    const made = await follow(await api("tweak", { do: "make", wish, fresh }), p => $("dBar").style.width = p * 100 + "%"), note = `\n\n${used(made.usage)}`; meter();
    if (!made.changed) return done("Nothing was changed", made.said + note);
    done("Your change is ready", made.said + note, choice("primary", "Use it now", () => useVersion(made.id).catch(e => done("Not yet", e.message))));
  } catch (e) { done("The change was not made", e.message); }
}
/** The server starts again with the other version, then the page opens again. The project is saved all the time. */
async function useVersion(id) {
  const { run } = await api("tweak", {}); await api("tweak", { do: "use", id });
  if ($("sheet").open) $("sheet").close(); dialog("Starting the editor again", "This takes a few seconds.", null);
  for (let i = 0; i < 120; i++) { await new Promise(r => setTimeout(r, 500)); try { if ((await api("tweak", {})).run !== run) break; } catch { /* not there yet */ } }
  location.reload();
}
