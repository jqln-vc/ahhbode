# Opening and saving files, for all apps

Plain JavaScript modules without a build step. Each app's own server gives this folder to its page under `/shared/files/`. How to call each one is written at its top.

| File | What it does |
| --- | --- |
| `psd.js` | Photoshop files (PSD, PSB) as a tree of layers, and back. Works in the background with `psd-worker.js` |
| `pages.js` | PDF files and Illustrator files with a PDF inside, drawn as pictures, also layer by layer |
| `color.js` | Print colors (CMYK) with real color profiles, and a preview of them |

Used by `image` and `vector`. After a change here, run the tests of both.

Changed library: `ag-psd/ag-psd.js` has three added lines, marked "Ahhbode": two send CMYK pictures to `psd-worker.js`, one names the smart filters that the library drops. Keep them when the library is updated: `dist/bundle.js` of the npm package `ag-psd`.

## By others

| Folder | What | License |
| --- | --- | --- |
| `ag-psd` | [ag-psd](https://github.com/Agamnentzar/ag-psd) 34.2.8, with pako (MIT and zlib) and base64-js (MIT) | MIT |
| `pdfjs` | [pdf.js](https://github.com/mozilla/pdf.js) 6.5.438 by Mozilla, with its fonts, character maps, and decoders. Their licenses are beside them | Apache 2.0 |
| `color/lcms.*` | [lcms-wasm](https://github.com/mattdesl/lcms-wasm) 1.0.5, Little CMS by Marti Maria | MIT |
| `color/ISOcoated_v2_300_bas.icc` | Color profile "ISO Coated v2 300% (basICColor)" for coated paper (FOGRA39), by basICColor GmbH | zlib |
