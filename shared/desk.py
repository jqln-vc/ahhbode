"""Opens an app like any other Windows program: its own window and no terminal.

    tools\\python\\pythonw.exe shared\\desk.py image

What an app has in its folder:
- app.json: name, one line about it, a port of its own, and its place on the start page (1 is the first, without it the last).
- server.py: a class `Handler` for the page and its addresses. Importing the file starts nothing. Optional functions:
  `begin()` runs before the window opens, and `busy()` is true while closing has to wait.
- requirements.txt, when it needs packages, and icon.ico.
- "start" in app.json, when it opens itself. The video editor does, with desktop.py, and uses the functions below.

Every app is a process of its own, so an error in one does not reach the others. Everything it writes stays in its
folder. This file answers /api/show and /api/home for every app, and refuses requests from other websites.
"""
import ctypes
import hashlib
import importlib
import json
import os
import shutil
import subprocess
import sys
import threading
import time
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

import parts
import shortcut

if sys.platform == "win32":
    import winreg

TOP = Path(__file__).resolve().parent.parent
PYTHON = TOP / "video" / "tools" / "python" / "pythonw.exe"  # one for all apps. start.bat gets it
CLOSED = 3  # the person closed the window that gets the missing parts
OUTSIDE = "AHHBODE_OUTSIDE"  # the person's own TEMP and PATH, for programs that are not part of the app


class App:
    def __init__(self, folder):
        self.folder, self.key = folder, folder.name
        facts = json.loads((folder / "app.json").read_text(encoding="utf-8"))
        self.name, self.about, self.port = facts["name"], facts["about"], facts["port"]
        self.place = int(facts.get("place", 99))
        self.script = folder / facts["start"] if "start" in facts else None
        self.data, self.icon = folder / "data", folder / facts.get("icon", "icon.ico")
        # A moved folder gets another ID, so its window does not join a pin that no longer works.
        self.id = f"Ahhbode.{self.key.title()}." + hashlib.sha256(os.path.normcase(folder).encode()).hexdigest()[:12]

    def built(self):
        return (self.script or self.folder / "server.py").is_file()

    def words(self, *more):
        """What Python is given to open this app."""
        return [str(self.script)] if self.script else [str(Path(__file__).resolve()), self.key, *more]

    def address(self):
        try:
            return (self.data / "address.txt").read_text()
        except OSError:
            return None

    def is_open(self):
        try:
            return bool(self.address()) and urllib.request.urlopen(self.address(), timeout=2).status == 200
        except (OSError, ValueError):
            return False


def apps():
    """All apps but the start page, in the order of "place" in app.json. A broken app.json hides only its own app."""
    found = []
    for facts in TOP.glob("*/app.json"):
        try:
            found.append(App(facts.parent))
        except (OSError, ValueError, KeyError) as error:
            print("Left out:", facts, error)
    return sorted((a for a in found if a.key != "home"), key=lambda a: (a.place, a.port))


def outside():
    """The environment as it was before an app changed it for itself."""
    kept = {k: v for k, v in os.environ.items() if not k.startswith(("AHHBODE_", "EDITOR_")) and k not in ("MPLCONFIGDIR", "HF_HOME", "__PYVENV_LAUNCHER__")}
    return kept | json.loads(os.environ.get(OUTSIDE, "{}"))


def prepare(data):
    """Temporary files stay inside the app's folder, and helper programs open no black window."""
    spare = data / "temp"
    spare.mkdir(parents=True, exist_ok=True)
    os.environ.setdefault(OUTSIDE, json.dumps({name: os.environ[name] for name in ("TEMP", "TMP", "PATH") if name in os.environ}))
    os.environ.update(TEMP=str(spare), TMP=str(spare))
    plain = subprocess.Popen.__init__

    def quiet(self, *args, **options):
        options["creationflags"] = options.get("creationflags", 0) | subprocess.CREATE_NO_WINDOW
        plain(self, *args, **options)
    subprocess.Popen.__init__ = quiet


def keep_log(data):
    path = data / "log.txt"
    if path.exists() and path.stat().st_size > 2_000_000:
        path.unlink()
    sys.stdout = sys.stderr = path.open("a", encoding="utf-8", buffering=1)
    print("\nStarted", time.strftime("%Y-%m-%d %H:%M:%S"))


def show_running(app):
    """Bring up the app when it is already open. False when it is not."""
    try:
        with urllib.request.urlopen(urllib.request.Request(app.address() + "api/show", data=b"{}"), timeout=5) as answer:
            return bool(json.load(answer).get("ok"))
    except (OSError, ValueError, TypeError):
        return False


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


def message(name, text):
    ctypes.windll.user32.MessageBoxW(None, text, name, 0x10)


def update():
    """Get the newest version of all apps from GitHub: "new", "same", or "none" when that was not possible.

    Without internet, a GitHub sign-in, or Git, everything opens as it is. update.bat shows what is wrong."""
    git = shutil.which("git") or str(Path(os.environ.get("ProgramFiles", "")) / "Git" / "cmd" / "git.exe")
    quiet = dict(os.environ, GIT_TERMINAL_PROMPT="0", GCM_INTERACTIVE="0")  # no question and no sign-in window at every start

    def run(*words):
        return subprocess.Popen([git, *words], cwd=TOP, env=quiet, stdin=subprocess.DEVNULL, stdout=sys.stdout, stderr=sys.stderr)

    def version():
        return subprocess.run([git, "rev-parse", "HEAD"], cwd=TOP, env=quiet, capture_output=True).stdout
    try:
        before = version()
        # A slow download is left alone, and the next start uses it. Only the short step that changes files is waited for.
        if run("fetch", "--quiet", "--no-auto-maintenance").wait(8) or run("merge", "--ff-only", "--quiet", "@{upstream}").wait():
            return "none"
        return "same" if version() == before else "new"
    except (OSError, subprocess.TimeoutExpired) as error:
        print("No update:", error)
        return "none"


def only_one(app):
    """Held while the app starts, so an impatient second click does not start it twice. None when another start holds it."""
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.CreateMutexW.restype = ctypes.c_void_p
    handle = ctypes.c_void_p(kernel.CreateMutexW(None, False, app.id + ".Starting"))
    taken = ctypes.get_last_error() == 183  # ERROR_ALREADY_EXISTS

    def let_go():
        kernel.CloseHandle(handle)
    return let_go() if taken else let_go


def hand_over(app, command, ready, show):
    """The first process: update if asked, get what is missing, then start the app with its own Python."""
    let_go = only_one(app)
    if not let_go:
        return
    if "--update" in sys.argv and update() == "new":  # start again, with the new files
        let_go()
        subprocess.Popen([sys.executable, *(w for w in sys.argv if w != "--update")], cwd=app.folder)
    elif ready() or show():
        began = time.time()
        process = subprocess.Popen(command, cwd=app.folder)
        while process.poll() is None and not opened_since(app, began):
            time.sleep(0.2)
        if process.poll():
            sys.exit(process.returncode)
    else:
        sys.exit(CLOSED)


def opened_since(app, began):
    try:
        return (app.data / "address.txt").stat().st_mtime >= began - 1
    except OSError:
        return False


def make_shortcut():
    """The one shortcut for all apps, in the folder that was cloned, so it goes away with it."""
    home = App(TOP / "home")
    try:
        shortcut.make(TOP / "Ahhbode.lnk", PYTHON, subprocess.list2cmdline(home.words()), TOP, home.icon, home.about, home.id)
    except OSError as error:  # the apps work without it
        print("No shortcut:", error)


def mark(app, windows):
    """The app's name and icon for its windows in the taskbar."""
    command = subprocess.list2cmdline([str(PYTHON), *app.words(), *([] if app.key == "home" else ["--update"])])
    shortcut.mark({w.pid for w in windows}, app.id, command, app.name, app.icon)


def open_window(program, app, url, *more):
    return subprocess.Popen([program, f"--app={url}", f"--user-data-dir={app.data / 'window'}", "--no-first-run",
                             "--no-default-browser-check", "--disable-sync", *more], cwd=Path.home())


def open_home():
    home = App(TOP / "home")
    subprocess.Popen([str(PYTHON), *home.words()], cwd=home.folder, env=outside())
    return {"ok": True}


def guard(handler, show, everything=True):
    """Answer the common addresses, and refuse other websites. `handler` is changed in place."""
    common = {"/api/show": show, "/api/home": open_home}

    def ours(self):
        host = self.headers.get("Host", "")
        return host.rsplit(":", 1)[0] in ("127.0.0.1", "localhost") and self.headers.get("Origin") in (None, "http://" + host)

    def careful(plain):
        def do(self):
            found = common.get(self.path) if self.command == "POST" else None
            if (found or everything) and not ours(self):
                self.close_connection = True
                self.rfile.read(min(int(self.headers.get("Content-Length") or 0), 1_000_000))  # or Windows cuts the answer off
                return self.send_error(403)
            if not found:
                return plain(self) if plain else self.send_error(501)
            self.rfile.read(int(self.headers.get("Content-Length") or 0))
            raw = json.dumps(found()).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)
        return do
    for name in {"do_POST", *(n for n in dir(handler) if everything and n.startswith("do_"))}:
        setattr(handler, name, careful(getattr(handler, name, None)))


class Server(ThreadingHTTPServer):
    request_queue_size = 128  # a page asks for many files at once, and with the usual 5 Windows may refuse one of them
    allow_reuse_address = False  # on Windows, "reuse" would let two programs share the port without an error


def serve(handler, port):
    try:
        return Server(("127.0.0.1", port), handler)
    except OSError:  # another program uses the usual port
        return Server(("127.0.0.1", 0), handler)


def run(app):
    prepare(app.data)
    if show_running(app):
        return
    keep_log(app.data)
    program = browser()
    if not program:
        return message(app.name, "This needs Microsoft Edge or Google Chrome. Please install one of them and try again.")
    if "--go" not in sys.argv:
        rest = [w for w in sys.argv[2:] if w != "--update"]
        return hand_over(app, [str(parts.python(app.folder)), *app.words("--go", *rest)], lambda: parts.ready(app.folder),
                         lambda: parts.show(program, app.folder, app.name))
    shutil.rmtree(app.data / "temp", ignore_errors=True)
    (app.data / "temp").mkdir(exist_ok=True)
    os.chdir(app.folder)
    sys.path.insert(0, str(app.folder))
    server = importlib.import_module("server")
    windows, size = [], ["--window-size=1040,680"] if app.key == "home" else ["--start-maximized"]

    def show():
        windows.append(open_window(program, app, url, *size))
        return {"ok": True}
    guard(server.Handler, show)
    web = serve(server.Handler, app.port)
    url = f"http://127.0.0.1:{web.server_address[1]}/"
    threading.Thread(target=web.serve_forever, daemon=True).start()
    getattr(server, "begin", lambda: None)()
    (app.data / "address.txt").write_text(url)
    show()
    make_shortcut()
    busy = getattr(server, "busy", lambda: False)
    while any(w.poll() is None for w in windows) or busy():
        mark(app, windows)
        time.sleep(0.5)
    (app.data / "address.txt").unlink(missing_ok=True)
    print("Closed")


def safely(name, data, work):
    """Run, and say so in a window when it does not work."""
    try:
        work()
    except Exception:
        import traceback
        traceback.print_exc()
        if "AHHBODE_FROM_HOME" not in os.environ:  # the start page says it by itself
            message(name, f"{name} could not start. Details are in {data / 'log.txt'}")
        sys.exit(1)


if __name__ == "__main__":
    chosen = App(TOP / Path(sys.argv[1]).name)
    safely(chosen.name, chosen.data, lambda: run(chosen))
