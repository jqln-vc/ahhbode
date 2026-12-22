# Ahhbode Image

Works on photos and pictures with layers, and opens Photoshop files. Everything stays on this computer: projects in `data`, finished pictures in `Finished images`, both in this folder. Open it from the start page of Ahhbode.

## What it does

- **Tools:** move, resize and turn; box, ellipse and freehand selection; magic wand; crop; brush with a soft edge; eraser; blur and sharpen brush; dodge and burn; clone stamp; fill and gradients; text; shapes; color picker.
- **Adjustment layers:** brightness and contrast, hue and saturation, selective color, curves, levels, color balance, vibrance, exposure, black and white, photo filter, two colors, and more. They lie between the layers and can be changed at any time.
- **Layers:** groups, masks, 27 blend modes, opacity, clipping, merging, shadow, glow, outline.
- **On the layer itself:** shadows and highlights, blur, sharpen, grain.
- **Colors:** RGB, CMYK with a preview of the print, grayscale.

## What stays in each kind of file

| File | Opens with | Saves with |
| --- | --- | --- |
| PSD, PSB | Layers, groups, masks, blend modes, text, shapes, adjustment layers, effects, placed files | The same, in RGB, CMYK, or grayscale, with 8 bits per color. Parts of a CMYK file that were not changed keep their exact inks |
| PDF | One page as pixels, with its own layers apart when it has some | One page of pixels in RGB, CMYK with its profile, or grayscale. Layers stay apart where a PDF can show them the same way |
| AI | One artboard as pixels, through the PDF inside the file | Not possible. Only Adobe knows that format. Use PSD or PDF, or Ahhbode Vector for lines and points |
| PNG, JPEG, WebP, GIF, BMP, AVIF, SVG | One layer | PNG, JPEG, and WebP, in RGB or gray |

Limits:

- Bevel, satin, and pattern effects and color lookup layers stay in a Photoshop file but are not shown.
- Brightness, vibrance, color balance, and shadows and highlights come close to Photoshop, but their numbers are not the same.
- A text with several styles gets one style when its words are changed. Photoshop then asks to update the text layer.
- Lab, multichannel, and duotone files are refused, with a message about what to do.
- An AI file saved without "Create PDF Compatible File" is refused. Adobe about this option: https://helpx.adobe.com/illustrator/using/saving-artwork.html
- The largest picture is 16384 pixels on each side.

The file that was opened is never changed.

## Change it with Claude

Open this folder in Claude Code and say what should be different. `CLAUDE.md` and `MAP.md` tell Claude where things are.
