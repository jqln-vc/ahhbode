"""Starts the editor like any other Windows program: its own window and no terminal.

Everything stays inside the editor's folder: projects and downloads in `data`, films in `Finished videos`.
Closing the window ends the program, after a running export.
"""
import ctypes
import os
import shutil
import sys
import threading
import time
from pathlib import Path

import first_run  # it also makes the shared folder known
import desk
import tweak  # always the one from GitHub, so the way back cannot break

ROOT = Path(__file__).resolve().parent
HOME = ROOT / "data"
APP = desk.App(ROOT)
browser = desk.browser  # tweak.py asks for it here


def prepare():
    """Every place where the editor or its helpers write is inside the folder, so deleting it leaves nothing behind."""
    os.environ.setdefault("EDITOR_OUTER_TEMP", os.environ["TEMP"])
    desk.prepare(HOME)
    os.environ.update(MPLCONFIGDIR=str(HOME / "temp" / "matplotlib"), HF_HOME=str(HOME / "models" / "hub"))
    os.environ.setdefault("EDITOR_DATA", str(HOME))
    os.environ.setdefault("EDITOR_EXPORTS", str(ROOT / "Finished videos"))
    os.environ["PATH"] = f"{first_run.TOOLS / 'ffmpeg'}{os.pathsep}{os.environ['PATH']}"


def load_editor(folder):
    """Import the editor from this folder, also when another version is loaded."""
    versions = tweak.home()
    for name, module in list(sys.modules.items()):  # only the editor's own files: Python itself is inside this folder too
        place = Path(getattr(module, "__file__", None) or "/").parent
        if name not in ("__main__", "desktop", "first_run", "tweak") and (place == ROOT or place.parent == versions):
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
    if desk.show_running(APP):
        return
    desk.keep_log(HOME)
    program = desk.browser()
    if not program:
        return desk.message(APP.name, "The editor needs Microsoft Edge or Google Chrome. Please install one of them and try again.")
    if Path(sys.prefix).resolve() != first_run.VENV:
        return desk.hand_over(APP, [str(first_run.parts.python(ROOT)), str(ROOT / "desktop.py")], first_run.ready, lambda: first_run.show(program))
    shutil.rmtree(HOME / "temp", ignore_errors=True)
    (HOME / "temp").mkdir(exist_ok=True)
    mutex = ctypes.windll.kernel32.CreateMutexW(None, False, "VideoEditorIsOpen")
    again = threading.Event()
    tweak.RESTART.append(again.set)
    server, web = open_server()
    url = f"http://127.0.0.1:{web.server_address[1]}/"
    windows = []

    def show():
        windows.append(desk.open_window(program, APP, url, "--start-maximized"))
        return {"ok": True}

    def serve():
        server.SHOW.append(show)
        desk.guard(server.Handler, show, everything=False)
        threading.Thread(target=web.serve_forever, daemon=True).start()
    serve()
    (HOME / "address.txt").write_text(url)
    show()
    desk.make_shortcut()
    while any(w.poll() is None for w in windows) or any(j["state"] == "running" for j in server.JOBS.values()):
        desk.mark(APP, windows)
        if again.wait(0.5):  # the person chose another version of the editor. The page opens itself again.
            again.clear()
            time.sleep(0.5)
            close_server(server, web)
            server, web = open_server(web.server_address[1])
            serve()
    (HOME / "address.txt").unlink(missing_ok=True)
    print("Closed")
    del mutex


if __name__ == "__main__":
    desk.safely(APP.name, HOME, main)
