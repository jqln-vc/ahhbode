"""The person's own version of the installed editor, changed by their own Claude.

The editor itself is never touched, so updates from GitHub keep working. Each change is a new copy of the editor beside the projects, tried in a hidden
window before it can be used, so every earlier version, and the one from GitHub, is one click away.
This file, desktop.py, first_run.py, shortcut.py, and web/tweak.js are the way back: Claude's changes to them are undone.
"""
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import traceback
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent  # the editor as it came from GitHub
KEEP = ("desktop.py", "first_run.py", "shortcut.py", "tweak.py", "web/tweak.js")
SKIP = {".git", ".github", ".venv", "__pycache__", "Finished videos", "build", "data", "dist", "tests", "tools"}  # not part of the program
RESTART = []  # desktop.py puts its restart here. Without it, the editor was started for development with server.py.
SEEN = {"runs": 0, "page": None}  # page: what the open page reported, "" when it works
CHANGING = threading.Lock()


def home():
    return Path(os.environ.get("EDITOR_DATA") or ROOT / "data") / "versions"


def load():
    try:
        return json.loads((home() / "versions.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {"use": None, "made": [], "tries": 0, "notice": ""}


def save(state):
    home().mkdir(parents=True, exist_ok=True)
    part = home() / "versions.part"
    part.write_text(json.dumps(state, ensure_ascii=False), encoding="utf-8")
    part.replace(home() / "versions.json")


def entry(state):
    return next((m for m in state["made"] if m["id"] == state["use"]), None)


def folder():
    """The editor to start."""
    used = entry(load())
    return home() / used["id"] if used and (home() / used["id"] / "server.py").is_file() else ROOT


def files(place):
    for folder, inner, names in os.walk(place):
        inner[:] = [n for n in inner if n not in SKIP]
        yield from (Path(folder) / name for name in names)


def digest(place):
    total = hashlib.sha256()
    for path in sorted(files(place)):
        total.update(path.relative_to(place).as_posix().encode() + path.read_bytes())
    return total.hexdigest()


def starting():
    """Called before each start. A version whose page failed to open twice is left for the one before it."""
    SEEN.update(runs=SEEN["runs"] + 1, page=None)
    state = load()
    if state["use"]:
        state["tries"] += 1
        save(state)
        if state["tries"] > 2:
            step_back()


def step_back():
    state = load()
    state.update(use=(entry(state) or {}).get("from"), tries=0,
                 notice="Your last change stopped the editor from opening, so it went back to the version before it.")
    save(state)


def status():
    state, used = load(), None
    if RESTART:
        used = entry(state)
    return {"on": bool(RESTART), "run": SEEN["runs"], "page": SEEN["page"], "use": state["use"], "notice": state["notice"],
            "made": [{k: m[k] for k in ("id", "wishes", "said", "when")} for m in state["made"]],
            "newer": bool(used and used["base"] != digest(ROOT))}


def busy():
    import server
    return any(j["state"] == "running" for j in server.JOBS.values()) or \
        any("error" not in step for steps in server.WORK.values() for step in steps.values())


def handle(body):
    """Everything the page can ask for."""
    do, state = body.get("do"), load()
    if do == "loaded":
        SEEN["page"] = str(body.get("error") or "")
        if not SEEN["page"] and RESTART:
            save(dict(state, tries=0))
        return {"ok": True}
    if do == "read":
        save(dict(state, notice=""))
    elif do and not RESTART:
        raise RuntimeError("Close the editor and open it with start.bat to change it here.")
    elif do == "make":
        import server
        wish, fresh = str(body.get("wish", "")).strip()[:4000], bool(body.get("fresh"))
        if not wish and not fresh:
            raise ValueError("Describe the change first.")
        return server.start_job(lambda report: make(wish, report, fresh))
    elif do == "use":
        chosen = body.get("id")
        if chosen and chosen not in [m["id"] for m in state["made"]]:
            raise ValueError("That version no longer exists.")
        if busy():
            raise RuntimeError("The editor is still working on something. Please try again when it has finished.")
        save(dict(state, use=chosen, tries=0, notice=""))
        RESTART[-1]()
    return status()


def make(wish, report, fresh=False):
    """Copy the editor, let Claude change the copy, and try it. `fresh` repeats all earlier wishes on a newer version."""
    import claude_link
    if not CHANGING.acquire(blocking=False):
        raise RuntimeError("Claude is already working on a change.")
    state = load()
    before = entry(state)
    wishes = (before["wishes"] if before else []) + ([wish] if wish else [])
    new = home() / time.strftime("%Y%m%d-%H%M%S")
    try:
        shutil.copytree(ROOT if fresh else folder(), new, ignore=shutil.ignore_patterns(*SKIP), copy_function=shutil.copyfile)
        restore(new)
        original = digest(new)
        request = "Make all of these changes:\n- " + "\n- ".join(wishes) if fresh else wish
        used, said = [], ""
        for attempt in range(2):
            answer = claude_link.change(new, request, lambda part: report(0.05 + 0.8 * (attempt + part) / 2))
            used.append(answer["usage"])
            said = said or answer["reply"]
            restore(new)
            usage = {k: sum(u[k] for u in used) for k in used[0]}
            if digest(new) == original:  # a question, or a refusal
                shutil.rmtree(new, ignore_errors=True)
                return {"changed": False, "said": answer["reply"], "usage": usage}
            report(0.9)
            problem = trial(new)
            if not problem:
                break
            print("The changed editor failed its check:", problem)
            request = f"These changes were asked for and made: {request}\nThe editor then failed its check. Repair it.\n{problem[-3000:]}"
        else:
            raise RuntimeError("The changed editor did not pass its check, so nothing was changed. You can try again in other words.")
    except BaseException:
        shutil.rmtree(new, ignore_errors=True)
        raise
    finally:
        CHANGING.release()
    state = load()
    state["made"].append({"id": new.name, "from": None if fresh else state["use"], "wishes": wishes, "said": said, "when": time.time(), "base": digest(ROOT)})
    keep = {state["use"], *(m["id"] for m in state["made"][-10:])}
    for old in [m for m in state["made"] if m["id"] not in keep]:
        shutil.rmtree(home() / old["id"], ignore_errors=True)
    state["made"] = [m for m in state["made"] if m["id"] in keep]
    save(state)
    return {"changed": True, "id": new.name, "said": said, "usage": usage}


def restore(place):
    for name in KEEP:
        (place / name).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(ROOT / name, place / name)


def trial(place):
    """Open a version in a hidden window with a project folder of its own. Returns what went wrong, or an empty text."""
    try:
        run = subprocess.run([sys.executable, str(ROOT / "tweak.py"), str(place)], capture_output=True, text=True, encoding="utf-8",
                             errors="replace", timeout=240, env=dict(os.environ, PYTHONIOENCODING="utf-8", PYTHONDONTWRITEBYTECODE="1"))
    except subprocess.TimeoutExpired:
        return "The editor did not open."
    return "" if run.stdout.strip().endswith("WORKS") else (run.stdout[-1500:] + run.stderr[-3000:]).strip() or "The editor did not open."


def try_version(place):
    """Runs in a process of its own: start the server, open the page, make a film, and export it."""
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as spare:
        os.environ.update(EDITOR_DATA=str(Path(spare) / "data"), EDITOR_EXPORTS=str(Path(spare) / "films"))
        program = os.environ.get("EDITOR_BROWSER")
        if sys.platform == "win32":
            import desktop
            desktop.prepare()
            program = program or desktop.browser()
        for path in place.glob("*.py"):
            compile(path.read_bytes(), str(path), "exec")
        sys.path.insert(0, str(place))
        import server
        web = server.start(0)
        threading.Thread(target=web.serve_forever, daemon=True).start()
        url = f"http://127.0.0.1:{web.server_address[1]}/"
        film = Path(spare) / "film.mp4"
        subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "testsrc2=s=320x180:r=25", "-f", "lavfi", "-i", "sine", "-t", "2",
                        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", str(film)], check=True)
        media = server.add_recording(film.name, film)
        page = subprocess.Popen([program, "--headless=new", f"--user-data-dir={Path(spare) / 'window'}", "--no-first-run", "--mute-audio", url],
                                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            end = time.time() + 60
            while SEEN["page"] is None and time.time() < end:
                time.sleep(0.2)
        finally:
            page.terminate()
        if SEEN["page"] is None:
            raise RuntimeError("The page did not finish opening.")
        if SEEN["page"]:
            raise RuntimeError("Error in the page: " + SEEN["page"])
        wish = {"name": "check", "segments": [{"m": media["id"], "in": 0, "out": 1, "color": {"contrast": 10}, "volume": 100}]}
        with urllib.request.urlopen(urllib.request.Request(url + "api/export", data=json.dumps(wish).encode()), timeout=30) as answer:
            job = json.load(answer)
        while job["state"] == "running":
            time.sleep(0.2)
            job = server.JOBS[job["id"]]
        if job["state"] != "done":
            raise RuntimeError("Export failed: " + job["error"])


if __name__ == "__main__":
    import tweak  # the same module the server uses, so it sees what the page reports
    try:
        tweak.try_version(Path(sys.argv[1]).resolve())
        print("WORKS", flush=True)
    except BaseException:
        traceback.print_exc()
        sys.stderr.flush()
    os._exit(0)
