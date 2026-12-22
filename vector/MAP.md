# Where things are

A small helper in Python opens and saves files. The page in `web` does the drawing. No build step. Restart the app after a change in Python, reload the page after a change in `web`.

## Helper

| File | What it does |
| --- | --- |
| `server.py` | All addresses the page calls (`ASK`), saved drawings, export, booklet |
| `pdf_read.py` | PDF and AI into a drawing. What it cannot take apart stays as an unchanged original with a picture |
| `ai_native.py` | Illustrator's own data, for AI files without a PDF inside |
| `pdf_write.py` | A drawing into a PDF or AI: layers, inks, gradients, fonts, crop marks |
| `pdf_fonts.py`, `inside_text.py` | Fonts inside an opened file, and new words set in them |
| `fonts.py` | Fonts of the computer, and how letters are placed |
| `colors.py`, `color_mode.py` | Color spaces of PDF files, and RGB to CMYK or gray with the print profile |
| `svg_write.py` | SVG |
| `shape_tools.py`, `shapes.py` | Uniting and cutting, tracing, outlines and matrices |

## Page (`web`)

| File | What it does |
| --- | --- |
| `core.js` | The drawing, geometry, undo, saving. Its first lines describe the drawing |
| `view.js` | Shows the drawing, the selection, and the points |
| `tools.js` | One entry in `TOOLS` for each tool: `down`, `hover`, `twice` |
| `actions.js` | What happens to selected objects, and text |
| `panels.js` | Bar above, panels at the right, pages below |
| `files.js` | Start screen, opening (also PSD and SVG), saving |
| `color.js` | Inks on the screen, swatches, gradients |
| `app.js` | Buttons, keys, paste, right click |
| `themes.js`, `base.css` | The look all apps share. Change `style.css` for this app |

## Often wanted

- A new page size: `SIZES` in `panels.js`, and `HOMES` in `files.js` for the start screen.
- Swatches: `PALETTE` in `color.js`.
- Keys: `KEYS`, `CTRL`, and `CTRL_SHIFT` in `app.js`.
- A new tool: an entry in `TOOLS`, a button with `data-tool` in `index.html`, one line in `HELP` in `panels.js`.
