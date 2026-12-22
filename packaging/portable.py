"""Starts the portable editor. build.py puts this beside Python as sitecustomize.py, which Python runs on every start.

"Video editor.exe" is Python's own pythonw.exe, unchanged except for its name. Opened without a script, it starts the editor.
Projects, downloads, and Claude Code stay in the folder "Your data", so nothing is installed on the computer.
"""
import os
import sys
from pathlib import Path

if len(sys.orig_argv) == 1:
    os.environ["EDITOR_HOME"] = str(Path(sys.executable).parent / "Your data")
    os.environ["EDITOR_PORTABLE"] = "1"
    import desktop
    desktop.run()
    os._exit(0)
