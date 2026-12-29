# Where things are

| Wish | Files |
| --- | --- |
| Sizes, fonts, colors of the panels | `web/style.css` |
| Layout, theme, button colors, icons or words | `web/themes.js`, and the Preferences window in `web/app.js` |
| A menu entry or a shortcut | `web/menus.js`: `DO` holds the name, key, and action once, `MENUS` the order |
| A tool: name, key, options, what it does, Free Transform | `web/tools.js`, lists `TOOLS` and `STRIP` |
| Tool strip, options bar, right-click menus | `web/app.js` |
| Lengths in px, cm, mm, in, pt: reading, showing, the chosen unit | `web/units.js` |
| Tabs, Ctrl+Tab, the window with all open pictures | `web/tabs.js` |
| What the layer, mask, selection, and size commands do | `web/commands.js` |
| Adjustment layers, Image > Adjustments, filters: sliders | `web/adjusting.js` |
| What an adjustment or a filter does to the pixels | `web/adjust.js` |
| Pen tools, path selection, Paths panel, vector masks, paths to and from the vector app | `web/paths.js` |
| Ready brushes, own brushes, Photoshop's brush files, Brush Settings and Brushes panels | `web/brushes.js` |
| The form of a brush tip: angle, scattering, spacing, pen pressure | `web/tips.js` |
| Smart objects, smart filters, filter mask | `web/smart.js` |
| Layer Style window | `web/styles.js` |
| Color panel, swatches, Color Picker | `web/color.js` |
| Properties, Adjustments, History, and Layers panels | `web/panels.js` |
| Typing on the picture: cursor, selection, boxes, keys | `web/write.js` |
| Character and Paragraph panels, text fields in the options bar | `web/typepanel.js` |
| The style of every letter and paragraph of a text | `web/type.js` |
| Warped text and text on a path: where a point goes | `web/bend.js` |
| The slow loops over pixels: blur, noise, Magic Wand | `web/pixels.js` |
| Slow work on several cores, so that the window never stands still | `web/background.js`, its helper `web/pixels-worker.js` |
| Adjustments, special blend modes, and the print preview on the graphics chip | `web/chip.js`, only for the screen |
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
- `doc.paths` holds the paths of the picture: `{ name, work, paths }`. A vector mask or shape outline belongs to its layer.
- A smart object keeps its content in `node.linked`, a file inside the file. Its filters are in `node.keep.placedLayer.filter`, as ag-psd names them. The canvas of the layer is only the result: `redrawSmart(node)` makes it again.
- The clipboard between the apps is text: one SVG with `data-ahhbode` on its root, sizes in `pt`, and only the path commands M, L, C, Z.
- Everything is sRGB on the screen. `doc.mode` says what is written: `rgb`, `cmyk`, `grey`. With `cmyk` the screen shows a preview of the print.
- `picture(doc, {...})` draws any part at any size. The screen, thumbnails, and exports all use it.
- While painting, only the touched box is drawn again: `draw([left, top, right, bottom])`.
- The screen draws large layers from smaller copies (`smaller` in `web/render.js`, `quick: true`). Exports never do. Whoever paints on a canvas that is already shown calls `touched(canvas, x, y, w, h)`.
- A filter is a generator, `steps(canvas, values)`: `now(...)` runs it at once, `later(...)` in the background, with the same pixels.
- A formula of an adjustment or a blend mode is written twice: `web/adjust.js` and `web/render.js` for files, `web/chip.js` for the screen. Change both together.
