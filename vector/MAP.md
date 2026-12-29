# Where things are

A small helper in Python opens and saves files. The page in `web` does the drawing. No build step. Restart the app after a change in Python, reload the page after a change in `web`.

## Helper

| File | What it does |
| --- | --- |
| `server.py` | All addresses the page calls (`ASK`), saved drawings, export, booklet |
| `pdf_read.py` | PDF and AI into a drawing. What it cannot take apart stays as an unchanged original with a picture |
| `ai_native.py` | Illustrator's own data, for AI files without a PDF inside |
| `pdf_write.py` | A drawing into a PDF or AI: layers, inks, gradients, fonts, crop marks |
| `words.py` | Text objects: what their fields mean (first lines), and what is shown of them |
| `pdf_fonts.py` | Fonts inside an opened file |
| `../shared/text` | Sets text, for the image app too: `engine.py` (lines, justification, frames, paths; its first lines name every value), `fonts.py` (fonts of the computer), `hyphen.py` (dividing words) |
| `colors.py`, `color_mode.py` | Color spaces of PDF files, and RGB to CMYK or gray with the print profile |
| `svg_write.py` | SVG |
| `tracing.py` | Image Trace: scans, artwork, and photographs into shapes |
| `regions.py` | Cutting areas: Pathfinder, Shape Builder, eraser, knife, blob brush, offset |
| `own_data.py` | The whole drawing inside a saved PDF or AI, so that brushes stay brushes |
| `shape_tools.py`, `shapes.py` | Uniting and cutting, outlines and matrices |

## Page (`web`)

| File | What it does |
| --- | --- |
| `core.js` | The drawing, geometry, undo, saving. Its first lines describe the drawing |
| `view.js` | Shows the drawing, the selection, and the points |
| `tools.js` | One entry in `TOOLS` for each tool: `down`, `hover`, `twice` |
| `band.js` | The box that is dragged to select: its preset size or proportions, and the box that stays to be changed |
| `paths.js` | Tools and commands that cut, join, and smooth paths |
| `eraser.js` | The Eraser: what is hidden during the drag, and what takes the place of each object. Its first lines list both |
| `tracing.js` | Image Trace: the panel, and the group that remembers its picture and settings |
| `brushes.js` | Brushes: how a path becomes a painted shape (`inkOf`), and the panel. `finished` gives the drawing for files |
| `actions.js` | What happens to selected objects |
| `type.js` | Text: looks of letters and paragraphs (`setLetter`, `setPara`), writing on the page. Every change goes through `retypeAll` |
| `typeset.js` | Text in shapes, on paths, in linked frames, Touch Type, styles, glyphs, Find and Replace, and the rows of the Character and Paragraph panels |
| `frame.js` | Everything around the drawing: menus with their keys (`MENUS`), tool strip (`TOOLBOX`), tabs of open drawings, workspaces (`SPACES`), docked panels, rulers, guides, status line |
| `panels.js` | What is in each panel (`DOCK`), and the control bar |
| `dialogs.js` | Dialogs with fields (`formDialog`): move, rotate, reflect, scale, exact shapes, new document, document setup, list of keys |
| `files.js` | Home screen, opening (also PSD and SVG), saving, printing |
| `color.js` | Inks on the screen, swatches, gradients |
| `app.js` | Start, what a pressed key does, paste, right click |
| `themes.js`, `base.css` | The look all apps share. Change `style.css` for this app |

## Often wanted

- A new page size: `SIZES` in `panels.js`, and `HOMES` in `files.js` for the start screen.
- Swatches: `PALETTE` in `color.js`.
- A command, its place in the menus, and its keys: one entry in `MENUS` in `frame.js`. The menus, the keys, and the list of shortcuts all come from it.
- A new tool: an entry in `TOOLS`, a place in `TOOLBOX` in `frame.js` with its key, one line in `HELP`.
- A new panel: an entry in `DOCK` in `panels.js`, and its place in `HOME_OF` in `frame.js`.
- Which panels a workspace shows: `SPACES` in `frame.js`.
- Writing on the page: a hidden text box takes the keys, and `drawCaret` in `type.js` draws the mark over the letters. Python says where it can stand (`lines`).
- A new value for letters or paragraphs: its name in `LETTER` or `PARAGRAPH` of `../shared/text/engine.py`, and a field in `characterRows` or `paragraphRows` in `typeset.js`.
- New document sizes: `PRESETS` in `dialogs.js`.
