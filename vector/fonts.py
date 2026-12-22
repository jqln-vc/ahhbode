"""The fonts of this computer, and text turned into outlines.

The page shows the outlines made here, and the saved file uses the same glyphs at the same places. So what the person sees
is what a print shop gets, in every browser.
"""
import json
import os
import re
import sys
import threading
import unicodedata
from functools import lru_cache
from pathlib import Path

import uharfbuzz as hb
from fontTools.ttLib import TTCollection, TTFont

from shapes import Pen, to_svg

LOCK = threading.RLock()  # font files are read piece by piece, which two requests must not do at once
LIST = {}
LEADING = 1.2


def folders():
    if sys.platform == "win32":
        return [Path(os.environ.get("WINDIR", r"C:\Windows")) / "Fonts", Path(os.environ.get("LOCALAPPDATA", "")) / "Microsoft" / "Windows" / "Fonts"]
    return [Path("/usr/share/fonts"), Path("/usr/local/share/fonts"), Path.home() / ".local/share/fonts", Path.home() / ".fonts"]


def describe(font, path, number):
    name = lambda *ids: next((str(n) for i in ids if (n := font["name"].getDebugName(i))), "")
    family, style = name(16, 1), name(17, 2) or "Regular"
    os2 = font["OS/2"] if "OS/2" in font else None
    # A font may forbid use in documents: https://learn.microsoft.com/typography/opentype/spec/os2#fstype
    forbidden = bool(os2 and os2.fsType & 0xF == 2)
    return {"family": family, "style": style, "ps": name(6), "weight": os2.usWeightClass if os2 else 400, "italic": bool(font["post"].italicAngle or "italic" in style.lower() or "oblique" in style.lower()),
            "path": str(path), "number": number, "locked": forbidden}


def scan(cache):
    """Read the names of all fonts. Later starts only look at files that are new."""
    known = {}
    try:
        known = json.loads(cache.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        pass
    found = {}
    for folder in folders():
        if not folder.is_dir():
            continue
        for path in sorted(folder.rglob("*")):
            if path.suffix.lower() not in (".ttf", ".otf", ".ttc", ".otc"):
                continue
            try:
                key = f"{path}|{path.stat().st_mtime_ns}"
                if key not in known:
                    if path.suffix.lower() in (".ttc", ".otc"):
                        with TTCollection(str(path), lazy=True) as pack:
                            known[key] = [describe(f, path, i) for i, f in enumerate(pack.fonts)]
                    else:
                        with TTFont(str(path), lazy=True) as font:
                            known[key] = [describe(font, path, 0)]
                found[key] = known[key]
            except Exception as error:  # one broken font must not stop the start
                print("Font left out:", path, error)
                found[key] = known[key] = []
    LIST.clear()
    for fonts in found.values():
        for font in fonts:
            if font["family"]:
                LIST.setdefault(f"{font['family']}|{font['style']}", font)
    cache.parent.mkdir(parents=True, exist_ok=True)
    cache.write_text(json.dumps(found), encoding="utf-8")


def plain(name):
    return re.sub(r"[^a-z0-9]", "", name.lower())


def find(name, text=""):
    """The key of the font that comes closest to the name in a document, and whether it is that font itself."""
    name = re.sub(r"^[A-Z]{6}\+", "", name or "")
    want = plain(name)
    for key, font in LIST.items():
        if want and want in (plain(font["ps"]), plain(font["family"] + font["style"])):
            return key, True
    for key, font in LIST.items():
        if want and want == plain(font["family"]) and font["style"] in ("Regular", "Normal", "Book", "Roman"):
            return key, True
    bold, italic = "bold" in want or "black" in want or "heavy" in want, "ital" in want or "obli" in want
    first = re.split(r"[-,]", name)[0]
    usual = {"helvetica": "Arial", "times": "Times New Roman", "courier": "Courier New"}
    families = [first, next((v for k, v in usual.items() if want.startswith(k)), "")]
    families += ["Segoe UI", "Arial", "Liberation Sans", "DejaVu Sans", "Noto Sans", "Inter"]
    if "times" in want or "serif" in want.replace("sansserif", "") or "georgia" in want or "roman" in want:
        families[2:2] = ["Times New Roman", "Liberation Serif"]
    if "mono" in want or "courier" in want:
        families[2:2] = ["Courier New", "Liberation Mono"]
    best = None
    for family in families:
        near = [(abs(f["weight"] - (700 if bold else 400)) + 500 * (f["italic"] != italic), key) for key, f in LIST.items() if plain(f["family"]) == plain(family)]
        if near:
            key = min(near)[1]
            if not text or covers(key, text):
                return key, False
            best = best or key
    return best or next(iter(LIST), None), False


@lru_cache(maxsize=40)
def load(key):
    """(fontTools font, HarfBuzz font, units per em). A variable font is used in its usual form."""
    info = LIST[key]
    font = TTFont(info["path"], fontNumber=info["number"], lazy=True)
    face = hb.Face(hb.Blob.from_file_path(info["path"]), info["number"])
    return font, hb.Font(face), font["head"].unitsPerEm


@lru_cache(maxsize=20000)
def outline(key, glyph):
    font = load(key)[0]
    glyphs = font.getGlyphSet()
    pen = Pen()
    glyphs[glyph].draw(Expand(pen, glyphs))
    return pen.parts


class Expand:
    """Letters such as é are often put together from two glyphs."""

    def __init__(self, pen, glyphs):
        self.pen, self.glyphs = pen, glyphs

    def __getattr__(self, name):
        return getattr(self.pen, name)

    def addComponent(self, name, m):
        from fontTools.pens.transformPen import TransformPen
        self.glyphs[name].draw(TransformPen(self, m))


def covers(key, text):
    with LOCK:
        have = load(key)[0].getBestCmap() or {}
    return all(ord(c) in have or c.isspace() for c in unicodedata.normalize("NFC", text))


def shape(key, text, size, tracking=0):
    """Glyphs of one line: [[glyph number, name, x, letters]], and the width of the line. Kerning included."""
    if not text:
        return [], 0.0
    font, hbfont, em = load(key)
    buffer = hb.Buffer()
    buffer.add_str(text)
    buffer.guess_segment_properties()
    hb.shape(hbfont, buffer, {"kern": True, "liga": not tracking})
    x, out = 0.0, []
    infos = buffer.glyph_infos
    starts = sorted({i.cluster for i in infos}) + [len(text)]
    seen = set()
    for info, place in zip(infos, buffer.glyph_positions):
        letters = "" if info.cluster in seen else text[info.cluster:starts[starts.index(info.cluster) + 1]]
        seen.add(info.cluster)
        out.append([info.codepoint, font.getGlyphName(info.codepoint), x + place.x_offset * size / em, letters, place.y_offset * size / em])
        x += place.x_advance * size / em + tracking * size / 1000
    return out, max(0, x - (tracking * size / 1000 if out else 0))


def lay_out(node):
    """Lines of a text object, in its own space: the first baseline starts at 0, 0."""
    key, size = node["font"]["key"], node["size"]
    lines, y = [], 0.0
    with LOCK:
        for text, last in (wrap(node) if node.get("wrap") else [(t, True) for t in node["text"].split("\n")]):
            glyphs, width = shape(key, unicodedata.normalize("NFC", text), size, node.get("tracking", 0))
            if node.get("wrap") and node.get("align") == "justify" and not last and (gaps := text.strip().count(" ")):
                more, shift = (node["wrap"] - width) / gaps, 0.0
                for glyph in glyphs:
                    glyph[2] += shift
                    shift += more if glyph[3] == " " else 0
                width = node["wrap"]
            lines.append({"y": y, "glyphs": glyphs, "width": width})
            y += size * node.get("leading", LEADING)
    share = {"center": .5, "right": 1}.get(node.get("align"), 0)
    for line in lines:
        line["x"] = (node.get("wrap", 0) - line["width"]) * share
    return lines


def wrap(node):
    """Break text into lines that fit a frame: [(line, whether the paragraph ends there)]."""
    key, size, out = node["font"]["key"], node["size"], []
    measure = lambda t: shape(key, unicodedata.normalize("NFC", t), size, node.get("tracking", 0))[1]
    for paragraph in node["text"].split("\n"):
        line = None
        for word in paragraph.split(" "):
            longer = word if line is None else f"{line} {word}"
            if line and measure(longer) > node["wrap"]:
                out.append((line, False))
                line = word
            else:
                line = longer
        out.append((line, True))
    return out


def stops(line):
    """Where the writing mark can stand in a line: one place before every letter, and one at the end. Counted the way the page counts letters."""
    marks = [g for g in line["glyphs"] if g[3]]
    out = []
    for i, (_, _, x, some, _) in enumerate(marks):
        end = marks[i + 1][2] if i + 1 < len(marks) else line["width"]
        units = [len(c.encode("utf-16-le")) // 2 for c in some]
        for j, count in enumerate(units):
            out += [x + (end - x) * j / len(units)] * count
    return [round(x + line["x"], 3) for x in out + [line["width"]]]


def draw(node):
    """What the page needs to show a text object: its outline and the box around it."""
    lines = lay_out(node)
    key, size = node["font"]["key"], node["size"]
    parts = []
    with LOCK:
        em = load(key)[2]
        for line in lines:
            for _, name, x, _, up in line["glyphs"]:
                s = size / em
                parts += [{"closed": p["closed"], "p": [[v * s + line["x"] + x if i % 2 == 0 else line["y"] - up - v * s for i, v in enumerate(a)] for a in p["p"]]} for p in outline(key, name)]
    left = min((l["x"] for l in lines), default=0)
    return {"parts": parts, "d": to_svg(parts), "lines": [{"y": l["y"], "x": stops(l)} for l in lines], "box": [min(left, 0) if node.get("wrap") else left, -size * .95, max([node.get("wrap", 0)] + [l["x"] + l["width"] for l in lines]), lines[-1]["y"] + size * .27]}
