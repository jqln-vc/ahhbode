# Working on this editor

- Run: `python server.py` (`--no-browser` to skip opening it). Test: `python -m unittest discover tests`. Needs FFmpeg.
- Python standard library, FFmpeg, and plain HTML, CSS, and JavaScript. No build step: a pull and a restart must be enough on Windows.
- Main goal: spend as few Claude tokens as possible. Do work locally first, send transcript text instead of video, and accept only the listed edit operations back. All Claude code stays in `claude_link.py`.
- The preview (`colorMatrix` in `web/app.js`) and the export (`color_matrix` in `engine.py`) must give the same colors. Change both together.
- Long work runs in the background with progress. Opening an hour-long recording must stay almost immediate.
- Graphics card code always needs a processor fallback.
- Recordings are used where they are. Never copy, move, or change them, and never commit media.
- Look: burgundy, moss green, terracotta, and deep blue lead; glass, leather, and curves; dark and light themes; neutral grey around the preview. Colors are variables at the top of `web/style.css`.
- Interface text: short, plain sentences, no emoji, no em dashes.
- New Python packages go in `requirements.txt`, which `update.bat` installs.
- The installer packages every tracked file and everything in `requirements.txt`. Write files only under `extras.DATA`, because the program folder may be read-only. Do not use tkinter or start a visible terminal. Downloads need a question and a progress bar first. List new bundled programs in `packaging/THIRD_PARTY.txt`.
