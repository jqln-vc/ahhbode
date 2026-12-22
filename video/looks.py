"""Looks that know where the speaker is: words behind them, color only on them, paper cutout, drawn outline.

A look replaces a stretch of the recording with a new clip of the same frames. The preview shows a small clip and
the export makes a full one with the same code, so both match. Color changes, cuts, and layers come after it.

Finding the speaker is the slow part. Those masks are kept in small files of CHUNK frames, tied to the recording and
not to the look, so another style, a cut, or the export does not find the speaker again.
"""
import hashlib
import json
import os
import shutil
import subprocess
import threading
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
from pathlib import Path

import engine
import extras
import models

CACHE = extras.DATA / "cache"
CHUNK, SIDE = 50, 256
STYLES = ("natural", "island", "paper", "outline", "ribbon")
CREAM, CARAMEL = (251, 247, 242), (201, 138, 75)
KEEP = 60  # how many small preview clips stay on the disk


def ready():
    try:
        import cv2  # noqa: F401
        import mediapipe  # noqa: F401
    except ImportError:
        raise RuntimeError("This look needs new packages. Close the editor and open it with start.bat.")
    models.require("person")


def _read(item, source, first, count, size, matrix=True):
    """Frames `first` to `first + count` of a recording as RGB, one at a time. The last one repeats if the file ends."""
    import numpy
    (w, h), fps = size, item["fps"]
    colors = f":in_color_matrix={item['matrix']}:out_range=pc" if matrix else ""
    where, begin = engine.reading(item, str(source), max(0, (first - 0.1) / fps + item.get("late", 0)), count / fps + 1)
    job = subprocess.Popen(["ffmpeg", "-v", "error", engine.COPY, *where, "-an", "-vf",
                            f"{begin}fps={fps}:start_time=0,{engine.ordinary(item, size)}scale={w}:{h}{colors}", "-frames:v", str(count), "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
                           stdout=subprocess.PIPE, cwd=engine.table_folder(item))
    try:
        last = numpy.zeros((h, w, 3), "uint8")
        for _ in range(count):
            raw = job.stdout.read(w * h * 3)
            if len(raw) == w * h * 3:
                last = numpy.frombuffer(raw, "uint8").reshape(h, w, 3)
            yield last
    finally:
        job.stdout.close()
        job.kill()
        job.wait()


def _chunk_file(item, k):
    return CACHE / "person" / item["id"] / f"{k:06d}.npz"


_own = threading.local()  # a model may only be used by the thread that opened it


def _see(picture):
    """A quick mask of a 256 x 256 picture. `person.mask` is slower and finer, for single pictures."""
    import mediapipe
    import numpy
    if not hasattr(_own, "model"):
        from mediapipe.tasks.python import BaseOptions, vision
        # The bytes of the file, because MediaPipe may not open a path with letters such as é or й on Windows.
        options = vision.ImageSegmenterOptions(base_options=BaseOptions(model_asset_buffer=models.path("person").read_bytes()), output_confidence_masks=True)
        _own.model = vision.ImageSegmenter.create_from_options(options)
    found = _own.model.segment(mediapipe.Image(image_format=mediapipe.ImageFormat.SRGB, data=numpy.ascontiguousarray(picture)))
    return 1 - found.confidence_masks[0].numpy_view().reshape(SIDE, SIDE)  # the first class is the background


def find_person(item, source, first, count, progress=lambda p: None):
    """Make the masks that a stretch needs and that are not on the disk yet."""
    import numpy
    todo = [k for k in range(max(0, first - 1) // CHUNK, (first + count) // CHUNK + 1) if not _chunk_file(item, k).exists()]

    def work(k):
        masks = numpy.stack([_see(f) for f in _read(item, source, k * CHUNK, CHUNK, (SIDE, SIDE))])
        out = _chunk_file(item, k)
        out.parent.mkdir(parents=True, exist_ok=True)
        part = out.with_name(f"{k}-{os.urandom(4).hex()}.part")
        with part.open("wb") as handle:
            numpy.savez_compressed(handle, masks=(masks * 255 + 0.5).astype("uint8"))
        part.replace(out)
    with ThreadPoolExecutor(max(1, min(8, (os.cpu_count() or 2)))) as pool:
        for i, _ in enumerate(pool.map(work, todo)):
            progress((i + 1) / len(todo))


@lru_cache(maxsize=8)
def _chunk(path):
    import numpy
    with numpy.load(path) as kept:
        return kept["masks"]


def _steady(item, frame):
    """The mask of a frame, evened out with its neighbors so the edge does not flicker."""
    total, weight = 0, 0
    for near, w in ((frame - 1, 1), (frame, 2), (frame + 1, 1)):
        if near >= 0 and _chunk_file(item, near // CHUNK).exists():
            total, weight = total + w * _chunk(str(_chunk_file(item, near // CHUNK)))[near % CHUNK].astype("float32"), weight + w
    return total / (255 * weight)


def _edge(picture, soft):
    """Let a coarse mask follow the real edges of a picture: the fast guided filter (He and Sun, arXiv:1505.00996)."""
    import cv2
    import numpy
    h, w = picture.shape[:2]
    small = (512, max(2, round(512 * h / w)))
    guide = cv2.cvtColor(cv2.resize(picture, small, interpolation=cv2.INTER_AREA), cv2.COLOR_RGB2GRAY).astype("float32") / 255
    soft = cv2.resize(soft, small, interpolation=cv2.INTER_LINEAR)
    mean = lambda a: cv2.blur(a, (13, 13))
    mg, ms = mean(guide), mean(soft)
    a = (mean(guide * soft) - mg * ms) / (mean(guide * guide) - mg * mg + 1e-3)
    b = ms - a * mg
    fine = cv2.cvtColor(picture, cv2.COLOR_RGB2GRAY).astype("float32") / 255
    alpha = cv2.resize(mean(a), (w, h)) * fine + cv2.resize(mean(b), (w, h))
    return numpy.clip((alpha - 0.25) / 0.5, 0, 1), numpy.clip((soft - 0.3) / 0.4, 0, 1)


def _mix(top, under, alpha):
    """alpha of `top` over `under`, both 0 to 255."""
    import cv2
    alpha = alpha.astype("float32")
    return cv2.blendLinear(top, under, alpha, 1 - alpha)


def _hue(text):
    return tuple(int(text[i:i + 2], 16) for i in (1, 3, 5))


class Painter:
    """Draws one look on frames of one size. Everything that moves depends only on the frame number."""

    def __init__(self, spec, size, fps):
        import cv2
        import numpy
        self.spec, (self.w, self.h), self.fps = spec, size, fps
        self.unit, self.hue = min(size) / 1080, _hue(spec["color"])
        rough = numpy.random.default_rng(3).normal(0, 1, (4, self.h // 2 + 1, self.w // 2 + 1)).astype("float32")
        self.grain = [cv2.resize(g, size) for g in rough] if spec["style"] == "paper" else []
        self.words = cv2.imdecode(numpy.fromfile(str(spec["words"]), "uint8"), cv2.IMREAD_UNCHANGED) if spec.get("words") else None  # `imread` fails on some Windows paths
        if self.words is not None:
            self.words = cv2.cvtColor(cv2.resize(self.words, (max(2, round(spec["wide"] * self.w)), max(2, round(spec["high"] * self.h))), interpolation=cv2.INTER_AREA), cv2.COLOR_BGRA2RGBA)
        if spec["style"] == "paper":
            self.sheet = self.paper()

    def paper(self):
        """Colored paper with two larger cut shapes on it."""
        import cv2
        import numpy
        sheet = numpy.full((self.h, self.w, 3), self.hue, "uint8")
        others = [c for c in ((110, 26, 45), CARAMEL, (102, 115, 63), (29, 53, 87)) if sum(abs(a - b) for a, b in zip(c, self.hue)) > 90]
        for (x, y, r), c in zip(((0.74, 0.34, 0.36), (0.19, 0.9, 0.42)), others):
            centre, radius = (round(x * self.w), round(y * self.h)), round(r * self.h)
            shade = numpy.zeros((self.h, self.w), "float32")
            cv2.circle(shade, (centre[0] + round(8 * self.unit), centre[1] + round(10 * self.unit)), radius, 0.35, -1, cv2.LINE_AA)
            shade = cv2.GaussianBlur(shade, (0, 0), 9 * self.unit + 0.1)
            sheet = _mix(numpy.zeros_like(sheet), sheet, shade)
            cv2.circle(sheet, centre, radius, c, -1, cv2.LINE_AA)
        return sheet

    def paint(self, picture, soft, frame):
        import cv2
        import numpy
        since = (frame - self.spec["origin"]) / self.fps
        enter = min(1.0, max(0.0, since / 0.4))
        alpha, small = _edge(picture, soft)
        beat, style = int(frame / self.fps * 8), self.spec["style"]  # drawings change eight times a second, as in stop motion
        front, back = picture, picture
        if style == "island":
            grey = cv2.cvtColor(cv2.cvtColor(picture, cv2.COLOR_RGB2GRAY), cv2.COLOR_GRAY2RGB)
            tone = [0.72 + 0.32 * c / max(self.hue) for c in self.hue]
            back = numpy.clip(grey * numpy.array(tone, "float32") * 0.86, 0, 255).astype("uint8")
        elif style == "paper":
            front, back = picture, self.cut_paper(small, beat)
        elif style == "ribbon":
            back = self.ribbons(picture, frame)
        elif style == "outline":
            back = self.outline(picture, small, beat, since)
        if enter < 1 and style != "natural":
            back = cv2.addWeighted(back, enter, picture, 1 - enter, 0)
        if self.words is not None:
            back = self.put_words(back, min(1.0, max(0.0, since / 0.35)))
        out = _mix(front, back, alpha)
        if style == "paper":
            out = numpy.clip(out + self.grain[beat % 4][..., None] * 5 * enter, 0, 255).astype("uint8")
        return out

    def put_words(self, back, enter):
        import numpy
        h, w = self.words.shape[:2]
        x = round(self.spec["x"] * self.w - w / 2)
        y = round((self.spec["y"] + 0.05 * (1 - enter) ** 2) * self.h - h / 2)
        x0, y0, x1, y1 = max(0, x), max(0, y), min(self.w, x + w), min(self.h, y + h)
        if x1 > x0 and y1 > y0:
            cut = self.words[y0 - y:y1 - y, x0 - x:x1 - x]
            back = back.copy()
            part = numpy.ascontiguousarray(back[y0:y1, x0:x1])
            back[y0:y1, x0:x1] = _mix(numpy.ascontiguousarray(cut[..., :3]), part, cut[..., 3].astype("float32") / 255 * enter)
        return back

    def cut_paper(self, small, beat):
        """The sheet, a soft shadow, and a white paper edge around the speaker."""
        import cv2
        import numpy
        h, w = small.shape
        k = h / 1080
        ring = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * round(20 * k) + 1,) * 2)
        body = cv2.GaussianBlur(cv2.dilate(small, ring), (0, 0), 9 * k + 0.1)  # smooth, as if cut with scissors
        dx, dy = numpy.random.default_rng(beat).uniform(-1.6, 1.6, 2) * k
        body = cv2.warpAffine(body, numpy.float32([[1, 0, dx], [0, 1, dy]]), (w, h), borderMode=cv2.BORDER_REPLICATE)
        shade = cv2.GaussianBlur(cv2.warpAffine(body, numpy.float32([[1, 0, 16 * k], [0, 1, 18 * k]]), (w, h), borderMode=cv2.BORDER_REPLICATE), (0, 0), 14 * k + 0.1)
        full = lambda m: cv2.resize(m, (self.w, self.h), interpolation=cv2.INTER_LINEAR)
        out = _mix(numpy.zeros_like(self.sheet), self.sheet, full(shade) * 0.42)
        return _mix(numpy.full_like(self.sheet, CREAM), out, numpy.clip((full(body) - 0.4) / 0.2, 0, 1))

    def loud(self, second):
        """How loud the voice is at a second of the recording, smoothed, 0 to 1."""
        levels = self.spec["levels"]
        at = second * 20
        near = [(levels[i], 1 - abs(i - at) / 4) for i in range(max(0, int(at) - 3), min(len(levels), int(at) + 5)) if abs(i - at) < 4]
        return min(1.0, sum(v * w for v, w in near) / sum(w for _, w in near)) if near else 0.0

    def ribbons(self, picture, frame):
        """Flowing bands behind the speaker. The voice makes waves that travel from the middle to the sides."""
        import cv2
        import numpy
        second, steps = frame / self.fps, 72
        x = numpy.linspace(-0.02, 1.02, steps)
        # What is further from the middle shows what was said a little earlier.
        loud = numpy.array([self.loud(second - abs(v - 0.5) * 1.3) for v in x])
        out = cv2.convertScaleAbs(picture, alpha=0.8)
        for i, color in enumerate(((29, 53, 87), (102, 115, 63), (110, 26, 45), (181, 87, 58), self.hue)):
            wave = numpy.sin(x * (5.2 + i * 0.7) + second * (0.9 + 0.17 * i) + i * 1.3)
            fine = numpy.sin(x * (15 + i * 2.1) - second * (2.2 - 0.2 * i) + i)
            middle = 0.44 + 0.045 * (i - 2) + wave * (0.035 + 0.15 * loud) + fine * 0.07 * loud
            half = 0.012 + 0.05 * loud * (1 + 0.4 * numpy.sin(x * 9 + i * 2 + second)) + 0.006 * numpy.sin(x * 4 + i)
            top, low = (numpy.stack([x * self.w, (middle + s * half) * self.h], 1) for s in (-1, 1))
            shape = numpy.round(numpy.concatenate([_curve(top), _curve(low[::-1])]) * 8).astype("int32")
            band = out.copy()
            cv2.fillPoly(band, [shape], color, cv2.LINE_AA, 3)
            cv2.polylines(band, [numpy.round(_curve(top) * 8).astype("int32")], False, tuple(min(255, c + 46) for c in color), max(1, round(2 * self.unit)), cv2.LINE_AA, 3)
            out = cv2.addWeighted(band, 0.82, out, 0.18, 0)
        return out

    def outline(self, picture, small, beat, since):
        """Three loose lines around the speaker that draw themselves and keep trembling a little."""
        import cv2
        import numpy
        h, w = small.shape
        out = cv2.convertScaleAbs(picture, alpha=0.72)
        smooth = cv2.GaussianBlur(small, (0, 0), h * 0.006 + 0.1)
        rng = numpy.random.default_rng(beat)
        for i, (away, color) in enumerate(((0.012, CREAM), (0.032, self.hue), (0.054, CREAM))):
            reach = max(1, round(away * h))
            grown = cv2.dilate(smooth, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * reach + 1,) * 2))
            # A margin outside the picture, so the line is open where the speaker leaves the frame.
            shapes, _ = cv2.findContours((cv2.copyMakeBorder(grown, 2, 2, 2, 2, cv2.BORDER_CONSTANT) > 0.5).astype("uint8"), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
            for shape in (s for s in shapes if cv2.contourArea(s) > h * w * 0.01):
                line = shape[:, 0, :].astype("float32") - 2
                inside = (line[:, 0] > 1) & (line[:, 0] < w - 2) & (line[:, 1] > 1) & (line[:, 1] < h - 2)
                if not inside.all():
                    gap = int(numpy.argmin(inside))
                    line, inside = numpy.roll(line, -gap, axis=0), numpy.roll(inside, -gap)
                runs = numpy.split(numpy.arange(len(line)), numpy.flatnonzero(numpy.diff(inside.astype("int8"))) + 1)
                for run in (r for r in runs if inside[r[0]] and len(r) > h * 0.08):
                    points = line[run][::max(3, h // 40)]
                    wave = cv2.GaussianBlur(rng.normal(0, 1, (len(points), 2)).astype("float32"), (1, 5), 0) * h * 0.006
                    points = points + wave + rng.uniform(-1, 1, 2) * h * 0.004
                    shown = min(1.0, max(0.02, (since - 0.12 * i) / 0.8))
                    points = points[:max(2, round(len(points) * shown))]
                    thick = (0.0052, 0.0072, 0.0036)[i] * self.h
                    cv2.polylines(out, [numpy.round(_curve(points) * [self.w / w, self.h / h] * 8).astype("int32")], False, color, max(1, round(thick)), cv2.LINE_AA, 3)
        return out


def _curve(points, steps=5):
    """A smooth line through points (Catmull-Rom)."""
    import numpy
    p = numpy.vstack([points[:1], points, points[-1:]])
    t = numpy.linspace(0, 1, steps, endpoint=False)[:, None, None]
    a, b, c, d = p[:-3], p[1:-2], p[2:-1], p[3:]
    curve = 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t ** 2 + (3 * b - a - 3 * c + d) * t ** 3)
    return numpy.vstack([curve.transpose(1, 0, 2).reshape(-1, 2), points[-1:]])


def _levels(item):
    """Loudness of a recording, 20 values a second, compared with its own loud parts."""
    path = CACHE.parent / "media" / item["id"] / "peaks.json"
    peaks = json.loads(path.read_text()) if path.is_file() else []
    top = sorted(peaks)[int(0.95 * (len(peaks) - 1))] if peaks else 0
    return [min(1, max(0, p / top - 0.06)) for p in peaks] if top > 0.005 else []


def render(item, source, first, count, spec, size, out, progress=lambda p: None, small=False):
    """Write frames `first` to `first + count` of a recording with a look, as a clip that starts at 0."""
    if spec["style"] == "ribbon":
        spec = dict(spec, levels=_levels(item))
    find_person(item, source, first, count, lambda p: progress(0.75 * p))
    painter, (w, h) = Painter(spec, size, item["fps"]), size
    quality = ["-preset", "veryfast", "-crf", "20", "-g", "12"] if small else ["-preset", "ultrafast", "-crf", "8"]
    part = Path(out).with_name(f"{os.urandom(4).hex()}-{Path(out).name}")
    job = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{w}x{h}", "-r", str(item["fps"]), "-i", "-",
                            "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p", "-c:v", "libx264", *quality, "-colorspace", "bt709",
                            "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv", "-movflags", "+faststart", str(part)], stdin=subprocess.PIPE)
    try:
        threads = max(2, min(8, os.cpu_count() or 2))
        with ThreadPoolExecutor(threads) as pool:
            waiting = []
            for i, picture in enumerate(_read(item, source, first, count, size)):
                waiting.append(pool.submit(lambda p, n: painter.paint(p, _steady(item, n), n), picture, first + i))
                if len(waiting) >= threads * 2:  # a few at a time, so memory stays small
                    job.stdin.write(waiting.pop(0).result().tobytes())
                    progress(0.75 + 0.25 * i / count)
            for task in waiting:
                job.stdin.write(task.result().tobytes())
        job.stdin.close()
        if job.wait():
            raise RuntimeError("The look could not be made.")
        part.replace(out)
    finally:
        if job.poll() is None:
            job.kill()
            job.wait()
        part.unlink(missing_ok=True)
    return out


def of(layers, moment):
    """The look at a second of the finished video. Of two at once, the one that began last."""
    now = [x for x in layers if x["kind"] == "look" and x["from"] <= moment + 0.001 < x["to"]]
    return max(now, key=lambda x: x["from"]) if now else None


def spec_for(item, look):
    """What to draw on one recording. The entrance belongs to the moment the look was put on."""
    spec = {k: look[k] for k in ("style", "color", "words", "x", "y", "wide", "high") if k in look}
    return dict(spec, origin=round(look["s"] * item["fps"]) if look["m"] == item["id"] else -10 ** 6)


def key(item, spec):
    facts = {k: v for k, v in spec.items() if k != "words"}
    if spec.get("words"):
        facts["words"] = hashlib.sha256(Path(spec["words"]).read_bytes()).hexdigest()
    return hashlib.sha256(json.dumps([1, item["id"], facts], sort_keys=True).encode()).hexdigest()[:16]


def preview(item, source, start, end, look, progress):
    """A small clip for the page: (name, first second). A longer clip made before is used again, so cutting is free."""
    fps, spec = item["fps"], spec_for(item, look)
    first, last = max(0, int(start * fps) - 2), min(int(item["duration"] * fps), int(end * fps) + 3)
    folder = CACHE / "looks" / key(item, spec)
    for kept in folder.glob("*.mp4"):
        a, b = map(int, kept.stem.split("-")[-2:])
        if a <= first and b >= last and len(kept.stem.split("-")) == 2:
            os.utime(folder)
            return f"{folder.name}/{kept.name}", a / fps + item.get("late", 0)
    folder.mkdir(parents=True, exist_ok=True)
    k = min(1, 960 / max(item["width"], item["height"]))
    size = tuple(max(2, round(item[side] * k / 2) * 2) for side in ("width", "height"))
    out = render(item, source, first, last - first, spec, size, folder / f"{first}-{last}.mp4", progress, small=True)
    for old in sorted((CACHE / "looks").iterdir(), key=lambda f: f.stat().st_mtime)[:-KEEP]:
        shutil.rmtree(old, ignore_errors=True)
    return f"{folder.name}/{out.name}", first / fps + item.get("late", 0)


def full(item, source, start, seconds, look, out):
    """The same look in full size for the export: a stand-in for the recording and the second it starts at."""
    first = max(0, int((start - item.get("late", 0)) * item["fps"] + 1e-6))
    size = (item["width"] // 2 * 2, item["height"] // 2 * 2)
    render(item, source, first, int(seconds * item["fps"]) + 3, spec_for(item, look), size, out)
    return dict(item, source=str(out), **engine.PLAIN), first / item["fps"] + item.get("late", 0)
