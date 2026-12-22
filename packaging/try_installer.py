"""Uses the finished installer on a Windows machine the way a person would, and checks the result.

    python packaging/try_installer.py dist/VideoEditorSetup.exe
    python packaging/try_installer.py dist/VideoEditorPortable.zip
    python packaging/try_installer.py dist/VideoEditor.msix        (signed with a test certificate first)

It installs, opens the editor, exports a film, gets speech to text and Claude Code, closes the window,
updates over the old version, and uninstalls. Pictures are saved in build/pictures. Run it only on a spare machine.
"""
import ctypes
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.request
import zipfile
from pathlib import Path

LOCAL = Path(os.environ["LOCALAPPDATA"])
APP, HOME = LOCAL / "Programs" / "Video editor", LOCAL / "VideoEditor"
PICTURES = Path(__file__).resolve().parent.parent / "build" / "pictures"
URL = "http://127.0.0.1:8420/api/"
SHORTCUT = Path(os.environ["APPDATA"]) / r"Microsoft\Windows\Start Menu\Programs\Video editor.lnk"


def check(name, good, detail=""):
    print("ok  " if good else "FAIL", name, detail, flush=True)
    if not good:
        log = HOME / "log.txt"
        print(log.read_text(encoding="utf-8")[-3000:] if log.exists() else "no log")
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
    return [w for w in windows() if w[1].startswith("Video editor") and w[2] == "Chrome_WidgetWin_1"]


def close_editor():
    for handle, *_ in editor_windows():
        ctypes.windll.user32.PostMessageW(ctypes.c_void_p(handle), 0x10, 0, 0)


def still_open():
    """Whether the editor's process exists. The handle is given back, or the name would live on in this program."""
    kernel = ctypes.windll.kernel32
    kernel.OpenMutexW.restype = ctypes.c_void_p
    handle = kernel.OpenMutexW(0x100000, False, "VideoEditorIsOpen")
    if handle:
        kernel.CloseHandle(ctypes.c_void_p(handle))
    return bool(handle)


class Installer:
    """The one-file installer."""

    def __init__(self, file):
        self.file, self.program = file, APP

    def install(self):
        return subprocess.run([self.file, "/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART"]).returncode == 0 and SHORTCUT.exists()

    def open(self):
        os.startfile(SHORTCUT)

    def remove(self):
        subprocess.run([APP / "unins000.exe", "/VERYSILENT", "/SUPPRESSMSGBOXES"])
        return until(lambda: not (APP / "editor").exists() and not SHORTCUT.exists(), 60)


class StorePackage:
    """The package for the Microsoft Store."""

    def __init__(self, file):
        self.file, self.program = file, None

    def shell(self, command):
        done = subprocess.run([r"C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe", "-NoProfile", "-Command", command], capture_output=True, text=True)
        if done.returncode or done.stderr.strip():
            print(done.stderr[-1500:])
        return done.stdout.strip()

    def install(self):
        self.shell(f"$ProgressPreference='SilentlyContinue'; Add-AppxPackage -ForceUpdateFromAnyVersion -Path '{self.file}'")
        name = json.loads((Path(__file__).with_name("store.json")).read_text(encoding="utf-8"))["identity"]
        found = self.shell(f"Get-AppxPackage '{name}' | ForEach-Object {{ $_.PackageFamilyName; $_.PackageFullName; $_.InstallLocation }}").splitlines()
        if len(found) == 3:
            self.family, self.full, self.program = found[0], found[1], Path(found[2])
        return len(found) == 3

    def open(self):
        os.startfile(f"shell:AppsFolder\\{self.family}!App")

    def remove(self):
        self.shell(f"$ProgressPreference='SilentlyContinue'; Remove-AppxPackage '{self.full}'")
        return not self.shell(f"Get-AppxPackage | Where-Object PackageFamilyName -eq '{self.family}'")


class Portable:
    """The folder that is opened directly."""

    def __init__(self, file):
        global HOME
        self.file, self.program = file, Path.home() / "Desktop" / "Моя папка" / "Video editor"
        HOME = self.program / "Your data"

    def install(self):
        zipfile.ZipFile(self.file).extractall(self.program.parent)
        done = subprocess.run([r"C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe", "-NoProfile", "-Command",
                               f"$s = Get-AuthenticodeSignature '{self.program / 'Video editor.exe'}'; $s.Status; $s.SignerCertificate.Subject"], capture_output=True, text=True,
                              env={k: v for k, v in os.environ.items() if k.upper() != "PSMODULEPATH"})  # the build's newer PowerShell sets a folder this one cannot use
        print("     program file:", done.stdout.split("\n"), done.stderr[-600:])
        return done.stdout.startswith("Valid") and "Python Software Foundation" in done.stdout

    def open(self):
        os.startfile(self.program / "Video editor.exe")

    def remove(self):
        """Nothing may be left outside the folder. Finished videos are the exception."""
        left = [p for p in (LOCAL / "VideoEditor", LOCAL / "Programs" / "Video editor", Path.home() / ".local" / "bin" / "claude.exe", SHORTCUT) if p.exists()]
        print("     left on the computer:", left, [p.name for p in Path.home().glob(".claude*")])
        return not left


def main(file):
    kind = (StorePackage if file.endswith(".msix") else Portable if file.endswith(".zip") else Installer)(file)
    print("size", round(os.path.getsize(file) / 1e6), "MB")
    began = time.time()
    check("installs", kind.install(), f"{time.time() - began:.0f} s")
    use(kind.open, kind.program)

    api("project", {"name": "Kept", "segs": []})
    close_editor()
    check("ends when its window is closed", until(lambda: not still_open(), 30))
    check("updates over the old version", kind.install())
    kind.open()
    check("keeps projects and speech after an update", until(editor_windows, 60) and api("state")["project"]["name"] == "Kept"
          and api("speech", {"language": "en"})["need"] == 0)
    close_editor()
    until(lambda: not still_open(), 30)
    check("uninstalls and keeps projects", kind.remove() and (HOME / "data" / "project.json").exists())
    print("log:\n" + (HOME / "log.txt").read_text(encoding="utf-8")[-1500:])


def extras_on_film(film, clip):
    """Layers, looks, movement, shorts, and thumbnails with the packaged Python and FFmpeg."""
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
    # The film is a test picture, so finding nobody is the right answer. Any other error means that a part is broken.
    check("looks for a person to cut out", "No person was found" in (job.get("error") or ""), f"{took} s {job['state']} {job.get('error', '')}")


def own_versions(program):
    """Changed copies of the editor: one that works, and one that does not start."""
    if "WindowsApps" not in program.parts:
        python = program / "Video editor.exe"
        run = subprocess.run([python if python.exists() else program / "python" / "pythonw.exe", program / "editor" / "tweak.py", program / "editor"],
                             capture_output=True, text=True, encoding="utf-8", errors="replace", env=dict(os.environ, EDITOR_HOME=str(HOME)))
        check("can check a changed editor before it is used", run.stdout.strip().endswith("WORKS"), run.stdout[-500:] + run.stderr[-1500:])
    made, place = [], HOME / "data" / "versions"
    for name, file, text in (("good", "web/index.html", "<!-- changed -->"), ("bad", "server.py", "\nthis is not Python\n")):
        shutil.copytree(program / "editor", place / name, copy_function=shutil.copyfile, ignore=shutil.ignore_patterns("__pycache__"))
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
    check("returns to the installed editor", now["use"] is None and not changed)


def use(open_it, program):
    # An ordinary computer has none of the build machine's tools.
    os.environ["PATH"] = r"C:\Windows\System32;C:\Windows;C:\Windows\System32\WindowsPowerShell\v1.0"
    consoles = {w[0] for w in windows() if "Console" in w[2]}
    began = time.time()
    open_it()
    check("opens in its own window", until(editor_windows, 60), f"{time.time() - began:.1f} s")
    state = api("state")
    check("finds the speech program inside the package", state["whisper"])
    time.sleep(4)
    picture("1-first-start")
    open_it()
    time.sleep(6)
    check("a second start uses the same editor", len(editor_windows()) == 2, str(len(editor_windows())))

    ffmpeg = Path.home() / "ffmpeg.exe"  # Windows lets only the app itself start programs inside a Store package
    shutil.copyfile(program / "ffmpeg" / "ffmpeg.exe", ffmpeg)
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
    job, _, took = follow(api("export", {"name": "Installer test", "segments": [clip]}), 120)
    check("exports to the Videos folder", job["state"] == "done" and Path(job["result"]["path"]).is_file(), str(job.get("result") or job.get("error")))
    extras_on_film(media[0]["id"], clip)
    own_versions(program)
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


if __name__ == "__main__":
    main(sys.argv[1])
