"""Local web server for the editor. Run: python server.py"""
import hashlib
import importlib.util
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import traceback
import uuid
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

import claude_link
import engine
import extras
import faces
import living
import looks
import models
import music
import projects
import shorts
import stock
import thumbs
import translate
import tweak

ROOT = Path(__file__).resolve().parent
WEB, DATA = ROOT / "web", extras.DATA
EXPORTS = Path(os.environ.get("EDITOR_EXPORTS") or DATA / "exports")
PORT = 8420
models.FOLDER = DATA / "models"
looks.CACHE = DATA / "cache"
projects.FOLDER = DATA
TYPES = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
         ".woff2": "font/woff2", ".jpg": "image/jpeg", ".json": "application/json", ".mp4": "video/mp4", ".mov": "video/mp4", ".mkv": "video/x-matroska", ".webm": "video/webm",
         ".m4v": "video/mp4", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".txt": "text/plain", ".ttf": "font/ttf", ".png": "image/png", ".jpeg": "image/jpeg", ".webp": "image/webp",
         ".mp3": "audio/mpeg", ".wav": "audio/wav", ".m4a": "audio/mp4", ".aac": "audio/aac", ".ogg": "audio/ogg", ".opus": "audio/ogg", ".flac": "audio/flac"}
LOCK, PREVIEWS, DIALOG = threading.Lock(), threading.Semaphore(1), threading.Lock()
SHOW = [lambda: {"ok": False}]  # desktop.py adds a way to open one more window
JOBS, WORK = {}, {}  # WORK: background steps per recording, {id: {step: {"progress", "left"}}}
VIDEOS = (".mp4", ".mov", ".m4v", ".mkv", ".webm", ".avi", ".mts", ".m2ts")
PICTURES = (".png", ".jpg", ".jpeg", ".webp")
MUSIC = (".mp3", ".wav", ".m4a", ".aac", ".ogg", ".opus", ".flac")
SOUND_OK = {None, "aac", "mp3", "opus", "vorbis", "flac"}  # what browsers can play


def load_media():
    found = {}
    for meta in DATA.glob("media/*/meta.json"):
        item = json.loads(meta.read_text(encoding="utf-8"))
        if "hdr" not in item and item.get("path") and Path(item["path"]).is_file():  # opened with an older version, which looked at less
            try:
                item.update(engine.probe(item["path"]))
            except (RuntimeError, OSError, LookupError, ValueError):
                pass  # it stays as it was
        found[item["id"]] = item
    return found


MEDIA = load_media()


def folder_of(item):
    return DATA / "media" / item["id"]


def source_of(item):
    """Recordings stay where they are. Only a file sent through the browser is a copy."""
    return Path(item["path"]) if item.get("path") else folder_of(item) / item["file"]


def save_meta(item):
    with LOCK:
        (folder_of(item) / "meta.json").write_text(json.dumps(dict(item)), encoding="utf-8")


def public(item, words=True):
    """What the page may know. The transcript is long, so progress checks leave it out."""
    shown = {k: v for k, v in dict(item).items() if k != "path" and (words or k not in ("transcript", "translations"))}
    return dict(shown, work=dict(WORK.get(item["id"], {})), missing=not source_of(item).is_file())


def start_job(work):
    job = {"id": uuid.uuid4().hex[:10], "state": "running", "progress": 0}
    JOBS[job["id"]] = job

    def go():
        try:
            job["result"] = work(lambda p: job.update(progress=p))
            job["state"] = "done"
        except Exception as error:
            traceback.print_exc()
            job.update(state="failed", error=str(error))
    threading.Thread(target=go, daemon=True).start()
    return job


def step(item, name, task, gate=None):
    """Run one background step, with progress and an estimate of the time left."""
    state = {"progress": 0, "left": None}
    WORK.setdefault(item["id"], {})[name] = state

    def report(part):
        spent = time.monotonic() - state["began"]
        state.update(progress=part, left=round(spent * (1 - part) / part) if part > 0.02 and spent > 2 else None)

    def go():
        try:
            if gate:
                gate.acquire()
            state["began"] = time.monotonic()
            task(report)
            save_meta(item)
            WORK[item["id"]].pop(name, None)
        except Exception as error:
            traceback.print_exc()
            state.update(error=str(error))
        finally:
            if gate:
                gate.release()
    threading.Thread(target=go, daemon=True).start()


def start_steps(item):
    """Everything the page can do without at first. Also picks up what an earlier run left unfinished."""
    folder, source = folder_of(item), source_of(item)

    def pictures(report):
        full = max(4, min(120, round(item["duration"] / 2)))
        for count in sorted({min(12, full), full}):  # a quick rough strip, then the full one
            engine.thumbnails(item, source, folder / f"thumbs{count}.jpg", count)
            item["thumbs"], item["strip"] = count, f"thumbs{count}.jpg"

    def sound(report):
        peaks = engine.waveform(source, item["duration"], report) if item["audio"] else []
        (folder / "peaks.json").write_text(json.dumps(peaks))
        item["peaks"] = True
    if not source.is_file():
        return
    if item.get("thumbs", 0) < max(4, min(120, round(item["duration"] / 2))) or not item.get("strip"):
        step(item, "pictures", pictures)
    if not item.get("peaks"):
        step(item, "sound", sound)
    if item.get("light") and not item.get("preview"):
        start_preview(item)


def start_preview(item):
    if "preview" in WORK.get(item["id"], {}):
        return

    def work(report):
        engine.make_preview(source_of(item), item, folder_of(item) / "preview.mp4", report)
        item["preview"] = "preview.mp4"
    item["light"] = True
    step(item, "preview", work, PREVIEWS)


def add_recording(name, path=None, copied=None):
    """Read the length and size, then let the page start. This takes well under a second."""
    if path:
        known = next((m for m in MEDIA.values() if m.get("path") == str(path)), None)
        if known:
            return known
    item = copied or {"id": uuid.uuid4().hex[:10], "name": name, "path": str(path)}
    item.update(engine.probe(source_of(item)), added=time.time(), preview=None, thumbs=0)
    folder_of(item).mkdir(parents=True, exist_ok=True)
    save_meta(item)
    MEDIA[item["id"]] = item
    if item["sound_codec"] not in SOUND_OK:
        start_preview(item)
    start_steps(item)
    return item


PICKER = """
import json, sys, tkinter
from tkinter import filedialog
root = tkinter.Tk(); root.withdraw(); root.attributes("-topmost", True)
kinds = [("Videos", " ".join("*" + k for k in sys.argv[1:])), ("All files", "*.*")]
print(json.dumps(filedialog.askopenfilenames(parent=root, title="Choose recordings", filetypes=kinds) or []))
"""


def pick(body):
    """Open the system's own file window. The page never sends a path, so it cannot open other files."""
    if not DIALOG.acquire(blocking=False):
        raise RuntimeError("The file window is already open. It may be behind this one.")
    code = [str(ROOT / "picker.py")] if sys.platform == "win32" else ["-c", PICKER]
    try:
        done = subprocess.run([sys.executable, *code, *VIDEOS], capture_output=True, text=True)
    finally:
        DIALOG.release()
    if done.returncode:
        return {"fallback": True}  # no system window here, so the browser's own is used
    paths = [Path(p) for p in json.loads(done.stdout.strip().splitlines()[-1])]
    if body.get("relink"):
        item = MEDIA[body["relink"]]
        if paths and abs(engine.probe(paths[0])["duration"] - item["duration"]) > 0.5:
            raise ValueError("That is a different recording: its length does not match.")
        if paths:
            item["path"] = str(paths[0])
            save_meta(item)
            start_steps(item)
        return {"media": [public(item)]}
    return {"media": [public(add_recording(p.name, p)) for p in paths if p.suffix.lower() in VIDEOS]}


def find(body):
    """A dropped file arrives without its folder. Look for the same name, size, and date in the usual places."""
    name, size, modified = str(body["name"]), int(body["size"]), float(body["modified"]) / 1000
    for item in list(MEDIA.values()):  # copied before, so do not copy it again
        if not item.get("path") and item["name"] == name and source_of(item).is_file() and source_of(item).stat().st_size == size:
            return {"media": [public(item)]}
    home, stop = Path.home(), time.monotonic() + 2
    places = [source_of(m).parent for m in MEDIA.values() if m.get("path")]
    places += [base / d for base in (home, home / "OneDrive") for d in ("Videos", "Movies", "Downloads", "Desktop", "Documents")]
    for place in dict.fromkeys(places):
        for folder, inner, files in os.walk(place):
            if time.monotonic() > stop:
                return {"media": []}
            if len(Path(folder).parts) - len(place.parts) >= 3:
                inner.clear()
            if name in files:
                path = Path(folder) / name
                facts = path.stat()
                if facts.st_size == size and abs(facts.st_mtime - modified) < 2 and path.suffix.lower() in VIDEOS:
                    return {"media": [public(add_recording(name, path))]}
    return {"media": []}


def playable(body):
    """The page tried to play the original. If that failed, make a light copy."""
    item = MEDIA[body["media"]]
    if body["ok"]:
        item["preview"] = "original"
        save_meta(item)
    elif not item.get("preview"):
        start_preview(item)
    return public(item, words=False)


def clean_segments(raw):
    """Accept only known media and sane numbers from the page."""
    result = []
    for seg in raw:
        item = MEDIA[seg["m"]]
        start, end = max(0.0, float(seg["in"])), min(item["duration"], float(seg["out"]))
        if end - start >= 0.02:
            color = {k: max(-100, min(100, float(seg["color"].get(k, 0))))
                     for k in ("brightness", "contrast", "saturation", "temperature", "tint")}
            result.append({"m": seg["m"], "in": start, "out": end, "color": color,
                           "volume": max(0, min(200, float(seg["volume"]))), "denoise": bool(seg.get("denoise")),
                           "shift": number(seg.get("shift") or 0, -100, 100) / 100,
                           "crop": sorted((number(t, 0, 1e6), number(c, 0, 1)) for t, c in seg.get("crop") or [])})
    if not result:
        raise ValueError("The timeline is empty.")
    return result


def asset_path(name):
    """An added picture or music, by the name the server gave it."""
    path = DATA / "assets" / str(name)
    if not re.fullmatch(r"\w+\.\w+", str(name)) or not path.is_file():
        raise ValueError("A picture or music in this project is missing.")
    return path


def add_asset(name, part):
    """Check a new picture or music and keep it under a name of its own."""
    size = {"duration": engine.sound_length(part)} if name.lower().endswith(MUSIC) else engine.picture_size(part)
    # Words painted by the page are made again when needed, so the same ones share a file and old ones are cleared at the start.
    kept = part.with_name(("t" + hashlib.sha256(part.read_bytes()).hexdigest()[:16] if name == "text.png" else uuid.uuid4().hex[:12]) + Path(name).suffix.lower())
    part.replace(kept)
    return {"asset": kept.name, "name": Path(name).stem[:80], **size}


def new_part():
    (DATA / "assets").mkdir(parents=True, exist_ok=True)
    return DATA / "assets" / (uuid.uuid4().hex + ".part")


def number(value, low, high):
    value = float(value)
    if not low <= value <= high:  # also refuses "not a number"
        raise ValueError("A layer has a value that is out of range.")
    return value


def clean_box(raw):
    x, y = (number(v, -20, 20) for v in raw[:2])
    w, h = (number(v, 0.001, 20) for v in raw[2:4])
    return [x, y, w, h, number(raw[4], 0, 0.5)]


def clean_look(x):
    if x["style"] not in looks.STYLES or not re.fullmatch(r"#[0-9a-f]{6}", x["color"]):
        raise ValueError("Unknown look.")
    look = {"kind": "look", "style": x["style"], "color": x["color"], "m": str(x["m"]), "s": number(x["s"], 0, 1e6)}
    if x.get("asset"):
        look.update(words=asset_path(x["asset"]), x=number(x["x"], -2, 3), y=number(x["y"], -2, 3), wide=number(x["wide"], 0, 20), high=number(x["high"], 0, 20))
    return look


def clean_layers(raw):
    """Accept only known files and sane numbers from the page."""
    result = []
    for x in raw:
        if x["kind"] == "look":
            result.append(dict(clean_look(x), **{k: number(x[k], 0, 1e6) for k in ("from", "to")}))
            continue
        if x["kind"] == "zoom":
            result.append({"kind": "zoom", **{k: number(x[k], 0, 1e6) for k in ("from", "to")}, **{k: number(x[k], 1, 4) for k in ("k0", "k1")},
                           **{k: number(x[k], 0, 1) for k in ("x", "y")}})
            continue
        if x["kind"] == "music":
            result.append({"kind": "music", "source": asset_path(x["asset"]), "from": number(x["from"], 0, 1e6), "to": number(x["to"], 0, 1e6),
                           "src": number(x["src"], 0, 1e6), "volume": number(x["volume"], 0, 100), "gain": [number(v, 0, 1) for v in x["gain"]] or [1.0]})
            continue
        layer = {"kind": x["kind"], "from": number(x["from"], 0, 1e6), "to": number(x["to"], 0, 1e6), "box": clean_box(x["box"]),
                 "move": x["move"] if x["move"] in ("fade", "rise", "slide") else "none"}
        if x["kind"] == "video":
            item = MEDIA[x["media"]]
            layer.update(source=source_of(item), **{k: item.get(k) for k in engine.TRAITS}, audio=item["audio"], src=number(x["src"], 0, item["duration"]),
                         volume=number(x["volume"], 0, 200), speaker=clean_box(x["speaker"]) if x.get("speaker") else None)
        elif x["kind"] == "picture" and x.get("clip"):  # a living photo
            layer.update(kind="video", source=asset_path(x["clip"]), matrix="bt709", audio=False, src=0, volume=0, speaker=None, loop=living.SECONDS)
        elif x["kind"] in ("picture", "frames"):
            layer["source"] = asset_path(x["asset"])
        else:
            raise ValueError("Unknown layer.")
        if layer["to"] - layer["from"] > 0.02:
            result.append(layer)
    return result


def clean_captions(raw):
    if not raw:
        return None
    if raw["style"] not in ("fill", "word", "build", "quiet") or not re.fullmatch(r"#[0-9a-f]{6}", raw["color"]):
        raise ValueError("Unknown caption style.")
    second = lambda v: number(v, 0, 1e6)
    return {"style": raw["style"], "color": raw["color"], "px": number(raw["px"], 1, 4000), "lines": [
        {"from": second(c["from"]), "to": second(c["to"]), "y": number(c["y"], -1e5, 1e5), "wide": number(c["wide"], 0, 1e5),
         "words": [[second(a), second(b), str(w)] for a, b, w in c["words"]],
         "rows": [{"text": str(q["text"]), "y": number(q["y"], -1e5, 1e5)} for q in c["rows"]]} for c in raw["lines"] if c["words"]]}


def settings(**change):
    """Small choices that outlive a project, such as the Pexels key."""
    path = DATA / "settings.json"
    kept = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    if change:
        kept.update(change)
        DATA.mkdir(exist_ok=True)
        path.write_text(json.dumps(kept), encoding="utf-8")
    return kept


def stock_job(body):
    if body.get("find"):
        key = str(body.get("key") or settings().get("pexels") or "")
        found = stock.search(str(body["find"])[:200], "videos" if body.get("kind") == "videos" else "photos", key)
        settings(pexels=key)  # it worked, so keep it
        return {"found": found}
    address, name = str(body["get"]), re.sub(r"[^\w ]", "", str(body.get("name", "Pexels")))
    is_video = urlparse(address).hostname == "videos.pexels.com"

    def work(progress):
        if not is_video:
            part = new_part()
            stock.download(address, part, progress)
            return add_asset(name + (Path(urlparse(address).path).suffix or ".jpg"), part)
        item = {"id": uuid.uuid4().hex[:10], "name": name + ".mp4", "file": "source.mp4"}
        folder_of(item).mkdir(parents=True)
        try:
            stock.download(address, source_of(item), progress)
            return {"media": public(add_recording(item["name"], copied=item))}
        except Exception:
            shutil.rmtree(folder_of(item), ignore_errors=True)
            raise
    return start_job(work)


def fetch_job(body):
    """Download what the person just agreed to."""
    names = [n for n in body["names"] if n in models.CATALOG]
    return start_job(lambda progress: models.fetch(names, progress))


def translate_job(body):
    item, to = MEDIA[body["media"]], body["to"]
    if to not in ("uk", "en", "pt") or not item.get("transcript"):
        raise ValueError("Make the transcript first.")
    steps = translate.route(item.get("language"), to)
    models.require(*steps)

    def work(progress):
        lines = [" ".join(w[2] for w in line["words"]) for line in item["transcript"]]
        item.setdefault("translations", {})[to] = translate.translate(lines, steps, progress)
        save_meta(item)
        return {"translations": item["translations"]}
    return start_job(work)


def look_job(body):
    """A small clip of a look for the preview."""
    item, look = MEDIA[body["media"]], clean_look(body["look"])
    start, end = number(body["from"], 0, 1e6), number(body["to"], 0, 1e6)
    looks.ready()

    def work(progress):
        name, first = looks.preview(item, source_of(item), start, end, look, progress)
        return {"url": f"/looks/{name}", "from": first}
    return start_job(work)


def living_job(body):
    """Turn an added picture into a clip that moves a little."""
    source = asset_path(body["asset"])
    models.require("depth")

    def work(progress):
        out = DATA / "assets" / f"{source.stem}_moves.mp4"
        if not out.exists():
            part = new_part()
            try:
                living.make(source, part, progress).replace(out)
            finally:
                part.unlink(missing_ok=True)
        return {"clip": out.name}
    return start_job(work)


def music_job(body):
    words, seconds = str(body["words"]).strip()[:400], number(body["seconds"], 1, 600)
    if not music.running():
        return {"absent": True}

    def work(progress):
        part = new_part()
        try:
            return add_asset((re.sub(r"[^\w ]", "", words)[:40].strip() or "Music") + ".mp3", music.make(words, seconds, part, progress))
        finally:
            part.unlink(missing_ok=True)
    return start_job(work)


def draw(body):
    try:
        return claude_link.draw(str(body["wish"])[:600])
    except claude_link.ClaudeError as error:
        return {"error": str(error), "kind": error.kind}


def face(body):
    """The middle of the speaker's face near a moment, or None."""
    item, at = MEDIA[body["media"]], number(body["at"], 0, 1e6)
    if not faces.available():
        return {"face": None}
    seen = [f for f in faces.track(source_of(item), item, at, min(item["duration"], at + 1.5)) if f]
    middle = seen[len(seen) // 2] if seen else None
    return {"face": middle and [round(middle[1], 4), round(middle[2], 4)]}


def clean_name(name, otherwise):
    return re.sub(r"[^\w\- ]", "", name).strip()[:120] or otherwise


def export_job(body):
    kind = body.get("kind") if body.get("kind") in engine.FORMATS else "mp4"
    segments = clean_segments(body["segments"])
    layers, captions = clean_layers(body.get("layers") or []), clean_captions(body.get("captions"))
    if any(x["kind"] == "look" for x in layers):
        looks.ready()
    size = shorts.TALL if body.get("tall") else None
    scaled = body.get("frame") and tuple(int(number(body["frame"][side], 64, 8192)) // 2 * 2 for side in ("w", "h"))
    kept = (f" {min(scaled)}p" if scaled and kind != "sound" else "") + (" H.265" if kind == "small" else "")  # so one kind does not replace another
    name = clean_name(body.get("name", ""), "video") + kept + engine.FORMATS[kind][0]

    def work(progress):
        EXPORTS.mkdir(parents=True, exist_ok=True)
        media = {k: dict(v, source=source_of(v)) for k, v in MEDIA.items()}
        with tempfile.TemporaryDirectory(dir=DATA) as folder:
            engine.export(segments, media, Path(folder), EXPORTS / name, progress, layers, captions, size, kind, scaled)
        return {"name": name, "path": str(EXPORTS / name)}
    return dict(start_job(work), device=engine.device(kind))


def analyze(body):
    item = MEDIA[body["media"]]
    source, kind = source_of(item), body["kind"]
    if kind == "balance":
        return engine.white_balance(item, source)
    if not item["audio"]:
        return {"silence": []} if kind == "silence" else {"volume": 100}
    if kind == "silence":
        return {"silence": engine.find_silence(source)}
    if kind == "level":
        return {"volume": engine.loudness_gain(source)}
    raise ValueError("Unknown tool.")


def transcribe_job(body):
    item, language = MEDIA[body["media"]], body.get("language")
    if language not in ("uk", "en", "pt"):
        language = None

    def work(progress):
        if importlib.util.find_spec("faster_whisper") is None:
            raise RuntimeError("Transcription is not installed. Run: pip install faster-whisper")
        item["transcript"], item["language"] = engine.transcribe(source_of(item), item["duration"], language, progress) if item["audio"] else ([], None)
        item["translations"] = {}
        save_meta(item)
        return {"transcript": item["transcript"], "language": item["language"]}
    return start_job(work)


def speech(body):
    """What transcription in this language still has to download, and the download itself."""
    model = engine.whisper_model(body.get("language"))
    if not body.get("get"):
        return {"need": extras.speech_needs(model)}
    return start_job(lambda progress: extras.get_speech(model, progress))


def claude_setup(body):
    """Steps the person starts with a button: get Claude Code from Anthropic, then sign in on Anthropic's page."""
    if body.get("do") == "install":
        return start_job(claude_link.install)
    if body.get("do") == "login":
        claude_link.login()
    if body.get("do") == "cancel":
        claude_link.cancel_login()
    return claude_link.status()


def follow_job(body):
    """Where the vertical frame should be, for parts of one recording."""
    item = MEDIA[body["media"]]
    spans = [(max(0.0, float(a)), min(item["duration"], float(b))) for a, b in body["spans"]]
    return start_job(lambda progress: shorts.follow(source_of(item), item, spans, progress))


def moments_job(body):
    """Good pictures of the speaker, from the parts that are still in the video."""
    spans = [(s["m"], s["in"], s["out"]) for s in clean_segments(body["segments"])]
    media = {m: dict(MEDIA[m], source=source_of(MEDIA[m])) for m, _, _ in spans}
    return start_job(lambda progress: thumbs.best(spans, media, progress))


def still_job(body):
    """One moment in high quality, and the person cut out of it if the design needs that."""
    item, at, cut = MEDIA[body["media"]], number(body["at"], 0, 1e6), bool(body.get("cut"))
    if cut and not faces.available():
        raise RuntimeError("Cutting out people needs a part that is not installed. Open the editor with start.bat once, or use the plain picture.")
    if cut:
        models.require("person")
    color = {k: number(body.get("color", {}).get(k) or 0, -100, 100) for k in ("brightness", "contrast", "saturation", "temperature", "tint")}
    name = hashlib.sha256(json.dumps([at, color]).encode()).hexdigest()[:16]
    folder = folder_of(item) / "stills"
    links = {"whole": f"/media/{item['id']}/stills/{name}.jpg", "mask": f"/media/{item['id']}/stills/{name}-mask.png" if cut else None}

    def work(progress):
        if not all((folder / (name + end)).is_file() for end in ((".json", "-mask.png") if cut else (".json",))):
            thumbs.still(source_of(item), item, at, color, cut, folder, name)
        return {**links, **json.loads((folder / f"{name}.json").read_text(encoding="utf-8"))}
    return start_job(work)


def thing_job(body):
    """What the person clicked on in a picture, as a mask."""
    item, at = MEDIA[body["media"]], number(body["at"], 0, 1e6)
    x, y = round(number(body["x"], 0, 1), 3), round(number(body["y"], 0, 1), 3)
    if not faces.available():
        raise RuntimeError("Choosing things needs a part that is not installed. Open the editor with start.bat once, or use the brush.")
    models.require("person", "object")
    name = "thing-" + hashlib.sha256(json.dumps([at, x, y]).encode()).hexdigest()[:16] + ".png"
    file = folder_of(item) / "stills" / name

    def work(progress):
        if not file.is_file():
            thumbs.thing(source_of(item), item, at, x, y, file)
        return {"mask": f"/media/{item['id']}/stills/{name}"}
    return start_job(work)


def chat(body):
    image = None
    if body.get("shots"):
        shots = [(MEDIA[s["m"]], source_of(MEDIA[s["m"]]), float(s["at"])) for s in body["shots"][:9]]
        with tempfile.TemporaryDirectory() as folder:
            image = engine.contact_sheet(shots, Path(folder) / "sheet.jpg")
    try:
        return claude_link.ask(str(body["text"]), image)
    except claude_link.ClaudeError as error:
        return {"error": str(error), "kind": error.kind}


def find_shorts(body):
    try:
        return claude_link.find_shorts(str(body["text"]))
    except claude_link.ClaudeError as error:
        return {"error": str(error), "kind": error.kind}


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *args):
        pass

    def allowed(self):
        # Only this computer's own page may use the server.
        port = self.server.server_address[1]
        hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}
        origin = self.headers.get("Origin")
        if self.headers.get("Host") in hosts and (not origin or urlparse(origin).netloc in hosts):
            return True
        self.close_connection = True
        self.reply({"error": "Not allowed"}, 403)
        return False

    def reply(self, data, status=200):
        self.send_bytes(json.dumps(data).encode(), "application/json", status)

    def send_bytes(self, raw, kind, status=200):
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def send_file(self, base, relative, download=False):
        path = (base / relative).resolve()
        if not path.is_relative_to(base.resolve()) or not path.is_file():
            return self.reply({"error": "Not found"}, 404)
        size = path.stat().st_size
        start, end, status = 0, size - 1, 200
        match = re.fullmatch(r"bytes=(\d*)-(\d*)", self.headers.get("Range", ""))
        if match and any(match.groups()):
            if match[1]:
                start, end = int(match[1]), min(end, int(match[2] or end))
            else:
                start = max(0, size - int(match[2]))
            if start > end:
                self.send_response(416)
                self.send_header("Content-Range", f"bytes */{size}")
                self.send_header("Content-Length", "0")
                return self.end_headers()
            status = 206
        self.send_response(status)
        self.send_header("Content-Type", TYPES.get(path.suffix.lower(), "application/octet-stream"))
        self.send_header("Content-Length", str(end - start + 1))
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Cache-Control", "no-cache")
        if status == 206:
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        if download:
            self.send_header("Content-Disposition", "attachment")
        self.end_headers()
        try:
            with path.open("rb") as handle:
                handle.seek(start)
                left = end - start + 1
                while left > 0:
                    chunk = handle.read(min(262144, left))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    left -= len(chunk)
        except (ConnectionError, TimeoutError):  # the browser stopped reading, normal while seeking
            self.close_connection = True

    def do_GET(self):
        if not self.allowed():
            return
        path = unquote(urlparse(self.path).path)
        query = parse_qs(urlparse(self.path).query)
        if path == "/api/state":
            return self.reply({
                "media": [public(m) for m in sorted(MEDIA.values(), key=lambda m: m["added"])],
                "project": projects.current(),
                "inside": EXPORTS.name == "Finished videos", "claude": claude_link.available(), "whisper": importlib.util.find_spec("faster_whisper") is not None})
        if path.startswith("/api/job/"):
            job = JOBS.get(path.rsplit("/", 1)[1])
            return self.reply(job or {"error": "Not found"}, 200 if job else 404)
        if path.startswith("/api/media/"):
            item = MEDIA.get(path.rsplit("/", 1)[1])
            return self.reply(public(item, words=False) if item else {"error": "Not found"}, 200 if item else 404)
        if path == "/api/frame":
            item = MEDIA.get(query.get("m", [""])[0])
            try:
                return self.send_bytes(engine.frame(item, source_of(item), max(0.0, float(query["at"][0]))), "image/jpeg")
            except Exception:
                return self.reply({"error": "Not found"}, 404)
        if path == "/api/voice":
            item = MEDIA.get(query.get("m", [""])[0])
            try:
                return self.send_bytes(engine.voice_sample(source_of(item), max(0.0, float(query["at"][0]))), "audio/wav")
            except Exception:
                return self.reply({"error": "Not found"}, 404)
        match = re.fullmatch(r"/media/(\w+)/original", path)
        if match and match[1] in MEDIA:
            source = source_of(MEDIA[match[1]])
            return self.send_file(source.parent, source.name)
        if path.startswith("/media/"):
            return self.send_file(DATA / "media", path[7:])
        if path.startswith("/assets/"):
            return self.send_file(DATA / "assets", path[8:])
        if path.startswith("/looks/"):
            return self.send_file(DATA / "cache" / "looks", path[7:])
        if path == "/api/stock":
            return self.reply({"key": bool(settings().get("pexels"))})
        if path.startswith("/exports/"):
            return self.send_file(EXPORTS, path[9:], download=True)
        self.send_file(WEB, path.lstrip("/") or "index.html")

    def receive(self, path):
        left = int(self.headers.get("Content-Length", 0))
        with path.open("wb") as handle:
            while left > 0:
                chunk = self.rfile.read(min(4194304, left))
                if not chunk:
                    raise RuntimeError("The copy was interrupted.")
                handle.write(chunk)
                left -= len(chunk)

    def take_asset(self, name, suffix):
        if suffix not in PICTURES + MUSIC:
            self.close_connection = True
            return self.reply({"error": "Please choose a PNG, JPEG, or WebP picture, or an MP3, M4A, WAV, OGG, or FLAC sound."}, 400)
        part = new_part()
        try:
            self.receive(part)
            self.reply(add_asset(name, part))
        except Exception as error:
            traceback.print_exc()
            part.unlink(missing_ok=True)
            self.close_connection = True
            self.reply({"error": str(error)}, 400)

    def take_thumbnail(self, name):
        """A finished thumbnail, saved beside the exported videos."""
        name = clean_name(Path(name).stem, "thumbnail") + ".jpg"
        part = new_part()
        try:
            self.receive(part)
            EXPORTS.mkdir(parents=True, exist_ok=True)
            os.replace(part, EXPORTS / name)
            self.reply({"name": name, "path": str(EXPORTS / name)})
        except Exception as error:
            traceback.print_exc()
            part.unlink(missing_ok=True)
            self.close_connection = True
            self.reply({"error": str(error)}, 400)

    def do_PUT(self):
        if not self.allowed():
            return
        query = parse_qs(urlparse(self.path).query)
        name = Path(query.get("name", ["clip.mp4"])[0].replace("\\", "/")).name
        suffix = Path(name).suffix.lower()
        if urlparse(self.path).path == "/api/frames":  # a painted drawing: many PNG pictures, one after another
            part = new_part()
            self.receive(part)
            kept = part.with_name("t" + uuid.uuid4().hex[:12] + ".frames")
            part.replace(kept)
            return self.reply({"asset": kept.name})
        if urlparse(self.path).path == "/api/thumbnail":
            return self.take_thumbnail(name)
        if urlparse(self.path).path == "/api/asset":
            return self.take_asset(name, suffix)
        if suffix not in VIDEOS:
            self.close_connection = True
            return self.reply({"error": "Please choose a video file."}, 400)
        item = {"id": uuid.uuid4().hex[:10], "name": name, "file": "source" + suffix}
        folder_of(item).mkdir(parents=True)
        try:
            self.receive(source_of(item))
            self.reply(public(add_recording(name, copied=item)))
        except Exception as error:
            traceback.print_exc()
            shutil.rmtree(folder_of(item), ignore_errors=True)
            self.close_connection = True
            self.reply({"error": str(error)}, 400)

    def do_POST(self):
        if not self.allowed():
            return
        try:
            body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))))
            routes = {"/api/pick": pick, "/api/find": find, "/api/playable": playable, "/api/analyze": analyze,
                      "/api/transcribe": transcribe_job, "/api/export": export_job, "/api/chat": chat, "/api/stock": stock_job, "/api/translate": translate_job, "/api/models": fetch_job, "/api/look": look_job, "/api/face": face, "/api/living": living_job, "/api/music": music_job, "/api/draw": draw,
                      "/api/follow": follow_job, "/api/shorts": find_shorts, "/api/moments": moments_job, "/api/still": still_job, "/api/thing": thing_job,
                      "/api/speech": speech, "/api/claude": claude_setup, "/api/tweak": tweak.handle, "/api/project": projects.save, "/api/projects": projects.handle, "/api/show": lambda body: SHOW[-1]()}
            if self.path not in routes:
                return self.reply({"error": "Not found"}, 404)
            self.reply(routes[self.path](body))
        except models.Missing as wanted:
            self.reply({"error": str(wanted), "need": models.describe(wanted.names)}, 409)
        except Exception as error:
            traceback.print_exc()
            self.reply({"error": str(error)}, 400)


class Server(ThreadingHTTPServer):
    request_queue_size = 128  # a page asks for many files at once, and with the usual 5 Windows may refuse one of them
    # On Windows, "reuse" would let two programs share the port without an error.
    allow_reuse_address = sys.platform != "win32"


def start(port=PORT):
    """Open the port and pick up unfinished background work. The caller then runs `serve_forever`."""
    server = Server(("127.0.0.1", port), Handler)

    def look():  # before it is needed, and visible in this window
        print(f"Previews and exports use the {engine.device()}. "
              f"Transcription uses the {'NVIDIA graphics card' if engine.whisper_card() else 'processor'}.", flush=True)
    threading.Thread(target=look, daemon=True).start()
    for item in list(MEDIA.values()):
        start_steps(item)
    for old in (DATA / "assets").glob("t*.*"):
        old.unlink(missing_ok=True)
    return server


def main():
    if not shutil.which("ffmpeg") or not shutil.which("ffprobe"):
        sys.exit("FFmpeg is needed. Windows: winget install Gyan.FFmpeg   Mac: brew install ffmpeg")
    server = start()
    url = f"http://127.0.0.1:{PORT}/"
    print(f"Editor ready at {url}  (Ctrl+C to stop)")
    if "--no-browser" not in sys.argv:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
