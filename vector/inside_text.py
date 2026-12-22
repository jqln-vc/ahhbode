"""Changes text that came with an opened file while keeping its own font, as long as the file holds all letters needed."""
import pikepdf

from pdf_fonts import PdfFont, Unsupported
from shapes import to_svg, tidy

CACHE = {}


class Missing(Exception):
    """The font in the file lacks some of the letters. Files usually hold only the letters that were used."""

    def __init__(self, letters, name):
        super().__init__(letters)
        self.letters, self.name = letters, name


def font_of(folder, key):
    if (folder, key) not in CACHE:
        if len(CACHE) > 60:
            CACHE.clear()
        pdf = pikepdf.open(folder / "originals.pdf")
        font = PdfFont(pdf.Root.AhhFonts["/" + key])
        font.keep_open = pdf
        font.back = {}
        codes = font.letters if font.wide else {c: font.unicode(c) for c in range(256)}
        for code, letters in codes.items():
            if letters and (letters == " " or font.outline(code)):
                font.back.setdefault(letters, code)
        CACHE[folder, key] = font
    return CACHE[folder, key]


def draw(node, folder):
    font, size = font_of(folder, node["font"]["inside"]), node["size"]
    gap = node.get("tracking", 0) / 1000
    space = font.width(font.back[" "]) if " " in font.back else .25
    lost = sorted({c for c in node["text"] if c not in font.back and c not in " \n"})
    if lost:
        raise Missing("".join(lost), node["font"]["name"])
    wide = lambda text: sum((font.width(font.back[c]) if c != " " else space) + gap for c in text) - (gap if text else 0)
    limit, lines = node.get("wrap", 0) / size, []
    for paragraph in node["text"].split("\n"):
        line = ""
        for word in paragraph.split(" ") if limit else [paragraph]:
            longer = f"{line} {word}" if line else word
            if limit and line and wide(longer) > limit:
                lines.append((line, False))
                line = word
            else:
                line = longer
        lines.append((line, True))
    share = {"center": .5, "right": 1}.get(node.get("align"), 0)
    codes, parts, right, left = [], [], limit, 0.0
    for i, (text, last) in enumerate(lines):
        width, y = wide(text), i * node.get("leading", 1.2)
        x = (limit - width) * share
        more = (limit - width) / text.count(" ") if limit and node.get("align") == "justify" and not last and " " in text else 0
        left, right = min(left, x), max(right, x + width)
        run = None
        for c in text:
            if c == " ":
                x, run = x + space + gap + more, None
                continue
            code = font.back[c]
            if run is None or gap:
                run = [round(x, 5), "", round(y, 5)]
                codes.append(run)
            run[1] += f"{code:0{4 if font.wide else 2}x}"
            parts += [{"closed": True, "p": [[(v + x) * size if j % 2 == 0 else (y - v) * size for j, v in enumerate(a)] for a in p["p"]]} for p in font.outline(code)]
            x += font.width(code) + gap
    return {"d": to_svg(parts), "parts": parts, "codes": codes, "box": tidy([left * size, -size * .95, right * size, ((len(lines) - 1) * node.get("leading", 1.2) + .27) * size])}
