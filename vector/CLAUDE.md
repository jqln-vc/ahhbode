# Working on the vector editor

All paths here are inside `vector`. Rules for the whole repository are in `../CLAUDE.md`. `MAP.md` says where things are. Read it first.

- Run for development: `python server.py`, then open the address it prints. `../shared/desk.py` opens it for the person.
- Test: `python -m unittest discover tests`, and `node tests/page.js python` (needs Playwright), which uses the page like a person. Run both after every change.
- The person knows Adobe Illustrator and wants to feel at home: menus, tool order, names, keys, panels, and dialogs are where Illustrator has them, without the tools the person does not use. Keep it so when something is added. Icons, name, and logo are our own: never copy Adobe artwork.
- Nodes of a drawing are never changed in place. Every edit makes new ones and goes through `commit`, or undo breaks.
- What the page shows and what a file holds must be equal. Letters are placed only in Python (`../shared/text`, `words.py`), and the page gets finished outlines. `inkToScreen` in `web/color.js` and `cmyk_to_rgb` in `colors.py` use the same table: change both together.
- Opening and saving again must not change a file's look. Check with real files, page by page, after changes in `pdf_read.py` or `pdf_write.py`.
- Inks that a file or a person set stay exactly as they are in CMYK. Only RGB colors go through the print profile. Pure black becomes black ink only.
- Never write Illustrator's private data. Illustrator would show it instead of the changed drawing.
- An original file is never overwritten. The name offered for saving ends in "edited".
- Letters may be adjusted inside a drawing. Do not add making or exporting fonts.
- The image app may use `../shared/text` too. Keep its names and values, and add instead of changing.
- PSD files are read by `../shared/files/psd.js`. Do not add another reader.
- The page is plain JavaScript in one shared space: a name may be used only once across the files in `web`.
- `themes.js` is the same file as in the other apps. The area around the page stays neutral grey, so colors are judged fairly.
- Only packages with permissive licenses and ready wheels for Windows. List what others made in `THIRD_PARTY.txt`.
- Everything saved stays in `data` and `Finished drawings`. Never commit a person's drawings or files, also not as test files. Tests make their own.
