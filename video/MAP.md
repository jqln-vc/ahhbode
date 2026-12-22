# Where things are

Read this first, then only the parts you need: search for a name, and read around it.

| Wish | Files |
| --- | --- |
| Sizes, spacing, fonts | `web/style.css`, variables at the top |
| Theme picker: background, patterns, button colors, light and dark | `web/themes.js`, and "themes" in `web/style.css` |
| Buttons, tabs, panels | `web/index.html` |
| Studio, the Adobe-like layout: menus, tool strip, options bar, its keys | `web/studio.js`, `web/studio.css` |
| Layouts, size of the icons, hiding the panels | `web/layouts.js`, `ICONS` in `web/themes.js`, and "layouts" in `web/style.css` |
| Timeline, preview, clips, transcript, chat, keyboard | `web/app.js` |
| Text, pictures, captions, zooms, music on the video | `web/layers.js`, `web/story.js` (preview) and `overlays.py` (export) |
| Effects around the speaker | `looks.py`, `web/looks.js` |
| Shorts, thumbnails | `web/shorts.js`, `shorts.py`; `web/thumbs.js`, `thumbs.py` |
| Projects window, saving | `web/projects.js`, `projects.py` |
| Layers tab: the list of what is in the film | `web/overview.js` |
| Color, sound, speech to text, export | `engine.py` |
| What Claude is asked in the chat, and its operations | `claude_link.py` (`SYSTEM`), `read` in `web/app.js` |
| Addresses the page calls | `routes` in `server.py`; the page uses `api("name", {...})` |

- Python standard library and plain JavaScript. No build step, no new packages, no files from the internet.
- `$("id")` finds an element and `el("tag", {...}, ...children)` makes one. Scripts share one global scope, in the order of `index.html`.
- Preview and export must match: `colorMatrix` in `app.js` with `color_matrix` in `engine.py`; `web/layers.js` with `overlays.py`; `placeAt` in `web/shorts.js` with `crop_filter` in `engine.py`.
- `everywhere()` lists all layers with their times, `placed()` only those switched on. The preview and the export use `placed()`.
- `listen` is how loud the person listens. `volume` of a clip or layer is the sound of the film.
- Recordings are only read, never changed, moved, or copied. Saved projects from before the change must still open.
- Interface text: short, plain sentences.
- Leave `desktop.py`, `first_run.py`, `tweak.py`, `web/tweak.js`, and the end of `index.html` alone. They are the way back when a change goes wrong.
