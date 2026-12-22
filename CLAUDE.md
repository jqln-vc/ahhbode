# Working on this editor

`MAP.md` says where things are. Read it first. The installed editor also gives it to the person's own Claude, so keep it short and true.

- Run: `python server.py` (`--no-browser` to skip opening it). Test: `python -m unittest discover tests`. Needs FFmpeg.
- Python standard library, FFmpeg, and plain HTML, CSS, and JavaScript. No build step: a pull and a restart must be enough on Windows.
- Main goal: spend as few Claude tokens as possible. Do work locally first, send transcript text instead of video, and accept only the listed edit operations back. All Claude code stays in `claude_link.py`.
- The preview (`colorMatrix` in `web/app.js`) and the export (`color_matrix` in `engine.py`) must give the same colors. Change both together.
- What lies over the video is drawn twice: `web/layers.js` for the preview and `overlays.py` for the export. Change both together. Places are fractions of the frame, so any output size works.
- Looks around the speaker are drawn only in `looks.py`. The preview plays a small clip from it, so there is no second version to keep equal. What moves in a look depends only on the frame number.
- The vertical frame of a short is placed twice: `placeAt` in `web/shorts.js` for the preview and `crop_filter` in `engine.py` for the export. Change both together.
- Files a feature downloads go through `models.py`, which asks the person first.
- Long work runs in the background with progress. Opening an hour-long recording must stay almost immediate.
- Graphics card code always needs a processor fallback.
- Recordings are used where they are. Never copy, move, or change them, and never commit media.
- Look: burgundy, moss green, terracotta, and deep blue lead; glass, leather, and curves; dark and light themes; neutral grey around the preview. Colors are variables at the top of `web/style.css`.
- Interface text: short, plain sentences, no emoji, no em dashes.
- New Python packages go in `requirements.txt`, which `update.bat` installs.
- The installer packages every tracked file and everything in `requirements.txt`. Write files only under `extras.DATA`, because the program folder may be read-only. Do not use tkinter or start a visible terminal. Downloads need a question and a progress bar first. List new bundled programs in `packaging/THIRD_PARTY.txt`.
- The portable folder (`packaging/portable.py`) installs nothing: everything it writes goes to its own "Your data", and Python's program file stays unmodified. Do not present its signature as the editor's.
- In the installed editor, the person's Claude changes copies through `tweak.py`. `desktop.py`, `tweak.py`, and `web/tweak.js` are the way back, so they must keep working with older copies.
