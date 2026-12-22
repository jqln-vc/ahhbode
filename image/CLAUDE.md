# Ahhbode Image

Read `MAP.md` first, then only the parts you need.

- The page does the work: plain JavaScript modules, no build step, no packages. `server.py` only hands out files and keeps projects. It uses Python's standard library.
- Change nothing outside this folder, except `../shared/files` (PSD, PDF, print colors). The vector app uses that too: run its tests as well.
- `server.py` must keep `Handler` and `busy()`. The start page needs them, and importing the file may start nothing.
- A canvas or an object that is in the history is never changed. Put a new one in its place, or undo breaks. Before painting: `own(node)`.
- After a change: `commit("What was done")`. While something is being dragged: `changed("live")`.
- The Studio layout must stay as close to Photoshop as possible: same places, order, names, keys, and windows. Leave out what is not used, but do not rearrange. Icons and logo are our own, nothing from Adobe.
- Several pictures can be open. `state` is the one in front; the others wait in `opened` (`web/model.js`).
- A text is never changed in place: `type.js` returns a new one. `styleRuns` and `paragraphRuns` hold the truth, `font`, `size`, and `color` beside them only repeat the first letter.
- Never paint on the canvas of a smart object. Change its filters through `smart.js`, which puts a new `placedLayer` in place.
- Text from files goes on the page only through `el()`, never as HTML.
- Projects of earlier versions must still open. They are Photoshop files in `data/projects`.
- Interface text: short, plain sentences, no emoji, no em dashes.

Try changes: `python server.py`, then http://127.0.0.1:8430. Tests: `python tests/test_server.py`, and `node tests/page.cjs [folder for pictures]` with Playwright. `ONLY="crop|PDF"` runs a part of them.
