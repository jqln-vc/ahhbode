"""Uses the editor on a Windows machine the way a person would, from a fresh clone to deleting the folder.

    python video/tests/try_folder.py

It opens start.bat, chooses the video editor on the start page, later opens every other app that is built, exports films, gets speech to text and Claude Code, tries changed versions of the editor, updates,
and deletes the folder. Then nothing of the editor may be left. Pictures are saved in build/pictures.
Run it only on a spare machine.
"""
import ctypes
import json
import os
import re
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
import winreg
from pathlib import Path

SOURCE = Path(__file__).resolve().parent.parent
CLONE = Path.home() / "Desktop" / "Моя папка" / "apps"  # the whole repository
FOLDER = CLONE / "video"
LINK = CLONE / "Ahhbode.lnk"
DATA, PICTURES = FOLDER / "data", SOURCE / "build" / "pictures"
URL, START = "http://127.0.0.1:8420/api/", "http://127.0.0.1:8410/"
GIT = r"C:\Program Files\Git\cmd"


def check(name, good, detail=""):
    print("ok  " if good else "FAIL", name, detail, flush=True)
    if not good:
        for log in CLONE.glob("*/data/log.txt"):
            print(f"----- {log.parent.parent.name}\n{log.read_text(encoding='utf-8')[-4000:]}")
        sys.exit(1)


def api(path, body=None):
    data = None if body is None else json.dumps(body).encode()
    with urllib.request.urlopen(urllib.request.Request(URL + path, data=data), timeout=120) as answer:
        return json.load(answer)


def follow(job, limit):
    began, seen = time.time(), set()
    while job["state"] == "running" and time.time() - began < limit:
        time.sleep(0.5)
        job = api("job/" + job["id"])
        seen.add(round(job["progress"], 2))
    return job, len(seen), round(time.time() - began)


def until(test, limit):
    end = time.time() + limit
    while time.time() < end:
        try:
            if test():
                return True
        except OSError:
            pass
        time.sleep(0.5)
    return False


def picture(name):
    from PIL import ImageGrab
    PICTURES.mkdir(parents=True, exist_ok=True)
    ImageGrab.grab().save(PICTURES / f"{name}.png")


def windows():
    """Titles and classes of all visible windows."""
    found, user = [], ctypes.windll.user32

    @ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_void_p)
    def each(handle, _):
        if user.IsWindowVisible(ctypes.c_void_p(handle)):
            title, kind = ctypes.create_unicode_buffer(300), ctypes.create_unicode_buffer(300)
            user.GetWindowTextW(ctypes.c_void_p(handle), title, 300)
            user.GetClassNameW(ctypes.c_void_p(handle), kind, 300)
            found.append((handle, title.value, kind.value))
        return True
    user.EnumWindows(each, 0)
    return found


def editor_windows():
    return [w for w in windows() if w[1].startswith("Ahhbode Video") and w[2] == "Chrome_WidgetWin_1"]


def start_pages():
    return [w for w in windows() if w[1] == "Ahhbode" and w[2] == "Chrome_WidgetWin_1"]


def close_editor():
    for handle, *_ in editor_windows() + start_pages():
        ctypes.windll.user32.PostMessageW(ctypes.c_void_p(handle), 0x10, 0, 0)


def start_page(path="apps", post=False):
    with urllib.request.urlopen(urllib.request.Request(START + path, data=b"{}" if post else None), timeout=30) as answer:
        return json.load(answer)


def choose(app, limit=1500):
    """Click an app on the start page, and return what the page says about it in the end."""
    start_page("open/" + app, True)
    said = [""]

    def done():
        try:
            said[0] = next(a["state"] for a in start_page()["apps"] if a["key"] == app)
            return said[0] != "opening"
        except OSError:  # it closed, because the app is open
            said[0] = "open"
            return True
    until(done, limit)
    return said[0]


def still_open():
    """Whether the editor or the start page is running. The handle is given back, or the name would live on in this program."""
    kernel = ctypes.windll.kernel32
    kernel.OpenMutexW.restype = ctypes.c_void_p
    handle = kernel.OpenMutexW(0x100000, False, "VideoEditorIsOpen")
    if handle:
        kernel.CloseHandle(ctypes.c_void_p(handle))
    return bool(handle) or (CLONE / "home/data/address.txt").exists()


def extras_on_film(film, clip):
    """Layers, looks, movement, shorts, and thumbnails with the editor's own Python and FFmpeg."""
    from io import BytesIO
    from PIL import Image
    page = BytesIO()
    Image.new("RGBA", (320, 90), (181, 87, 58, 255)).save(page, "PNG")
    with urllib.request.urlopen(urllib.request.Request(URL + "asset?name=label.png", data=page.getvalue(), method="PUT"), timeout=60) as answer:
        label = json.load(answer)["asset"]
    job, steps, took = follow(api("models", {"names": ["person"]}), 300)
    check("gets the part that finds people", job["state"] == "done", f"{took} s, {steps} steps {job.get('error', '')}")
    look = {"kind": "look", "style": "natural", "color": "#b5573a", "m": film, "s": 0.5, "asset": label, "x": 0.5, "y": 0.3, "wide": 0.5, "high": 0.2}
    job, _, took = follow(api("look", {"media": film, "from": 0.5, "to": 1.5, "look": look}), 200)
    check("prepares a look around the speaker", job["state"] == "done", f"{took} s {job.get('error', '')}")
    check("looks for a face", "face" in api("face", {"media": film, "at": 0.5}))
    layers = [{"kind": "picture", "asset": label, "from": 0, "to": 1, "box": [0.3, 0.7, 0.4, 0.2, 0], "move": "fade"},
              dict(look, **{"from": 1, "to": 2}), {"kind": "zoom", "from": 0, "to": 1, "k0": 1, "k1": 1.2, "x": 0.5, "y": 0.4}]
    for name, more in (("Layers test", {}), ("Short test", {"tall": True})):
        job, _, took = follow(api("export", {"name": name, "segments": [dict(clip, denoise=True)], "layers": layers, **more}), 200)
        check(f"exports: {name}", job["state"] == "done" and Path(job["result"]["path"]).is_file(), f"{took} s {job.get('error', '')}")
    job, _, took = follow(api("moments", {"segments": [clip]}), 200)
    check("looks for thumbnail moments", job["state"] == "done", f"{took} s {job.get('error', '')}")
    job, _, took = follow(api("still", {"media": film, "at": 1, "cut": True}), 200)
    check("looks for a person to cut out", job["state"] == "done" and "panel" in job["result"], f"{took} s {job['state']} {job.get('error', '')}")
    job, _, took = follow(api("models", {"names": ["object"]}), 300)
    check("gets the part that finds things", job["state"] == "done", f"{took} s {job.get('error', '')}")
    job, _, took = follow(api("thing", {"media": film, "at": 1, "x": 0.5, "y": 0.5}), 200)
    # The film is a test picture, so finding nothing is a right answer too. Any other error means that a part is broken.
    check("looks for a thing at a click", job["state"] == "done" or "Nothing clear" in (job.get("error") or ""), f"{took} s {job['state']} {job.get('error', '')}")


def shortcut_facts(link):
    """What Windows itself reads from the shortcut. Not with WScript.Shell, which cannot open paths with Ukrainian letters."""
    script = (f"$p='{link}';$i=(New-Object -ComObject Shell.Application).Namespace((Split-Path $p)).ParseName((Split-Path $p -Leaf));$l=$i.GetLink;"
              "$icon='';$null=$l.GetIconLocation([ref]$icon);[Console]::OutputEncoding=[Text.Encoding]::UTF8;"
              "@{target=$l.Path;words=$l.Arguments;icon=$icon;id=$i.ExtendedProperty('System.AppUserModel.ID');"
              "verbs=@($i.Verbs()|ForEach-Object{$_.Name})}|ConvertTo-Json")
    run = subprocess.run([r"C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe", "-NoProfile", "-Command", script],
                         capture_output=True, text=True, encoding="utf-8", errors="replace")
    return json.loads(run.stdout) if run.stdout.strip() else {"error": run.stderr}


def taskbar_facts(found):
    """ID, command, name, and icon that Windows holds for each of these windows."""
    sys.path.insert(0, str(SOURCE.parent / "shared"))
    import shortcut
    ctypes.windll.ole32.CoInitialize(None)
    facts = []
    for handle, *_ in found:
        store = shortcut.store_of(handle)
        facts.append({name: shortcut.read(store, number) for name, number in
                      (("id", shortcut.IDENTITY), ("command", shortcut.COMMAND), ("name", shortcut.TITLE), ("icon", shortcut.ICON_PLACE))})
        shortcut.let_go(store)
    return facts


def close_all():
    close_editor()
    check("everything ends when its windows are closed", until(lambda: not still_open(), 30))
    time.sleep(1)


def through_shortcut():
    """The shortcut updates first, and still opens everything when GitHub does not answer or wants a sign-in."""
    def opens(what, newest):
        close_all()
        began = time.time()
        os.startfile(LINK)
        shown = until(start_pages, 40)
        took = time.time() - began
        until(lambda: start_page()["newest"] != "looking", 20)
        said = start_page()["newest"]
        check(f"the shortcut opens the start page {what}", shown and said == newest, f"{took:.0f} s, then {time.time() - began - took:.0f} s: {said}")
    git("-C", SOURCE, "commit", "-q", "--allow-empty", "-m", "The newest version")
    opens("after an update", "new")
    check("the shortcut gets the newest version", "The newest version" in git("-C", FOLDER, "log", "-1"))
    before = {w[0] for w in windows()}
    for what, address in (("when GitHub does not answer", "https://10.255.255.1/none"), ("without a connection", "https://127.0.0.1:9/none"),
                          ("without a GitHub sign-in", git("-C", SOURCE, "remote", "get-url", "origin").strip())):
        git("-C", CLONE, "remote", "set-url", "origin", address)
        opens(what, "none")
    check("the video editor still opens", choose("video", 60) == "open" and until(editor_windows, 10))
    others = [w for w in windows() if w[0] not in before and w not in editor_windows() + start_pages()]
    check("asks for no sign-in and shows no other window", not others, str(others))
    close_all()
    git("-C", CLONE, "remote", "set-url", "origin", SOURCE.parent)
    git("-C", SOURCE, "commit", "-q", "--allow-empty", "-m", "One more version")
    subprocess.Popen([FOLDER / "tools/python/pythonw.exe", FOLDER / "desktop.py", "--update"], cwd=FOLDER)  # what the first shortcut and a pin of it hold
    check("a pin of the video editor updates and opens it", until(editor_windows, 60) and "One more version" in git("-C", FOLDER, "log", "-1"))


def other_apps():
    """An app with a package of its own opens, and a broken one stops nothing. Both are only made for this check."""
    page = "<!DOCTYPE html><title>Ahhbode Trial</title>Trial<script>missing()</script>"
    works = f"""from http.server import BaseHTTPRequestHandler
import six
class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        raw = {page!r}.encode()
        self.send_response(200)
        self.send_header("Content-Type", "text/html")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)
"""
    for key, port, code in (("trial", 8490, works), ("broken", 8491, "this is not Python")):
        folder = CLONE / key
        folder.mkdir()
        (folder / "app.json").write_text(json.dumps({"name": "Ahhbode " + key.title(), "about": "", "port": port}))
        (folder / "server.py").write_text(code)
        shutil.copyfile(FOLDER / "web/icon.ico", folder / "icon.ico")
    (CLONE / "trial/requirements.txt").write_text("six\n")
    tests = subprocess.run([FOLDER / "tools/python/python.exe", CLONE / "shared/tests/test_parts.py"], capture_output=True, text=True, encoding="utf-8", errors="replace")
    check("getting the parts notices a standstill", tests.returncode == 0, tests.stderr[-3000:] if tests.returncode else "")
    (CLONE / "half").mkdir()
    (CLONE / "half/app.json").write_text("{")
    said = choose("broken", 60)
    check("an app that cannot start says so on the start page", "could not start" in said, said)
    check("the start page stays open for the other apps", bool(start_pages()))
    check("another app opens with its own packages", choose("trial", 120) == "open" and until(lambda: any(w[1] == "Ahhbode Trial" for w in windows()), 120))
    trial = [w for w in windows() if w[1] == "Ahhbode Trial"]
    time.sleep(1.5)
    check("another app has its own place in the taskbar", taskbar_facts(trial)[0]["id"].startswith("Ahhbode.Trial."))
    check("the start page closes when an app has opened", until(lambda: not (CLONE / "home/data/address.txt").exists(), 20))
    try:
        request = urllib.request.Request("http://127.0.0.1:8490/api/show", data=b"{}", headers={"Origin": "https://example.com"})
        refused = urllib.request.urlopen(request, timeout=10).status
    except urllib.error.HTTPError as error:
        refused = error.code
    check("refuses other websites", refused == 403, str(refused))
    with urllib.request.urlopen(urllib.request.Request("http://127.0.0.1:8490/api/home", data=b"{}"), timeout=10):
        check("another app leads back to the start page", until(start_pages, 30))
    check("the check of a page finds an error in it", "missing is not defined" in page_errors("http://127.0.0.1:8490/"))
    ctypes.windll.user32.PostMessageW(ctypes.c_void_p(trial[0][0]), 0x10, 0, 0)
    check("another app ends when its window is closed", until(lambda: not (CLONE / "trial/data/address.txt").exists(), 20))
    for key in ("trial", "broken", "half"):
        until(lambda: subprocess.run(["cmd", "/c", "rmdir", "/s", "/q", str(CLONE / key)], capture_output=True) and not (CLONE / key).exists(), 20)


def own_versions():
    """Changed copies of the editor: one that works, and one that does not start."""
    run = subprocess.run([FOLDER / ".venv/Scripts/pythonw.exe", FOLDER / "tweak.py", FOLDER], capture_output=True, text=True,
                         encoding="utf-8", errors="replace", env=dict(os.environ, TEMP=str(DATA / "temp"), TMP=str(DATA / "temp")))
    check("can check a changed editor before it is used", run.stdout.strip().endswith("WORKS"), run.stdout[-500:] + run.stderr[-1500:])
    made, place = [], DATA / "versions"
    for name, file, text in (("good", "web/index.html", "<!-- changed -->"), ("bad", "server.py", "\nthis is not Python\n")):
        shutil.copytree(FOLDER, place / name, copy_function=shutil.copyfile,
                        ignore=shutil.ignore_patterns("__pycache__", ".git", ".venv", "tools", "data", "tests", "Finished videos"))
        with (place / name / file).open("a", encoding="utf-8") as handle:
            handle.write(text)
        made.append({"id": name, "from": made[-1]["id"] if made else None, "wishes": [name], "said": "", "when": time.time(), "base": ""})
    (place / "versions.json").write_text(json.dumps({"use": None, "made": made, "tries": 0, "notice": ""}))

    def switch(name):
        run = api("tweak", {})["run"]
        check(f"accepts the version {name}", until(lambda: api("tweak", {"do": "use", "id": name})["on"], 30))
        check("starts again in the same window", until(lambda: api("tweak", {})["run"] > run, 40) and bool(editor_windows()))
        with urllib.request.urlopen(URL[:-4]) as answer:
            return api("tweak", {}), "<!-- changed -->" in answer.read().decode()
    now, changed = switch("good")
    check("uses the changed editor", now["use"] == "good" and changed)
    now, changed = switch("bad")
    check("goes back when a change does not start", now["use"] == "good" and changed and "went back" in now["notice"], str(now))
    now, changed = switch(None)
    check("returns to the editor as it came", now["use"] is None and not changed)


def use():
    consoles = {w[0] for w in windows() if "Console" in w[2]}
    began = time.time()
    os.startfile(CLONE / "start.bat")
    check("opens the start page", until(start_pages, 120), f"{time.time() - began:.0f} s")
    until(lambda: start_page()["newest"] != "looking", 20)
    time.sleep(2)
    picture("0-start-page")
    shown = [a["key"] for a in start_page()["apps"]]
    check("shows image, vector, and video in this order", shown == ["image", "vector", "video"], str(shown))
    facts = shortcut_facts(LINK)
    print("     shortcut:", facts)
    check("makes one shortcut for all apps", (facts.get("target") or "") == str(FOLDER / "tools/python/pythonw.exe") and facts["words"].endswith("home")
          and facts["icon"].startswith(str(CLONE / "home/icon.ico")))
    check("the start page belongs to the shortcut in the taskbar", all(m["id"] == facts["id"] and m["name"] == "Ahhbode" for m in taskbar_facts(start_pages())))
    other_apps()
    start_page("open/video", True)
    until(lambda: any(w[1] == "Getting Ahhbode Video ready" for w in windows()), 90)
    time.sleep(3)
    picture("0-getting-ready")
    check("prepares itself and opens in its own window", until(editor_windows, 1500), f"{time.time() - began:.0f} s")
    tests = subprocess.run([FOLDER / ".venv/Scripts/python.exe", FOLDER / "tests/test_editor.py"], capture_output=True, text=True, encoding="utf-8", errors="replace",
                           env=dict(os.environ, PATH=str(FOLDER / "tools/ffmpeg") + ";" + os.environ["PATH"], EDITOR_DATA=str(DATA / "temp/tests"), TEMP=str(DATA / "temp"),
                                    TMP=str(DATA / "temp"), MPLCONFIGDIR=str(DATA / "temp/matplotlib"), PYTHONUTF8="1"))
    check("passes the checks in test_editor.py", tests.returncode == 0, tests.stderr[-3000:] if tests.returncode else tests.stderr.strip().splitlines()[-3])
    until(lambda: api("tweak", {})["page"] is not None, 60)
    seen = api("tweak", {})["page"]
    check("opens its page without errors", seen == "", str(seen))
    state = api("state")
    check("finds the speech program", state["whisper"])
    time.sleep(4)
    picture("1-first-start")
    check("the start page closes when the editor has opened", until(lambda: not start_pages(), 20))
    api("home", {})
    check("the editor leads back to the start page", until(start_pages, 30))
    until(lambda: start_page()["newest"] != "looking", 20)
    check("does not update while an app is open", start_page()["newest"] == "open")
    check("choosing the editor again uses the same one", choose("video", 60) == "open" and until(lambda: len(editor_windows()) == 2, 20))
    time.sleep(2)
    marks = taskbar_facts(editor_windows())
    check("the editor has its own place in the taskbar", all(m["id"].startswith("Ahhbode.Video.") and m["name"] == "Ahhbode Video"
          and str(FOLDER) in m["command"] and str(FOLDER) in m["icon"] for m in marks), str(marks))

    ffmpeg = FOLDER / "tools/ffmpeg/ffmpeg.exe"
    filters = subprocess.run([ffmpeg, "-hide_banner", "-filters"], capture_output=True, text=True).stdout
    check("has the FFmpeg filters that exports use", all(f" {name} " in filters for name in ("zscale", "ass", "arnndn", "loudnorm")))
    film = Path.home() / "Videos" / "Проба ação.mp4"
    film.parent.mkdir(exist_ok=True)
    speech = Path.home() / "speech.wav"
    subprocess.run(["powershell", "-NoProfile", "-Command", "Add-Type -AssemblyName System.Speech;"
                    "$s=New-Object System.Speech.Synthesis.SpeechSynthesizer;"
                    f"$s.SetOutputToWaveFile('{speech}');$s.Speak('The garden behind the house is full of red flowers.');$s.Dispose()"], check=True)
    subprocess.run([ffmpeg, "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=1280x720:r=25", "-i", speech, "-shortest",
                    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", film], check=True)
    facts = film.stat()
    media = api("find", {"name": film.name, "size": facts.st_size, "modified": facts.st_mtime * 1000})["media"]
    check("opens a film with Ukrainian and Portuguese letters", len(media) == 1)
    clip = {"m": media[0]["id"], "in": 0.5, "out": 2.5, "color": {"contrast": 20}, "volume": 100}
    job, _, took = follow(api("export", {"name": "Folder test", "segments": [clip]}), 120)
    check("exports to the folder for finished videos", job["state"] == "done" and Path(job["result"]["path"]).parent == FOLDER / "Finished videos", str(job.get("result") or job.get("error")))
    extras_on_film(media[0]["id"], clip)
    own_versions()
    stray = [w for w in windows() if "Console" in w[2] and w[0] not in consoles]
    check("shows no terminal window", not stray, str(stray))

    need = api("speech", {"language": "en"})["need"]
    check("knows that speech to text is missing", need > 4e8, str(need))
    job, steps, took = follow(api("speech", {"language": "en", "get": True}), 600)
    check("gets speech to text with progress", job["state"] == "done" and steps > 3, f"{took} s, {steps} steps {job.get('error', '')}")
    check("speech to text is ready", api("speech", {"language": "en"})["need"] == 0)
    job, _, took = follow(api("transcribe", {"media": media[0]["id"], "language": "en"}), 300)
    words = " ".join(w[2] for line in (job.get("result") or {}).get("transcript", []) for w in line["words"])
    check("transcribes", "garden" in words.lower(), f"{took} s: {words} {job.get('error', '')}")

    check("sees that Claude Code is missing", api("claude", {}) == {"installed": False, "signed_in": False})
    job, steps, took = follow(api("claude", {"do": "install"}), 600)
    check("gets Claude Code from Anthropic", job["state"] == "done", f"{took} s, {steps} steps {job.get('error', '')}")
    check("sees Claude Code, not signed in", api("claude", {}) == {"installed": True, "signed_in": False})
    before = {w[0] for w in windows()}
    api("claude", {"do": "login"})
    time.sleep(12)
    print("     windows after sign-in button:", [w[1:] for w in windows() if w[0] not in before])
    picture("2-sign-in")
    api("claude", {"do": "cancel"})


def page_errors(address):
    """What goes wrong in the scripts of a page, seen by a browser of its own without a window."""
    seen = subprocess.run([edge(), "--headless=new", "--no-first-run", "--enable-logging=stderr", "--timeout=8000", "--dump-dom",
                           f"--user-data-dir={PICTURES.parent / 'browser'}", address], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120)
    return "\n".join(line for line in seen.stderr.splitlines() if "CONSOLE" in line and "Uncaught" in line)


def edge():
    return winreg.QueryValue(winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe").strip('"')


def all_apps():
    """Every app that is built opens from the one start page, next to the others, and its page has no error."""
    built = [(f.parent, json.loads(f.read_text(encoding="utf-8"))) for f in sorted(CLONE.glob("*/app.json"))]
    built = [(folder, facts) for folder, facts in built if folder.name != "home" and (folder / facts.get("start", "server.py")).is_file()]
    print("     apps:", *(facts["name"] for _, facts in built))
    if not start_pages():
        os.startfile(LINK)
        until(start_pages, 40)
    check("the start page has no error", not (wrong := page_errors(START)), wrong)
    for folder, facts in built:
        if not start_pages():
            os.startfile(LINK)
            until(start_pages, 40)
        began = time.time()
        said = choose(folder.name)
        shown = until(lambda: [w for w in windows() if facts["name"] in w[1] and w[2] == "Chrome_WidgetWin_1"], 60)
        check(f"{facts['name']} opens from the start page", said == "open" and shown, f"{time.time() - began:.0f} s {said}")
        address = (folder / "data/address.txt").read_text()
        check(f"the page of {facts['name']} has no error", not (wrong := "".join(page_errors(address) for _ in range(5))), wrong)
        picture("app-" + folder.name)
    running = [facts["name"] for folder, facts in built if (folder / "data/address.txt").exists()]
    check("all apps are open at the same time", len(running) == len(built), str(running))
    for handle, title, _ in windows():
        if any(facts["name"] in title for _, facts in built):
            ctypes.windll.user32.PostMessageW(ctypes.c_void_p(handle), 0x10, 0, 0)
    check("all apps end when their windows are closed", until(lambda: not any((folder / "data/address.txt").exists() for folder, _ in built), 40))


def git(*words):
    return subprocess.run([GIT + r"\git.exe", "-c", "user.name=check", "-c", "user.email=check@localhost", *map(str, words)], check=True, capture_output=True, text=True).stdout


def outside():
    """Names in the places where programs usually leave something, and Python's place in the registry."""
    local, roaming, home = Path(os.environ["LOCALAPPDATA"]), Path(os.environ["APPDATA"]), Path.home()
    places = [home, home / ".cache", home / ".local", local, local / "Programs", local / "Temp", roaming, roaming / "Microsoft/Windows/Start Menu/Programs"]
    found = {str(p) for place in places if place.is_dir() for p in place.iterdir()}
    for name in (r"Software\Python", r"Software\Classes\Python.File"):
        try:
            winreg.CloseKey(winreg.OpenKey(winreg.HKEY_CURRENT_USER, name))
            found.add("registry: " + name)
        except OSError:
            pass
    return found


def remove():
    print("     size of the folder:", round(sum(p.stat().st_size for p in CLONE.rglob("*") if p.is_file()) / 1e6), "MB")

    def gone():
        subprocess.run(["cmd", "/c", "rmdir", "/s", "/q", str(CLONE)], capture_output=True)
        return not CLONE.exists()
    return until(gone, 40)


def main():
    path = os.environ["PATH"]
    # An ordinary computer has none of the build machine's tools.
    os.environ["PATH"] = r"C:\Windows\System32;C:\Windows;C:\Windows\System32\WindowsPowerShell\v1.0"
    before = outside()
    CLONE.parent.mkdir(parents=True)
    git("-C", SOURCE, "checkout", "-q", "-B", "main")  # the build machine has no branch, and an update needs one
    git("clone", "-q", SOURCE.parent, CLONE)
    use()

    api("project", {"name": "Kept", "segs": []})
    close_all()
    all_apps()
    close_all()
    git("-C", SOURCE, "commit", "-q", "--allow-empty", "-m", "A newer version")
    moved = CLONE.with_name("apps 2")
    free = until(lambda: CLONE.rename(moved), 30)
    if not free:
        print(subprocess.run([r"C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe", "-NoProfile", "-Command",
                              "Get-CimInstance Win32_Process | Sort-Object CreationDate | Select-Object -Last 25 | ForEach-Object { \"$($_.ProcessId) $($_.ParentProcessId) $($_.CommandLine)\" }"],
                             capture_output=True, text=True, errors="replace").stdout)
    check("lets go of its folder", free)
    os.startfile(moved / "start.bat")
    check("opens after the folder was moved", until(start_pages, 60) and choose("video", 60) == "open" and until(editor_windows, 60))
    check("repairs the shortcut after the folder was moved", until(lambda: "apps 2" in (shortcut_facts(moved / LINK.name).get("target") or ""), 20))
    close_editor()
    until(lambda: not still_open(), 30)
    check("can be moved back", until(lambda: moved.rename(CLONE), 30))
    # As in a clone from before the video editor had its own folder. The update must bring everything along.
    old = [name for name in ("data", "Finished videos", "tools", ".venv") if (FOLDER / name).is_dir()]
    for name in old:
        (FOLDER / name).rename(CLONE / name)
    done = subprocess.run(["cmd", "/c", "update.bat"], cwd=CLONE, env=dict(os.environ, PATH=GIT + ";" + os.environ["PATH"]), stdin=subprocess.DEVNULL)
    check("updates and opens", done.returncode == 0 and until(start_pages, 60) and choose("video", 60) == "open" and until(editor_windows, 60) and "A newer version" in git("-C", FOLDER, "log", "-1"))
    check("keeps projects and speech after an update", until(lambda: api("state")["project"]["name"] == "Kept", 30)
          and api("speech", {"language": "en"})["need"] == 0)
    check("moves projects and films from the old place", len(old) == 4 and not any((CLONE / name).exists() for name in old)
          and (FOLDER / "Finished videos" / "Folder test.mp4").is_file())
    through_shortcut()
    changed = git("-C", FOLDER, "status", "--porcelain")
    check("leaves the files from GitHub as they are", not changed.strip(), changed)
    close_editor()
    until(lambda: not still_open(), 30)
    log = (DATA / "log.txt").read_text(encoding="utf-8")
    film = Path.home() / "Videos" / "Проба ação.mp4"
    check("deleting the folder removes everything in it, and no recording", remove() and film.is_file())
    os.environ["PATH"] = path
    left = sorted(outside() - before)
    print("     new outside the folder:", *left, sep="\n       ")
    ours = [p for p in left if re.search("python|pip|claude|anthropic|editor|matplotlib|hugging|mediapipe|whisper|ffmpeg", p, re.I)]
    check("leaves nothing on the computer", not ours, str(ours))
    print("log:\n" + log[-2500:])


if __name__ == "__main__":
    try:
        main()
    except Exception:
        print((DATA / "log.txt").read_text(encoding="utf-8")[-4000:] if (DATA / "log.txt").exists() else "no log", flush=True)
        raise
