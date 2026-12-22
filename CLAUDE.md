# Working in this repository

Ahhbode is the name of the whole family of apps. The video editor is Ahhbode Video.

One folder per app: `video` (in use), `vector` and `image` (planned, only a README so far). Work inside the folder of the app that was asked about, and read its own `CLAUDE.md` first.

- Each app stands alone: its own start, packages, tests, saved work, and `.gitignore`. An app never reads or writes another app's folder. Share code only when a second app really needs it, in a folder agreed on first.
- At the top are only the README, this file, `start.bat` and `update.bat` (they open the video editor), and `.github`, because GitHub reads workflows only there. A workflow runs only for its own app's folder.
- Nothing may depend on the name of the repository or of its folder.
- `main` must always work: a pull and a restart must be enough on Windows.
- Projects and downloads of earlier versions must survive every update.
- Interface text: short, plain sentences, no emoji, no em dashes. Never commit recordings, projects, or sign-ins.
