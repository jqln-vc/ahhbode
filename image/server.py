"""The helper of Ahhbode Image: gives the page its files and keeps the work in this folder.

    python server.py        only for trying changes. The start page of Ahhbode opens the app in its own window.

Only Python's standard library. Reading, drawing, and writing pictures happens in the page.
"""
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse

ROOT = Path(__file__).resolve().parent
WEB, SHARED = ROOT / "web", ROOT.parent / "shared" / "files"
PROJECTS, BRUSHES, FINISHED = ROOT / "data" / "projects", ROOT / "data" / "brushes", ROOT / "Finished images"
PORT = 8430
MOST = 4 << 30  # no picture is larger than this
TYPES = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
         ".json": "application/json", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".png": "image/png", ".jpg": "image/jpeg", ".woff2": "font/woff2",
         ".wasm": "application/wasm", ".txt": "text/plain; charset=utf-8"}
KEPT = {"picture.psd", "small.jpg"}  # the files of one project, beside info.json
LOCK = threading.Lock()
writing = 0


def busy():
    """True while a file is being written, so that nobody closes or updates the app in that moment."""
    return writing > 0


def folder_of(project):
    if not re.fullmatch(r"[0-9a-f]{12}", str(project)):
        raise ValueError("Unknown project.")
    return PROJECTS / project


def info_of(folder):
    try:
        return json.loads((folder / "info.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def replace(path, raw):
    part = path.with_name(f"{path.name}.{uuid.uuid4().hex}.part")
    part.write_bytes(raw)
    os.replace(part, path)


def list_projects():
    found = []
    for folder in PROJECTS.glob("*"):
        picture = folder / "picture.psd"
        if picture.is_file():
            facts = info_of(folder)
            found.append({"id": folder.name, "name": str(facts.get("name", "Untitled")), "width": facts.get("width"), "height": facts.get("height"),
                          "mode": facts.get("mode", "rgb"), "saved": picture.stat().st_mtime, "small": (folder / "small.jpg").is_file()})
    return sorted(found, key=lambda p: -p["saved"])


def note(body):
    """Name and size of a project. Makes the project when there is no id."""
    project = body.get("id") or uuid.uuid4().hex[:12]
    folder = folder_of(project)
    folder.mkdir(parents=True, exist_ok=True)
    with LOCK:
        facts = info_of(folder)
        facts.update({key: body[key] for key in ("name", "width", "height", "mode") if key in body})
        replace(folder / "info.json", json.dumps(facts, ensure_ascii=False).encode())
    return {"id": project}


def delete(body):
    folder = folder_of(body.get("id"))
    if folder.is_dir():
        shutil.rmtree(folder)
    return {"ok": True}


def free_name(name):
    """A name for a finished file that Windows accepts and that replaces nothing."""
    name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', " ", name)
    stem, end = os.path.splitext(name)
    stem = stem.strip(" .")[:120] or "Picture"
    if re.fullmatch(r"(?i)con|prn|aux|nul|com\d|lpt\d", stem):
        stem += " picture"
    path, count = FINISHED / (stem + end), 2
    while path.exists():
        path, count = FINISHED / f"{stem} {count}{end}", count + 1
    return path


def show_folder(_body):
    FINISHED.mkdir(exist_ok=True)
    if sys.platform == "win32":
        os.startfile(FINISHED)
    else:
        subprocess.Popen(["open" if sys.platform == "darwin" else "xdg-open", str(FINISHED)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return {"ok": True}


def drop_brushes(body):
    if not re.fullmatch(r"[0-9a-f]{12}", str(body.get("id"))):
        raise ValueError("Unknown brushes.")
    (BRUSHES / f"{body['id']}.json").unlink(missing_ok=True)
    return {"ok": True}


ACTIONS = {"/api/brushes/delete": drop_brushes, "/api/note": note, "/api/delete": delete, "/api/folder": show_folder}


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *args):
        pass

    def allowed(self):
        """Only this computer's own page may use the helper, no other website."""
        port = self.server.server_address[1]
        hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}
        origin = self.headers.get("Origin")
        if self.headers.get("Host") in hosts and (not origin or urlparse(origin).netloc in hosts):
            return True
        self.close_connection = True
        self.reply({"error": "Not allowed"}, 403)
        return False

    def reply(self, data, status=200):
        raw = json.dumps(data).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def send_file(self, base, relative):
        path = (base / relative).resolve()
        if not path.is_relative_to(base.resolve()) or not path.is_file():
            return self.reply({"error": "Not found"}, 404)
        with path.open("rb") as handle:
            self.send_response(200)
            self.send_header("Content-Type", TYPES.get(path.suffix.lower(), "application/octet-stream"))
            self.send_header("Content-Length", str(os.fstat(handle.fileno()).st_size))
            self.send_header("Cache-Control", "no-cache")
            self.end_headers()
            try:
                shutil.copyfileobj(handle, self.wfile, 1 << 20)
            except (ConnectionError, TimeoutError):  # the page was closed
                self.close_connection = True

    def do_GET(self):
        if not self.allowed():
            return
        path = unquote(urlparse(self.path).path)
        if path == "/api/projects":
            return self.reply(list_projects())
        if path == "/api/brushes":
            return self.reply(sorted(p.stem for p in BRUSHES.glob("*.json")))
        match = re.fullmatch(r"/api/brushes/([0-9a-f]{12}\.json)", path)
        if match:
            return self.send_file(BRUSHES, match[1])
        match = re.fullmatch(r"/api/projects/([0-9a-f]{12})/([a-z.]+)", path)
        if match and match[2] in KEPT:
            return self.send_file(PROJECTS / match[1], match[2])
        if path.startswith("/shared/files/"):
            return self.send_file(SHARED, path[len("/shared/files/"):])
        return self.send_file(WEB, path.lstrip("/") or "index.html")

    def do_POST(self):
        if not self.allowed():
            return
        action, size = ACTIONS.get(urlparse(self.path).path), int(self.headers.get("Content-Length") or 0)
        if size > 1 << 20:
            self.close_connection = True
            return self.reply({"error": "Too large"}, 413)
        raw = self.rfile.read(size)
        if not action:
            return self.reply({"error": "Not found"}, 404)
        try:
            self.reply(action(json.loads(raw or b"{}")))
        except (OSError, ValueError, AttributeError) as error:
            self.reply({"error": str(error)}, 400)

    def do_PUT(self):
        """A file from the page: a part of a project, a group of brushes, or a finished picture."""
        global writing
        if not self.allowed():
            return
        path, size = unquote(urlparse(self.path).path), int(self.headers.get("Content-Length") or -1)
        match, finished = re.fullmatch(r"/api/projects/([0-9a-f]{12})/([a-z.]+)", path), path.startswith("/api/finished/")
        brushes = re.fullmatch(r"/api/brushes/([0-9a-f]{12}\.json)", path)
        if not 0 <= size <= MOST or not (finished or brushes or match and match[2] in KEPT):
            self.close_connection = True
            return self.reply({"error": "Not found"}, 404)
        folder = FINISHED if finished else BRUSHES if brushes else folder_of(match[1])
        part = folder / f"{uuid.uuid4().hex}.part"
        with LOCK:
            writing += 1
        try:
            folder.mkdir(parents=True, exist_ok=True)
            left = size
            with part.open("wb") as handle:
                while left:
                    chunk = self.rfile.read(min(left, 1 << 20))
                    if not chunk:
                        raise ConnectionError("The page was closed before the file was complete.")
                    handle.write(chunk)
                    left -= len(chunk)
            with LOCK:
                target = free_name(path[len("/api/finished/"):]) if finished else folder / (brushes[1] if brushes else match[2])
                self.put(part, target)
            self.reply({"name": target.name, "folder": str(folder)})
        except OSError as error:
            self.close_connection = True
            part.unlink(missing_ok=True)
            try:
                self.reply({"error": f"The file could not be saved. {error.strerror or error}"}, 500)
            except OSError:
                pass
        finally:
            with LOCK:
                writing -= 1

    @staticmethod
    def put(part, target):
        """Take the place of the old file only when the new one is complete. A virus scanner may hold it for a moment."""
        for attempt in range(10):
            try:
                return os.replace(part, target)
            except PermissionError:
                if attempt == 9:
                    raise
                time.sleep(.2)


if __name__ == "__main__":
    print(f"http://127.0.0.1:{PORT}")
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
