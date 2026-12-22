"""Parts that are large and not always needed. Each is downloaded once, when it is first needed and the person agrees."""
import hashlib
import json
import os
import ssl
import sys
import urllib.error
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATA = Path(os.environ.get("EDITOR_DATA") or ROOT / "data")  # the installed program folder may be read-only
MODELS, GPU = DATA / "models", DATA / "gpu"

REPOS = {"small": "Systran/faster-whisper-small", "turbo": "mobiuslabsgmbh/faster-whisper-large-v3-turbo"}
MODEL_SIZE = {"small": 486_000_000, "turbo": 1_622_000_000}
MODEL_FILES = ("config.json", "preprocessor_config.json", "model.bin", "tokenizer.json", "vocabulary.")

# NVIDIA's own packages. The cuDNN version must match the small cudnn64_9.dll inside ctranslate2.
PYPI = "https://files.pythonhosted.org/packages/"
GPU_PARTS = [
    (PYPI + "20/e2/fc9a0e985249d873150276d5afb02e39a66817fedbf1a385724393e505ed/nvidia_cublas_cu12-12.9.2.10-py3-none-win_amd64.whl",
     553_162_896, "623f43027d40d44ceadf0043f002bd25cf353e8f13ce90b9a87057019f560661"),
    (PYPI + "3d/90/0bd6e586701b3a890fd38aa71c387dab4883d619d6e5ad912ccbd05bfd67/nvidia_cudnn_cu12-9.10.2.21-py3-none-win_amd64.whl",
     692_992_268, "c6288de7d63e6cf62988f0923f96dc339cea362decb1bf5b3141883392a7d65e"),
]


def connect(url, headers=None, timeout=60):
    """Open an address with the certificates of the computer. Every download goes through here."""
    try:
        import truststore  # the certificates Windows itself uses, also on a new computer
        context = truststore.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    except ImportError:
        context = ssl.create_default_context()
    try:
        return urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "video-editor", **(headers or {})}), timeout=timeout, context=context)
    except urllib.error.HTTPError:
        raise
    except OSError as error:
        print("No connection:", url, error)
        raise RuntimeError("The download service could not be reached. Check the internet connection and try again.")


def read(url):
    with connect(url) as answer:
        return answer.read().decode("utf-8")


def download(url, out, sha256=None, report=lambda done: None):
    """Save a file, continue where an interrupted download stopped, and check it before it gets its name."""
    part = out.with_name(out.name + ".part")
    out.parent.mkdir(parents=True, exist_ok=True)
    have = part.stat().st_size if part.exists() else 0
    try:
        answer = connect(url, {"Range": f"bytes={have}-"} if have else None)
    except urllib.error.HTTPError as error:
        if error.code != 416:  # 416: everything is already here
            raise RuntimeError(f"The download service answered with error {error.code}. Please try again later.")
        answer = None
    if answer:
        with answer, part.open("ab" if have and answer.status == 206 else "wb") as handle:
            done = handle.tell()
            size = done + int(answer.headers.get("Content-Length") or 0)
            try:
                while block := answer.read(1 << 20):
                    handle.write(block)
                    done += len(block)
                    report(done)
            except (TimeoutError, ConnectionError, ssl.SSLError):
                pass  # what arrived is kept, and the size check below notices
        if done < size:
            raise RuntimeError("The download was interrupted. Try again to continue it.")
    if sha256:
        with part.open("rb") as handle:
            found = hashlib.file_digest(handle, "sha256").hexdigest()
        if found != sha256:
            part.unlink()
            raise RuntimeError("The downloaded file was damaged and was removed. Please try again.")
    part.replace(out)
    return out


def model_path(name):
    """The folder of a complete model, or None."""
    if (MODELS / name / "complete").exists():
        return str(MODELS / name)
    cache = Path(os.environ.get("HF_HOME") or Path.home() / ".cache" / "huggingface") / "hub"  # from earlier versions
    found = next(cache.glob(f"models--{REPOS[name].replace('/', '--')}/snapshots/*/model.bin"), None) if name in REPOS else None
    return str(found.parent) if found else None


def get_model(name, report):
    repo, folder = REPOS[name], MODELS / name
    files = [f for f in json.loads(read(f"https://huggingface.co/api/models/{repo}/tree/main")) if f["path"].startswith(MODEL_FILES)]
    total, before = sum(f["size"] for f in files), 0
    for f in files:
        if not (folder / f["path"]).exists():
            download(f"https://huggingface.co/{repo}/resolve/main/{f['path']}", folder / f["path"],
                     (f.get("lfs") or {}).get("oid"), lambda done: report((before + done) / total))
        before += f["size"]
    (folder / "complete").touch()


def gpu_missing():
    """True when there is an NVIDIA card that Whisper could use, but not NVIDIA's libraries for it."""
    if sys.platform != "win32":
        return False
    try:
        import ctranslate2
        import engine
        return ctranslate2.get_cuda_device_count() > 0 and not engine.whisper_card()
    except (ImportError, RuntimeError):
        return False


def get_gpu(report):
    import engine
    total, before = sum(size for _, size, _ in GPU_PARTS), 0
    for url, size, sha256 in GPU_PARTS:
        wheel = GPU / url.rsplit("/", 1)[1]
        done = GPU / (wheel.stem + ".done")
        if not done.exists():
            download(url, wheel, sha256, lambda n: report((before + n) / total))
            with zipfile.ZipFile(wheel) as pack:
                for entry in pack.infolist():
                    if entry.filename.endswith(".dll") or "license" in entry.filename.lower():
                        name = Path(entry.filename).name
                        target = GPU / (name if name.endswith(".dll") else f"{wheel.stem}-{name}")
                        with pack.open(entry) as source, target.open("wb") as out:
                            while block := source.read(1 << 20):
                                out.write(block)
            wheel.unlink()
            done.touch()
        before += size
    engine.whisper_card.cache_clear()


def speech_needs(model):
    """What transcription still has to download for this model, in bytes. 0 when it is ready."""
    need = 0 if model_path(model) else MODEL_SIZE.get(model, 0)
    return need + (sum(size for _, size, _ in GPU_PARTS) if gpu_missing() else 0)


def get_speech(model, report):
    size, gpu = MODEL_SIZE.get(model, 0) if not model_path(model) else 0, sum(p[1] for p in GPU_PARTS) if gpu_missing() else 0
    if size:
        get_model(model, lambda p: report(p * size / (size + gpu)))
    if gpu:
        try:
            get_gpu(lambda p: report((size + p * gpu) / (size + gpu)))
        except Exception as error:  # the processor can still do the work
            print("NVIDIA libraries were not added:", error)
