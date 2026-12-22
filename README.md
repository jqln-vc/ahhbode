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

## Putting things over the video

"Add" above the timeline holds text, pictures, free stock from Pexels, a second video, and captions. Drag an item on the preview to place it and drag its corner to resize it. On the timeline, drag it to move it in time and drag its edges to change its length. An item stays with the moment of the recording it was put on, also after cuts.

Captions are in the "Looks" tab and use the transcript. A second language is translated on this computer. It needs a one-time download of about 210 MB for each direction (quickmt, CC BY 4.0, https://huggingface.co/quickmt), and Ukrainian to Portuguese goes through English, so it needs two.

Pexels asks for a personal key once: https://www.pexels.com/api/. It is kept in `data/settings.json`.

## Looks around the speaker

The "Looks" tab can put a title behind the speaker, leave color only on them, cut them out of paper, or draw around them. Click one to put it at the playhead, then change its color and words under "Adjust". A small clip is prepared for the preview; the export draws the same look in full size. The first use downloads about 16 MB (Google's selfie multiclass model, Apache 2.0, https://ai.google.dev/edge/mediapipe/solutions/vision/image_segmenter). Everything runs on this computer.

## Movement and sound

"Add" also holds zooms and music. A zoom looks for the speaker's face and moves toward it; drag the ring on the preview to choose another point. "Gentle zooms" covers the whole film: the picture changes a little at each cut, which hides the jump, and drifts slowly in long shots. Music gets quieter just before someone speaks and comes back slowly after.

"Cleaner voice" under "Adjust" uses FFmpeg's `arnndn` filter with a model for speech over recording noise (`assets/voice.rnnn`, the model "somnolent-hogwash" from https://github.com/GregorR/rnnoise-models, which its author states is not subject to copyright). It works in the export, and a button plays a sample.

## Experiments

- **Voice ribbon** ("Looks"): colored bands behind the speaker that move with the voice.
- **Living photos**: "Bring it to life" on an added picture. Near parts move more than far ones. The first use downloads about 95 MB (Depth Anything V2 Small, Apache 2.0, https://github.com/DepthAnything/Depth-Anything-V2).
- **Drawing** ("Add"): Claude answers once with a short list of shapes. The page paints and moves them, so using a drawing again costs no tokens.
- **New music** ("Add", "Music"): made on this computer by ACE-Step 1.5 (MIT, https://github.com/ace-step/ACE-Step-1.5). It is a separate program and needs a graphics card. Start it with `start_api_server.bat` and keep it open. The editor only talks to `127.0.0.1:8001`; `EDITOR_ACE_STEP` changes the address.

## Shorts

Drag along the time ruler or select words in the transcript, then press "Make short". The short opens as a small vertical video with captions, and every tool works on it. "Full video" goes back. The frame holds still while the speaker sits and follows when they walk. "Position" moves it by hand, and "App buttons" shows what TikTok covers. The "Shorts" tab exports several at once, at 1080 x 1920. None of this uses tokens.

"Find shorts" lets Claude choose up to ten moments and write their titles. The editor first picks about 20 likely passages by itself: strong openings, lively speech, few fillers. Claude gets those in full and only the opening words of the rest. For a 52-minute Ukrainian transcript that came to about 8,000 tokens, against 17,000 for every word (both estimated). "Read every word" sends it all. The answer is kept in the project, and long pauses are cut from each short.

A vertical frame keeps about a third of the picture's width, so a 4K recording gives a sharp short and a 1080p recording a softer one.

Finding the speaker uses MediaPipe and its face detector (Apache 2.0, https://ai.google.dev/edge/mediapipe/solutions/vision/face_detector), kept in `assets/`.

## Thumbnails

Press "Thumbnail". The editor looks at up to 96 moments, scores open eyes, expression, and sharpness, and offers nine. Three designs are ready: the person over a soft background, over a color shape, or the whole picture. Type a few words, or pick one of the texts that came with "Find shorts". Pictures are saved at 3840 x 2160, or 2160 x 3840 for shorts, the sizes [YouTube recommends](https://support.google.com/youtube/answer/72431). "Save three versions" writes one of each design. All of it runs on this computer and uses no tokens. Cutting out the person downloads one 16 MB file the first time, after asking.

## Transcription

The first transcription offers to download a Whisper model. English and Portuguese use `small`. Ukrainian and "Detect" use `turbo`, because `small` makes about 19 percent word errors in Ukrainian, against about 6 in English and 7 in Portuguese (https://arxiv.org/pdf/2212.04356, Table 13). `turbo` is slower without a graphics card. To choose another model, set `EDITOR_WHISPER_MODEL`.

## Files

| File | Purpose |
| --- | --- |
| `server.py` | Serves the page and saves the project, on this computer only |
| `engine.py` | FFmpeg and Whisper work |
| `overlays.py` | Draws captions, text, pictures, and a second video into an export |
| `looks.py` | Finds the speaker and draws the looks around them |
| `faces.py`, `shorts.py` | Finding the speaker's face, for zooms and the vertical frame |
| `thumbs.py`, `person.py` | Good moments for a thumbnail, and cutting out the person |
| `living.py`, `music.py` | Living photos, and the connection to ACE-Step |
| `stock.py`, `translate.py` | Pexels search, translation on this computer |
| `models.py` | Extra downloads. The editor always asks first |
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

The installer has no code signature, so Windows shows "Windows protected your PC" when it was downloaded from the internet. The Microsoft Store version has no such warning: https://learn.microsoft.com/windows/apps/package-and-deploy/smartscreen-reputation

### The portable folder

The same workflow makes `VideoEditorPortable.zip`: one folder with everything inside. The person opens "Video editor" in it, and nothing is installed. Projects, speech to text, and Claude Code stay in its folder "Your data"; finished videos go to `Videos\Video editor`. To hand it over with speech to text already inside, open it once on your computer, let it download that, close it, and copy the folder.

"Video editor.exe" is Python's own unmodified `pythonw.exe` under another name, as its embeddable package is meant to be shipped with an application: https://docs.python.org/3/using/windows.html#the-embeddable-package. Its signature is from the Python Software Foundation and says nothing about this editor. Windows 11's Smart App Control, where it is on, checks all program files and can still block unsigned parts: https://learn.microsoft.com/windows/apps/package-and-deploy/smartscreen-reputation

### Changes by the person's own Claude

In the Claude tab, "Change the editor itself" lets their Claude change a copy of the editor. The copy is opened in a hidden window and must export a small film before it can be used. Every version stays in a list, and the one that came with the program is never touched. Claude gets no tool that runs programs, and only sees that copy.

### The Microsoft Store version

The same workflow makes `VideoEditor.msix` (artifact `MicrosoftStorePackage`), which the Store signs and keeps up to date. Before the first upload:

1. In Partner Center, reserve the app's name.
2. Copy the values under Product management, Product identity, into `packaging/store.json`, and run the workflow again.
3. Create a submission with this package. Under Pricing and availability, choose Private audience before the first publication, because a public app cannot become private later: https://learn.microsoft.com/windows/apps/publish/publish-your-app/msix/visibility-options

For every later submission, run the workflow with a higher version number.

## Before handing it to someone else

The chat starts the installed Claude Code with that person's own sign-in. The editor never reads or stores the sign-in. Anthropic's terms do not clearly settle whether an app with its own chat may work this way, so ask Anthropic first: https://code.claude.com/docs/en/legal-and-compliance

Fonts: Comfortaa and Nunito, SIL Open Font License, texts in `web/fonts/`. `EditorText.ttf` and the two `EditorRound` files are fixed weights made from them, renamed as the license asks.
