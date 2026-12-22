"""The start page: gets the newest version once, then opens the app the person chooses.

Opened by shared/desk.py, like every app. An app appears here through its app.json, and can be opened once it is built.
"""
import json
import mimetypes
import os
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler
from pathlib import Path

import desk

ROOT = Path(__file__).resolve().parent
NEWEST = {"state": "looking"}  # then new, same, none (GitHub did not answer), or open (an app is in use)
LOOKED = threading.Event()
OPENING = {}  # app: "opening", "open", or what went wrong


def begin():
    def look():
        try:
            if "--updated" in sys.argv:  # update.bat has just done it
                NEWEST["state"] = "same"
            elif any(app.is_open() for app in desk.apps()):  # its files must not change while it is used
                NEWEST["state"] = "open"
            else:
                NEWEST["state"] = desk.update()
        finally:
            LOOKED.set()
    threading.Thread(target=look, daemon=True).start()


def busy():
    return "opening" in OPENING.values()


def launch(key):
    LOOKED.wait(20)
    app = next((a for a in desk.apps() if a.key == key and a.built()), None)
    if not app:
        OPENING[key] = "This app is not here."
        return
    began = time.time()
    try:
        process = subprocess.Popen([str(desk.PYTHON), *app.words()], cwd=app.folder, env=dict(desk.outside(), AHHBODE_FROM_HOME="1"))
        while process.poll() is None and not desk.opened_since(app, began):
            time.sleep(0.2)
        failed = process.poll()
    except OSError as error:
        print(error)
        failed = True
    if failed == desk.CLOSED:
        OPENING[key] = ""
        return
    OPENING[key] = f"It could not start. Details are in {key}\\data\\log.txt." if failed else "open"


def listed():
    return {"newest": NEWEST["state"], "apps": [{"key": a.key, "name": a.name.removeprefix("Ahhbode "), "about": a.about, "built": a.built(),
                                                 "state": OPENING.get(a.key, "")} for a in desk.apps()]}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def answer(self, raw, kind="application/json", status=200):
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        if self.path == "/apps":
            return self.answer(json.dumps(listed()).encode())
        if self.path.startswith("/logo/"):  # /logo/video, /logo/video-dark
            key, _, dark = self.path[6:].partition("-")
            app = next((a for a in desk.apps() if a.key == key), None) or desk.App(ROOT)
            file = app.icon.parent / ("logo-dark.svg" if dark else "logo.svg")
        else:
            file = (ROOT / "web" / (self.path.split("?")[0].lstrip("/") or "index.html")).resolve()
            if self.path == "/icon.ico":
                file = ROOT / "icon.ico"
            elif not file.is_relative_to(ROOT / "web"):
                return self.answer(b"{}", status=404)
        if not file.is_file():
            return self.answer(b"{}", status=404)
        self.answer(file.read_bytes(), mimetypes.guess_type(file.name)[0] or "application/octet-stream")

    def do_POST(self):
        key = self.path.removeprefix("/open/")
        self.rfile.read(int(self.headers.get("Content-Length") or 0))
        if OPENING.get(key) != "opening":
            OPENING[key] = "opening"
            threading.Thread(target=launch, args=(key,), daemon=True).start()
        self.answer(b'{"ok": true}')


if __name__ == "__main__":  # for development, with shared on PYTHONPATH
    web = desk.serve(Handler, int(os.environ.get("PORT", 8410)))
    begin()
    print(f"http://127.0.0.1:{web.server_address[1]}/")
    web.serve_forever()
