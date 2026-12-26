"""The helper of Ahhbode Vector. It serves the page, opens and saves files, and does the work a browser cannot do.

Only this computer can reach it. Drawings are kept in `data/drawings`, one folder each: drawing.json, the pictures, and the
original parts of opened files.
"""
import io
import json
import re
import shutil
import sys
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

ROOT = Path(__file__).resolve().parent
WEB, DATA, FINISHED = ROOT / "web", ROOT / "data", ROOT / "Finished drawings"
SHARED = ROOT.parent / "shared"
sys.path.insert(1, str(SHARED))  # the fonts and lines of text are shared with the image app
DRAWINGS = DATA / "drawings"
PORT = 8440
TYPES = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png",
         ".jpg": "image/jpeg", ".webp": "image/webp", ".ico": "image/x-icon", ".woff2": "font/woff2", ".json": "application/json", ".wasm": "application/wasm", ".icc": "application/octet-stream", ".bcmap": "application/octet-stream", ".pfb": "application/octet-stream", ".ttf": "font/ttf"}
WORKING, LOCK = [0], threading.Lock()


def busy():
    return WORKING[0] > 0


def ready():
    """Fonts are read once, at the first question about them."""
    from text import fonts
    with LOCK:
        if not fonts.LIST:
            fonts.scan(DATA / "fonts.json")
    return fonts


def folder(key):
    if not re.fullmatch(r"[0-9a-f]{12}", str(key)):
        raise ValueError("This drawing does not exist.")
    path = DRAWINGS / key
    if not path.is_dir():
        raise ValueError("This drawing does not exist.")
    return path


def new_folder():
    key = uuid.uuid4().hex[:12]
    (DRAWINGS / key).mkdir(parents=True)
    return key


def write_safely(path, raw):
    """A crash while saving must never cost the version before."""
    spare = path.with_name(f"{path.name}.{uuid.uuid4().hex[:6]}.new")
    spare.write_bytes(raw)
    for wait in range(5):
        try:
            return spare.replace(path)
        except PermissionError:  # a virus scanner looks at the file
            time.sleep(.1 * (wait + 1))
    spare.replace(path)


# ---- what the page can ask for

def open_file(raw, name):
    ready()
    key = new_folder()
    try:
        if b"%PDF-" in raw[:1024]:
            import pdf_read
            import own_data
            own = own_data.take(raw, folder(key))
            if own:
                own["name"] = re.sub(r"\.(pdf|ai)$", "", name, flags=re.I) or "Untitled"
                save_drawing(key, own)
                return {"key": key, "drawing": own, "notes": []}
            drawing, notes = pdf_read.read(raw, folder(key))
            shown = " ".join(n.get("text", "") for l in drawing["layers"] for n in walk(l["children"]))
            if "saved without PDF Content" in shown:  # the page only says so, and the drawing is in Illustrator's own data
                import ai_native
                import pikepdf
                with pikepdf.open(io.BytesIO(raw)) as pdf:
                    own = ai_native.private_data(pdf)
                if not own:
                    raise ValueError("This Illustrator file holds no drawing that can be read here. Save it again from Illustrator with \"Create PDF Compatible File\".")
                drawing, notes = ai_native.read(own, folder(key))
        elif raw.startswith((b"%!PS", b"\xc5\xd0\xd3\xc6")):
            if b"Adobe Illustrator" not in raw[:200_000]:
                raise ValueError("This EPS file was not made by Illustrator and cannot be opened. Save it as PDF or SVG in the program that made it.")
            import ai_native
            drawing, notes = ai_native.read(raw, folder(key))
        else:
            raise ValueError("This is not a PDF or Illustrator file.")
        for layer in drawing["layers"]:
            for node in walk(layer["children"]):
                if node.pop("redo", None):
                    node.update({k: v for k, v in draw_text(node).items() if k in ("d", "box", "bits", "rest")})
        drawing["mode"] = drawing.get("mode") or guess_mode(drawing)
    except Exception:
        import shutil
        shutil.rmtree(DRAWINGS / key, ignore_errors=True)
        raise
    drawing["name"] = re.sub(r"\.(pdf|ai|eps)$", "", name, flags=re.I) or drawing["name"] or "Untitled"
    save_drawing(key, drawing)
    return {"key": key, "drawing": drawing, "notes": notes}


def walk(nodes):
    for node in nodes:
        yield node
        yield from walk(node.get("children", []))


def guess_mode(drawing):
    """The kind of color that most objects use."""
    count = {"cmyk": 0, "rgb": 0}
    for layer in drawing["layers"]:
        for node in walk(layer["children"]):
            for paint in (node.get("fill"), node.get("stroke")):
                if paint and "gray" not in paint:
                    first = paint["stops"][0] if paint.get("kind") else paint
                    count["cmyk" if first.get("cmyk") else "rgb"] += 1
    return "cmyk" if count["cmyk"] > count["rgb"] else "rgb"


def draw_text(node):
    """The outline of a text object after a change. Text from a file keeps its own font while that has all letters.
    `chain` holds the other frames that its words flow through."""
    fonts = ready()
    import words
    others, where = node.get("chain") or [], folder(node["key"]) if node.get("key") else None
    out, lost = words.lay_out(node, where, others)
    seen = [words.shown(out, i) for i in range(1 + len(others))]
    cut = [next((q["a"] for q in out["lines"] if q["frame"] == i), None) for i in range(1, 1 + len(others))]
    if not node.get("shapes"):  # only "Create Outlines" needs every point
        for one in seen:
            for part in (one, *one.get("bits", ())):
                part.pop("parts")
    answer = {**seen[0], "chain": seen[1:], "cut": cut, "lines": out["lines"], "rest": out["rest"], "lost": "".join(lost.values()) or None,
              "missing": any(g["glyph"] == 0 and f.kind == "own" for g in out["glyphs"] for f in [out["faces"][g["face"]]])}

    def settled(font):
        """The name of the font that was really used."""
        if font.get("inside") and font["inside"] not in lost or font.get("key") in fonts.LIST:
            return font
        key = fonts.find(font.get("name", ""), node["text"])[0]
        return {"key": key, "name": key.replace("|", " "), **({"axes": font["axes"]} if font.get("axes") else {})}
    answer["font"] = settled(node["font"])
    if any("font" in r["s"] for r in node.get("runs") or []):
        answer["runs"] = [{**r, "s": {**r["s"], **({"font": settled(r["s"]["font"])} if r["s"].get("font") else {})}} for r in node["runs"]]
    return answer


def about_font(data):
    """What a font offers: its axes, its OpenType features, and with `from` its signs."""
    fonts = ready()
    if data["key"] not in fonts.LIST:
        return {"axes": [], "features": [], "signs": []}
    face, out = fonts.face(data["key"]), {}
    if "from" in data:
        from shapes import to_svg
        import unicodedata
        groups = {"Letters": "L", "Numbers": "N", "Punctuation": "P", "Symbols": "S"}
        want = groups.get(data.get("group"), "LNPS")
        signs = [c for c in sorted(face.cmap) if c > 32 and c < 0xE000 | (c > 0xF8FF) * 0x110000 and unicodedata.category(chr(c))[0] in want]
        some = signs[data["from"]:data["from"] + 240]
        out = {"count": len(signs), "signs": [{"c": chr(c), "name": unicodedata.name(chr(c), "").capitalize(), "d": to_svg([{"closed": True, "p": [[v if i % 2 == 0 else -v for i, v in enumerate(a)] for a in p["p"]]} for p in face.outline(face.font.getGlyphID(face.cmap[c]))])} for c in some]}
    return {"axes": face.info.get("axes", []), "features": [f for f in face.features], **out}


def letters(data):
    """The points of a path in SVG writing: letters that came with an opened file, or shapes of an SVG file."""
    from shape_tools import any_path
    try:
        return {"parts": any_path(data["d"])}
    except (ValueError, IndexError, TypeError):
        return {"parts": []}


def font_list(_=None):
    fonts = ready()
    families = {}
    for key, f in fonts.LIST.items():
        families.setdefault(f["family"], []).append({"key": key, "style": f["style"], "weight": f["weight"], "italic": f["italic"]})
    for styles in families.values():
        styles.sort(key=lambda s: (s["weight"], s["italic"]))
    return {"families": dict(sorted(families.items(), key=lambda i: i[0].lower())), "usual": fonts.find("Arial")[0]}


def nearest_font(data):
    return {"key": ready().find(data["name"], data.get("text", ""))[0]}


def save_drawing(key, drawing):
    write_safely(folder(key) / "drawing.json", json.dumps(drawing, ensure_ascii=False, separators=(",", ":")).encode())


def keep(data):
    key = data.get("key") or new_folder()
    save_drawing(key, data["drawing"])
    return {"key": key}


def bring(data):
    """Objects pasted from another drawing: their pictures, fonts, and unchanged parts of an opened file come along."""
    import pikepdf
    target, source, nodes = folder(data["key"]), folder(data["from"]), data["nodes"]
    if target == source:
        return {"nodes": nodes}
    read = lambda place: pikepdf.open(io.BytesIO(raw.read_bytes())) if (raw := place / "originals.pdf").exists() else None
    old, new, moved = None, None, {}

    def both():
        nonlocal old, new
        if new is None:
            old, new = read(source), read(target) or pikepdf.new()
            if "/AhhFonts" not in new.Root:
                new.Root.AhhFonts = new.make_indirect(pikepdf.Dictionary())
        return old

    def carry(node):
        name = node.get("src")
        if name and (source / Path(name).name).is_file():
            if node.get("original") is not None and both():
                if name not in moved:
                    new.pages.append(old.pages[node["original"]])
                    moved[name] = len(new.pages) - 1
                node["original"], node["src"] = moved[name], f"original-{moved[name]}.png"
            if not (target / Path(node["src"]).name).exists():
                shutil.copyfile(source / Path(name).name, target / Path(node["src"]).name)
        for font in [node.get("font") or {}, *(r["s"].get("font") or {} for r in node.get("runs") or [])]:
            key = font.get("inside")
            if key and both() and f"/{key}" in old.Root.AhhFonts:
                if ("font", key) not in moved:
                    moved["font", key] = f"F{uuid.uuid4().hex[:8]}"
                    new.Root.AhhFonts[f"/{moved['font', key]}"] = new.copy_foreign(old.Root.AhhFonts[f"/{key}"])
                font["inside"] = moved["font", key]
        for child in [*node.get("children", []), *([node["trace"]["picture"]] if node.get("trace") else [])]:
            carry(child)

    with LOCK:
        for node in nodes:
            carry(node)
        if moved:
            raw = io.BytesIO()
            new.save(raw)
            write_safely(target / "originals.pdf", raw.getvalue())
    return {"nodes": nodes}


def drawings(_=None):
    found = []
    for path in DRAWINGS.glob("*/drawing.json") if DRAWINGS.is_dir() else []:
        with path.open(encoding="utf-8") as file:
            head = file.read(4000)
        name = re.search(r'"name":("(?:[^"\\]|\\.)*")', head)
        found.append({"key": path.parent.name, "name": json.loads(name[1]) if name else "Untitled", "changed": path.stat().st_mtime})
    return {"drawings": sorted(found, key=lambda d: -d["changed"])}


def load(data):
    return {"key": data["key"], "drawing": json.loads((folder(data["key"]) / "drawing.json").read_text(encoding="utf-8"))}


def remove(data):
    """Deleted drawings stay in a folder beside the others until the person empties it."""
    path = folder(data["key"])
    bin_ = DATA / "deleted"
    bin_.mkdir(exist_ok=True)
    path.rename(bin_ / path.name)
    return {"ok": True}


def make_file(data):
    """The finished file as bytes, with its ending and notes."""
    import pdf_write
    ready()
    drawing, where, kind = data["drawing"], folder(data["key"]), data["format"]
    mode = data.get("mode") or drawing.get("mode", "rgb")
    if kind in ("pdf", "ai"):
        raw, notes = pdf_write.write(drawing, where, mode, data.get("marks"), data.get("bleed"))
        if data.get("booklet"):
            raw = booklet(raw)
        elif data.get("whole"):
            import own_data
            raw = own_data.put(raw, data["whole"], where)
        return raw, notes
    if kind == "svg":
        import svg_write
        return svg_write.write(drawing, where, int(data.get("page", 0))), []
    import pypdfium2 as pdfium
    board = drawing["artboards"][int(data.get("page", 0))]
    raw, notes = pdf_write.write({**drawing, "artboards": [board]}, where, "grey" if mode == "grey" else "rgb")
    clear = kind == "png" and data.get("clear")
    doc = pdfium.PdfDocument(raw)
    scale = min(float(data.get("dpi", 300)) / 72, 14000 / max(board["w"], board["h"]))
    picture = doc[0].render(scale=scale, fill_color=(255, 255, 255, 0 if clear else 255), rev_byteorder=True).to_pil()
    doc.close()
    out = io.BytesIO()
    if mode == "grey":
        picture = picture.convert("LA" if clear else "L")
    if kind == "jpg":
        picture.convert("L" if mode == "grey" else "RGB").save(out, "JPEG", quality=93, dpi=(72 * scale, 72 * scale))
    else:
        (picture if clear or mode == "grey" else picture.convert("RGB")).save(out, "PNG", dpi=(72 * scale, 72 * scale))
    return out.getvalue(), notes


def booklet(raw):
    """Two pages side by side in the order for folded sheets: printed on both sides, flipped on the short edge.
    The pages touch at the fold. Bleed and crop marks stay only at the outer edges."""
    import pikepdf
    source, out = pikepdf.open(io.BytesIO(raw)), pikepdf.new()
    count = len(source.pages)
    total = -(-count // 4) * 4
    forms = [out.copy_foreign(p.as_form_xobject()) for p in source.pages]
    trims = [[float(v) for v in p.TrimBox] for p in source.pages]
    whole = [[float(v) for v in p.mediabox] for p in source.pages]
    edge, w, h = trims[0][0], max(t[2] - t[0] for t in trims), max(t[3] - t[1] for t in trims)
    for i in range(total // 2):
        pair = (total - 1 - i, i) if i % 2 == 0 else (i, total - 1 - i)
        page, words = out.add_blank_page(page_size=(2 * (w + edge), h + 2 * edge)), []
        for side, n in enumerate(pair):
            if n < count:
                # The left page ends at the fold, the right one begins there.
                x = edge + w - trims[n][2] if side == 0 else edge + w - trims[n][0]
                left = 0 if side == 0 else edge + w
                words.append(f"q {left:.3f} 0 {w + edge:.3f} {h + 2 * edge:.3f} re W n 1 0 0 1 {x:.3f} {edge - trims[n][1]:.3f} cm {whole[n][0]:.3f} {whole[n][1]:.3f} {whole[n][2]:.3f} {whole[n][3]:.3f} re W n /P{n} Do Q")
        page.Resources = pikepdf.Dictionary(XObject=pikepdf.Dictionary({f"/P{n}": forms[n] for n in pair if n < count}))
        page.Contents = out.make_stream(" ".join(words).encode())
        page.TrimBox = pikepdf.Array([round(v, 3) for v in (edge, edge, edge + 2 * w, edge + h)])
    for part in ("/OCProperties", "/OutputIntents"):
        if part in source.Root:
            out.Root[part] = out.copy_foreign(source.make_indirect(source.Root[part]))
    done = io.BytesIO()
    out.save(done)
    return done.getvalue()


def finish(data):
    """Save a finished file in the app's own folder. The page uses this when the browser has no window for saving. `again` is the file that this drawing was saved in before."""
    raw, notes = make_file(data)
    FINISHED.mkdir(exist_ok=True)
    name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "", data["drawing"].get("name") or "Untitled").strip(". ")[:80] or "Untitled"
    path, n = FINISHED / f"{name}.{data['format']}", 2
    if data.get("again"):
        path = FINISHED / Path(str(data["again"])).name
        if path.suffix != f".{data['format']}":
            raise ValueError("This file has another format. Use Save As.")
    else:
        while path.exists():
            path, n = FINISHED / f"{name} {n}.{data['format']}", n + 1
    write_safely(path, raw)
    return {"file": f"{FINISHED.name}/{path.name}", "notes": notes}


def add_picture(raw, key):
    from PIL import Image, ImageOps
    where = folder(key)
    try:
        with Image.open(io.BytesIO(raw)) as picture:
            kind, turned = picture.format, picture.getexif().get(274, 1) != 1
            density = picture.info.get("dpi", (0, 0))[0]
            fixed = ImageOps.exif_transpose(picture) if turned else picture
            size = fixed.size
            if kind == "JPEG" and picture.mode == "RGB" and not turned:
                name, out = f"{uuid.uuid4().hex[:10]}.jpg", raw
            else:
                name, spare = f"{uuid.uuid4().hex[:10]}.png", io.BytesIO()
                fixed.convert("RGBA").save(spare, "PNG")
                out = spare.getvalue()
    except (OSError, Image.DecompressionBombError):
        raise ValueError("This picture cannot be read. PNG, JPG, WebP, and TIFF work.") from None
    (where / name).write_bytes(out)
    return {"src": name, "w": size[0], "h": size[1], "dpi": float(density) if 50 <= float(density or 0) <= 1200 else 0}


def combine(data):
    import shape_tools
    return {"shape": shape_tools.combine(data["way"], data["shapes"])}


def outline(data):
    import shape_tools
    return {"shape": shape_tools.outline(data["shape"], *(data.get(k) for k in ("width", "cap", "join", "miter", "dash")))}


def faces(data):
    """The areas for the Shape Builder, with the numbers of the shapes above each other there."""
    import regions
    from shape_tools import to_parts
    return {"faces": [{"shape": to_parts(area), "of": owners} for area, owners in regions.faces(data["shapes"], True)]}


def build(data):
    """Take some areas out of the shapes. Put together, they are the new shape."""
    import regions
    from shape_tools import to_parts, to_path
    area = regions.joined(to_path(s, None) for s in data["faces"])
    left = []
    for one in data["shapes"]:
        path = to_path(one["shape"], one.get("rule"))
        touched = not regions.only_line(one) and not regions.empty(regions.op(path, area, "intersect"))
        left.append(regions.parts_of(regions.op(path, area, "minus")) if touched else None)
    return {"shape": to_parts(area), "left": left}


def pathfinder(data):
    import regions
    return {"made": regions.pathfinder(data["way"], data["shapes"])}


def erase(data):
    import regions
    from shape_tools import to_path
    area = regions.swept(data["points"], data["width"]) if data.get("points") else to_path(data["area"], None)
    return {"left": regions.erase(data["shapes"], area, data.get("width") or float("inf"))}


def knife(data):
    import regions
    return {"left": regions.knife(data["shapes"], data["line"])}


def blob(data):
    """A painted area, together with the shapes of the same color that it touches."""
    import regions
    from shape_tools import to_parts, to_path
    area, used = regions.swept(data["points"], data["width"]), []
    for i, one in enumerate(data["shapes"]):
        path = to_path(one["shape"], one.get("rule"))
        if not regions.empty(regions.op(path, area, "intersect")):
            area = regions.op(area, path, "unite")
            used.append(i)
    return {"shape": to_parts(area), "used": used}


def offset(data):
    import regions
    return {"shapes": [regions.offset(s["shape"], s.get("rule"), data["distance"], data.get("join", "miter"), data.get("miter", 4)) for s in data["shapes"]]}


def trace(data):
    import tracing
    where = folder(data["key"])
    path = (where / data["src"]).resolve()
    if path.parent != where.resolve():
        raise ValueError("This picture does not exist.")
    return tracing.trace(path, data.get("set"), min(int(data.get("side", 2000)), 3000))


ASK = {"text": draw_text, "letters": letters, "about_font": about_font, "fonts": font_list, "font": nearest_font, "keep": keep, "bring": bring, "drawings": drawings, "load": load, "remove": remove, "finish": finish, "combine": combine, "outline": outline, "faces": faces, "build": build, "pathfinder": pathfinder, "erase": erase, "knife": knife, "blob": blob, "offset": offset, "trace": trace}


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *args):
        pass

    def allowed(self):
        """Only this computer's own page may use the helper."""
        port = self.server.server_address[1]
        hosts, origin = {f"127.0.0.1:{port}", f"localhost:{port}"}, self.headers.get("Origin")
        if self.headers.get("Host") in hosts and (not origin or urlparse(origin).netloc in hosts):
            return True
        self.close_connection = True
        self.reply({"error": "Not allowed"}, 403)
        return False

    def reply(self, data, status=200):
        self.send_bytes(json.dumps(data, ensure_ascii=False).encode(), "application/json", status)

    def send_bytes(self, raw, kind, status=200, extra=()):
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-cache")
        for name, value in extra:
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        if not self.allowed():
            return
        path = unquote(urlparse(self.path).path)
        base, rest = WEB, path.lstrip("/") or "index.html"
        if path.startswith("/preview/"):
            return self.preview(path[9:])
        for start, place in (("/drawings/", DRAWINGS), ("/shared/files/", SHARED / "files")):
            if path.startswith(start):
                base, rest = place, path[len(start):]
        file = (base / rest).resolve()
        if not file.is_relative_to(base.resolve()) or not file.is_file() or file.suffix.lower() not in TYPES:
            return self.reply({"error": "Not found"}, 404)
        self.send_bytes(file.read_bytes(), TYPES[file.suffix.lower()])

    def preview(self, key):
        """A small picture of the first page, made again after changes."""
        try:
            where = folder(key)
            small, drawing = where / "preview.png", where / "drawing.json"
            if not small.exists() or small.stat().st_mtime < drawing.stat().st_mtime:
                data = json.loads(drawing.read_text(encoding="utf-8"))
                board = data["artboards"][0]
                raw, _ = make_file({"drawing": data, "key": key, "format": "png", "dpi": 72 * 360 / max(board["w"], board["h"])})
                write_safely(small, raw)
            self.send_bytes(small.read_bytes(), "image/png")
        except (ValueError, OSError, KeyError, IndexError):
            self.reply({"error": "Not found"}, 404)

    def do_POST(self):
        if not self.allowed():
            return
        url = urlparse(self.path)
        what, query = url.path.removeprefix("/api/"), {k: v[0] for k, v in parse_qs(url.query).items()}
        length = int(self.headers.get("Content-Length", 0))
        if length > 1_500_000_000:
            self.close_connection = True
            return self.reply({"error": "This file is too large."}, 413)
        raw = self.rfile.read(length)
        with LOCK:
            WORKING[0] += 1
        try:
            if what == "open":
                return self.reply(open_file(raw, query.get("name", "")))
            if what == "picture":
                return self.reply(add_picture(raw, query.get("key")))
            data = json.loads(raw or b"{}")
            if what == "export":
                out, notes = make_file(data)
                return self.send_bytes(out, "application/octet-stream", extra=[("X-Notes", json.dumps(notes))])
            if what in ASK:
                return self.reply(ASK[what](data))
            self.reply({"error": "Not found"}, 404)
        except ValueError as error:
            self.reply({"error": str(error)}, 400)
        except ConnectionError:
            self.close_connection = True
        except Exception:
            import traceback
            traceback.print_exc()
            self.reply({"error": "Something went wrong. Your drawing is not changed."}, 500)
        finally:
            with LOCK:
                WORKING[0] -= 1


def start(port=PORT):
    return ThreadingHTTPServer(("127.0.0.1", port), Handler)


if __name__ == "__main__":
    web = start(int(sys.argv[1]) if len(sys.argv) > 1 else PORT)
    print(f"http://127.0.0.1:{web.server_address[1]}/")
    web.serve_forever()
