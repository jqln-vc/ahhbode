"""Builds the Windows installer. GitHub runs this on a Windows machine: see .github/workflows/installer.yml

    python packaging/build.py 2.1.0

Every downloaded piece has a fixed version and checksum. The results are
dist/VideoEditorSetup.exe, dist/VideoEditorPortable.zip, and dist/VideoEditor.msix. The last is for the Microsoft Store, which signs it. Its name
and publisher in packaging/store.json must be the ones Partner Center shows under "Product identity".
"""
import hashlib
import json
import shutil
import subprocess
import sys
import urllib.request
import zipfile
from pathlib import Path
from xml.sax.saxutils import escape

ROOT = Path(__file__).resolve().parent.parent
WORK, APP = ROOT / "build", ROOT / "build" / "app"
PYTHON = ("https://www.python.org/ftp/python/3.13.17/python-3.13.17-embeddable-amd64.zip",
          "0ba1ee4bfcbdc3a559d27e2e9ce76d04a7839947a23f46375872c755c0d463b8")
FFMPEG = ("https://github.com/GyanD/codexffmpeg/releases/download/9.1/ffmpeg-9.1-essentials_build.zip",
          "b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd")
INNO = Path(r"C:\Program Files (x86)\Inno Setup 6\ISCC.exe")
NOT_NEEDED = ("tests/", "packaging/", ".github/", ".git", "CLAUDE.md", "README.md", "requirements.txt")


def fetch(piece):
    url, sha256 = piece
    out = WORK / url.rsplit("/", 1)[1]
    if not out.exists():
        urllib.request.urlretrieve(url, out)
    found = hashlib.sha256(out.read_bytes()).hexdigest()
    if found != sha256:
        sys.exit(f"{out.name} does not match its checksum: {found}")
    return out


def main(version):
    shutil.rmtree(APP, ignore_errors=True)
    for folder in ("python", "editor", "ffmpeg", "licenses"):
        (APP / folder).mkdir(parents=True)

    zipfile.ZipFile(fetch(PYTHON)).extractall(APP / "python")
    # This file is Python's whole search path, so nothing else on the computer can interfere.
    next((APP / "python").glob("python3*._pth")).write_text("python313.zip\n.\nLib\\site-packages\n..\\editor\nimport site\n")
    packages = APP / "python" / "Lib" / "site-packages"
    subprocess.run([sys.executable, "-m", "pip", "install", "--quiet", "--only-binary=:all:", "--platform", "win_amd64",
                    "--python-version", "3.13", "--implementation", "cp", "--target", packages, "-r", ROOT / "requirements.txt"], check=True)

    with zipfile.ZipFile(fetch(FFMPEG)) as pack:
        for entry in pack.namelist():
            name = entry.rsplit("/", 1)[-1]
            if name in ("ffmpeg.exe", "ffprobe.exe"):
                (APP / "ffmpeg" / name).write_bytes(pack.read(entry))
            elif name.upper().startswith(("LICENSE", "README")):
                (APP / "licenses" / f"ffmpeg-{name}").write_bytes(pack.read(entry))
    shutil.copy(APP / "python" / "LICENSE.txt", APP / "licenses" / "python-LICENSE.txt")
    shutil.copy(ROOT / "packaging" / "THIRD_PARTY.txt", APP / "licenses")

    listed = subprocess.run(["git", "ls-files"], cwd=ROOT, capture_output=True, text=True, check=True).stdout.splitlines()
    for name in listed:
        if not name.startswith(NOT_NEEDED) and not name.endswith(".bat"):
            (APP / "editor" / name).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy(ROOT / name, APP / "editor" / name)
    subprocess.run([APP / "python" / "python.exe", "-m", "compileall", "-q", APP / "editor", packages], check=False)
    subprocess.run([INNO, "/Qp", f"/DVersion={version}", ROOT / "packaging" / "installer.iss"], check=True)
    portable()
    store_package(version)


def portable():
    """The same files as one folder that is opened directly. Only what Python needs to start lies beside the program."""
    top = WORK / "portable" / "Video editor"
    shutil.rmtree(top, ignore_errors=True)
    shutil.copytree(APP, top)
    shutil.copy(top / "python" / "pythonw.exe", top / "Video editor.exe")
    for name in ("python3.dll", "python313.dll", "vcruntime140.dll", "vcruntime140_1.dll"):
        shutil.move(top / "python" / name, top / name)
    for name in ("python.exe", "pythonw.exe", "python313._pth"):
        (top / "python" / name).unlink()
    (top / "python313._pth").write_text("python\\python313.zip\npython\npython\\Lib\\site-packages\neditor\nimport site\n")
    shutil.copy(ROOT / "packaging" / "portable.py", top / "python" / "sitecustomize.py")
    shutil.copy(ROOT / "packaging" / "Read me.txt", top)
    print("longest path:", max(len(str(p.relative_to(top.parent))) for p in top.rglob("*")))
    shutil.make_archive(str(ROOT / "dist" / "VideoEditorPortable"), "zip", top.parent)


def store_package(version):
    from PIL import Image
    sheet = (ROOT / "packaging" / "AppxManifest.xml").read_text(encoding="utf-8")
    facts = json.loads((ROOT / "packaging" / "store.json").read_text(encoding="utf-8"))
    for key, value in dict(facts, version=version).items():
        sheet = sheet.replace(f"@{key}@", escape(value, {'"': "&quot;"}))
    (APP / "AppxManifest.xml").write_text(sheet, encoding="utf-8")
    (APP / "images").mkdir(exist_ok=True)
    logo = Image.open(ROOT / "web" / "icon.ico").convert("RGBA")
    for name, size in (("store", 50), ("150", 150), ("44", 44), ("44.targetsize-44_altform-unplated", 44)):
        logo.resize((size, size), Image.LANCZOS).save(APP / "images" / f"{name}.png")
    tool = max(Path(r"C:\Program Files (x86)\Windows Kits\10\bin").glob("10.*/x64/makeappx.exe"))
    subprocess.run([tool, "pack", "/o", "/d", APP, "/p", ROOT / "dist" / "VideoEditor.msix"], check=True, stdout=subprocess.DEVNULL)


if __name__ == "__main__":
    main(sys.argv[1])
