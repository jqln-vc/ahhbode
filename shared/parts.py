"""Prepares an app inside its own folder. Nothing is installed on the computer.

The packages in the app's `requirements.txt` go into its `.venv`, with the progress in a window. This runs again by
itself when an update needs other packages. An app without `requirements.txt` needs none of this.
"""
import hashlib
import json
import os
import shutil
import subprocess
import sys
import threading
import time
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


def python(folder):
    """The app's own Python, or the common one when it needs no packages."""
    return folder / ".venv" / "Scripts" / "pythonw.exe" if (folder / "requirements.txt").is_file() else Path(sys.base_prefix) / "pythonw.exe"


def wanted(folder):
    return hashlib.sha256((folder / "requirements.txt").read_bytes() + sys.version.encode()).hexdigest()


def ready(folder):
    """Whether the packages are here. After the folder was moved, the environment is told where its Python is now."""
    if not (folder / "requirements.txt").is_file():
        return True
    place = folder / ".venv"
    mark, facts = place / "ready.txt", place / "pyvenv.cfg"
    if not (python(folder).is_file() and mark.is_file() and mark.read_text() == wanted(folder)):
        return False
    lines = facts.read_text(encoding="utf-8").splitlines()
    now = [f"home = {Path(sys.base_prefix)}" if line.startswith("home") else line for line in lines]
    if now != lines:
        facts.write_text("\n".join(now) + "\n", encoding="utf-8")
    return True


def get_packages(folder, report):
    plain = dict(os.environ, PYTHONUTF8="1")  # folder names may hold any letters
    place = folder / ".venv"
    program, mark = place / "Scripts" / "python.exe", place / "ready.txt"
    mark.unlink(missing_ok=True)
    if not (program.is_file() and f"home = {Path(sys.base_prefix)}" in (place / "pyvenv.cfg").read_text(encoding="utf-8")):
        subprocess.run([str(Path(sys.base_prefix) / "pythonw.exe"), "-m", "venv", "--clear", str(place)], check=True, capture_output=True, env=plain)
    run = subprocess.Popen([str(program), "-m", "pip", "--isolated", "install", "--no-cache-dir", "--only-binary=:all:", "--disable-pip-version-check",
                            "--progress-bar", "off", "-r", str(folder / "requirements.txt")], stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                           text=True, encoding="utf-8", errors="replace", env=plain)
    steps = 0
    for line in run.stdout:
        print(line, end="")
        if line.lstrip().startswith(("Collecting", "Downloading", "Installing")):
            steps += 1
            report(1 - 0.975 ** steps)  # how many there are is not known, so the bar slows down
    if run.wait():
        raise RuntimeError("Some parts could not be downloaded. Check the internet connection and try again.")
    mark.write_text(wanted(folder))


PAGE = """<!DOCTYPE html><html lang="en"><meta charset="utf-8"><title>Getting NAME ready</title><style>
body{margin:0;height:100vh;display:grid;place-items:center;background:linear-gradient(135deg,#1d3557,#6e1a2d);color:#fbf7f2;font:17px/1.5 "Segoe UI",sans-serif}
main{width:min(460px,86vw)}h1{font-weight:400;margin:0 0 6px}p{margin:0 0 20px;opacity:.85}
div{height:10px;border-radius:9px;background:#0004;overflow:hidden}i{display:block;height:100%;width:0;border-radius:9px;background:#b5573a;transition:width .4s}
button{font:inherit;border:0;border-radius:99px;padding:9px 22px;background:#b5573a;color:inherit;margin-top:18px}</style>
<main><h1>Getting NAME ready</h1><p id="p"></p><div><i id="b"></i></div><button id="a" hidden>Try again</button></main><script>
const $ = id => document.getElementById(id);
$("a").onclick = () => fetch("again", { method: "POST" });
setInterval(async () => { try { const s = await (await fetch("state")).json();
  $("p").textContent = s.error || s.text; $("b").style.width = s.part * 100 + "%"; $("a").hidden = !s.error; if (s.done) window.close();
} catch { window.close(); } }, 500);</script></html>"""


def prepare(folder, state, more):
    """The steps, with their share of the bar. `more` is None, or a text and a function for a step before the packages."""
    note = "This happens only once. Everything stays inside the app's folder."
    try:
        state.update(error="", part=0, text="Getting the parts it needs. " + note)
        begin = 0
        if more:
            begin = 0.35
            state.update(text=f"{more[0]} {note}")
            more[1](lambda p: state.update(part=p * begin))
            state.update(part=begin, text="Getting the other parts. " + note)
        if not ready(folder):
            get_packages(folder, lambda p: state.update(part=begin + p * (1 - begin)))
        state.update(part=1, text="Opening.", done=True)
    except Exception as error:
        traceback.print_exc()
        state.update(error=str(error) if isinstance(error, RuntimeError) else "Something went wrong. Details are in data\\log.txt.")


def show(program, folder, name, more=None):
    """Prepare in a window. Returns True when the app can start, False when the person closed the window."""
    state = {"text": "", "part": 0, "error": "", "done": False}

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def answer(self, raw, kind="application/json"):
            self.send_response(200)
            self.send_header("Content-Type", kind)
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def do_GET(self):
            self.answer(json.dumps(state).encode()) if self.path == "/state" else self.answer(PAGE.replace("NAME", name).encode(), "text/html; charset=utf-8")

        def do_POST(self):
            if self.path == "/again" and state["error"]:
                threading.Thread(target=prepare, args=(folder, state, more), daemon=True).start()
            self.answer(b'{"ok": true}')  # also for a second double-click, which asks whether the app is open

    web = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=web.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{web.server_address[1]}/"
    address, profile = folder / "data" / "address.txt", folder / "data" / "first-window"  # the app's own window needs a profile nobody else holds
    address.write_text(url)
    window = subprocess.Popen([program, f"--app={url}", f"--user-data-dir={profile}", "--no-first-run", "--no-default-browser-check",
                               "--disable-sync", "--window-size=620,420"], cwd=Path.home())
    threading.Thread(target=prepare, args=(folder, state, more), daemon=True).start()
    while window.poll() is None and not state["done"]:
        time.sleep(0.3)
    address.unlink(missing_ok=True)
    if state["done"]:
        try:
            window.wait(8)
        except subprocess.TimeoutExpired:
            window.terminate()
    shutil.rmtree(profile, ignore_errors=True)
    return state["done"]
