# Ahhbode Video

A video editor that runs on one computer and opens in the browser. Cutting, color, sound, silence removal, transcription, and export run locally and use no Claude tokens. The chat sends Claude text from the transcript, not the video, and Claude answers with a short list of edits to apply or discard.

## Set up once, on Windows

1. Get the whole repository, as its [README](../README.md) describes. It is private, so Git opens a browser window to sign in to GitHub the first time.
2. Double-click `start.bat` at the top of the folder, then choose Video.

The first start takes a few minutes and shows its progress in a window. It downloads Python, FFmpeg, and the packages into this folder only. Nothing is installed on the computer, and no administrator password is needed.

Speech to text and Claude Code are downloaded into the folder when they are first used, after a question. For the chat, press "Set up Claude" and sign in with the Pro account in the browser.

## Every day

Open the shortcut `Ahhbode` and choose Video. It also gets the newest version. The [README of the repository](../README.md) says how to pin it, and what `start.bat` and `update.bat` are for. The logo at the top left opens the start page with all apps.

Closing the window ends the editor, after a running export. The project saves itself.

## What is where, and how to remove it

| Folder | Content |
| --- | --- |
| `data` | The projects, previews, speech models, Claude Code with its sign-in, and `log.txt` for finding problems |
| `Finished videos` | Exported films and thumbnails |
| `tools`, `.venv` | Python, FFmpeg, and packages |

Git ignores all of these, so an update does not touch them. **To remove the editor, close it and delete the whole folder that was cloned.** That also deletes the projects and the finished videos, so first copy the videos you want to keep. Recordings are only read where they are, and are never deleted.

The [README of the repository](../README.md) says what happens when only `video` is deleted.

Three things are outside the folder, because they belong to other programs: Git itself with its GitHub sign-in, Claude Code if it was already installed on the computer (then the editor uses that one), and Windows' own lists of recently opened files. A pin in the taskbar or Start menu belongs to Windows too, so unpin it after deleting the folder. The folder can be moved or renamed while the editor is closed. Then open `start.bat` once, which repairs the shortcut, and pin it again.

## Changes by the person's own Claude

In the Claude tab, "Change the editor itself" lets their Claude change a copy of the editor. The copy is opened in a hidden window and must export a small film before it can be used. Every version stays in a list, and the files from GitHub are never touched, so `update.bat` keeps working. After an update, Claude can repeat the changes on the new version. Claude gets no tool that runs programs, and only sees that copy.

## Projects

"Projects" at the top starts, opens, copies, and removes projects. Each has its own film, layers, shorts, and recordings. Everything saves itself after each change, and "Saved" next to the name shows it; Ctrl+S saves at once. Projects are small files in `data/projects`, and the open one is also in `data/project.json`, where earlier versions look for it. A project holds only the edits. Recordings are never changed, and every export is a new file.

## Finding what is in the film

The "Layers" tab lists everything over the video and every clip with its adjustments. Click one to go to it. The switch hides a layer without deleting it, in the preview and in the export. A click on a card under "Clips" shows that recording in the film; the plus on the card adds it again at the end.

Drag over the clips on the timeline to select a part, then cut it out, keep only it, play it, or make a short. Its edges can be dragged. Click a clip to select all of it; a selected clip can be moved and trimmed. Drag along the time ruler to move the playhead.

"Compare" under the preview shows the picture as it was filmed, without color, layers, and captions, while it is held or until the next click. It appears once something was changed. The speaker button and its slider change only how loud the editor plays. The sound of the film is under "Adjust".

## Opening recordings

"Add video" opens the Windows file window. The recording stays where it is and is not copied, so do not delete or move it while a project uses it. If it was moved, click its card to find it again. A dropped file is looked up by name, size, and date in the usual folders, and is copied only when it is not found.

Cutting can start at once. The waveform and thumbnails appear while you work. If the browser cannot play the format, the editor makes a light copy in the background and shows still pictures until it is ready. Exports always use the original.

## Exporting

| Choice | File | For |
| --- | --- | --- |
| Video | MP4, H.264, AAC | YouTube and TikTok, which both recommend it |
| Smaller video | MP4, H.265, AAC | Keeping or sending. Older devices may not play it |
| For another editor | MOV, ProRes 422 HQ | More work in another program. Very large |
| Only the sound | MP3 | Podcasts and voice messages |

The size is that of the first recording, or smaller: 4K, 1440p, 1080p, or 720p. Shorts are always 1080 x 1920. The frame rate is that of the first recording, 60 at most. Sources: https://support.google.com/youtube/answer/1722171 and https://developers.tiktok.com/doc/content-posting-api-media-requirements

Recordings with HDR, such as those from recent iPhones, are exported in ordinary BT.709 color, with white at 203 cd/m2 as in ITU-R BT.2408. If the browser plays the original, it does its own conversion, so bright parts can look a little different from the export. Interlaced recordings, uneven frame rates, and pixels that are not square are corrected too.

## Graphics card

`data/log.txt` says what is used, for example "Previews and exports use the NVIDIA graphics card. Transcription uses the processor." Export and previews need only a current graphics driver, and fall back to the processor if the card fails.

Transcription on an NVIDIA card also needs two NVIDIA libraries. On Windows, the editor offers them together with the speech model, before the first transcription.

## Layouts and icons

The four buttons at the top arrange the same tools and panels in different ways. The choice is kept on this computer.

| Layout | For |
| --- | --- |
| Classic | Clips at the left, preview in the middle, adjustments at the right, as in CapCut |
| Script | Editing by reading: the transcript is a large page, with a smaller preview beside it |
| Studio | For people who know Photoshop and Illustrator: menus, options on top, a strip of tools at the left, tabbed panels at the right, all in grey |
| Focus | A large preview with one panel |

The button with two panes, or Ctrl+\, hides the panels and shows them again. The button next to it changes how buttons look: icons and words, small icons, or words only. The themes have the same choice.

In Studio, everything can be reached through the menus. A click on the open tab folds its panel, the eye in "Layers" hides a layer, and the razor splits a clip where it is clicked. Studio has some keys of its own, and "Help", "Keyboard shortcuts" lists them all:

| Key in Studio | Action |
| --- | --- |
| V, C | Selection tool, razor tool |
| Ctrl+K, Ctrl+M | Split at the playhead, export |
| J, K, L | Back 5 seconds, pause, play |
| Shift+Left, Shift+Right | Five frames |
| Up, Down, Home, End | Previous or next cut, start or end of the film |
| Ctrl+Shift+A, Ctrl+` | Deselect, full screen |
| ' | Cut out the selected part |
| T | Add text |
| Shift+E | Hide or show the selected layer |
| =, -, \ | Zoom the timeline in, out, and to fit |
| Tab, Shift+Tab | Hide or show tools and panels, or only the panels |
| F10 | Go to the menus with the keyboard |

The keys follow Adobe's own list for Premiere Pro where the editor has the same function: https://helpx.adobe.com/au/premiere-pro/using/default-keyboard-shortcuts.chromeless.html. Three differ: J goes back 5 seconds instead of playing backwards, T adds a text at once instead of choosing a text tool, and M mutes, because there are no markers. Adobe's list is for version CS6; Q, W, Shift+E, and \ come from newer lists.

## Themes

The half-filled circle at the top opens the themes. Choose light or dark, one tone or a color for each panel and tool, one of fourteen background colors or any other, and one of eight patterns, "Plain" included. The main buttons, and the tabs and switches, can have any color too. The letters on them turn dark or light by themselves, and panels tone down a very bright background color, so that text stays readable. The choice is kept on this computer. The area around the preview stays neutral grey in every theme, so it does not change how the colors of a video look.

## Shortcuts, the same as in CapCut where both exist

| Key | Action |
| --- | --- |
| Space | Play or pause |
| Ctrl+B | Split at the playhead |
| Q, W | Delete left or right of the playhead |
| I, O | Start or end the selected part at the playhead |
| M, F | Mute while you watch, full screen |
| V | Switch the selected layer off or on |
| Delete | Delete the selected clip, time range, or words |
| Left, Right | One frame; with Shift, one second |
| Ctrl+Z, Ctrl+Shift+Z | Undo, redo |
| Ctrl+plus, Ctrl+minus | Zoom the timeline |
| Ctrl+\ | Hide or show the panels |
| Ctrl+I, Ctrl+E, Ctrl+S | Add a video, export, save now |

CapCut's list: https://www.capcut.com/resource/capcut-desktop-tutorial

## Putting things over the video

"Add" above the timeline holds text, pictures, free stock from Pexels, a second video, and captions. Drag an item on the preview to place it and drag its corner to resize it. On the timeline, drag it to move it in time and drag its edges to change its length. An item stays with the moment of the recording it was put on, also after cuts.

Captions are in the "Looks" tab and use the transcript. A second language is translated on this computer. It needs a one-time download of about 210 MB for each direction (quickmt, CC BY 4.0, https://huggingface.co/quickmt), and Ukrainian to Portuguese goes through English, so it needs two.

Pexels asks for a personal key once: https://www.pexels.com/api/. It is kept in `data/settings.json`.

## Looks around the speaker

The "Looks" tab can put a title behind the speaker, leave color only on them, cut them out of paper, draw around them, or let colored bands move with the voice. Click one to put it at the playhead, then change its color and words under "Adjust". A small clip is prepared for the preview; the export draws the same look in full size. The first use downloads about 16 MB (Google's selfie multiclass model, Apache 2.0, https://ai.google.dev/edge/mediapipe/solutions/vision/image_segmenter). Everything runs on this computer.

## Movement and sound

"Add" also holds zooms and music. A zoom looks for the speaker's face and moves toward it; drag the ring on the preview to choose another point. "Gentle zooms" covers the whole film: the picture changes a little at each cut, which hides the jump, and drifts slowly in long shots. Music gets quieter just before someone speaks and comes back slowly after.

"Cleaner voice" under "Adjust" uses FFmpeg's `arnndn` filter with a model for speech over recording noise (`assets/voice.rnnn`, the model "somnolent-hogwash" from https://github.com/GregorR/rnnoise-models, which its author states is not subject to copyright). It works in the export, and a button plays a sample.

## Experiments

- **Living photos**: "Bring it to life" on an added picture. Near parts move more than far ones. The first use downloads about 95 MB (Depth Anything V2 Small, Apache 2.0, https://github.com/DepthAnything/Depth-Anything-V2).
- **Drawing** ("Add"): Claude answers once with a short list of shapes. The page paints and moves them, so using a drawing again costs no tokens.
- **New music** ("Add", "Music"): made on this computer by ACE-Step 1.5 (MIT, https://github.com/ace-step/ACE-Step-1.5). It is a separate program and needs a graphics card. Start it with `start_api_server.bat` and keep it open. The editor only talks to `127.0.0.1:8001`; `EDITOR_ACE_STEP` changes the address.

## Shorts

Drag over the clips on the timeline or select words in the transcript, then press "Make short". The short opens as a small vertical video with captions, and every tool works on it. "Full video" goes back. The frame holds still while the speaker sits and follows when they walk. "Position" moves it by hand, and "App buttons" shows what TikTok covers. The "Shorts" tab exports several at once, at 1080 x 1920. None of this uses tokens.

"Find shorts" lets Claude choose up to ten moments and write their titles. The editor first picks about 20 likely passages by itself: strong openings, lively speech, few fillers. Claude gets those in full and only the opening words of the rest. For a 52-minute Ukrainian transcript that came to about 8,000 tokens, against 17,000 for every word (both estimated). "Read every word" sends it all. The answer is kept in the project, and long pauses are cut from each short.

A vertical frame keeps about a third of the picture's width, so a 4K recording gives a sharp short and a 1080p recording a softer one.

Finding the speaker uses MediaPipe and its face detector (Apache 2.0, https://ai.google.dev/edge/mediapipe/solutions/vision/face_detector), kept in `assets/`.

## Thumbnails

Press "Thumbnail". The editor looks at up to 96 moments, scores open eyes, expression, and sharpness, and offers nine.

- **Design** has seven layouts, shown with your picture and words. Drag the picture or the person to move them, and use the wheel or the corner to change the size. In "Whole picture", what is around the person can be blurred, darker, or grey.
- **Cutout** chooses what is cut out and in focus. Click a person or a thing to keep or remove it, or use the brush.
- **Words** has six fonts, colors, outline, box, tilt, and up to five blocks of words.
- **Undo** and **Reset** bring earlier states back. "Try another version" keeps the one you have. "Compare" shows all versions side by side, large and as small as in a list of videos, and saves the ones you tick.

A narrow phone call inside a wide recording is recognized, so its dark bars stay out, and shoulders that the call cut off become round. Versions are kept in the project. Pictures are saved at 3840 x 2160, or 2160 x 3840 for shorts, the sizes [YouTube recommends](https://support.google.com/youtube/answer/72431). All of it runs on this computer and uses no tokens. The first cutout downloads one 16 MB file, and the first click on a thing one 6 MB file, after asking.

## Transcription

The first transcription offers to download a Whisper model. English and Portuguese use `small`. Ukrainian and "Detect" use `turbo`, because `small` makes about 19 percent word errors in Ukrainian, against about 6 in English and 7 in Portuguese (https://arxiv.org/pdf/2212.04356, Table 13). `turbo` is slower without a graphics card. To choose another model, set `EDITOR_WHISPER_MODEL`.

## Files

| File | Purpose |
| --- | --- |
| `server.py` | Serves the page, on this computer only |
| `projects.py` | Saves the projects |
| `engine.py` | FFmpeg and Whisper work |
| `overlays.py` | Draws captions, text, pictures, drawings, a second video, and zooms into an export, and mixes music |
| `looks.py` | Finds the speaker and draws the looks around them |
| `faces.py`, `shorts.py` | Finding the speaker's face, for zooms and the vertical frame |
| `thumbs.py`, `person.py` | Good moments for a thumbnail, and cutting out the person |
| `living.py`, `music.py` | Living photos, and the connection to ACE-Step |
| `stock.py`, `translate.py` | Pexels search, translation on this computer |
| `models.py` | Extra downloads for single features. The editor always asks first |
| `claude_link.py` | The only file that talks to Claude, so the connection can be replaced |
| `extras.py` | Speech models and NVIDIA libraries, downloaded when first needed |
| `start.bat`, `first_run.py` | Python and FFmpeg inside the folder. `../shared` does the rest |
| `app.json` | Name and line on the start page |
| `desktop.py`, `picker.py` | The editor's window and its file window on Windows |
| `tweak.py`, `web/tweak.js` | Changes by the person's own Claude, and the way back |
| `MAP.md` | Where things are, for Claude |
| `web/` | The page |
| `tests/` | Checks for the engine and the local server. Run `python -m unittest discover tests` in this folder. `try_folder.py` uses the editor on Windows, from clone to deletion |

## Before handing it to someone else

The chat starts the installed Claude Code with that person's own sign-in. The editor never reads or stores the sign-in. Anthropic's terms do not clearly settle whether an app with its own chat may work this way, so ask Anthropic first: https://code.claude.com/docs/en/legal-and-compliance

Fonts: Comfortaa and Nunito, SIL Open Font License, texts in `web/fonts/`. `EditorText.ttf` and the two `EditorRound` files are fixed weights made from them, renamed as the license asks.
