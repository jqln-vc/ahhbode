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

Transcription on an NVIDIA card also needs two NVIDIA libraries. faster-whisper points to this archive for Windows: https://github.com/Purfview/whisper-standalone-win/releases/tag/libs. Take the CUDA 12 version with cuDNN 9, create a folder named `gpu` beside `server.py`, and put the `.dll` files in it.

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

The first transcription downloads a Whisper model. English and Portuguese use `small`. Ukrainian and "Detect" use `turbo`, because `small` makes about 19 percent word errors in Ukrainian, against about 6 in English and 7 in Portuguese (https://arxiv.org/pdf/2212.04356, Table 13). `turbo` is slower without a graphics card. To choose another model, set `EDITOR_WHISPER_MODEL`.

## Files

| File | Purpose |
| --- | --- |
| `server.py` | Serves the page and saves the project, on this computer only |
| `engine.py` | FFmpeg and Whisper work |
| `claude_link.py` | The only file that talks to Claude, so the connection can be replaced |
| `web/` | The page |
| `tests/` | Checks for the engine and the local server. Run `python -m unittest discover tests` |
| `data/` | Thumbnails, light previews, the project, and exports. Created on first use |

## Before handing it to someone else

The chat starts the installed Claude Code with that person's own sign-in. The editor never reads or stores the sign-in. Anthropic's terms do not clearly settle whether an app with its own chat may work this way, so ask Anthropic first: https://code.claude.com/docs/en/legal-and-compliance

Fonts: Comfortaa and Nunito, SIL Open Font License, texts in `web/fonts/`.
