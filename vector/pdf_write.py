"""Saves a drawing as PDF. Illustrator, Acrobat, and print shops open the result, and pdf_read.py opens it again.

Paths stay paths, text stays text with its font, and layers stay layers. What was kept in its original form goes back
unchanged. An AI file saved by this app is the same PDF with another ending: Illustrator opens it like any PDF.
"""
import io
import math

import pikepdf
from fontTools import subset
from fontTools.ttLib import TTFont
from PIL import Image
from pikepdf import Array, Dictionary, Name, String

import words
from color_mode import Inks
from pdf_read import nums, path_words
from shapes import ONE, box_of, inverse, moved, mul, rect
from text import engine

BLEND = {v: "/" + k for k, v in __import__("pdf_read").BLEND.items()}
MARK = 14.17  # crop marks are 5 mm long and stand 3 mm away from the page or its bleed
GAP = 8.5


def bounds(node):
    """A box on the page that surely holds the object."""
    if node["type"] in ("group", "layer"):
        boxes = [b for b in map(bounds, node["children"]) if b]
        if node.get("clip"):
            return box_of(node["clip"]["shape"])
        return (min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes)) if boxes else None
    if node["type"] == "path":
        b = box_of(node["shape"])
        pad = node.get("width", 1) * 3 if node.get("stroke") else 0
        return (b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad) if b else None
    if node["type"] == "image":
        return box_of(moved([rect(0, 0, node["w"], node["h"])], node["m"]))
    x0, y0, x1, y1 = node.get("box") or (0, -node["size"], node["size"] * len(node["text"]), node["size"])
    pad = node["size"] * .5
    return box_of(moved([rect(x0 - pad, y0 - pad, x1 - x0 + 2 * pad, y1 - y0 + 2 * pad)], node["m"]))


def every(nodes):
    for node in nodes:
        yield node
        yield from every(node.get("children", ()))


class Writer:
    def __init__(self, drawing, keep, mode=None, marks=False, bleed=False):
        self.drawing, self.keep, self.marks, self.use_bleed = drawing, keep, marks, bleed
        self.inks = Inks(mode or drawing.get("mode", "rgb"))
        self.pdf = pikepdf.new()
        self.res = self.pdf.make_indirect(Dictionary(ExtGState=Dictionary(), Pattern=Dictionary(), XObject=Dictionary(), Font=Dictionary(), ColorSpace=Dictionary(), Properties=Dictionary()))
        self.names, self.used, self.fonts_out = {}, {}, {}
        path = keep / "originals.pdf"
        self.originals = pikepdf.open(io.BytesIO(path.read_bytes())) if path.exists() else None
        self.notes = set()
        self.texts, self.laid = {n["id"]: n for n in every(drawing["layers"]) if n["type"] == "text"}, {}

    def named(self, kind, letter, key, make):
        """The short name of a shared part of the file, made on first use."""
        if (kind, key) not in self.names:
            part = self.res["/" + kind]
            name = f"/{letter}{len(part)}"
            part[name] = make()
            self.names[kind, key] = name
        return self.names[kind, key]

    # ---- the document

    def save(self):
        layers = [l for l in self.drawing["layers"]]
        groups = []
        for i, layer in enumerate(layers):
            group = self.pdf.make_indirect(Dictionary(Type=Name.OCG, Name=String(layer["name"] or f"Layer {i + 1}")))
            self.res.Properties[f"/L{i}"] = group
            groups.append(group)
        for board in self.drawing["artboards"]:
            self.page(board, layers)
        self.finish_fonts()
        off = [g for g, l in zip(groups, layers) if not l.get("visible", True)]
        self.pdf.Root.OCProperties = Dictionary(OCGs=Array(groups), D=Dictionary(Order=Array(groups[::-1]), ON=Array([g for g in groups if g not in off]), OFF=Array(off),
                                                                             Locked=Array([g for g, l in zip(groups, layers) if l.get("locked")])))
        if self.inks.profile and self.inks.mode == "cmyk":  # tells the print shop which inks and paper the numbers are meant for
            icc = self.pdf.make_stream(self.inks.profile)
            icc.N = 4
            self.pdf.Root.OutputIntents = Array([Dictionary(Type=Name.OutputIntent, S=Name.GTS_PDFX, OutputConditionIdentifier=String("FOGRA39"), RegistryName=String("http://www.color.org"), DestOutputProfile=self.pdf.make_indirect(icc))])
        self.pdf.docinfo["/Title"] = String(self.drawing.get("name") or "Untitled")
        self.pdf.docinfo["/Creator"] = String("Ahhbode Vector")
        self.pdf.remove_unreferenced_resources()
        out = io.BytesIO()
        self.pdf.save(out, min_version="1.6", object_stream_mode=pikepdf.ObjectStreamMode.generate)
        return out.getvalue()

    def page(self, board, layers):
        bleed = float(board.get("bleed", 0)) if self.use_bleed else 0
        edge = bleed + (GAP + MARK if self.marks else 0)
        w, h = board["w"], board["h"]
        self.box = (board["x"] - bleed, board["y"] - bleed, board["x"] + w + bleed, board["y"] + h + bleed)
        self.to_page = (1, 0, 0, -1, edge - board["x"], edge + h + board["y"])
        # Patterns are placed on the page itself, not in the space of the drawing instructions.
        words = [f"q {nums([edge - bleed, edge - bleed, w + 2 * bleed, h + 2 * bleed])} re W n"] if self.marks or bleed else ["q"]
        for i, layer in enumerate(layers):
            inside = self.nodes(layer["children"], self.to_page)
            if inside:
                words += [f"/OC /L{i} BDC", inside, "EMC"]
        words.append("Q")
        if self.marks:
            words.append(self.crop_marks(edge, bleed, w, h))
        page = self.pdf.add_blank_page(page_size=(w + 2 * edge, h + 2 * edge))
        page.Contents = self.pdf.make_stream("\n".join(words).encode())
        page.Resources = self.res
        page.TrimBox = Array([round(v, 3) for v in (edge, edge, edge + w, edge + h)])
        page.BleedBox = Array([round(v, 3) for v in (edge - bleed, edge - bleed, edge + w + bleed, edge + h + bleed)])
        page.Group = Dictionary(S=Name.Transparency, CS=Name({"cmyk": "/DeviceCMYK", "grey": "/DeviceGray"}.get(self.inks.mode, "/DeviceRGB")), I=True)

    def crop_marks(self, edge, bleed, w, h):
        near = edge - bleed - GAP
        lines = []
        for x in (edge, edge + w):
            lines += [(x, 0, x, near), (x, 2 * edge + h, x, 2 * edge + h - near)]
        for y in (edge, edge + h):
            lines += [(0, y, near, y), (2 * edge + w, y, 2 * edge + w - near, y)]
        color = {"cmyk": "1 1 1 1 K", "grey": "0 G"}.get(self.inks.mode, "0 0 0 RG")
        return f"q {color} .25 w " + " ".join(f"{nums(l[:2])} m {nums(l[2:])} l S" for l in lines) + " Q"

    # ---- objects

    def nodes(self, nodes, m):
        return "\n".join(filter(None, (self.node(n, m) for n in nodes if n.get("visible", True))))

    def node(self, node, m):
        b = bounds(node)
        if not b or b[2] < self.box[0] or b[3] < self.box[1] or b[0] > self.box[2] or b[1] > self.box[3]:
            return ""
        return getattr(self, node["type"])(node, m)

    def look(self, node, fill=1.0, stroke=1.0):
        """Opacity and blending as a graphics state, or nothing."""
        fill, stroke = (round(node.get("opacity", 1) * v, 4) for v in (fill, stroke))
        blend = node.get("blend", "normal")
        if fill == stroke == 1 and blend == "normal":
            return ""
        return self.named("ExtGState", "G", (fill, stroke, blend), lambda: Dictionary(Type=Name.ExtGState, ca=fill, CA=stroke, BM=Name(BLEND.get(blend, "/Normal")))) + " gs "

    def group(self, node, m):
        inside = self.nodes(node["children"], m)
        if not inside:
            return ""
        clip = ""
        if node.get("clip"):
            clip = path_words(moved(node["clip"]["shape"], m)) + ("W* n " if node["clip"].get("rule") == "evenodd" else "W n ")
        look = self.look(node)
        if look:  # the group is mixed first and then laid over what is below
            form = self.pdf.make_stream((clip + inside).encode())
            form.Type, form.Subtype, form.Resources = Name.XObject, Name.Form, self.res
            form.BBox = Array([-1, -1, 15000, 15000])
            form.Group = Dictionary(S=Name.Transparency, I=False, K=False)
            return f"q {look}{self.named('XObject', 'X', ('group', len(self.names)), lambda: form)} Do Q"
        return f"q {clip}{inside} Q"

    def color(self, paint, stroke, m, node):
        """The words that choose a color, spot color, or gradient."""
        if paint.get("kind"):
            name = self.named("Pattern", "P", (repr(paint), m), lambda: self.gradient(paint, m))
            return f"/Pattern {'CS' if stroke else 'cs'} {name} {'SCN' if stroke else 'scn'} "
        spot = paint.get("spot")
        if spot and self.inks.mode != "grey":
            def make():
                full = [float(v) for v in spot["cmyk"]]
                return Array([Name.Separation, Name("/" + spot["name"]), Name.DeviceCMYK, Dictionary(FunctionType=2, Domain=Array([0, 1]), C0=Array([0, 0, 0, 0]), C1=Array(full), N=1)])
            name = self.named("ColorSpace", "C", (spot["name"], tuple(spot["cmyk"])), make)
            return f"{name} {'CS' if stroke else 'cs'} {nums([spot['tint']])} {'SCN' if stroke else 'scn'} "
        kind, values = self.inks.numbers(paint)
        return f"{nums(values)} {({'rgb': 'RG', 'cmyk': 'K', 'grey': 'G'} if stroke else {'rgb': 'rg', 'cmyk': 'k', 'grey': 'g'})[kind]} "

    def gradient(self, paint, m):
        stops = sorted(paint["stops"], key=lambda s: s["at"])
        kinds = [self.inks.numbers(s) for s in stops]
        same = {k for k, _ in kinds}
        if len(same) > 1:  # a gradient has one color space
            kinds = [self.inks.numbers({"rgb": s["rgb"]}) for s in stops]
        space = {"rgb": "/DeviceRGB", "cmyk": "/DeviceCMYK", "grey": "/DeviceGray"}[kinds[0][0]]
        places, colors = [s["at"] for s in stops], [Array([round(float(v), 5) for v in k[1]]) for k in kinds]
        if places[0] > 0:
            places, colors = [0, *places], [colors[0], *colors]
        if places[-1] < 1:
            places, colors = [*places, 1], [*colors, colors[-1]]
        pieces, edges = [], []
        for a, b, c0, c1 in zip(places, places[1:], colors, colors[1:]):
            if b - a > 1e-6:
                pieces.append(Dictionary(FunctionType=2, Domain=Array([0, 1]), C0=c0, C1=c1, N=1))
                edges.append(b)
        function = pieces[0] if len(pieces) == 1 else Dictionary(FunctionType=3, Domain=Array([0, 1]), Functions=Array(pieces), Bounds=Array([round(e, 6) for e in edges[:-1]]), Encode=Array([0, 1] * len(pieces)))
        p = [float(v) for v in paint["p"]]
        coords = p[:4] if paint["kind"] == "linear" else [p[3], p[4], 0, p[0], p[1], p[2]]
        shading = Dictionary(ShadingType=2 if paint["kind"] == "linear" else 3, ColorSpace=Name(space), Coords=Array(coords), Function=function, Extend=Array([True, True]))
        return self.pdf.make_indirect(Dictionary(Type=Name.Pattern, PatternType=2, Matrix=Array([round(v, 6) for v in mul(paint["m"], m)]), Shading=shading))

    def pen(self, node):
        cap, join = {"round": 1, "square": 2}.get(node.get("cap"), 0), {"round": 1, "bevel": 2}.get(node.get("join"), 0)
        return f"{nums([node.get('width', 1)])} w {cap} J {join} j {nums([node.get('miter', 10)])} M [{nums(node.get('dash', []))}] 0 d "

    def path(self, node, m):
        fill, stroke = node.get("fill"), node.get("stroke")
        if not (fill or stroke) or not node["shape"]:
            return ""
        words = "q " + self.look(node, node.get("fillOpacity", 1), node.get("strokeOpacity", 1))
        words += self.color(fill, False, m, node) if fill else ""
        words += self.color(stroke, True, m, node) + self.pen(node) if stroke else ""
        end = "B" if fill and stroke else "f" if fill else "S"
        return words + path_words(moved(node["shape"], m)) + end + ("*" if fill and node.get("rule") == "evenodd" else "") + " Q"

    def image(self, node, m):
        look = self.look(node)
        if node.get("original") is not None and self.originals and self.inks.mode == "rgb" or node.get("original") is not None and node.get("keepNumbers") and self.inks.mode == "cmyk":
            def make():
                return self.pdf.copy_foreign(self.originals.pages[node["original"]].as_form_xobject())
            name = self.named("XObject", "X", ("original", node["original"]), make)
            return f"q {look}{nums(mul((1, 0, 0, -1, 0, node['h']), mul(node['m'], m)))} cm {name} Do Q"
        name = self.named("XObject", "X", ("picture", node["src"]), lambda: self.picture(node["src"]))
        return f"q {look}{nums(mul((node['w'], 0, 0, -node['h'], 0, node['h']), mul(node['m'], m)))} cm {name} Do Q"

    def picture(self, src):
        path = self.keep / src
        with Image.open(path) as picture:
            picture.load()
            if picture.format == "JPEG" and picture.mode == "RGB" and self.inks.mode == "rgb":  # no second compression
                out = self.pdf.make_stream(path.read_bytes())
                out.Filter, colors, mask = Name.DCTDecode, "/DeviceRGB", None
            else:
                rgba = picture.convert("RGBA")
                mask = rgba.getchannel("A")
                flat = self.inks.picture(rgba.convert("RGB"))
                out = self.pdf.make_stream(flat.tobytes())
                colors = {"RGB": "/DeviceRGB", "CMYK": "/DeviceCMYK", "L": "/DeviceGray"}[flat.mode]
            out.Type, out.Subtype, out.Width, out.Height, out.BitsPerComponent, out.ColorSpace = Name.XObject, Name.Image, picture.width, picture.height, 8, Name(colors)
            if mask and mask.getextrema()[0] < 255:
                soft = self.pdf.make_stream(mask.tobytes())
                soft.Type, soft.Subtype, soft.Width, soft.Height, soft.BitsPerComponent, soft.ColorSpace = Name.XObject, Name.Image, picture.width, picture.height, 8, Name.DeviceGray
                out.SMask = soft
            return out

    # ---- text

    def text(self, node, m):
        look = "q " + self.look(node, node.get("fillOpacity", 1), node.get("strokeOpacity", 1))
        full = mul(node["m"], m)
        if node.get("codes") and self.originals:  # the letters of an opened file, untouched
            fill, stroke, size = node.get("fill"), node.get("stroke"), node["size"]
            if not (fill or stroke):
                return ""
            look += (self.color(fill, False, m, node) if fill else "") + (self.color(stroke, True, m, node) + self.pen(node) if stroke else "")
            key = node["font"]["inside"]
            out = [f"BT {2 if fill and stroke else 0 if fill else 1} Tr {self.own_font(key)} {nums([size])} Tf "]
            out += [nums(mul((1, 0, 0, -1, run[0] * size, run[2] * size if len(run) > 2 else 0), full)) + f" Tm <{run[1]}> Tj " for run in node["codes"]]
            return look + "".join(out) + "ET Q"
        head = self.texts.get(node.get("from"), node)
        if head["id"] not in self.laid:
            self.laid[head["id"]] = words.lay_out(head, self.keep, [self.texts[i] for i in head.get("next") or [] if i in self.texts])[0]
        laid = self.laid[head["id"]]
        number = 0 if head is node else [i for i in head["next"] if i in self.texts].index(node["id"]) + 1
        locked = {f.info["family"] for f in laid["faces"] if f.kind == "own" and f.info["locked"]}
        if locked:
            self.notes.add(f"The font {', '.join(sorted(locked))} does not allow use inside files. Its text was saved as shapes")
        out, now, bars = [], None, {}
        for bar in laid["bars"]:
            if bar["frame"] == number:
                bars.setdefault(bar["style"], []).append(bar["p"])
        for style in dict.fromkeys([g["style"] for g in laid["glyphs"] if g["frame"] == number]):
            s = laid["styles"][style]
            fill, stroke = s["fill"] or node.get("fill"), s["stroke"] or node.get("stroke")
            bold = s["fontSize"] * words.BOLD if s["fauxBold"] and fill and not stroke else 0
            if not (fill or stroke):
                continue
            pen = {**node, "width": s["strokeWidth"] or node.get("width", 1)}
            color = (self.color(fill, False, m, node) if fill else "") + (self.color(stroke, True, m, node) + self.pen(pen) if stroke else self.color(fill, True, m, node) + self.pen({"width": bold, "join": "round"}) if bold else "")
            glyphs = [g for g in laid["glyphs"] if g["frame"] == number and g["style"] == style]
            if locked:
                parts = [p for piece in engine.pieces({**laid, "bars": [], "glyphs": glyphs}) for p in piece["parts"]]
                out.append(color + path_words(moved(parts, full)) + ("B " if fill and (stroke or bold) else "f " if fill else "S "))
            else:
                out.append(color + f"BT {2 if fill and (stroke or bold) else 0 if fill else 1} Tr " + self.letters(glyphs, laid["faces"], full) + "ET ")
            if bars.get(style):
                out.append(path_words(moved([{"closed": True, "p": [[*q] * 3 for q in bar]} for bar in bars[style]], full)) + ("f " if fill else "S "))
        return look + "".join(out) + "Q" if out else ""

    def own_font(self, key):
        return self.named("Font", "T", ("inside", key), lambda: self.pdf.copy_foreign(self.originals.Root.AhhFonts["/" + key]))

    def letters(self, glyphs, faces, full):
        """Glyphs that follow each other at their usual distance are one piece."""
        out, codes, at_, last, font = [], "", None, None, None
        for g in glyphs:
            face, (a, b, c, d, x, y) = faces[g["face"]], g["m"]
            if g["glyph"] is None:
                continue
            size = math.hypot(c, d) or 1
            joined = last and last[0] is face and max(abs(p - q) for p, q in zip(last[1], (a, b, c, d))) < 1e-6 * size and math.dist(at_, (x, y)) < .002 * size
            if not joined:
                if codes:
                    out.append(f"<{codes}> Tj ")
                if font != (face.id, round(size, 3)):
                    font = face.id, round(size, 3)
                    if face.kind == "own":
                        self.used.setdefault(face.id, {})
                        name = self.named("Font", "T", ("own", face.id), lambda: self.fonts_out.setdefault(face.id, (self.pdf.make_indirect(Dictionary()), face))[0])
                    else:
                        name = self.own_font(face.key)
                    out.append(f"{name} {nums([font[1]])} Tf ")
                out.append(nums(mul((a / size, b / size, c / size, d / size, x, y), full)) + " Tm ")
                codes = ""
            if face.kind == "own":
                used = self.used[face.id]
                used[g["glyph"]] = used.get(g["glyph"]) or g["text"].replace("\u00ad", "-")
                codes += f"{g['glyph']:04x}"
                wide = face.width(g["glyph"])
            else:
                codes += f"{g['glyph']:0{4 if face.wide else 2}x}"
                wide = face.advance(g["glyph"])
            last, at_ = (face, (a, b, c, d)), (x + a * wide, y + b * wide)
        return "".join(out) + (f"<{codes}> Tj " if codes else "")

    def finish_fonts(self):
        """Put the used letters of each font into the file."""
        for key, (holder, face) in self.fonts_out.items():
            info, used = face.info, self.used[key]
            font = TTFont(info["path"], fontNumber=info["number"])
            if "fvar" in font:
                from fontTools.varLib import instancer
                font = instancer.instantiateVariableFont(font, {a.axisTag: face.axes.get(a.axisTag, a.defaultValue) for a in font["fvar"].axes})
            options = subset.Options(retain_gids=True, notdef_outline=True, layout_features=[], name_IDs=[], hinting=False, drop_tables=["FFTM", "GSUB", "GPOS", "GDEF", "kern", "DSIG", "SVG ", "COLR", "CPAL", "CBDT", "CBLC", "sbix", "STAT", "avar", "MVAR", "HVAR", "meta", "BASE", "JSTF", "MATH", "vhea", "vmtx", "VORG"])
            cut = subset.Subsetter(options)
            cut.populate(gids=[0, *used])
            em = font["head"].unitsPerEm
            widths = {g: font["hmtx"][font.getGlyphName(g)][0] * 1000 / em for g in used}
            box = [font["head"].xMin, font["head"].yMin, font["head"].xMax, font["head"].yMax]
            cut.subset(font)
            curves = "CFF " in font
            if curves:  # the glyph numbers must be the codes in the text, so the font may not count in its own way
                raw = io.BytesIO()
                font.save(raw)
                program = self.pdf.make_stream(raw.getvalue())
                program.Subtype = Name.OpenType
            else:
                raw = io.BytesIO()
                font.save(raw)
                program = self.pdf.make_stream(raw.getvalue())
                program.Length1 = len(raw.getvalue())
            tag = "".join(chr(65 + (hash((key, i)) % 26)) for i in range(6))
            ps = f"/{tag}+{info['ps'] or 'Font'}"
            hhea = font["hhea"]
            about = Dictionary(Type=Name.FontDescriptor, FontName=Name(ps), Flags=4, FontBBox=Array([round(v * 1000 / em) for v in box]), ItalicAngle=0, Ascent=round(hhea.ascent * 1000 / em), Descent=round(hhea.descent * 1000 / em), CapHeight=700, StemV=80)
            about["/FontFile3" if curves else "/FontFile2"] = program
            inner = Dictionary(Type=Name.Font, Subtype=Name.CIDFontType0 if curves else Name.CIDFontType2, BaseFont=Name(ps), CIDSystemInfo=Dictionary(Registry=String("Adobe"), Ordering=String("Identity"), Supplement=0),
                               FontDescriptor=self.pdf.make_indirect(about), DW=1000, W=Array([v for g, w in sorted(widths.items()) for v in (g, Array([round(w, 2)]))]))
            if not curves:
                inner.CIDToGIDMap = Name.Identity
            letters = [f"<{g:04x}> <{t.encode('utf-16-be').hex()}>" for g, t in sorted(used.items()) if t]
            table = "/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /Adobe-Identity-UCS def /CMapType 2 def 1 begincodespacerange <0000> <ffff> endcodespacerange\n"
            for i in range(0, len(letters), 100):
                table += f"{len(letters[i:i + 100])} beginbfchar\n" + "\n".join(letters[i:i + 100]) + "\nendbfchar\n"
            table += "endcmap CMapName currentdict /CMap defineresource pop end end"
            for name, value in dict(Type=Name.Font, Subtype=Name.Type0, BaseFont=Name(ps), Encoding=Name("/Identity-H"), DescendantFonts=Array([self.pdf.make_indirect(inner)]), ToUnicode=self.pdf.make_stream(table.encode())).items():
                holder["/" + name] = value


def write(drawing, keep, mode=None, marks=False, bleed=False):
    writer = Writer(drawing, keep, mode, marks, bleed)
    raw = writer.save()
    return raw, sorted(n + "." for n in writer.notes)
