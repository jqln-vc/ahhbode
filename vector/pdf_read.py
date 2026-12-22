"""Opens PDF files, and AI files with a PDF inside, as drawings that can be edited.

Every drawing instruction of the file becomes a path, text, a picture, or a group. What cannot become one of these (a
gradient mesh, an opacity mask, ...) is kept in its original form: the page shows a picture of it, and saving puts the
original back. Nothing is dropped without a note.
"""
import io
import math

import pikepdf
import pypdfium2 as pdfium

from colors import Function, Space
from pdf_fonts import PdfFont, Unsupported
from shapes import ONE, at, box_of, inverse, is_rect, moved, mul, rect, scale_of, tidy, to_svg

BLEND = {"Multiply": "multiply", "Screen": "screen", "Overlay": "overlay", "Darken": "darken", "Lighten": "lighten", "ColorDodge": "color-dodge", "ColorBurn": "color-burn",
         "HardLight": "hard-light", "SoftLight": "soft-light", "Difference": "difference", "Exclusion": "exclusion", "Hue": "hue", "Saturation": "saturation", "Color": "color", "Luminosity": "luminosity"}
PAGES = 30


class State:
    def __init__(self):
        self.ctm = ONE
        self.fill_space = self.stroke_space = Space(pikepdf.Name.DeviceGray)
        self.fill = self.stroke = {"rgb": "#000000", "gray": 0}
        self.fill_pattern = self.stroke_pattern = None
        self.width, self.cap, self.join, self.miter, self.dash = 1.0, 0, 0, 10.0, []
        self.fill_alpha = self.stroke_alpha = 1.0
        self.blend, self.mask, self.clips = "normal", None, ()
        self.font, self.size, self.char, self.word, self.stretch, self.lead, self.rise, self.mode = None, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0

    def copy(self):
        new = State.__new__(State)
        new.__dict__.update(self.__dict__)
        return new


class Reader:
    def __init__(self, raw, keep):
        """`keep` is the folder of the project. It gets originals.pdf and the pictures."""
        self.pdf = pikepdf.open(io.BytesIO(raw))
        self.keep, self.notes = keep, {}
        self.originals = pikepdf.new()
        self.originals.Root.AhhFonts = self.originals.make_indirect(pikepdf.Dictionary())
        self.fonts, self.font_keys, self.frozen, self.count = {}, {}, [], 0
        self.layers, self.layer_of = [], {}
        self.hidden = set()
        self.is_ai = "/PieceInfo" in self.pdf.pages[0] and "/Illustrator" in self.pdf.pages[0].PieceInfo
        try:
            setting = self.pdf.Root.OCProperties.D
            self.hidden = {o.objgen for o in setting.get("/OFF", [])}
            self.locked = {o.objgen for o in setting.get("/Locked", [])}
            if str(setting.get("/BaseState", "/ON")) == "/OFF":
                self.hidden = {o.objgen for o in self.pdf.Root.OCProperties.OCGs} - {o.objgen for o in setting.get("/ON", [])}
        except (AttributeError, KeyError):
            self.locked = set()

    def note(self, text):
        self.notes[text] = self.notes.get(text, 0) + 1

    def new_id(self):
        self.count += 1
        return f"n{self.count}"

    # ---- pages and layers

    def read(self):
        boards, x, y, tall = [], 0.0, 0.0, 0.0
        pages = self.pdf.pages
        if len(pages) > PAGES:
            self.note(f"This file has {len(pages)} pages. Only the first {PAGES} were opened, and saving keeps only those")
        for number, page in enumerate(list(pages)[:PAGES], 1):
            media, crop = [float(v) for v in page.mediabox], [float(v) for v in page.cropbox]
            box = [float(v) for v in page.trimbox] if self.is_ai or "/TrimBox" in page else crop
            box = [min(box[0], box[2]), min(box[1], box[3]), max(box[0], box[2]), max(box[1], box[3])]
            turn = int(page.get("/Rotate", 0)) % 360
            w, h = box[2] - box[0], box[3] - box[1]
            if number > 1 and x + w > 6000:
                x, y, tall = 0.0, y + tall + 40, 0.0
            base = {0: (1, 0, 0, -1, -box[0], box[3]), 90: (0, 1, 1, 0, -box[1], -box[0]), 180: (-1, 0, 0, 1, box[2], -box[1]), 270: (0, -1, -1, 0, box[3], box[2])}[turn]
            if turn % 180:
                w, h = h, w
            base = mul(base, (1, 0, 0, 1, x, y))
            bleed = max(0, min(box[0] - media[0], box[1] - media[1], media[2] - box[2], media[3] - box[3])) if self.is_ai or "/BleedBox" in page else 0
            boards.append({"id": f"a{number}", "name": f"Artboard {number}", "x": x, "y": y, "w": round(w, 3), "h": round(h, 3), **({"bleed": round(bleed, 3)} if 0 < bleed < 100 else {})})
            self.page_box = (x - bleed, y - bleed, x + w + bleed, y + h + bleed)
            self.base = base
            self.place = 0  # layers of a page keep their order; a layer that returns later is used again only if nothing covers it
            self.layer = None
            self.stack = []
            Stream(self, page, page.get("/Resources", pikepdf.Dictionary()), State(), ONE).run()
            x, tall = x + w + 40, max(tall, h)
        self.finish_frozen()
        layers = [l for l in self.layers if l["children"]] or [self.make_layer("Layer 1")]
        for layer in layers:
            simplify(layer)
        name = str(self.pdf.docinfo.get("/Title", "") or "")
        return {"name": name, "artboards": boards, "layers": layers}

    def make_layer(self, name, visible=True, locked=False):
        return {"id": self.new_id(), "type": "layer", "name": name, "visible": visible, "locked": locked, "children": []}

    def target(self):
        """The list that takes the next object: that of its layer."""
        group = self.stack[-1] if self.stack else None
        key = group.objgen if group is not None else None
        if self.layer and self.layer[0] == key:
            return self.layer[1]["children"]
        for i in range(self.place, len(self.layers)):
            if self.layers[i].get("_key") == key:
                self.place = i
                self.layer = (key, self.layers[i])
                return self.layers[i]["children"]
        name = str(group.get("/Name", "Layer")) if group is not None else "Artwork"
        layer = self.make_layer(name, key not in self.hidden, key in self.locked)
        layer["_key"] = key
        self.place = len(self.layers)
        self.layers.append(layer)
        self.layer = (key, layer)
        return layer["children"]

    # ---- objects

    def add(self, node, clips, into=None):
        """Put an object into its layer, inside the clipping shapes that really cut something off."""
        box = node.pop("_box", None)
        spot = into if into is not None else self.target()
        for clip in clips:
            edge = clip["edge"]
            if box and edge and edge[0] <= box[0] + .05 and edge[1] <= box[1] + .05 and edge[2] >= box[2] - .05 and edge[3] >= box[3] - .05:
                continue
            last = spot[-1] if spot else None
            if last and last.get("_clip") == clip["id"]:
                spot = last["children"]
                continue
            group = {"id": self.new_id(), "type": "group", "name": "Clip group", "children": [], "clip": {"shape": clip["shape"], "rule": clip["rule"]}, "_clip": clip["id"]}
            spot.append(group)
            spot = group["children"]
        spot.append(node)

    def freeze(self, content, resources, state, box, form_base, name, form=None):
        """Keep one part of the file as it is. `content` draws it in the space of its stream, `box` is where it is on the page, in points of the page."""
        pad = 1
        x0, y0, x1, y1 = box[0] - pad, box[1] - pad, box[2] + pad, box[3] + pad
        if not (x1 - x0 > 0 and y1 - y0 > 0) or max(x1 - x0, y1 - y0) > 14000:
            return None
        inner = self.originals.make_stream(content)
        inner.Type, inner.Subtype, inner.BBox = pikepdf.Name.XObject, pikepdf.Name.Form, pikepdf.Array([-30000, -30000, 30000, 30000])
        inner.Resources = resources
        page = self.originals.add_blank_page(page_size=(x1 - x0, y1 - y0))
        m = mul(form_base, (1, 0, 0, 1, -x0, -y0))
        page.Resources = pikepdf.Dictionary(XObject=pikepdf.Dictionary(W=inner))
        page.Contents = self.originals.make_stream((" ".join(f"{v:.6f}" for v in m) + " cm /W Do").encode())
        node = {"id": self.new_id(), "type": "image", "name": name, "m": tidy(mul((1, 0, 0, -1, x0, y1), self.base), 5), "w": round(x1 - x0, 3), "h": round(y1 - y0, 3),
                "original": len(self.originals.pages) - 1, "opacity": 1}
        node["_box"] = box_of(moved([rect(0, 0, x1 - x0, y1 - y0)], node["m"]))
        self.frozen.append(node)
        return node

    def foreign(self, obj):
        """Copy something from the opened file into originals.pdf, once."""
        return self.originals.copy_foreign(obj if obj.is_indirect else self.pdf.make_indirect(obj))

    def finish_frozen(self):
        """Save the originals and make the pictures the page shows for them."""
        raw = io.BytesIO()
        self.originals.save(raw)
        (self.keep / "originals.pdf").write_bytes(raw.getvalue())
        if not self.frozen:
            return
        doc = pdfium.PdfDocument(raw.getvalue())
        for node in self.frozen:
            pixels = node.pop("_pixels", None)
            size = max(node["w"], node["h"])
            scale = min(max(pixels / size if pixels else 4.2, .5), 4000 / size) if size else 1
            picture = doc[node["original"]].render(scale=scale, fill_color=(0, 0, 0, 0), rev_byteorder=True, may_draw_forms=False).to_pil()
            node["src"] = f"original-{node['original']}.png"
            picture.save(self.keep / node["src"])
        doc.close()

    def font(self, obj):
        key = obj.objgen if obj.is_indirect else id(obj)
        if key not in self.fonts:
            try:
                self.fonts[key] = PdfFont(obj)
                self.fonts[key].hold = obj
            except (Unsupported, KeyError, AttributeError, ValueError) as error:
                print("Text kept as a picture:", repr(error))
                self.fonts[key] = None
        return self.fonts[key]

    def font_key(self, font):
        if id(font) not in self.font_keys:
            key = f"F{len(self.font_keys)}"
            self.originals.Root.AhhFonts[f"/{key}"] = self.foreign(font.obj)
            self.font_keys[id(font)] = key
        return self.font_keys[id(font)]


def simplify(node):
    """Take out helper marks, and groups that hold nothing or only one group without any effect of its own."""
    out = []
    for child in node["children"]:
        child.pop("_clip", None)
        if "children" in child:
            simplify(child)
            if not child["children"]:
                continue
            plain = not child.get("clip") and child.get("opacity", 1) == 1 and child.get("blend", "normal") == "normal"
            if plain and len(child["children"]) == 1:
                child = child["children"][0]
        out.append(child)
    node["children"] = out
    node.pop("_key", None)


class Stream:
    """Follows the instructions of one page, or of one form inside it."""

    def __init__(self, reader, stream, resources, state, base, into=None, depth=0):
        self.r, self.stream, self.res, self.s, self.base = reader, stream, resources, state, base
        self.into, self.depth = into, depth
        self.saved, self.parts, self.cut, self.run_node = [], [], None, None
        self.tm = self.line = ONE
        self.text_clip = []
        self.marks = []

    def look(self, kind, name):
        group = self.res.get(kind)
        return group.get(str(name)) if group is not None else None

    def space(self, obj):
        named = self.res.get("/ColorSpace")
        return Space(obj, {k: v for k, v in named.items()} if named is not None else None)

    def run(self):
        for step in pikepdf.parse_content_stream(self.stream):
            if isinstance(step, pikepdf.ContentStreamInlineImage):
                self.end_run()
                self.inline_image(step)
                continue
            op, args = str(step.operator), step.operands
            method = OPS.get(op)
            if method is None:
                continue
            if op not in TEXT_OPS:
                self.end_run()
            try:
                method(self, *args)
            except (Unsupported, ValueError, KeyError, AttributeError, IndexError, TypeError, ZeroDivisionError, OverflowError, NotImplementedError, pikepdf.PdfError) as error:
                print("Instruction left out:", op, repr(error))
                self.r.note("Some instructions of the file could not be read and were left out")
                if op in PAINT_OPS:
                    self.parts, self.cut = [], None
        self.end_run()

    # ---- state

    def q(self):
        self.saved.append(self.s)
        self.s = self.s.copy()

    def Q(self):
        if self.saved:
            self.s = self.saved.pop()

    def cm(self, *m):
        self.s.ctm = mul([float(v) for v in m], self.s.ctm)

    def d(self, dash, phase):
        self.s.dash = [float(v) for v in dash]
        if not any(self.s.dash):
            self.s.dash = []

    def gs(self, name):
        g, s = self.look("/ExtGState", name), self.s
        if g is None:
            return
        if "/LW" in g: s.width = float(g.LW)
        if "/LC" in g: s.cap = int(g.LC)
        if "/LJ" in g: s.join = int(g.LJ)
        if "/ML" in g: s.miter = float(g.ML)
        if "/D" in g: self.d(*g.D)
        if "/ca" in g: s.fill_alpha = float(g.ca)
        if "/CA" in g: s.stroke_alpha = float(g.CA)
        if "/BM" in g:
            mode = g.BM[0] if isinstance(g.BM, pikepdf.Array) else g.BM
            s.blend = BLEND.get(str(mode)[1:], "normal")
        if "/SMask" in g:
            s.mask = (g, s.ctm) if isinstance(g.SMask, pikepdf.Dictionary) else None
        if "/Font" in g:
            s.font, s.size = self.r.font(g.Font[0]), float(g.Font[1])
        if g.get("/op", False) or g.get("/OP", False):
            self.r.note("Overprint settings are not kept")

    # ---- paths

    def pt(self, x, y):
        return at(self.s.ctm, float(x), float(y))

    def m(self, x, y):
        self.parts.append({"closed": False, "p": [list(self.pt(x, y)) * 3]})

    def _open(self):
        if self.parts and self.parts[-1]["closed"]:
            self.parts.append({"closed": False, "p": [self.parts[-1]["p"][0][:2] * 3]})
        return self.parts[-1]["p"]

    def l(self, x, y):
        if not self.parts:
            return self.m(x, y)
        self._open().append(list(self.pt(x, y)) * 3)

    def c(self, *v):
        p = self._open()
        a, b, e = self.pt(*v[:2]), self.pt(*v[2:4]), self.pt(*v[4:6])
        p[-1][4:6] = a
        p.append([*e, *b, *e])

    def v(self, *v):
        p = self._open()
        b, e = self.pt(*v[:2]), self.pt(*v[2:4])
        p.append([*e, *b, *e])

    def y(self, *v):
        self.c(*v, *v[2:4])

    def h(self):
        if self.parts and not self.parts[-1]["closed"]:
            part, p = self.parts[-1], self.parts[-1]["p"]
            part["closed"] = True
            if len(p) > 1 and math.dist(p[0][:2], p[-1][:2]) < 1e-3:
                p[0][2:4] = p[-1][2:4]
                p.pop()

    def re(self, x, y, w, h):
        x, y, w, h = (float(v) for v in (x, y, w, h))
        self.parts.append({"closed": True, "p": [list(self.pt(*c)) * 3 for c in ((x, y), (x + w, y), (x + w, y + h), (x, y + h))]})

    def paint(self, fill=None, stroke=False, close=False):
        if close:
            self.h()
        s, parts = self.s, [p for p in self.parts if len(p["p"]) > 1 or p["closed"]]
        self.parts = []
        if parts and (fill or stroke):
            pattern = (fill and s.fill_pattern) or (stroke and s.stroke_pattern)
            gradients = {}
            if fill and s.fill_pattern:
                gradients["fill"] = self.pattern_gradient(s.fill_pattern)
            if stroke and s.stroke_pattern:
                gradients["stroke"] = self.pattern_gradient(s.stroke_pattern)
            if s.mask or (pattern and None in gradients.values()):
                self.freeze_path(parts, fill, stroke)
            else:
                grow = scale_of(s.ctm)
                node = {"id": self.r.new_id(), "type": "path", "shape": moved(parts, self.r.base), "fill": gradients.get("fill", s.fill) if fill else None,
                        "stroke": gradients.get("stroke", s.stroke) if stroke else None, "opacity": 1}
                if fill == "evenodd":
                    node["rule"] = "evenodd"
                self.finish(node, bool(fill), stroke)
                half = 0
                if stroke:
                    node.update(self.pen(grow))
                    half = node["width"] / 2 * (max(1, min(s.miter, 4)) if s.join == 0 else 1)
                    line = (s.ctm[0] ** 2 + s.ctm[1] ** 2) ** .5, (s.ctm[2] ** 2 + s.ctm[3] ** 2) ** .5
                    if max(line) > 1.02 * min(line):
                        self.r.note("Strokes that were stretched in one direction now have an even width")
                b = box_of(node["shape"])
                node["_box"] = (b[0] - half, b[1] - half, b[2] + half, b[3] + half)
                self.r.add(node, s.clips, self.into)
        if self.cut:
            shape = moved(parts, self.r.base) if parts else [rect(0, 0, 0, 0)]
            self.add_clip(shape, self.cut)
            self.cut = None

    def add_clip(self, shape, rule):
        edge = is_rect(shape)
        if edge and self.s.clips and self.s.clips[-1]["edge"] == edge:
            return
        key = (rule, to_svg(shape, 2))
        self.s.clips += ({"id": hash((key, tuple(c["id"] for c in self.s.clips))), "shape": shape, "rule": rule, "edge": edge},)

    def pen(self, grow):
        s = self.s
        out = {"width": round(s.width * grow, 3) or .25, "cap": ("butt", "round", "square")[s.cap], "join": ("miter", "round", "bevel")[s.join], "miter": s.miter}
        if s.dash:
            out["dash"] = tidy([v * grow for v in s.dash])
        return out

    def finish(self, node, fill, stroke):
        """Opacity and blending."""
        s = self.s
        if fill and stroke and abs(s.fill_alpha - s.stroke_alpha) > .001:
            node["fillOpacity"], node["strokeOpacity"] = round(s.fill_alpha, 4), round(s.stroke_alpha, 4)
        else:
            node["opacity"] = round(s.fill_alpha if fill else s.stroke_alpha, 4)
        if s.blend != "normal":
            node["blend"] = s.blend

    # ---- colors

    def set_space(self, which, name):
        space = self.space(name)
        setattr(self.s, which + "_space", space)
        setattr(self.s, which + "_pattern", None)
        setattr(self.s, which, space.paint(space.first()) if space.kind != "pattern" else None)

    def set_color(self, which, *v):
        space = getattr(self.s, which + "_space")
        if space.kind == "pattern":
            tint = space.base.paint(v[:-1]) if space.base and len(v) > 1 else None
            setattr(self.s, which + "_pattern", (str(v[-1]), self.look("/Pattern", v[-1]), tint, [float(x) for x in v[:-1]]))
        else:
            setattr(self.s, which + "_pattern", None)
            setattr(self.s, which, space.paint(v))

    def device(self, which, space, *v):
        setattr(self.s, which + "_space", Space(pikepdf.Name("/" + space)))
        self.set_color(which, *v)

    def gradient(self, shading, m):
        """A linear or round gradient, or None if it is another kind."""
        kind = int(shading.ShadingType)
        if kind not in (2, 3) or "/Function" not in shading:
            return None
        space, function = self.space(shading.ColorSpace), Function(shading.Function)
        t0, t1 = [float(v) for v in shading.get("/Domain", [0, 1])]
        coords = [float(v) for v in shading.Coords]
        start = 0.0
        if kind == 3:
            x0, y0, r0, x1, y1, r1 = coords
            swap = r0 > r1
            if swap:
                x0, y0, r0, x1, y1, r1 = x1, y1, r1, x0, y0, r0
            if r1 <= 0 or (r0 > 0 and math.dist((x0, y0), (x1, y1)) > .01 * r1):
                return None
            start = r0 / r1
            coords = [x1, y1, r1, x0, y0]
        stops = gradient_stops(function, t0, t1)
        if kind == 3 and swap:
            stops = [(1 - at_, t) for at_, t in reversed(stops)]
        out = []
        for place, t in stops:
            paint = space.paint(function(t))
            out.append({"at": round(start + place * (1 - start), 4), **paint})
        return {"kind": "linear" if kind == 2 else "radial", "p": tidy(coords, 4), "m": tidy(m, 6), "stops": out, "rgb": out[0]["rgb"]}

    def pattern_gradient(self, pattern):
        name, obj, *_ = pattern
        if obj is None or int(obj.PatternType) != 2:
            return None
        m = [float(v) for v in obj.get("/Matrix", ONE)]
        return self.gradient(obj.Shading, mul(mul(m, self.base), self.r.base))

    def sh(self, name):
        shading, s = self.look("/Shading", name), self.s
        clips, x0, y0, x1, y1 = s.clips, *self.r.page_box
        paint = None if s.mask else self.gradient(shading, mul(s.ctm, self.r.base))
        if paint is None:
            box = self.clip_box()
            m = mul(s.ctm, inverse(self.base))
            node = self.r.freeze(f"{nums(m)} cm {name} sh".encode(), self.frozen_resources({"/Shading": {str(name): shading}}), s, box, self.base, "Gradient mesh" if int(shading.ShadingType) > 3 else "Gradient")
            return self.add_frozen(node)
        shape, rule = [rect(x0, y0, x1 - x0, y1 - y0)], "nonzero"
        if clips:  # programs draw a filled shape as a clipping shape with a gradient in it
            shape, rule, clips = clips[-1]["shape"], clips[-1]["rule"], clips[:-1]
        node = {"id": self.r.new_id(), "type": "path", "shape": shape, "fill": paint, "stroke": None, "opacity": 1, "_box": box_of(shape)}
        if rule == "evenodd":
            node["rule"] = rule
        self.finish(node, True, False)
        self.r.add(node, clips, self.into)

    # ---- things that stay as they are

    def clip_box(self):
        """What is visible at all, in points of the page."""
        x0, y0, x1, y1 = self.r.page_box
        for clip in self.s.clips:
            b = clip["edge"] or box_of(clip["shape"])
            x0, y0, x1, y1 = max(x0, b[0]), max(y0, b[1]), min(x1, b[2]), min(y1, b[3])
        return box_of(moved([rect(x0, y0, max(x1 - x0, 0), max(y1 - y0, 0))], inverse(self.r.base)))

    def frozen_resources(self, wanted):
        out = pikepdf.Dictionary()
        for kind, entries in wanted.items():
            out[kind] = pikepdf.Dictionary()
            for name, obj in entries.items():
                if obj is not None:
                    out[kind][name] = self.r.foreign(obj) if isinstance(obj, (pikepdf.Dictionary, pikepdf.Stream, pikepdf.Array)) else obj
        return out

    def mask_prefix(self):
        """The opacity mask belongs to the place where it was set."""
        if not self.s.mask:
            return "", {}
        g, m = self.s.mask
        here = mul(m, inverse(self.base))
        only = pikepdf.Dictionary(SMask=g.SMask)
        return f"{nums(here)} cm /AhhMask gs {nums(inverse(here) or ONE)} cm ", {"/ExtGState": {"/AhhMask": only}}

    def add_frozen(self, node):
        if node is None:
            return
        node["opacity"] = round(self.s.fill_alpha, 4)
        if self.s.blend != "normal":
            node["blend"] = self.s.blend
        self.r.add(node, self.s.clips, self.into)

    def freeze_path(self, parts, fill, stroke):
        s = self.s
        back = inverse(self.base)
        words, wanted = self.mask_prefix()
        for which, on in (("fill", fill), ("stroke", stroke)):
            pattern = getattr(s, which + "_pattern")
            if on and pattern:
                name, obj, _, tint = pattern
                key = f"/P{which}"
                wanted.setdefault("/Pattern", {})[key] = obj
                space = getattr(s, which + "_space")
                if space.base:
                    wanted.setdefault("/ColorSpace", {})[f"/C{which}"] = pikepdf.Array([pikepdf.Name.Pattern, self.raw_space(space.base)])
                words += f"/{'C' + which if space.base else 'Pattern'} {'cs' if which == 'fill' else 'CS'} {nums(tint)} {key} {'scn' if which == 'fill' else 'SCN'} "
            elif on and getattr(s, which):
                paint = getattr(s, which)
                words += color_words(paint, which == "stroke") + " "
        grow = scale_of(s.ctm)
        words += f"{s.width * grow:.4f} w {s.cap} J {s.join} j {s.miter} M [{nums([v * grow for v in s.dash])}] 0 d "
        words += path_words(moved(parts, back)) + {(1, 0): "f", (1, 1): "B", (0, 1): "S"}[bool(fill), bool(stroke)] + ("*" if fill == "evenodd" else "")
        b, pad = box_of(parts), s.width * grow if stroke else 0
        c = self.clip_box()
        box = (max(b[0] - pad, c[0]), max(b[1] - pad, c[1]), min(b[2] + pad, c[2]), min(b[3] + pad, c[3]))
        self.add_frozen(self.r.freeze(words.encode(), self.frozen_resources(wanted), s, box, self.base, "Pattern" if s.fill_pattern or s.stroke_pattern else "Masked shape"))

    def raw_space(self, space):
        return pikepdf.Name({"gray": "/DeviceGray", "rgb": "/DeviceRGB", "cmyk": "/DeviceCMYK"}.get(space.kind) or "/DeviceRGB")

    # ---- pictures and forms

    def Do(self, name):
        obj, s = self.look("/XObject", name), self.s
        if obj is None or self.off(obj.get("/OC")):
            return
        if str(obj.Subtype) == "/Image":
            return self.image(obj)
        if self.depth > 25:
            return
        own = [float(v) for v in obj.get("/Matrix", ONE)]
        m = mul(own, s.ctm)
        corner = [float(v) for v in obj.BBox]
        frame = moved([rect(corner[0], corner[1], corner[2] - corner[0], corner[3] - corner[1])], m)
        if s.mask:
            words, wanted = self.mask_prefix()
            wanted["/XObject"] = {"/X": obj}
            b, c = box_of(frame), self.clip_box()
            box = (max(b[0], c[0]), max(b[1], c[1]), min(b[2], c[2]), min(b[3], c[3]))
            words += f"{nums(mul(s.ctm, inverse(self.base)))} cm /X Do"
            return self.add_frozen(self.r.freeze(words.encode(), self.frozen_resources(wanted), s, box, self.base, "Masked artwork"))
        new, into, group = s.copy(), self.into, None
        new.ctm = m
        together = "/Group" in obj and str(obj.Group.get("/S", "")) == "/Transparency" and (s.fill_alpha < 1 or s.blend != "normal")
        if together:
            group = {"id": self.r.new_id(), "type": "group", "name": "Group", "children": [], "opacity": round(s.fill_alpha, 4)}
            if s.blend != "normal":
                group["blend"] = s.blend
            new.fill_alpha = new.stroke_alpha = 1.0
            new.blend, new.clips, into = "normal", (), group["children"]
        inner = Stream(self.r, obj, obj.get("/Resources", self.res), new, m, into, self.depth + 1)
        inner.add_clip(moved(frame, self.r.base), "nonzero")
        inner.run()
        if group and group["children"]:
            self.r.add(group, s.clips, self.into)

    def image(self, obj, name="Image"):
        s = self.s
        words, wanted = self.mask_prefix()
        m = s.ctm
        w, h = math.hypot(m[0], m[1]), math.hypot(m[2], m[3])
        if not w or not h:
            return
        paint = ""
        if obj.get("/ImageMask", False):
            if s.fill_pattern:
                self.r.note("A picture filled with a pattern has a plain color now")
            paint = color_words(s.fill or {"rgb": "#000000"}, False) + " "
        wanted["/XObject"] = {"/X": obj}
        if s.mask:  # the mask is fixed to the page, so the picture is kept as it stands there
            box = box_of(moved([rect(0, 0, 1, 1)], m))
            words += f"{paint}{nums(mul(m, inverse(self.base)))} cm /X Do"
            return self.add_frozen(self.r.freeze(words.encode(), self.frozen_resources(wanted), s, box, self.base, name))
        # The picture stands upright in its own small page, so that it can be turned and stretched later.
        node = self.r.freeze(f"{paint}{w:.5f} 0 0 {h:.5f} 0 0 cm /X Do".encode(), self.frozen_resources(wanted), s, (1, 1, max(w - 1, 1.01), max(h - 1, 1.01)), ONE, name)
        if node:
            turn = (m[0] / w, m[1] / w, m[2] / h, m[3] / h, m[4], m[5])
            node["m"] = tidy(mul(mul((1, 0, 0, -1, 0, node["h"]), turn), self.r.base), 5)
            node["_box"] = box_of(moved([rect(0, 0, node["w"], node["h"])], node["m"]))
            node["_pixels"] = max(int(obj.Width), int(obj.Height))
            if "/ColorSpace" in obj and self.space(obj.ColorSpace).kind in ("cmyk", "spot", "inks"):
                node["keepNumbers"] = True  # saving for print must not mix the inks anew
            self.add_frozen(node)

    def inline_image(self, step):
        try:
            raw = step.iimage
            picture = raw.as_pil_image()
            form = picture.convert("1") if raw.image_mask else picture.convert("RGB")
            obj = self.r.pdf.make_stream(form.tobytes())
            obj.Type, obj.Subtype, obj.Width, obj.Height = pikepdf.Name.XObject, pikepdf.Name.Image, form.width, form.height
            obj.BitsPerComponent = 1 if raw.image_mask else 8
            if raw.image_mask:
                obj.ImageMask = True
            else:
                obj.ColorSpace = pikepdf.Name.DeviceRGB
            self.image(obj)
        except Exception as error:
            print("Small picture left out:", repr(error))
            self.r.note("A small picture inside the page could not be read")

    # ---- layers

    def off(self, group):
        return group is not None and str(group.get("/Type", "")) == "/OCG" and group.objgen in self.r.hidden

    def BDC(self, tag, props=None):
        group = None
        if str(tag) == "/OC":
            group = self.look("/Properties", props) if isinstance(props, pikepdf.Name) else props
            if group is not None and "/OCGs" in group:
                inner = group.OCGs
                group = (inner[0] if len(inner) else None) if isinstance(inner, pikepdf.Array) else inner
        self.marks.append(group is not None)
        if group is not None:
            self.r.stack.append(group)

    def EMC(self):
        if self.marks and self.marks.pop():
            self.r.stack.pop()

    # ---- text

    def BT(self):
        self.tm = self.line = ONE
        self.text_clip = []

    def ET(self):
        if self.text_clip:
            self.add_clip(self.text_clip, "nonzero")
            self.text_clip = []

    def Tf(self, name, size):
        obj = self.look("/Font", name)
        self.s.font, self.s.size = self.r.font(obj) if obj is not None else None, float(size)
        self.font_obj = obj

    def Td(self, x, y):
        self.tm = self.line = mul((1, 0, 0, 1, float(x), float(y)), self.line)

    def TD(self, x, y):
        self.s.lead = -float(y)
        self.Td(x, y)

    def Tm(self, *m):
        self.tm = self.line = tuple(float(v) for v in m)

    def next_line(self):
        self.Td(0, -self.s.lead)

    def show(self, raw):
        self.show_all([raw])

    def show_all(self, items):
        s, font = self.s, self.s.font
        if font is None:
            return self.show_frozen(items)
        clip = s.mode >= 4
        mode = s.mode % 4
        full = mul(mul((s.size * s.stretch, 0, 0, s.size, 0, s.rise), self.tm), s.ctm)
        size = math.hypot(full[2], full[3])
        if size < 1e-6:
            return
        x, pieces, parts, words = 0.0, [], [], ""
        for item in items:
            if not isinstance(item, (pikepdf.String, bytes)):
                x -= float(item) / 1000 * s.size * s.stretch
                if float(item) < -200 and words and not words.endswith(" "):
                    words += " "
                continue
            raw = bytes(item)
            for code in font.codes(raw):
                letters = font.unicode(code)
                place = x / (s.size * s.stretch) if s.size and s.stretch else 0
                pieces.append((code, place))
                words += letters
                for p in font.outline(code):
                    parts.append({"closed": True, "p": [[v + place if i % 2 == 0 else v for i, v in enumerate(a)] for a in p["p"]]})
                x += (font.width(code) * s.size + s.char + (s.word if code == 32 and not font.wide else 0)) * s.stretch
        self.tm = mul((1, 0, 0, 1, x, 0), self.tm)
        page = mul(full, self.r.base)
        if clip:
            self.text_clip += moved(parts, page)
        if mode == 3 or not pieces:
            if mode == 3 and not clip and words.strip():
                self.r.note("Invisible text, as in scanned documents, was left out")
            return
        if not words.strip() and not parts:
            return
        if s.mask or (mode in (0, 2) and s.fill_pattern and not self.pattern_gradient(s.fill_pattern)):
            self.r.note("Some text is kept as a picture, because of its mask or pattern")
            return self.freeze_glyphs(moved(parts, full), mode)
        # The text's own space: size 1 is `size` points, y downward, the first baseline at 0, 0.
        m = (page[0] / size, page[1] / size, -page[2] / size, -page[3] / size, page[4], page[5])
        self.add_run(font, size, m, mode, pieces, parts, words, x / (s.size * s.stretch))

    def add_run(self, font, size, m, mode, pieces, parts, words, width):
        s, run = self.s, self.run_node
        look = (id(font), round(size, 3), mode, id(s.fill), id(s.stroke), s.fill_pattern and s.fill_pattern[0], s.fill_alpha, s.blend, s.clips)
        shift = None
        if run and run["look"] == look and all(abs(a - b) < 1e-3 for a, b in zip(run["m"][:4], m[:4])):
            back = inverse(run["m"])
            dx, dy = at(back, m[4], m[5])
            gap = dx / size - run["width"]
            if abs(dy) < .02 * size and -.35 < gap < .7:
                shift = dx / size
                if gap > .15 and not run["text"].endswith(" ") and not words.startswith(" "):
                    run["text"] += " "
        if shift is None:
            self.end_run()
            run = self.run_node = {"look": look, "m": m, "font": font, "size": size, "mode": mode, "pieces": [], "parts": [], "text": "", "width": 0, "state": s.copy()}
            shift = 0.0
        run["pieces"] += [(c, p + shift) for c, p in pieces]
        run["parts"] += [{"closed": True, "p": [[v + shift if i % 2 == 0 else v for i, v in enumerate(a)] for a in p["p"]]} for p in parts]
        run["text"] += words
        run["width"] = shift + width

    def end_run(self):
        run, self.run_node = self.run_node, None
        if not run:
            return
        s, size, font, mode = run["state"], run["size"], run["font"], run["mode"]
        local = [{"closed": True, "p": [[v * size if i % 2 == 0 else -v * size for i, v in enumerate(a)] for a in p["p"]]} for p in run["parts"]]
        fill = (self.pattern_gradient(s.fill_pattern) if s.fill_pattern else s.fill) if mode in (0, 2) else None
        node = {"id": self.r.new_id(), "type": "text", "text": run["text"].rstrip() or run["text"], "size": round(size, 3), "m": tidy(run["m"], 5), "fill": fill, "stroke": s.stroke if mode in (1, 2) else None,
                "d": to_svg(local), "box": tidy([0, -size * .8, run["width"] * size, size * .22]), "opacity": 1}
        gaps = sorted(q - p - font.width(code) for (code, p), (_, q) in zip(run["pieces"], run["pieces"][1:]))
        if gaps and .002 < abs(gaps[len(gaps) // 2]) < .8:  # stays when the words change
            node["tracking"] = round(gaps[len(gaps) // 2] * 1000)
        if font.embedded:
            hexes, last, end = [], None, 0.0
            wide = 4 if font.wide else 2
            for code, place in run["pieces"]:
                if last is None or abs(place - end) > .0005:
                    last = [round(place, 5), ""]
                    hexes.append(last)
                last[1] += f"{code:0{wide}x}"
                end = place + font.width(code)
            node["font"] = {"name": clean(font.name), "inside": self.r.font_key(font)}
            node["codes"] = hexes
        else:
            from text import fonts
            info = fonts.LIST[font.system]
            node["font"] = {"name": f"{info['family']} {info['style']}", "key": font.system}
            if not font.exact:
                self.r.note(f"The font {clean(font.name)} is not in the file and not on this computer. {info['family']} is used instead")
            node["redo"] = True
        keep, self.s = self.s, s
        self.finish(node, mode in (0, 2), mode in (1, 2))
        if mode in (1, 2):
            node.update(self.pen(scale_of(s.ctm)))
        self.s = keep
        shape = box_of(moved(local, node["m"])) if local else box_of(moved([rect(node["box"][0], node["box"][1], node["box"][2], size)], node["m"]))
        node["_box"] = shape
        self.r.add(node, s.clips, self.into)

    def show_frozen(self, items):
        """Text in a font that cannot be read: drawn again by the original instructions."""
        s, obj = self.s, getattr(self, "font_obj", None)
        if obj is None:
            return
        widths = {int(obj.get("/FirstChar", 0)) + i: float(w) for i, w in enumerate(obj.get("/Widths", []))}
        unit = float(obj.FontMatrix[0]) if "/FontMatrix" in obj else .001
        x = 0.0
        words = "["
        for item in items:
            if isinstance(item, pikepdf.String):
                raw = bytes(item)
                words += f"<{raw.hex()}>"
                step = 2 if str(obj.Subtype) == "/Type0" else 1
                for code in raw[::step]:
                    x += ((widths.get(code, 0) * unit if step == 1 else 1) * s.size + s.char + (s.word if code == 32 and step == 1 else 0)) * s.stretch
            else:
                words += f" {float(item)} "
                x -= float(item) / 1000 * s.size * s.stretch
        full = mul(self.tm, mul(s.ctm, inverse(self.base)))
        if s.mode != 3:
            prefix, wanted = self.mask_prefix()
            wanted["/Font"] = {"/F": obj}
            content = f"{prefix}{color_words(s.fill or {'rgb': '#000000'}, False)} BT /F {s.size} Tf {s.char} Tc {s.word} Tw {s.stretch * 100} Tz {s.rise} Ts {nums(full)} Tm {words}] TJ ET"
            b = box_of(moved([rect(min(x, 0) - s.size * .2, -s.size * .6, abs(x) + s.size * .4, s.size * 2)], mul(self.tm, s.ctm)))
            self.r.note("Some text uses letters that are drawings. It is kept as a picture")
            self.add_frozen(self.r.freeze(content.encode(), self.frozen_resources(wanted), s, b, self.base, "Text as picture"))
        self.tm = mul((1, 0, 0, 1, x, 0), self.tm)

    def freeze_glyphs(self, parts, mode):
        if parts:
            self.freeze_path(parts, "nonzero" if mode in (0, 2) else None, mode in (1, 2))


def gradient_stops(function, t0, t1):
    """Places from 0 to 1 with the value there. Exact for the pieces that programs write, close enough for the rest."""
    span = (t1 - t0) or 1
    if function.each is None and function.kind == 2 and function.n == 1:
        return [(0, t0), (1, t1)]
    if function.each is None and function.kind == 3 and all(p.each is None and p.kind == 2 for p in function.parts):
        out, edges = [], [t0, *function.bounds, t1]
        for a, b, piece in zip(edges, edges[1:], function.parts):
            steps = 1 if piece.n == 1 else 6
            if b > a:
                out += [((a + (b - a) * i / steps + (1e-6 * span if i == 0 and a > t0 else -1e-6 * span if i == steps and b < t1 else 0) - t0) / span, a + (b - a) * i / steps + (1e-6 * span if i == 0 and a > t0 else -1e-6 * span if i == steps and b < t1 else 0)) for i in range(steps + 1)]
        return [s for i, s in enumerate(out) if not i or s[0] - out[i - 1][0] > 1e-4 or max(abs(p - q) for p, q in zip(function(s[1]), function(out[i - 1][1]))) > .004]
    return [(i / 24, t0 + span * i / 24) for i in range(25)]


def nums(values):
    return " ".join(f"{float(v):.6f}".rstrip("0").rstrip(".") for v in values)


def clean(name):
    return name.split("+", 1)[-1] if len(name) > 7 and name[6] == "+" else name


def color_words(paint, stroke):
    if paint.get("cmyk"):
        return nums(paint["cmyk"]) + (" K" if stroke else " k")
    if "gray" in paint:
        return nums([paint["gray"]]) + (" G" if stroke else " g")
    return nums(int(paint["rgb"][i:i + 2], 16) / 255 for i in (1, 3, 5)) + (" RG" if stroke else " rg")


def path_words(parts):
    out = []
    for s in parts:
        p = s["p"]
        if not p:
            continue
        out.append(f"{nums(p[0][:2])} m")
        for a, b in zip(p, p[1:] + p[:1] if s["closed"] else p[1:]):
            straight = a[4:6] == a[:2] and b[2:4] == b[:2]
            if not (straight and s["closed"] and b is p[0]):
                out.append(f"{nums(b[:2])} l" if straight else f"{nums([*a[4:6], *b[2:4], *b[:2]])} c")
        if s["closed"]:
            out.append("h")
    return " ".join(out) + " "


def _set(name, change=float):
    return lambda self, v: setattr(self.s, name, change(v))


def _quote(self, *v):
    if len(v) == 3:
        self.s.word, self.s.char = float(v[0]), float(v[1])
    self.next_line()
    self.show(v[-1])


OPS = {
    "q": Stream.q, "Q": Stream.Q, "cm": Stream.cm, "w": _set("width"), "J": _set("cap", int), "j": _set("join", int), "M": _set("miter"), "d": Stream.d, "gs": Stream.gs,
    "m": Stream.m, "l": Stream.l, "c": Stream.c, "v": Stream.v, "y": Stream.y, "h": Stream.h, "re": Stream.re,
    "S": lambda s: s.paint(stroke=True), "s": lambda s: s.paint(stroke=True, close=True), "f": lambda s: s.paint("nonzero"), "F": lambda s: s.paint("nonzero"), "f*": lambda s: s.paint("evenodd"),
    "B": lambda s: s.paint("nonzero", True), "B*": lambda s: s.paint("evenodd", True), "b": lambda s: s.paint("nonzero", True, True), "b*": lambda s: s.paint("evenodd", True, True), "n": lambda s: s.paint(),
    "W": lambda s: setattr(s, "cut", "nonzero"), "W*": lambda s: setattr(s, "cut", "evenodd"),
    "cs": lambda s, n: s.set_space("fill", n), "CS": lambda s, n: s.set_space("stroke", n), "sc": lambda s, *v: s.set_color("fill", *v), "scn": lambda s, *v: s.set_color("fill", *v),
    "SC": lambda s, *v: s.set_color("stroke", *v), "SCN": lambda s, *v: s.set_color("stroke", *v),
    "g": lambda s, *v: s.device("fill", "DeviceGray", *v), "G": lambda s, *v: s.device("stroke", "DeviceGray", *v), "rg": lambda s, *v: s.device("fill", "DeviceRGB", *v),
    "RG": lambda s, *v: s.device("stroke", "DeviceRGB", *v), "k": lambda s, *v: s.device("fill", "DeviceCMYK", *v), "K": lambda s, *v: s.device("stroke", "DeviceCMYK", *v),
    "sh": Stream.sh, "Do": Stream.Do, "BDC": Stream.BDC, "BMC": Stream.BDC, "EMC": Stream.EMC,
    "BT": Stream.BT, "ET": Stream.ET, "Tc": _set("char"), "Tw": _set("word"), "Tz": _set("stretch", lambda v: float(v) / 100), "TL": _set("lead"), "Tf": Stream.Tf, "Tr": _set("mode", int), "Ts": _set("rise"),
    "Td": Stream.Td, "TD": Stream.TD, "Tm": Stream.Tm, "T*": Stream.next_line, "Tj": Stream.show, "TJ": Stream.show_all, "'": _quote, '"': _quote,
}
TEXT_OPS = {"BT", "ET", "Tc", "Tw", "Tz", "TL", "Tf", "Tr", "Ts", "Td", "TD", "Tm", "T*", "Tj", "TJ", "'", '"', "g", "rg", "k", "cs", "sc", "scn", "BMC", "w", "J", "j", "M", "d", "gs", "G", "RG", "K"}
PAINT_OPS = {"S", "s", "f", "F", "f*", "B", "B*", "b", "b*", "n"}


def read(raw, keep):
    """(drawing, notes). Raises ValueError with a sentence for the person when the file cannot be opened."""
    try:
        reader = Reader(raw, keep)
    except pikepdf.PasswordError:
        raise ValueError("This file is protected with a password. Open it in the program it came from and save it without one.") from None
    except pikepdf.PdfError:
        raise ValueError("This file is damaged or not a PDF.") from None
    drawing = reader.read()
    return drawing, [text + "." if n == 1 else f"{text} ({n} times)." for text, n in reader.notes.items()]
