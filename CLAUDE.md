# Working in this repository

Ahhbode is the name of the whole family of apps. The video editor is Ahhbode Video.

One folder per app: `video`, `image`, and `vector`. Work inside the folder of the app that was asked about, and read its own `CLAUDE.md` first.

- Each app stands alone: its own packages, tests, saved work, and `.gitignore`. An app never reads or writes another app's folder. What several apps need is in `shared`: `desk.py` opens an app (window, taskbar, update, log), `parts.py` gets its packages, `shortcut.py` talks to Windows, `files` reads and writes PSD, PDF, and print colors for the image and vector apps, and `text` places letters. Its first lines say what an app must have. Do not build these again in an app.
- `home` is the start page. It lists every folder with an `app.json`, and an app that is not built yet as "Coming soon". One broken app must never stop the start page or another app.
- All apps run on one Python, in `video/tools/python`, because pins and shortcuts from December 2026 point there.
- At the top are only the README, this file, `start.bat` and `update.bat` (they open the start page), the shortcut made at the first start, and `.github`, because GitHub reads workflows only there. The pictures of the README are in `.github/readme`. They show made-up work only. A workflow runs only for its own app's folder and what that app shares.
- Nothing may depend on the name of the repository or of its folder.
- `main` must always work: a pull and a restart must be enough on Windows.
- Projects and downloads of earlier versions must survive every update.
- Interface text: short, plain sentences, no emoji, no em dashes. Never commit recordings, projects, or sign-ins.
