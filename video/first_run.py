"""Prepares the editor inside its own folder, after a download from GitHub. Nothing is installed on the computer.

start.bat puts Python in `tools`. This file adds FFmpeg there and the packages in `.venv`, and shows the progress in a
window. It runs again by itself when an update needs other packages. Deleting the folder removes everything.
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
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
TOOLS, VENV = ROOT / "tools", ROOT / ".venv"
FFMPEG = ("https://github.com/GyanD/codexffmpeg/releases/download/9.1/ffmpeg-9.1-essentials_build.zip",
          "b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd", 119_467_219)


def python():
    return VENV / "Scripts" / "pythonw.exe"


def wanted():
    return hashlib.sha256((ROOT / "requirements.txt").read_bytes() + sys.version.encode()).hexdigest()


def mark():
    return VENV / "ready.txt"


def ready():
    """Whether everything is here. After the folder was moved, the environment is told where its Python is now."""
    if not (python().is_file() and (TOOLS / "ffmpeg" / "ffprobe.exe").is_file() and mark().is_file() and mark().read_text() == wanted()):
        return False
    facts = VENV / "pyvenv.cfg"
    lines = facts.read_text(encoding="utf-8").splitlines()
    now = [f"home = {Path(sys.base_prefix)}" if line.startswith("home") else line for line in lines]
    if now != lines:
        facts.write_text("\n".join(now) + "\n", encoding="utf-8")
    return True


def get_ffmpeg(report):
    url, sha256, size = FFMPEG
    part = TOOLS / "ffmpeg.zip"
    # Windows' own curl uses the certificates of the computer. Short names, because it cannot write to every folder name.
    run = subprocess.Popen([r"C:\Windows\System32\curl.exe", "-fsSL", "--retry", "3", "-C", "-", "-o", part.name, url], cwd=TOOLS)
    while run.poll() is None:
        time.sleep(0.3)
        report(part.stat().st_size / size if part.exists() else 0)
    if not part.exists() or hashlib.sha256(part.read_bytes()).hexdigest() != sha256:
        part.unlink(missing_ok=run.returncode == 0)
        raise RuntimeError("The download did not finish. Check the internet connection and try again.")
    new = TOOLS / "ffmpeg.new"
    shutil.rmtree(new, ignore_errors=True)
    new.mkdir()
    with zipfile.ZipFile(part) as pack:
        for entry in pack.namelist():
            name = entry.rsplit("/", 1)[-1]
            if name in ("ffmpeg.exe", "ffprobe.exe") or name.upper().startswith(("LICENSE", "README")):
                (new / name).write_bytes(pack.read(entry))
    shutil.rmtree(TOOLS / "ffmpeg", ignore_errors=True)
    new.rename(TOOLS / "ffmpeg")
    part.unlink()


def get_packages(report):
    plain = dict(os.environ, PYTHONUTF8="1")  # folder names may hold any letters
    program = VENV / "Scripts" / "python.exe"
    mark().unlink(missing_ok=True)
    if not (program.is_file() and f"home = {Path(sys.base_prefix)}" in (VENV / "pyvenv.cfg").read_text(encoding="utf-8")):
        subprocess.run([sys.executable, "-m", "venv", "--clear", str(VENV)], check=True, capture_output=True, env=plain)
    run = subprocess.Popen([str(program), "-m", "pip", "--isolated", "install", "--no-cache-dir", "--only-binary=:all:", "--disable-pip-version-check",
                            "--progress-bar", "off", "-r", str(ROOT / "requirements.txt")], stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                           text=True, encoding="utf-8", errors="replace", env=plain)
    steps = 0
    for line in run.stdout:
        print(line, end="")
        if line.lstrip().startswith(("Collecting", "Downloading", "Installing")):
            steps += 1
            report(1 - 0.975 ** steps)  # how many there are is not known, so the bar slows down
    if run.wait():
        raise RuntimeError("Some parts could not be downloaded. Check the internet connection and try again.")
    mark().write_text(wanted())


PAGE = """<!DOCTYPE html><html lang="en"><meta charset="utf-8"><title>Getting the editor ready</title><style>
body{margin:0;height:100vh;display:grid;place-items:center;background:linear-gradient(135deg,#1d3557,#6e1a2d);color:#fbf7f2;font:17px/1.5 "Segoe UI",sans-serif}
main{width:min(460px,86vw)}h1{font-weight:400;margin:0 0 6px}p{margin:0 0 20px;opacity:.85}
div{height:10px;border-radius:9px;background:#0004;overflow:hidden}i{display:block;height:100%;width:0;border-radius:9px;background:#b5573a;transition:width .4s}
button{font:inherit;border:0;border-radius:99px;padding:9px 22px;background:#b5573a;color:inherit;margin-top:18px}</style>
<main><h1 id="t">Getting the editor ready</h1><p id="p"></p><div><i id="b"></i></div><button id="a" hidden>Try again</button></main><script>
const $ = id => document.getElementById(id);
$("a").onclick = () => fetch("again", { method: "POST" });
setInterval(async () => { try { const s = await (await fetch("state")).json();
  $("p").textContent = s.error || s.text; $("b").style.width = s.part * 100 + "%"; $("a").hidden = !s.error; if (s.done) window.close();
} catch { window.close(); } }, 500);</script></html>"""


def prepare(state):
    """The steps, with their share of the bar."""
    note = "This happens only once. Everything stays inside the editor's folder."
    try:
        TOOLS.mkdir(exist_ok=True)
        state.update(error="", part=0, text="Getting the video tools. " + note)
        if not (TOOLS / "ffmpeg" / "ffprobe.exe").is_file():
            get_ffmpeg(lambda p: state.update(part=p * 0.35))
        state.update(part=0.35, text="Getting the parts for speech and faces. " + note)
        get_packages(lambda p: state.update(part=0.35 + p * 0.65))
        state.update(part=1, text="Opening the editor.", done=True)
    except Exception as error:
        traceback.print_exc()
        state.update(error=str(error) if isinstance(error, RuntimeError) else "Something went wrong. Details are in data\\log.txt.")


def show(program, home):
    """Prepare in a window. Returns True when the editor can start, False when the person closed the window."""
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
            self.answer(json.dumps(state).encode()) if self.path == "/state" else self.answer(PAGE.encode(), "text/html; charset=utf-8")

        def do_POST(self):
            if self.path == "/again" and state["error"]:
                threading.Thread(target=prepare, args=(state,), daemon=True).start()
            self.answer(b'{"ok": true}')  # also for a second double-click, which asks whether the editor is open

    web = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=web.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{web.server_address[1]}/"
    address, profile = home / "address.txt", home / "first-window"  # the editor's own window needs a profile nobody else holds
    address.write_text(url)
    window = subprocess.Popen([program, f"--app={url}", f"--user-data-dir={profile}", "--no-first-run", "--no-default-browser-check",
                               "--disable-sync", "--window-size=620,420"], cwd=Path.home())
    threading.Thread(target=prepare, args=(state,), daemon=True).start()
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
