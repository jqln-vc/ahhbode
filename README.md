# Ahhbode

Apps that run on one's own computer and keep everything there. Each app has its own folder. Nothing in the code depends on the name of this repository.

| Folder | App | State |
| --- | --- | --- |
| `home` | The start page, where one chooses an app | In use |
| [`video`](video/README.md) | Ahhbode Video, the video editor | In use |
| [`image`](image/README.md) | Ahhbode Image, photos and layers, in the manner of Photoshop | First version |
| [`vector`](vector/README.md) | Ahhbode Vector, drawing and page layout, in the manner of Illustrator | First version |
| `shared` | What several apps use: opening them, and reading and writing PSD, PDF, and print colors | In use |

## Start, on Windows

1. Copy the address under "Code" on this repository's GitHub page, then get the folder with Git (https://git-scm.com/downloads/win):

   ```
   git clone ADDRESS
   ```

2. Open the new folder and double-click `start.bat`. It opens the start page. Choose an app there.

The first start takes a minute and makes the shortcut `Ahhbode` in this folder. From then on, use only the shortcut:

- It opens the start page and gets the newest version of all apps, without a terminal window. It waits at most eight seconds for GitHub. Without internet or a GitHub sign-in, everything opens as it is.
- To keep it in the taskbar, open it, right-click its icon in the taskbar, and choose "Pin to taskbar". For the Start menu, right-click the shortcut and choose "Pin to Start". Windows lets only the person do this, not a program: https://learn.microsoft.com/windows/win32/shell/taskbar-extensions
- The logo at the top left of an app leads back to the start page, and so does the pin. Every open app has its own icon in the taskbar.
- An update waits while an app is open, because its files must not change in use. The start page says so.

| File | When to use it |
| --- | --- |
| `Ahhbode` (shortcut) | Every day |
| `start.bat` | The first start, and once after the folder was moved. It repairs the shortcut. Then pin it again |
| `update.bat` | The same as the shortcut, in a window that says why an update did not work |

Copies from December 2026 may still have a shortcut `Ahhbode Video`. A pin of it keeps working and opens the video editor directly. The file can be deleted.

## How an app becomes part of this

`app.json` in the app's folder holds its name, one line about it, and a port of its own. Together with `server.py`, which has a class `Handler`, that is enough for the start page to open it. `shared/desk.py` describes the details and does the rest: Python, packages, window, taskbar, and log. Each app is a process of its own, so an error in one does not stop the others.

## Coming from an older copy, with the editor at the top

Close the editor, run `git pull`, then open `start.bat`. It moves `data`, `Finished videos`, and the downloaded programs into `video` once, and never replaces anything that is already there. If the old `update.bat` was used instead of `git pull`, it may end with an error because it looks for the editor in the old place. Open `start.bat` after it.

## Removing

Deleting the whole folder removes all apps with their projects and finished videos, so copy what should be kept first. A pin in the taskbar or Start menu belongs to Windows, so unpin it yourself. Do not delete only `video`: the other apps use its Python, and the next update may stop or bring its files back, because Git counts them as missing.

## Renaming the repository

GitHub forwards the old address to the new one, also for `git pull`, as long as no new repository takes the old name: https://docs.github.com/en/repositories/creating-and-managing-repositories/renaming-a-repository. To change the address in an existing copy: `git remote set-url origin ADDRESS`.
