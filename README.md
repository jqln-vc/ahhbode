# Creative apps

Apps that run on one's own computer and keep everything there. Each app has its own folder. The shared name is still to be chosen, and nothing in the code depends on the name of this repository.

| Folder | App | State |
| --- | --- | --- |
| [`video`](video/README.md) | Video editor | In use |
| [`vector`](vector/README.md) | Vector drawing, in the manner of Illustrator | Planned |
| [`image`](image/README.md) | Image editor, in the manner of Photoshop | Planned |

## Start, on Windows

1. Copy the address under "Code" on this repository's GitHub page, then get the folder with Git (https://git-scm.com/downloads/win):

   ```
   git clone ADDRESS
   ```

2. Open the new folder and double-click `start.bat`. It opens the video editor, the only app so far.

`update.bat` gets the newest version of all apps, then opens the video editor. The same two files inside `video` do the same.

## Coming from an older copy, with the editor at the top

Close the editor, run `git pull`, then open `start.bat`. It moves `data`, `Finished videos`, and the downloaded programs into `video` once, and never replaces anything that is already there. If the old `update.bat` was used instead of `git pull`, it may end with an error because it looks for the editor in the old place. Open `start.bat` after it.

## Removing

Deleting the whole folder removes all apps with their projects and finished videos, so copy what should be kept first. Deleting only `video` removes the video editor, but the next update may stop or bring its files back, because Git counts them as missing.

## Renaming the repository

GitHub forwards the old address to the new one, also for `git pull`, as long as no new repository takes the old name: https://docs.github.com/en/repositories/creating-and-managing-repositories/renaming-a-repository. To change the address in an existing copy: `git remote set-url origin ADDRESS`.
