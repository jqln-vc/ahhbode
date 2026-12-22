"""Starts the editor like any other Windows program: its own window and no terminal.

Everything stays inside the editor's folder: projects and downloads in `data`, films in `Finished videos`.
Closing the window ends the program, after a running export.
"""
import ctypes
import json
import os
import shutil
import subprocess
import sys
import threading
import time
import urllib.request
import winreg
from pathlib import Path

import first_run
import shortcut
import tweak  # always the one from GitHub, so the way back cannot break

ROOT = Path(__file__).resolve().parent
HOME = ROOT / "data"


def prepare():
    """Every place where the editor or its helpers write is inside the folder, so deleting it leaves nothing behind."""
    spare = HOME / "temp"
    spare.mkdir(parents=True, exist_ok=True)
    os.environ.setdefault("EDITOR_OUTER_TEMP", os.environ["TEMP"])
    os.environ.update(TEMP=str(spare), TMP=str(spare), MPLCONFIGDIR=str(spare / "matplotlib"), HF_HOME=str(HOME / "models" / "hub"))
    os.environ.setdefault("EDITOR_DATA", str(HOME))
    os.environ.setdefault("EDITOR_EXPORTS", str(ROOT / "Finished videos"))
    os.environ["PATH"] = f"{first_run.TOOLS / 'ffmpeg'}{os.pathsep}{os.environ['PATH']}"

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


def update():
    """Get the newest version from GitHub. True when something changed.

    Without internet, a GitHub sign-in, or Git, the editor opens as it is. update.bat shows what is wrong."""
    git = shutil.which("git") or str(Path(os.environ.get("ProgramFiles", "")) / "Git" / "cmd" / "git.exe")
    quiet = dict(os.environ, GIT_TERMINAL_PROMPT="0", GCM_INTERACTIVE="0")  # no question and no sign-in window at every start

    def run(*words):
        return subprocess.Popen([git, *words], cwd=ROOT, env=quiet, stdin=subprocess.DEVNULL, stdout=sys.stdout, stderr=sys.stderr)

    def version():
        return subprocess.run([git, "rev-parse", "HEAD"], cwd=ROOT, env=quiet, capture_output=True).stdout
    try:
        before = version()
        # A slow download is left alone, and the next start uses it. Only the short step that changes files is waited for.
        if run("fetch", "--quiet", "--no-auto-maintenance").wait(8) == 0:
            run("merge", "--ff-only", "--quiet", "@{upstream}").wait()
        return version() != before
    except (OSError, subprocess.TimeoutExpired) as error:
        print("No update:", error)
        return False


def only_one():
    """Held while the editor starts, so an impatient second click does not start it twice. None when another start holds it."""
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.CreateMutexW.restype = ctypes.c_void_p
    handle = ctypes.c_void_p(kernel.CreateMutexW(None, False, "AhhbodeVideoIsStarting"))
    taken = ctypes.get_last_error() == 183  # ERROR_ALREADY_EXISTS

    def let_go():
        kernel.CloseHandle(handle)
    return let_go() if taken else let_go


def message(text):
    ctypes.windll.user32.MessageBoxW(None, text, "Ahhbode Video", 0x10)


def load_editor(folder):
    """Import the editor from this folder, also when another version is loaded."""
    versions = tweak.home()
    for name, module in list(sys.modules.items()):  # only the editor's own files: Python itself is inside this folder too
        place = Path(getattr(module, "__file__", None) or "/").parent
        if name not in ("__main__", "desktop", "first_run", "shortcut", "tweak") and (place == ROOT or place.parent == versions):
            del sys.modules[name]
    sys.path[:] = [str(folder)] + [p for p in sys.path if not Path(p).is_relative_to(versions)]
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
    program = browser()
    if not program:
        return message("The editor needs Microsoft Edge or Google Chrome. Please install one of them and try again.")
    if Path(sys.prefix).resolve() != first_run.VENV:
        let_go = only_one()
        if not let_go:
            return
        if "--update" in sys.argv and update():  # start again, with the new files
            let_go()
            subprocess.Popen([sys.executable, str(ROOT / "desktop.py")], cwd=ROOT)
        elif first_run.ready() or first_run.show(program, HOME):
            editor = subprocess.Popen([str(first_run.python()), str(ROOT / "desktop.py")], cwd=ROOT)
            while editor.poll() is None and not (HOME / "address.txt").exists():
                time.sleep(0.3)
        return
    shutil.rmtree(HOME / "temp", ignore_errors=True)
    (HOME / "temp").mkdir(exist_ok=True)
    mutex = ctypes.windll.kernel32.CreateMutexW(None, False, "VideoEditorIsOpen")
    again = threading.Event()
    tweak.RESTART.append(again.set)
    server, web = open_server()
    url = f"http://127.0.0.1:{web.server_address[1]}/"
    windows = []

    def show():
        windows.append(subprocess.Popen([program, f"--app={url}", f"--user-data-dir={HOME / 'window'}", "--no-first-run",
                                         "--no-default-browser-check", "--disable-sync", "--start-maximized"], cwd=Path.home()))
        return {"ok": True}

    def serve():
        server.SHOW.append(show)
        threading.Thread(target=web.serve_forever, daemon=True).start()
    serve()
    (HOME / "address.txt").write_text(url)
    show()
    try:
        shortcut.make()
    except OSError as error:  # the editor works without it
        print("No shortcut:", error)
    while any(w.poll() is None for w in windows) or any(j["state"] == "running" for j in server.JOBS.values()):
        shortcut.mark({w.pid for w in windows})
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
