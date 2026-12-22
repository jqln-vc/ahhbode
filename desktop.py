"""Starts the installed editor like any other Windows program: its own window and no terminal.

Projects, previews, and downloads go to the person's own app folder, and finished videos to their Videos folder,
so updating or removing the program never touches them. Closing the window ends the program, after a running export.
"""
import ctypes
import json
import os
import subprocess
import sys
import threading
import time
import urllib.request
import winreg
from pathlib import Path

import tweak  # always the installed one, so the way back cannot break

ROOT = Path(__file__).resolve().parent
HOME = Path(os.environ.get("EDITOR_HOME") or Path(os.environ["LOCALAPPDATA"]) / "VideoEditor")


def prepare():
    HOME.mkdir(parents=True, exist_ok=True)
    with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders") as key:
        videos = os.path.expandvars(winreg.QueryValueEx(key, "My Video")[0])
    os.environ.setdefault("EDITOR_DATA", str(HOME / "data"))
    os.environ.setdefault("EDITOR_EXPORTS", str(Path(videos) / "Video editor"))
    os.environ["PATH"] = f"{ROOT.parent / 'ffmpeg'}{os.pathsep}{os.environ['PATH']}"

    # Without a terminal, every helper program would open its own black window for a moment.
    plain = subprocess.Popen.__init__

    def quiet(self, *args, **options):
        options["creationflags"] = options.get("creationflags", 0) | subprocess.CREATE_NO_WINDOW
        plain(self, *args, **options)
    subprocess.Popen.__init__ = quiet


def keep_log():
    path = HOME / "log.txt"
    if path.exists() and path.stat().st_size > 2_000_000:
        path.unlink()
    sys.stdout = sys.stderr = path.open("a", encoding="utf-8", buffering=1)
    print("\nStarted", time.strftime("%Y-%m-%d %H:%M:%S"))


def running():
    """The address of an editor that is already open, or None."""
    try:
        url = (HOME / "address.txt").read_text()
        with urllib.request.urlopen(urllib.request.Request(url + "api/show", data=b"{}"), timeout=5) as answer:
            return url if json.load(answer).get("ok") else None
    except (OSError, ValueError):
        return None


def browser():
    """Edge is part of Windows. Chrome shows the same kind of window."""
    for name in ("msedge.exe", "chrome.exe"):
        for root in (winreg.HKEY_CURRENT_USER, winreg.HKEY_LOCAL_MACHINE):
            try:
                path = winreg.QueryValue(root, rf"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\{name}").strip('"')
            except OSError:
                continue
            if os.path.isfile(path):
                return path
    return None


def message(text):
    ctypes.windll.user32.MessageBoxW(None, text, "Video editor", 0x10)


def load_editor(folder):
    """Import the editor from this folder, also when another version is loaded."""
    places = [str(ROOT), str(tweak.home())]
    for name, module in list(sys.modules.items()):
        if name not in ("__main__", "desktop", "tweak") and str(getattr(module, "__file__", None) or "").startswith(tuple(places)):
            del sys.modules[name]
    sys.path[:] = [str(folder)] + [p for p in sys.path if not p.startswith(places[1])]
    import server
    return server


def open_server(port=None):
    """Start the chosen version. If it cannot start, the one before it does."""
    tweak.starting()
    folder = tweak.folder()
    try:
        server = load_editor(folder)
        for wait in range(10 if port else 1):
            try:
                return server, server.start(port or server.PORT)
            except OSError:  # another program uses the usual port, or the version before is still letting go of it
                time.sleep(0.5 if port else 0)
        return server, server.start(0)
    except Exception:
        if folder == ROOT:
            raise
        import traceback
        traceback.print_exc()
        tweak.step_back()
        return open_server(port)


def close_server(server, web):
    web.shutdown()
    web.server_close()

    def gone(handler):  # a connection the page kept open would still reach the old version
        handler.close_connection = True
    server.Handler.do_GET = server.Handler.do_POST = server.Handler.do_PUT = gone


def main():
    prepare()
    if running():
        return
    keep_log()
    # The installer looks for this name, so it can ask to close the editor before an update.
    mutex = ctypes.windll.kernel32.CreateMutexW(None, False, "VideoEditorIsOpen")
    program = browser()
    if not program:
        return message("The editor needs Microsoft Edge or Google Chrome. Please install one of them and try again.")
    again = threading.Event()
    tweak.RESTART.append(again.set)
    server, web = open_server()
    url = f"http://127.0.0.1:{web.server_address[1]}/"
    windows = []

    def show():
        windows.append(subprocess.Popen([program, f"--app={url}", f"--user-data-dir={HOME / 'window'}", "--no-first-run",
                                         "--no-default-browser-check", "--disable-sync", "--start-maximized"]))
        return {"ok": True}

    def serve():
        server.SHOW.append(show)
        threading.Thread(target=web.serve_forever, daemon=True).start()
    serve()
    (HOME / "address.txt").write_text(url)
    show()
    while any(w.poll() is None for w in windows) or any(j["state"] == "running" for j in server.JOBS.values()):
        if again.wait(0.5):  # the person chose another version of the editor. The page opens itself again.
            again.clear()
            time.sleep(0.5)
            close_server(server, web)
            server, web = open_server(web.server_address[1])
            serve()
    (HOME / "address.txt").unlink(missing_ok=True)
    print("Closed")
    del mutex


def run():
    try:
        main()
    except Exception:
        import traceback
        traceback.print_exc()
        message(f"The editor could not start. Details are in {HOME / 'log.txt'}")


if __name__ == "__main__":
    run()
