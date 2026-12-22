"""Text objects of a drawing. ../shared/text sets the words, this file says how an object of a drawing is meant.

A text has text, size, font, align, tracking, leading (times the size), wrap (the width of its frame), and when needed:
  style, runs   more about its letters, and letters that differ: [{n: how many, s: {...}}]. Names as in shared/text/engine.py
  para, paras   more about its paragraphs, and paragraphs that differ
  top, height, columns, gutter, inset   its frame    area, inset   a shape it stands in    along   a path it runs on
  next: [ids]   more frames that its words flow through. Those have `from` with the id of the first one.
What is shown is kept in the object: d, box, rest, and `bits` when letters have looks of their own. `codes` are the letters
of an opened file in their first form. They go away with the first change."""
import io

import pikepdf

from pdf_fonts import PdfFont, Unsupported
from shapes import tidy, to_svg
from text import engine, fonts

CACHE = {}
OWN = {"left": "left", "center": "center", "right": "right", "justify": "justify-left"}


class InsideFace:
    """A font that came inside an opened file. It usually holds only the letters that were used."""
    kind, features, axes = "inside", (), {}
    under, thick, x_height, ascent, descent = -.1, .05, .5, .8, .24

    def __init__(self, folder, key):
        self.keep_open = pikepdf.open(io.BytesIO((folder / "originals.pdf").read_bytes()))  # an open file could not be replaced on Windows
        font = self.font = PdfFont(self.keep_open.Root.AhhFonts["/" + key])
        self.key, self.id, self.wide, self.back = key, "inside " + key, font.wide, {}
        codes = font.letters if font.wide else {c: font.unicode(c) for c in range(256)}
        for code, letters in codes.items():
            if letters and (letters == " " or font.outline(code)):
                self.back.setdefault(letters, code)

    def has(self, letter):
        return letter in self.back or letter.isspace() or letter in "\u00ad\u200b"

    def advance(self, code):
        return .25 if code is None else self.font.width(code)

    def shape(self, text, features=(), language=""):
        codes = [self.back.get(c, self.back.get(" ") if c.isspace() else None) for c in text]
        return [(code, i, self.advance(code) if code is not None or text[i].isspace() else 0, 0, 0) for i, code in enumerate(codes)]

    def outline(self, code):
        return self.font.outline(code) if code is not None else []


def inside_face(folder, key):
    if (folder, key) not in CACHE:
        if len(CACHE) > 60:
            CACHE.clear()
        CACHE[folder, key] = InsideFace(folder, key)
    return CACHE[folder, key]


def faces_of(folder, lost):
    """The fonts for the engine. `lost` collects the letters that a font from a file does not have."""
    def pick(font, words):
        if font.get("inside") and font["inside"] not in lost:
            try:
                face = inside_face(folder, font["inside"])
            except (Unsupported, KeyError, OSError):
                lost[font["inside"]] = ""
            else:
                missing = {c for c in words if not face.has(c)}
                if not missing:
                    return face
                lost[font["inside"]] = "".join(sorted(missing))
        return fonts.usual_face(font, words)
    return pick


def plan(node, others=()):
    """The object as a text for the engine. `others` are the frames its words flow through after its own."""
    style = {"fontSize": node["size"], "font": node["font"], "tracking": node.get("tracking") or 0, **(node.get("style") or {})}
    para = {"justification": OWN.get(node.get("align"), "left"), "autoLeading": node.get("leading") or 1.2, **(node.get("para") or {})}
    return {"text": node["text"], "style": style, "runs": [{"length": r["n"], "style": r["s"]} for r in node.get("runs") or []], "paragraph": para, "paragraphs": node.get("paras") or [], "frames": [frame_of(n) for n in (node, *others)]}


def frame_of(node):
    if node.get("along"):
        return node["along"]
    if node.get("area"):
        return {"shape": node["area"], "inset": node.get("inset")}
    return {"width": node.get("wrap"), **{k: node[k] for k in ("height", "top", "columns", "gutter", "inset") if node.get(k) is not None}}


def lay_out(node, folder, others=()):
    """(what the engine gives, letters that were missing in fonts of the file). Then the whole text gets a font of the computer."""
    lost, text = {}, plan(node, others)
    while True:
        known = len(lost)
        out = engine.layout(text, faces_of(folder, lost))
        if len(lost) == known:
            return out, lost


def shown(out, frame):
    """What an object keeps to be seen."""
    pieces = engine.pieces(out, frame)
    looks = [{k: v for k, v in out["styles"][p["style"]].items() if k in ("fill", "stroke", "strokeWidth") and v is not None} for p in pieces]
    bold = [out["styles"][p["style"]]["fontSize"] * BOLD if out["styles"][p["style"]]["fauxBold"] else 0 for p in pieces]
    made = {"parts": [q for p in pieces for q in p["parts"]], "box": tidy(out["boxes"][frame])}
    made["d"] = to_svg(made["parts"])
    if any(looks) or any(bold):
        made["bits"] = [{"d": to_svg(p["parts"]), "parts": p["parts"], **look, **({"bold": round(b, 3)} if b else {})} for p, look, b in zip(pieces, looks, bold)]
    return made


BOLD = .035
