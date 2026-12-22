"""The whole drawing inside a finished PDF or AI file, so that brushes, text and everything else can be changed after opening it here again.

It is a zip in the catalog of the PDF under /AhhbodeDrawing: drawing.json and the files the drawing needs. Other programs do not see it.
A fingerprint of the pages goes with it: when another program changed the file, the data is old and the pages count."""
import hashlib
import io
import json
import re
import zipfile

import pikepdf

NAME = re.compile(r"originals\.pdf|[\w-]+\.(png|jpe?g|webp)", re.I)
MOST = 1 << 30


def fingerprint(pdf):
    out = hashlib.sha256()
    for page in pdf.pages:
        page.contents_coalesce()
        out.update(" ".join(f"{float(v):.2f}" for v in page.mediabox).encode())
        out.update(page.Contents.read_bytes() if "/Contents" in page else b"")
    return out.hexdigest()


def needed(drawing):
    files, stack = set(), list(drawing["layers"])
    while stack:
        node = stack.pop()
        stack += node.get("children") or []
        if node.get("trace"):
            stack.append(node["trace"]["picture"])
        if node.get("src"):
            files.add(node["src"])
        if node.get("original") is not None or (node.get("font") or {}).get("inside") or any((r["s"].get("font") or {}).get("inside") for r in node.get("runs") or []):
            files.add("originals.pdf")
    return files


def put(raw, drawing, keep):
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as pack:
        pack.writestr("drawing.json", json.dumps(drawing, ensure_ascii=False, separators=(",", ":")))
        for name in sorted(needed(drawing)):
            if NAME.fullmatch(name) and (keep / name).is_file():
                pack.write(keep / name, name, zipfile.ZIP_DEFLATED if name.endswith(".pdf") else zipfile.ZIP_STORED)
    with pikepdf.open(io.BytesIO(raw)) as pdf:
        data = pikepdf.Stream(pdf, out.getvalue())
        data.Pages = fingerprint(pdf)
        pdf.Root.AhhbodeDrawing = pdf.make_indirect(data)
        done = io.BytesIO()
        pdf.save(done)
    return done.getvalue()


def take(raw, keep):
    """The drawing, or None when the file has none or was changed since."""
    if b"/AhhbodeDrawing" not in raw and b"/ObjStm" not in raw:
        return None
    try:
        with pikepdf.open(io.BytesIO(raw)) as pdf:
            data = pdf.Root.get("/AhhbodeDrawing")
            if data is None or str(data.get("/Pages")) != fingerprint(pdf):
                return None
            pack = zipfile.ZipFile(io.BytesIO(data.read_bytes()))
        files = [f for f in pack.infolist() if NAME.fullmatch(f.filename)]
        if sum(f.file_size for f in files) + pack.getinfo("drawing.json").file_size > MOST:
            return None
        drawing = json.loads(pack.read("drawing.json"))
        if not (isinstance(drawing.get("layers"), list) and drawing["layers"] and drawing.get("artboards")):
            return None
        for file in files:
            (keep / file.filename).write_bytes(pack.read(file))
        return drawing
    except (pikepdf.PdfError, zipfile.BadZipFile, KeyError, ValueError, AttributeError):
        return None
