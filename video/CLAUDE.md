# Working on the video editor

All paths here are inside `video`. Rules for the whole repository are in `../CLAUDE.md`.

`MAP.md` says where things are. Read it first. The editor also gives it to the person's own Claude, so keep it short and true.

- Run: `start.bat`, or for development `python server.py` (`--no-browser` to skip opening it). Test: `python -m unittest discover tests`. Needs FFmpeg.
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
- Look: burgundy, moss green, terracotta, and deep blue lead, with the turquoise of the logo beside the blue; glass, leather, and curves; dark and light themes; neutral grey around the preview. Themes set `--c` in `web/themes.js`, and "themes" in `web/style.css` mixes panels and text from it; use those variables, so that text stays readable (4.5 to 1) in every theme.
- Interface text: short, plain sentences, no emoji, no em dashes.
- New Python packages go in `requirements.txt`, which `start.bat` installs after an update.
- Everything stays inside this folder, and deleting it must leave nothing behind: Python and FFmpeg in `tools`, packages in `.venv`, the rest in `data`, films in `Finished videos`. Nothing is installed, and nothing goes to the registry or the person's other folders. `desktop.py` sets this up. `tests/try_folder.py` checks it on Windows. The one exception is `start.bat`, which brings projects from the top of the repository, where the editor was until December 2026.
- The person never sees a terminal beyond the first moment of `start.bat`. Do not use tkinter. Downloads need a question and a progress bar first. List new files by others in `THIRD_PARTY.txt`.
- The person's Claude changes copies through `tweak.py`, so updates from GitHub never collide with their changes. `desktop.py`, `first_run.py`, `shortcut.py`, `tweak.py`, and `web/tweak.js` are the way back, and must keep working with older copies.
