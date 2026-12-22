"""Extra files that some features need once. Nothing is downloaded before the person agrees.

A feature calls `require`. If its files are not here yet, the page asks, downloads with progress, and tries again.
"""
import hashlib
import os

import extras

FOLDER = extras.DATA / "models"
HUB = "https://huggingface.co/quickmt/quickmt-{}/resolve/main/{}"
PAIRS = {"uk-en": "Ukrainian to English", "en-uk": "English to Ukrainian", "pt-en": "Portuguese to English", "en-pt": "English to Portuguese"}


def _translator(pair):
    names = ("config.json", "model.bin", "source_vocabulary.json", "target_vocabulary.json", "src.spm.model", "tgt.spm.model")
    return {"label": f"Translation, {PAIRS[pair]}", "size": "about 210 MB", "from": "Hugging Face, quickmt",
            "files": [(name, HUB.format(pair, name), None) for name in names]}


# name: {label, size, from, files: [(file name, address, sha256 or None)]}
CATALOG = {f"translate-{pair}": _translator(pair) for pair in PAIRS}
CATALOG["person"] = {"label": "Cutting out people", "size": "about 16 MB", "from": "Google, MediaPipe", "files": [(
    "selfie_multiclass.tflite", "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/1/selfie_multiclass_256x256.tflite",
    "c6748b1253a99067ef71f7e26ca71096cd449baefa8f101900ea23016507e0e0")]}
CATALOG["object"] = {"label": "Choosing things by a click", "size": "about 6 MB", "from": "Google, MediaPipe", "files": [(
    "magic_touch.tflite", "https://storage.googleapis.com/mediapipe-models/interactive_segmenter/magic_touch/float32/1/magic_touch.tflite",
    "e24338a717c1b7ad8d159666677ef400babb7f33b8ad60c4d96db4ecf694cd25")]}
CATALOG["depth"] = {"label": "Seeing depth in pictures", "size": "about 95 MB", "from": "GitHub, Depth Anything V2 Small", "files": [(
    "depth.onnx", "https://github.com/fabio-sim/Depth-Anything-ONNX/releases/download/v2.0.0/depth_anything_v2_vits_dynamic.onnx",
    "46c4e8eeda3a27f34701831b6a2ec7753d7b38779b215acb5633424703deed8f")]}


class Missing(Exception):
    """Files are needed first. The page turns this into a question."""

    def __init__(self, names):
        super().__init__("This needs a one-time download.")
        self.names = names


def path(name, file=None):
    folder = FOLDER / name
    return folder / (file or CATALOG[name]["files"][0][0])


def ready(name):
    return all((FOLDER / name / file).is_file() for file, _, _ in CATALOG[name]["files"])


def require(*names):
    missing = [n for n in names if not ready(n)]
    if missing:
        raise Missing(missing)


def describe(names):
    return [{"name": n, **{k: CATALOG[n][k] for k in ("label", "size", "from")}} for n in names]


def fetch(names, progress):
    """Download and check. A file gets its real name only when it is complete."""
    todo = [(n, *entry) for n in names for entry in CATALOG[n]["files"] if not (FOLDER / n / entry[0]).is_file()]
    for i, (name, file, address, digest) in enumerate(todo):
        target = FOLDER / name / file
        target.parent.mkdir(parents=True, exist_ok=True)
        part, seen, done = target.with_name(file + ".part"), hashlib.sha256(), 0
        try:
            with extras.connect(address) as answer, part.open("wb") as handle:
                size = int(answer.headers.get("Content-Length") or 0)
                while block := answer.read(1 << 20):
                    handle.write(block)
                    seen.update(block)
                    done += len(block)
                    progress((i + (done / size if size else 0)) / len(todo))
            if size and done != size or digest and seen.hexdigest() != digest:
                raise RuntimeError("The download was damaged. Please try again.")
            os.replace(part, target)
        except OSError:
            raise RuntimeError("The download did not finish. Check the internet connection and try again.")
        finally:
            part.unlink(missing_ok=True)
