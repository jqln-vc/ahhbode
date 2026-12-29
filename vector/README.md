# Ahhbode Vector

Draws with points and freehand, sets text and pages, and opens Illustrator, PDF, Photoshop, and SVG files. It runs on your own computer and keeps everything in this folder.

Open it from the start page of Ahhbode (the shortcut, or `start.bat` at the top). The first start fetches its parts, which takes a moment.

## What it does

- **Draw:** pen with points and handles, freehand lines that become smooth, lines, rectangles, ellipses, polygons, and stars. Rotate, reflect, scale, cut paths open, and turn lines into shapes. A click with a shape tool asks for the exact size.
- **Paint and cut:** Paintbrush with 14 brushes and your own, whose lines stay editable. Blob Brush, Knife, Shape Builder, Smooth, Path Eraser, Curvature. The menu `Object > Path` joins, averages, offsets, simplifies, divides, and splits into a grid.
- **Select with a box:** in the control bar, with nothing selected, choose a free box, fixed proportions, or a fixed size. With `Keep Box` the box stays after the drag: pull its marks, move it, or type its size, and the selection follows. Enter ends it.
- **Erase:** drag, and what is under the circle goes, on shapes, lines, brush strokes, text, and pictures. Start on a selected object to erase only the selection. Locked objects stay. The edge of a cut is always sharp, because shapes have no soft edges.
- **Letters:** text written on the page itself, with any font of the computer. Every letter can have its own font, size, color, kerning, tracking, baseline, width, and turn. OpenType features and variable fonts work where the font has them. Touch Type moves, turns, and scales one letter with the mouse.
- **Paragraphs and pages of text:** seven alignments, justified lines weighed over the whole paragraph, words divided in Ukrainian, English, and Portuguese, indents, spacing, columns. Text runs on a path, stands in a shape, or flows through linked frames. Looks can be saved as Character and Paragraph Styles. There is a Glyphs panel and Find and Replace.
- **Letters as shapes:** "Create Outlines" makes every letter a shape whose points can be moved. Fonts are never made or exported.
- **Pictures:** place PNG, JPG, WebP, and TIFF. "Image Trace" turns photographs, artwork, and scans or phone pictures of drawings into shapes. It evens out the light on the paper, and its settings can change until you choose "Expand".
- **Shapes together:** Pathfinder, clipping masks, compound paths, groups, align, space evenly.
- **Pages:** one or several, facing pages, margins, columns, bleed, rulers, and guides. The preset "Zine" has eight pages.
- **Color:** RGB, CMYK, or grayscale. In CMYK, inks can be set exactly.
- **Save:** PDF (also with crop marks, bleed, and booklet order), AI, SVG, PNG, JPG. "Keep everything editable in Ahhbode" puts the drawing itself into a PDF or AI, so that brushes are still brushes when you open it here.

Drawings save themselves in `data`. Finished files go where you choose, or into `Finished drawings`.

## Coming from Illustrator

Menus, tools, panels, and keys are where Illustrator has them. `Help > Keyboard Shortcuts` lists all keys. `Window > Workspace` has three arrangements: "Studio" (like Illustrator), "Page Layout" (closer to InDesign, for zines and pages), and "Simple" (few parts, tools with their names). `Window > Theme` changes the colors.

Left out: the menu Effect and live effects, width, mesh, blend, symbols, graphs, perspective, 3D, actions, and libraries.

## What stays when files are opened

| | Stays | Changes |
| --- | --- | --- |
| **AI saved with "Create PDF Compatible File"** (the usual setting) and **PDF** | Shapes and their points, colors with their exact inks, special inks, gradients, groups by clipping, layers if the file names them, pages, pictures, text with its font | Text comes in lines. "Join Lines into One Text" in the menu Type joins them. Live effects are plain shapes. Meshes, patterns, and soft masks stay as they are, but cannot be edited |
| **AI saved without it**, and old AI and EPS files made by Illustrator | Shapes and their points, inks, simple gradients, groups, clipping, layers, pages, most pictures, text | Text is set anew with the fonts of the computer, in one style for each text. Brushes, symbols, meshes, and patterns can be missing. Compare with the original |
| **PSD** | Layers, groups, opacity, most blendings, text with all its styles, text on a path from the image app, saved paths, shapes in one color | Masks are worked into the pictures. Warped text becomes a picture. Adjustment layers and effects are left out: use the image editor for those |
| **SVG** | Shapes, groups, gradients, text, pictures | Patterns, masks, filters, and clipping are left out |

EPS files from other programs cannot be opened.

Your original file is never changed. Opening makes a copy.

An AI file saved here is a PDF inside, without Illustrator's own extra data.
