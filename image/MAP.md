# Where things are

| Wish | Files |
| --- | --- |
| Sizes, fonts, colors of the panels | `web/style.css` |
| Layout, theme, button colors, icons or words | `web/themes.js`, and the Preferences window in `web/app.js` |
| A menu entry or a shortcut | `web/menus.js`: `DO` holds the name, key, and action once, `MENUS` the order |
| A tool: name, key, options, what it does, Free Transform | `web/tools.js`, lists `TOOLS` and `STRIP` |
| Tool strip, options bar, tabs, right-click menus | `web/app.js` |
| What the layer, mask, selection, and size commands do | `web/commands.js` |
| Adjustment layers, Image > Adjustments, filters: sliders | `web/adjusting.js` |
| What an adjustment or a filter does to the pixels | `web/adjust.js` |
| Layer Style window | `web/styles.js` |
| Color panel, swatches, Color Picker | `web/color.js` |
| Properties, Adjustments, History, and Layers panels | `web/panels.js` |
| Typing on the picture: cursor, selection, boxes, keys | `web/write.js` |
| Character and Paragraph panels, text fields in the options bar | `web/typepanel.js` |
| The style of every letter and paragraph of a text | `web/type.js` |
| Drawing: blend modes, masks, shadow, glow, outline | `web/render.js` |
| Layers in memory, open pictures, history, selection | `web/model.js` |
| Where every letter stands, drawing text and shapes, list of fonts | `web/letters.js` |
| Zoom, what is seen, the moving line of a selection | `web/view.js` |
| Opening, saving, projects, New Document, export, print | `web/files.js` |
| Writing PDF | `web/pdf.js` |
| Buttons, sliders, windows, menus, icons | `web/ui.js` |
| Saved work, finished files | `server.py` |
| Reading and writing PSD, reading PDF and AI, print colors | `../shared/files/`, its README |

- A layer: what the top of `../shared/files/psd.js` describes, plus `id` and `free` (see `web/model.js`). `doc.layers` goes from the bottom to the top.
- Numbers of adjustments and effects have the names of ag-psd, so Photoshop finds them again.
- Everything is sRGB on the screen. `doc.mode` says what is written: `rgb`, `cmyk`, `grey`. With `cmyk` the screen shows a preview of the print.
- `picture(doc, {...})` draws any part at any size. The screen, thumbnails, and exports all use it.
- While painting, only the touched box is drawn again: `draw([left, top, right, bottom])`.
