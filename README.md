# Video editor

A video editor that runs on one computer and opens in the browser. Cutting, color, sound, silence removal, transcription, and export run locally and use no Claude tokens. The chat sends Claude text from the transcript, not the video, and Claude answers with a short list of edits to apply or discard.

## Set up once, on Windows

1. Install Git (https://git-scm.com/downloads/win) and Python 3.10 or later (https://www.python.org/downloads/windows/).
2. In a terminal, in the folder where the editor should live:

   ```
   git clone https://github.com/jqln-vc/video-editor.git
   ```

   The repository is private, so Git opens a browser window to sign in to GitHub the first time.
3. Open the new `video-editor` folder and double-click `setup.bat`. It installs FFmpeg and faster-whisper.
4. For the chat, install Claude Code (https://code.claude.com/docs/en/setup), run `claude` once, and sign in with the Pro account.

Without step 4 everything except the chat works.

## Every day

| File | What it does |
| --- | --- |
| `update.bat` | Gets the newest version, then starts the editor |
| `start.bat` | Starts the editor without updating |

The editor opens at http://127.0.0.1:8420. Closing the terminal window stops it. Close it before updating.

The project, previews, and exports are kept in `data/`, which Git ignores, so an update does not touch them. To keep work from an earlier zip version, close the editor and move that version's `data` folder here before the first start.

## Opening recordings

"Add video" opens the Windows file window. The recording stays where it is and is not copied, so do not delete or move it while a project uses it. If it was moved, click its card to find it again. A dropped file is looked up by name, size, and date in the usual folders, and is copied only when it is not found.

Cutting can start at once. The waveform and thumbnails appear while you work. If the browser cannot play the format, the editor makes a light copy in the background and shows still pictures until it is ready. Exports always use the original.

## Graphics card

The terminal window says what is used, for example "Previews and exports use the NVIDIA graphics card. Transcription uses the processor." Export and previews need only a current graphics driver, and fall back to the processor if the card fails.

Transcription on an NVIDIA card also needs two NVIDIA libraries. On Windows, the editor offers them together with the speech model, before the first transcription.

## Shortcuts, the same as in CapCut where both exist

| Key | Action |
| --- | --- |
| Space | Play or pause |
| Ctrl+B | Split at the playhead |
| Q, W | Delete left or right of the playhead |
| Delete | Delete the selected clip, time range, or words |
| Left, Right | One frame; with Shift, one second |
| Ctrl+Z, Ctrl+Shift+Z | Undo, redo |
| Ctrl+plus, Ctrl+minus | Zoom the timeline |
| Ctrl+I, Ctrl+E | Add a video, export |

CapCut's list: https://www.capcut.com/resource/capcut-desktop-tutorial

## Transcription

The first transcription offers to download a Whisper model. English and Portuguese use `small`. Ukrainian and "Detect" use `turbo`, because `small` makes about 19 percent word errors in Ukrainian, against about 6 in English and 7 in Portuguese (https://arxiv.org/pdf/2212.04356, Table 13). `turbo` is slower without a graphics card. To choose another model, set `EDITOR_WHISPER_MODEL`.

## Files

| File | Purpose |
| --- | --- |
| `server.py` | Serves the page and saves the project, on this computer only |
| `engine.py` | FFmpeg and Whisper work |
| `claude_link.py` | The only file that talks to Claude, so the connection can be replaced |
| `extras.py` | Speech models and NVIDIA libraries, downloaded when first needed |
| `desktop.py`, `picker.py` | The installed Windows program: its window and its file window |
| `packaging/` | Builds and tries the installer |
| `web/` | The page |
| `tests/` | Checks for the engine and the local server. Run `python -m unittest discover tests` |
| `data/` | Thumbnails, light previews, the project, and exports. Created on first use |

## The installer, for someone who should never see a terminal

`VideoEditorSetup.exe` contains Python, FFmpeg, and the editor. It needs no administrator password, adds an icon to the desktop and the Start menu, and opens the editor in its own window without a terminal. Two large parts are fetched only when they are first used, after a question and with a progress bar: speech to text, and Claude Code with its sign-in in the browser. On a computer with an NVIDIA card, the speech download includes NVIDIA's libraries, so nothing has to be copied by hand.

To make one: on GitHub open Actions, `installer`, Run workflow, and enter a version number. The finished run has the file under Artifacts. The same run installs it on a clean Windows machine and uses it. A newer installer updates an older one and keeps projects and downloads.

| Kept in | What |
| --- | --- |
| `%LOCALAPPDATA%\VideoEditor` | The project, previews, speech models, and `log.txt` for finding problems |
| `Videos\Video editor` | Exported videos |

The installer has no code signature, so Windows shows "Windows protected your PC" when it was downloaded from the internet. Microsoft Store distribution avoids this: https://learn.microsoft.com/windows/apps/package-and-deploy/smartscreen-reputation

## Before handing it to someone else

The chat starts the installed Claude Code with that person's own sign-in. The editor never reads or stores the sign-in. Anthropic's terms do not clearly settle whether an app with its own chat may work this way, so ask Anthropic first: https://code.claude.com/docs/en/legal-and-compliance

Fonts: Comfortaa and Nunito, SIL Open Font License, texts in `web/fonts/`.
