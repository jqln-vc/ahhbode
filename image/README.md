# Ahhbode Image

Works on photos and pictures with layers, and opens Photoshop files. Everything stays on this computer: projects in `data`, finished pictures in `Finished images`, both in this folder. Open it from the start page of Ahhbode.

## Coming from Photoshop

The window is arranged as in Photoshop: menus, options bar, tools on the left, tabs for open pictures, panels on the right. Tools, commands, and shortcuts have the names and keys you know. Icons and logo are our own. Window > Workspace also has "Cards", with the same places and round panels. Colors, light or dark, and icon size are in Edit > Preferences > Interface (Ctrl+K).

- **Tools:** Move, Marquee, Lasso, Magic Wand, Crop, Eyedropper, Brush, Clone Stamp, Eraser, Gradient, Blur and Sharpen, Dodge and Burn, Pen, Type, Path Selection, shapes, Hand, Zoom. Related tools share one button: hold it or right-click it.
- **Many open pictures:** each tab has a small picture. With little room, a tab shows only the part of the name that differs. Ctrl+Tab goes to the next one: keep Ctrl down to see all of them, let go to open the chosen one. The number at the right end of the tabs (Ctrl+Alt+O) shows all open pictures and finds them by name. Drag a tab to move it.
- **Size of a selection:** with a Marquee Tool, Style in the options bar sets a Fixed Ratio or a Fixed Size in px, cm, mm, or in. A click then places the box. Select > Transform Selection, or Resize below the picture, changes a selection by its handles or with numbers. The picture itself stays as it is.
- **Centimeters instead of pixels:** type 5 cm, 20 mm, 2 in, 12 pt, or 300 px in a size or position field, or choose the unit beside it. All these fields then use this unit, also next time. The resolution of the picture tells how many pixels that is: Image > Image Size with Resample off changes the size on paper only.
- **Adjustment layers:** Brightness/Contrast, Hue/Saturation, Selective Color, Curves, Levels, Color Balance, and more. Image > Adjustments changes the pixels themselves.
- **Layers:** groups, masks, blend modes, opacity, clipping masks, merging, and Layer Style with shadow, glow, stroke, and color.
- **Paths:** Pen, Freeform Pen, Add and Delete Anchor Point, Convert Point, Path Selection, Direct Selection, and the Paths panel. A path can become a selection, a filled area, a stroke, a shape, or a vector mask. Copy a path here and paste it in Ahhbode Vector, or the other way.
- **Bent text:** Type > Warp Text has Photoshop's 15 styles. For text on a path, choose a path and click its line with the Type Tool. The Path Selection Tool pulls the letters along the path or to its other side.
- **Brushes:** ready ones, Brush Settings (F5) with shape, spacing, scattering, and transfer, own brushes from a selection (Edit > Define Brush Preset), and Photoshop's brush files (.abr).
- **Smart Filters:** Filter > Convert for Smart Filters keeps the layer as it is. Each filter stands under the layer: double-click changes it, the eye hides it, and painting on the filter mask limits it.
- **Free Transform** (Ctrl+T), History, and Color and Swatches panels.
- **Filters:** Gaussian, Box, and Motion Blur, Unsharp Mask, Add Noise, High Pass. Shadows/Highlights is under Image > Adjustments.
- **Color mode:** RGB, CMYK with a preview of the print, grayscale, under Image > Mode.

Help > Keyboard Shortcuts lists all keys. Not there: 3D, video, actions, the channels panel, healing tools, and everything that needs Adobe's servers.

## Saving

- **Ctrl+S** asks once where to save, and then writes the same Photoshop file again. A file you opened only changes if you choose it there yourself.
- In a browser without a save window, the file goes to `Finished images`.
- Unsaved work is also kept by itself, for every open picture, and is on the start page of the app.
- **Export** makes a PNG, JPEG, WebP, PDF, or Photoshop file, in a place you choose or in `Finished images`.

## What stays in each kind of file

| File | Opens with | Saves with |
| --- | --- | --- |
| PSD, PSB | Layers, groups, masks, blend modes, text, shapes, paths, adjustment layers, effects, smart objects and their filters | The same, in RGB, CMYK, or grayscale, with 8 bits per color. Parts of a CMYK file that were not changed keep their exact inks |
| PDF | One page as pixels, with its own layers apart when it has some | One page of pixels in RGB, CMYK with its profile, or grayscale. Layers stay apart where a PDF can show them the same way |
| AI | One artboard as pixels, through the PDF inside the file | Not possible. Only Adobe knows that format. Use PSD or PDF, or Ahhbode Vector for lines and points |
| PNG, JPEG, WebP, GIF, BMP, AVIF, SVG | One layer | PNG, JPEG, and WebP, in RGB or gray |

Limits:

- Bevel, satin, and pattern effects and color lookup layers stay in a Photoshop file but are not shown.
- Brightness, vibrance, color balance, and shadows and highlights come close to Photoshop, but their numbers are not the same.
- Photoshop's own filter masks are not read, and Photoshop does not use a filter mask made here. This app finds its own masks again. Smart filters that this app does not know are named in a message when the file opens.
- Texture, dual brush, color dynamics, and bristle tips of a Photoshop brush are not drawn. Such a brush paints in a simpler way.
- The content of a smart object cannot be edited in a tab of its own yet. Layer > Smart Objects > Convert to Layers brings it back.
- Text keeps the style of every letter: font, size, leading, kerning, tracking, scale, baseline shift, caps, and lines. Photoshop asks to update a text layer that was changed here. A manual kerning belongs to the letter before the gap. Optical kerning and hyphens at the end of lines are not redrawn here. The file keeps them, and Photoshop shows them.
- Warp Text comes close to Photoshop's styles, but its curves are not the same. Photoshop keeps the style and its numbers.
- Text on a path is a pixel layer in Photoshop. This app finds the text again, as long as the layer was not changed there. Photoshop's own text on a path keeps its picture until you change it here, and then becomes straight.
- Lab, multichannel, and duotone files are refused, with a message about what to do.
- An AI file saved without "Create PDF Compatible File" is refused. Adobe about this option: https://helpx.adobe.com/illustrator/using/saving-artwork.html
- The largest picture is 16384 pixels on each side.

## Change it with Claude

Open this folder in Claude Code and say what should be different. `CLAUDE.md` and `MAP.md` tell Claude where things are.
