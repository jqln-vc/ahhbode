"""The fonts of this computer. A `Face` is one font, ready to set text: HarfBuzz places its glyphs, fontTools reads its outlines."""
import json
import os
import re
import sys
import threading
from functools import lru_cache
from pathlib import Path

import uharfbuzz as hb
from fontTools.ttLib import TTCollection, TTFont

from .outline import Pen

LOCK = threading.RLock()  # font files are read piece by piece, which two requests must not do at once
LIST = {}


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
            "path": str(path), "number": number, "locked": forbidden, "axes": axes_of(font)}


def axes_of(font):
    """[tag, name, least, usual, most] of a variable font."""
    if "fvar" not in font:
        return []
    return [[a.axisTag, str(font["name"].getDebugName(a.axisNameID) or a.axisTag), a.minValue, a.defaultValue, a.maxValue] for a in font["fvar"].axes if not a.flags & 1]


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
                key = f"2|{path}|{path.stat().st_mtime_ns}"  # 2: with axes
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


def covers(key, text):
    return all(face(key).has(c) or c.isspace() for c in text)


class Face:
    """One font at one place of its axes. All sizes are parts of the font size."""
    kind = "own"

    def __init__(self, key, axes=()):
        info = LIST[key]
        self.key, self.axes, self.info = key, dict(axes), info
        self.id = key + "".join(f"@{t}={v:g}" for t, v in sorted(self.axes.items()))
        self.font = TTFont(info["path"], fontNumber=info["number"], lazy=True)
        self.hb = hb.Font(hb.Face(hb.Blob.from_file_path(info["path"]), info["number"]))
        self.em = self.font["head"].unitsPerEm
        if self.axes:
            self.hb.set_variations(self.axes)
        os2, hhea, post = self.font.get("OS/2"), self.font["hhea"], self.font["post"]
        typo = os2 and os2.sTypoAscender
        self.ascent = (os2.sTypoAscender if typo else hhea.ascent) / self.em
        self.descent = -(os2.sTypoDescender if typo else hhea.descent) / self.em
        self.x_height = (getattr(os2, "sxHeight", 0) or .5 * self.em) / self.em
        self.under, self.thick = (post.underlinePosition or -.1 * self.em) / self.em, (post.underlineThickness or .05 * self.em) / self.em
        self.cmap = self.font.getBestCmap() or {}
        table = self.font["GSUB"].table if "GSUB" in self.font else None
        self.features = sorted({r.FeatureTag for r in table.FeatureList.FeatureRecord}) if table and table.FeatureList else []
        self.glyphs = self.font.getGlyphSet(location=self.axes or None)
        self.parts = {}

    def has(self, letter):
        return ord(letter) in self.cmap

    @lru_cache(maxsize=4000)
    def shape(self, text, features=(), language=""):
        """[(glyph, first letter, advance, x, y)]"""
        buffer = hb.Buffer()
        buffer.add_str(text)
        buffer.guess_segment_properties()
        if language:
            buffer.language = language
        wanted = {}
        for tag, a, b, value in features:
            wanted.setdefault(tag, []).append((a, b, value))
        with LOCK:
            hb.shape(self.hb, buffer, wanted)
        return [(i.codepoint, i.cluster, p.x_advance / self.em, p.x_offset / self.em, p.y_offset / self.em) for i, p in zip(buffer.glyph_infos, buffer.glyph_positions)]

    @lru_cache(maxsize=4000)
    def width(self, glyph):
        """How far the next letter usually stands."""
        return self.hb.get_glyph_h_advance(glyph) / self.em

    advance = width

    def outline(self, glyph):
        """Parts with y upward."""
        if glyph not in self.parts:
            with LOCK:
                pen = Pen((1 / self.em, 0, 0, 1 / self.em, 0, 0))
                self.glyphs[self.font.getGlyphName(glyph)].draw(Expand(pen, self.glyphs))
                self.parts[glyph] = pen.parts
        return self.parts[glyph]


class Expand:
    """Letters such as é are often put together from two glyphs."""

    def __init__(self, pen, glyphs):
        self.pen, self.glyphs = pen, glyphs

    def __getattr__(self, name):
        return getattr(self.pen, name)

    def addComponent(self, name, m):
        from fontTools.pens.transformPen import TransformPen
        self.glyphs[name].draw(TransformPen(self, m))


@lru_cache(maxsize=60)
def _face(key, axes):
    return Face(key, axes)


def face(key, axes=None):
    known = {a[0]: a for a in LIST[key].get("axes", [])}
    return _face(key, tuple(sorted((t, max(known[t][2], min(known[t][4], float(v)))) for t, v in (axes or {}).items() if t in known and float(v) != known[t][3])))


def usual_face(font, text=""):
    """The face for {key or name, axes}. A font that is not on this computer gives the closest one."""
    key = font.get("key")
    if key not in LIST:
        key = find(font.get("name", ""), text)[0]
    return face(key, font.get("axes"))
