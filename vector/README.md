# Ahhbode Vector

Draws with points and freehand, sets text and pages, and opens Illustrator, PDF, Photoshop, and SVG files. It runs on your own computer and keeps everything in this folder.

Open it from the start page of Ahhbode (the shortcut, or `start.bat` at the top). The first start fetches its parts, which takes a moment.

## What it does

- **Draw:** pen with points and handles, freehand lines that become smooth, lines, rectangles, ellipses, polygons, and stars. The keys are those of Illustrator (V, A, P, N, M, L, T, I, H, Z).
- **Letters:** text with any font of the computer, space between letters and lines, columns of text. "Turn into shapes" makes every letter a shape whose points can be moved. Fonts are never made or exported.
- **Pictures:** place PNG, JPG, WebP, and TIFF. "Turn into vector shapes" traces a picture.
- **Shapes together:** unite, cut out, overlap, clip, group, align, space evenly.
- **Pages:** one or several, facing pages, margins, columns, bleed. The preset "Zine" has eight pages.
- **Color:** RGB, CMYK, or grayscale. In CMYK, inks can be set exactly.
- **Save:** PDF (also with crop marks, bleed, and booklet order), AI, SVG, PNG, JPG.

Drawings save themselves in `data`. Finished files go where you choose, or into `Finished drawings`.

## What stays when files are opened

| | Stays | Changes |
| --- | --- | --- |
| **AI saved with "Create PDF Compatible File"** (the usual setting) and **PDF** | Shapes and their points, colors with their exact inks, special inks, gradients, groups by clipping, layers if the file names them, pages, pictures, text with its font | Text comes in lines. "One text" joins them. Live effects are plain shapes. Meshes, patterns, and soft masks stay as they are, but cannot be edited |
| **AI saved without it**, and old AI and EPS files made by Illustrator | Shapes and their points, inks, simple gradients, groups, clipping, layers, pages, most pictures, text | Text is set anew with the fonts of the computer, in one style for each text. Brushes, symbols, meshes, and patterns can be missing. Compare with the original |
| **PSD** | Layers, groups, opacity, most blendings, text, shapes in one color | Masks are worked into the pictures. Adjustment layers and effects are left out: use the image editor for those |
| **SVG** | Shapes, groups, gradients, text, pictures | Patterns, masks, filters, and clipping are left out |

EPS files from other programs cannot be opened.

Your original file is never changed. Opening makes a copy.

An AI file saved here is a PDF inside, without Illustrator's own extra data.
