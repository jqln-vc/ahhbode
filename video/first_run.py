"""What the video editor needs before its first start: FFmpeg, and the packages in `.venv`.

start.bat puts Python in `tools`. This file adds FFmpeg there, and shared/parts.py does the rest and shows the progress.
Nothing is installed on the computer. Deleting the folder removes everything.
"""
import hashlib
import shutil
import subprocess
import sys
import time
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.append(str(ROOT.parent / "shared"))
import parts  # noqa: E402

TOOLS, VENV = ROOT / "tools", ROOT / ".venv"
FFMPEG = ("https://github.com/GyanD/codexffmpeg/releases/download/9.1/ffmpeg-9.1-essentials_build.zip",
          "b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd", 119_467_219)


def has_ffmpeg():
    return (TOOLS / "ffmpeg" / "ffprobe.exe").is_file()


def ready():
    return has_ffmpeg() and parts.ready(ROOT)


def get_ffmpeg(report):
    if has_ffmpeg():
        return
    url, sha256, size = FFMPEG
    TOOLS.mkdir(exist_ok=True)
    part = TOOLS / "ffmpeg.zip"
    # Windows' own curl uses the certificates of the computer. Short names, because it cannot write to every folder name.
    run = subprocess.Popen([r"C:\Windows\System32\curl.exe", "-fsSL", "--retry", "3", "--connect-timeout", "30", "--speed-limit", "1", "--speed-time", "120", "-C", "-", "-o", part.name, url], cwd=TOOLS)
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


def show(program):
    return parts.show(program, ROOT, "Ahhbode Video", ("Getting the video tools.", get_ffmpeg))
