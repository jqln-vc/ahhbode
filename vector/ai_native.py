"""Reads Illustrator's own data, for AI files that were saved without "Create PDF Compatible File" and for old AI files.

The data is text in the manner of PostScript, described by Adobe up to version 7. What newer versions added is taken from
the npm package "ai-file" (docs/FORMAT.md, MIT License) and was checked against files that also hold a PDF.
Shapes, groups, clipping, layers, colors, gradients, pictures, and text are read. Text is set anew with the fonts of the computer.
"""
import base64
import io
import re
import zlib

from PIL import Image

from colors import cmyk_to_rgb
from shapes import ONE, at, mul

BLENDS = ["normal", "multiply", "screen", "overlay", "soft-light", "hard-light", "color-dodge", "color-burn", "darken", "lighten", "difference", "exclusion", "hue", "saturation", "color", "luminosity"]
TOKEN = re.compile(rb"\((?:[^()\\]|\\.|\((?:[^()\\]|\\.)*\))*\)|<[0-9A-Fa-f\s]*>|[\[\]]|/[^\s()\[\]<>/]*|[^\s()\[\]<>/]+", re.S)
MOST = 200_000


def line_end(raw, place):
    found = re.compile(rb"[\r\n]").search(raw, place)
    return found.start() if found else len(raw)


def private_data(pdf):
    """Illustrator's data out of a PDF, or None."""
    for page in pdf.pages:
        try:
            box = page.obj.PieceInfo.Illustrator.Private
            raw = b"".join(box[f"/AIPrivateData{n}"].read_bytes() for n in range(1, int(box.NumBlock) + 1))
        except (AttributeError, KeyError, TypeError):
            continue
        return raw
    return None


def unpack(raw):
    """The text behind the header, which newer versions compress."""
    if raw.startswith(b"\xc5\xd0\xd3\xc6"):  # EPS with a preview: the text has its place in the header
        start, length = (int.from_bytes(raw[i:i + 4], "little") for i in (4, 8))
        raw = raw[start:start + length]
    if (at_ := raw.find(b"%AI12_CompressedData")) >= 0:
        return zlib.decompressobj().decompress(raw[at_ + 20:])
    if (at_ := raw.find(b"%AI24_ZStandard_Data")) >= 0:
        import zstandard
        return zstandard.ZstdDecompressor().decompressobj().decompress(raw[at_ + 20:])
    return raw


def words(token):
    """A string without its brackets and escapes."""
    raw = re.sub(rb"\\([0-7]{1,3}|\r\n|.)", lambda m: bytes([int(m[1], 8) & 255]) if m[1][:1].isdigit() else {b"n": b"\n", b"r": b"\r", b"t": b"\t"}.get(m[1], m[1].strip(b"\r\n")), token[1:-1], flags=re.S)
    if raw.startswith(b"\xfe\xff"):
        return raw[2:].decode("utf-16-be", "replace")
    try:
        return raw.decode("utf-8")
    except UnicodeDecodeError:
        return raw.decode("mac-roman")


def number(token):
    try:
        return float(token)
    except ValueError:
        return None


def paint(space, v):
    """A color as the page knows it."""
    v = [min(max(x, 0), 1) for x in v]
    if space == "cmyk":
        return {"rgb": cmyk_to_rgb(*v), "cmyk": [round(x, 4) for x in v]}
    if space == "gray":
        return {"rgb": "#" + f"{round(v[0] * 255):02x}" * 3, "gray": round(v[0], 4)}
    return {"rgb": "#" + "".join(f"{round(x * 255):02x}" for x in v)}


class Reader:
    def __init__(self, raw, keep):
        self.raw, self.keep, self.count, self.notes = raw, keep, 0, []
        self.look = {"fill": {"rgb": "#000000", "gray": 0}, "stroke": {"rgb": "#000000", "gray": 0}, "width": 1, "cap": 0, "join": 0, "miter": 10, "dash": [], "rule": 0, "blend": 0, "opacity": 1}
        self.locked = self.hidden = False
        self.gradients, self.stories, self.layers = {}, None, []
        self.pile = []  # open layers, groups, clip groups, and compound shapes
        self.part, self.parts, self.clips, self.guide = None, [], False, False
        self.ramp = None
        self.last = None

    def new(self, kind, **more):
        self.count += 1
        if self.count > MOST:
            raise ValueError("This drawing has too many objects.")
        return {"id": f"n{self.count}", "type": kind, "opacity": 1, **more}

    def note(self, text):
        if text not in self.notes:
            self.notes.append(text)

    def read(self):
        setup = self.raw.find(b"%AI5_BeginLayer")
        head = self.raw[:setup] if setup > 0 else self.raw[:200_000]
        self.is_rgb = bool(re.search(rb"%AI9_ColorModel: 1", head))
        self.read_gradients(head)
        boards = self.boards(head)
        start = setup if setup > 0 else max(self.raw.find(b"%%EndSetup"), 0)
        self.run(self.raw[start:])
        if not any(l["children"] for l in self.layers):
            raise ValueError("Nothing in this Illustrator file could be read.")
        flip = lambda x, y: (round(x, 3), round(-y, 3))
        for layer in self.layers:
            layer["children"] = turned(layer["children"], flip)
        kind = re.search(rb"%AI9_ColorModel: ([12])", head)
        return {"name": "", "artboards": boards, "layers": self.layers, **({"mode": "rgb" if kind[1] == b"1" else "cmyk"} if kind else {})}, self.notes

    def boards(self, head):
        """The pages. Files from before version CS4 have one, given by their crop marks or by what is drawn."""
        out, spot = [], head.find(b"(ArtboardArray)")
        points = r = None
        part = head[:spot][-60_000:] if spot > 0 else b""
        for v in re.finditer(rb"([-\d.e]+) ([-\d.e]+) /RealPoint\w*\s+(?:%_)?\s*\(PositionPoint([12])\)|\(((?:[^()\\]|\\.)*)\) /UnicodeString \(Name\)|(?:%_)?; ,", part):
            if v[3]:
                points = {**(points or {}), int(v[3]): (float(v[1]), float(v[2]))}
            elif v[4] is not None:
                r = words(b"(" + v[4] + b")")
            elif points and len(points) == 2:
                (x0, y0), (x1, y1) = points[1], points[2]
                out.append((min(x0, x1), -max(y0, y1), abs(x1 - x0), abs(y1 - y0), r))
                points = r = None
        if not out:
            for name in (rb"%AI3_Cropmarks", rb"%%HiResBoundingBox", rb"%%BoundingBox"):
                if (m := re.search(name + rb": *([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+)", self.raw)) and float(m[3]) - float(m[1]) > 1 and float(m[4]) - float(m[2]) > 1:
                    x0, y0, x1, y1 = (float(m[i]) for i in range(1, 5))
                    out.append((x0, -y1, x1 - x0, y1 - y0, None))
                    break
            else:
                out.append((0, -842, 595, 842, None))
        return [{"id": f"b{i}", "name": name or f"Page {i + 1}", "x": round(x, 3), "y": round(y, 3), "w": round(w, 3), "h": round(h, 3), "bleed": 0, "margin": 0, "columns": 1} for i, (x, y, w, h, name) in enumerate(out)]

    def read_gradients(self, head):
        for m in re.finditer(rb"(\((?:[^()\\]|\\.)*\)) (\d) \d+ Bd(.*?)%AI5_EndGradient", head, re.S):
            stops = []
            for s in re.finditer(rb"([-\d. e]+) Bs", m[3]):
                v = [float(n) for n in s[1].split()]
                at_, body = v[-1] / 100, v[:-2]
                if len(v) >= 12:  # c m y k r g b kind opacity ...
                    color = paint("rgb", v[4:7]) if self.is_rgb else paint("cmyk", v[:4])
                elif len(body) >= 8 and body[-1] == 2:
                    color = paint("rgb", body[4:7])
                elif len(body) >= 5:
                    color = paint("cmyk", body[:4])
                else:
                    color = paint("gray", body[:1] or [0])
                stops.append({"at": round(at_, 4), **color})
            if stops:
                self.gradients[words(m[1])] = (m[2] == b"1", sorted(stops, key=lambda s: s["at"]))

    # ---- the drawing instructions

    def run(self, raw):
        """Lines that begin with %_ repeat an object in a form that only Illustrator understands. The result stands before them."""
        stack, place = [], 0
        while place < len(raw):
            end = line_end(raw, place)
            line, begin = raw[place:end], place
            place = end + 1
            if line.startswith(b"%"):
                if line.startswith(b"%%BeginData"):
                    stop = raw.find(b"%%EndData", place)
                    self.samples = raw[place:stop]
                    place = stop + 9 if stop > 0 else len(raw)
                elif line.startswith(b"%AI5_BeginLayer"):
                    self.pile.append({"kind": "layer", "node": self.new("layer", name="Layer", visible=True, locked=False, children=[])})
                elif line.startswith(b"%AI5_EndLayer"):
                    self.close("layer")
                elif line.startswith(b"%AI5_BeginRaster"):
                    self.raster, self.samples = {}, None
                elif line.startswith(b"%AI5_EndRaster"):
                    self.picture()
                elif line.startswith((b"%%Trailer", b"%%PageTrailer", b"%%EOF")):
                    break
                continue
            while line.count(b"(") - line.count(rb"\(") > line.count(b")") - line.count(rb"\)") and end < len(raw) and end - begin < 100_000:  # a string over several lines
                end = line_end(raw, end + 1)
                line, place = raw[begin:end], end + 1
            for token in TOKEN.findall(line):
                n = number(token) if token[:1] in b"-+.0123456789" else None
                if n is not None or token[:1] in b"([]/<":
                    stack.append(token if n is None else n)
                    if len(stack) > 500:
                        stack.clear()
                    continue
                try:
                    self.do(token.decode("latin-1"), stack)
                except (AttributeError, IndexError, KeyError, TypeError, ValueError, ZeroDivisionError) as error:
                    if "too many" in str(error):
                        raise
                stack.clear()
        while self.pile:
            self.close(self.pile[-1]["kind"])

    def do(self, word, v):
        look = self.look
        nums = [x for x in v if isinstance(x, float)]
        if word in "mlLcCvVyY":
            if word == "m":
                x, y = nums[-2:]
                self.part = {"closed": False, "p": [[x, y, x, y, x, y]]}
                self.parts.append(self.part)
                return
            p = self.part["p"]
            here = p[-1]
            if word in "lL":
                x, y = nums[-2:]
                p.append([x, y, x, y, x, y])
                return
            x1, y1, x2, y2, x, y = nums if word in "cC" else [*here[:2], *nums] if word in "vV" else [*nums, *nums[-2:]]
            here[4:6] = [x1, y1]
            p.append([x, y, x2, y2, x, y])
        elif word in ("n", "N", "f", "F", "s", "S", "b", "B"):
            self.painted(word)
        elif word in ("W", "h", "H"):
            self.clips = self.clips or word == "W"
        elif word == "*":
            self.parts, self.part, self.clips = [], None, False  # a guide
        elif word in ("g", "G"):
            look["fill" if word == "g" else "stroke"] = paint("gray", nums[-1:])
        elif word in ("k", "K"):
            look["fill" if word == "k" else "stroke"] = paint("cmyk", nums[-4:])
        elif word in ("Xa", "XA"):
            look["fill" if word == "Xa" else "stroke"] = paint("rgb", nums[-3:])
        elif word in ("x", "X", "Xx", "XX"):
            self.named(word, v, nums)
        elif word == "w":
            look["width"] = nums[-1]
        elif word == "J":
            look["cap"] = int(nums[-1])
        elif word == "j":
            look["join"] = int(nums[-1])
        elif word == "M":
            look["miter"] = nums[-1]
        elif word == "d":
            look["dash"] = nums[:-1]
        elif word == "XR":
            look["rule"] = int(nums[-1])
        elif word == "Xy":
            if self.last is not None:
                self.last["wait"] = nums
            look["blend"], look["opacity"] = int(nums[0]), nums[1]
        elif word == "XW" and self.last is not None:
            if "wait" in self.last:
                self.blended(self.last["node"], self.last["wait"])
            self.last = None
        elif word == "A":
            self.locked = bool(nums[-1])
        elif word == "Xw":
            self.hidden = bool(nums[-1])
        elif word in ("u", "q", "*u"):
            self.last = None
            self.pile.append({"kind": word, "node": self.new("group", children=[], **self.state())})
        elif word in ("U", "Q", "*U"):
            self.close(word.lower())
        elif word == "Lb":
            self.pile[-1]["node"].update(visible=bool(nums[0]), locked=not nums[2])
        elif word == "Ln":
            self.pile[-1]["node"]["name"] = words(next(x for x in v if isinstance(x, bytes)))
        elif word == "Bg":
            name = next(words(x) for x in v if isinstance(x, bytes))
            self.ramp = {"name": name, "old": nums}
        elif word == "Xm" and self.ramp:
            self.ramp["m"] = nums[-6:]
        elif word == "XN":
            self.raster["space"] = next((x.decode("latin-1") for x in v if isinstance(x, bytes)), "")
        elif word == "Xh":
            self.raster.setdefault("m", (nums[:6], int(nums[6]), int(nums[7])))
        elif word == ":" and v and v[-1] == b"/AI11Text":
            self.text = {}
        elif word == "," and v and isinstance(v[-1], bytes) and v[-1] in (b"/FreeUndo", b"/FrameIndex", b"/StoryIndex") and hasattr(self, "text"):
            self.text[v[-1][1:].decode()] = int(nums[-1])
            if v[-1] == b"/StoryIndex":
                self.write(self.text)

    def named(self, word, v, nums):
        """A swatch with a name: its inks, and the tint. Special inks for printing keep their name."""
        spot = next((i for i, x in enumerate(v) if isinstance(x, bytes) and x.startswith(b"(")), None)
        before, after = [x for x in v[:spot] if isinstance(x, float)], [x for x in v[spot + 1:] if isinstance(x, float)]
        tint = 1 - (after[0] if after else 0)
        rgb = word[0] == "X" and len(word) == 2 and len(before) >= 3 and (after[-1:] == [1.0] and len(after) > 1)
        values = [1 - (1 - x) * tint for x in before[-3:]] if rgb else [x * tint for x in before[:4]]
        self.look["fill" if word in ("x", "Xx") else "stroke"] = paint("rgb" if rgb else "cmyk", values)

    def state(self):
        return ({"visible": False} if self.hidden else {}) | ({"locked": True} if self.locked else {})

    def blended(self, node, v):
        if v[1] < 1:
            node["opacity"] = round(v[1], 4)
        if 0 < int(v[0]) < len(BLENDS):
            node["blend"] = BLENDS[int(v[0])]

    def add(self, node):
        if not self.pile:
            self.pile.append({"kind": "layer", "node": self.new("layer", name="Layer 1", visible=True, locked=False, children=[])})
        self.pile[-1]["node"]["children"].append(node)

    def dressed(self, node):
        look = self.look
        node.update(self.state())
        self.blended(node, [look["blend"], look["opacity"]])
        return node

    def stroke(self):
        look = self.look
        return {"stroke": look["stroke"], "width": round(look["width"], 3), "cap": ("butt", "round", "square")[look["cap"]], "join": ("miter", "round", "bevel")[look["join"]], "miter": look["miter"], **({"dash": look["dash"]} if any(look["dash"]) else {})}

    def painted(self, word):
        parts, self.parts, self.part, clips, self.clips = self.parts, [], None, self.clips, False
        for p in parts:
            a, b = p["p"][0], p["p"][-1]
            if word.islower():
                p["closed"] = True
            if len(p["p"]) > 1 and abs(a[0] - b[0]) < .001 and abs(a[1] - b[1]) < .001 and p["closed"]:  # the last point repeats the first
                a[2:4] = b[2:4]
                p["p"].pop()
        parts = [p for p in parts if len(p["p"]) > 1]
        if not parts:
            return
        fill = self.look["fill"] if word in "fFbB" else None
        if fill and self.ramp:
            fill = self.gradient(self.ramp, parts) or fill
        self.ramp = None
        node = self.dressed(self.new("path", shape=parts, fill=fill, stroke=None))
        if word in "sSbB":
            node.update(self.stroke())
        if self.look["rule"]:
            node["rule"] = "evenodd"
        self.last = None
        if clips and self.pile:
            node["_clips"] = True
        self.add(node)

    def gradient(self, ramp, parts):
        found = self.gradients.get(ramp["name"])
        if not found:
            return None
        radial, stops = found
        m = ramp.get("m")
        if not m:  # before version 9: an origin, an angle, and a length
            _, x, y, angle, length = (ramp["old"] + [0] * 5)[:5]
            from math import cos, radians, sin
            c, s = cos(radians(angle)) * length, sin(radians(angle)) * length
            m = [c, s, -s, c, x, y]
        if len(stops) == 1:
            return {k: v for k, v in stops[0].items() if k != "at"}
        return {"kind": "radial" if radial else "linear", "p": [0, 0, 1, 0, 0] if radial else [0, 0, 1, 0], "m": m, "stops": stops, "rgb": stops[0]["rgb"]}

    def close(self, kind):
        """The end of a layer or group. Anything left open inside it ends too."""
        if not any(p["kind"] == kind for p in self.pile):
            return
        while True:
            top = self.pile.pop()
            node, kids = top["node"], top["node"]["children"]
            if top["kind"] == "layer":
                if any(p["kind"] == "layer" for p in self.pile):  # a layer inside a layer is a group here
                    if kids:
                        self.add({"id": node["id"], "type": "group", "name": node["name"], "opacity": 1, "children": kids, "visible": node["visible"], "locked": node["locked"]})
                else:
                    self.layers.append(node)
            elif top["kind"] == "*u":
                shapes = [n for n in walk(kids) if n["type"] == "path"]
                if shapes:
                    node = {**shapes[0], "shape": [p for n in shapes for p in n["shape"]], **self.state()}
                    if any(n.get("rule") for n in shapes):
                        node["rule"] = "evenodd"
                    self.add(node)
            elif kids:
                cut = next((n for n in kids if n.pop("_clips", None)), None) if top["kind"] == "q" else None
                if cut:
                    node["clip"], node["children"] = {"shape": cut["shape"], "rule": cut.get("rule", "nonzero")}, [n for n in kids if n is not cut]
                    if cut.get("fill") or cut.get("stroke"):
                        node["children"].insert(0, cut)
                for n in kids:
                    n.pop("_clips", None)
                if node["children"]:
                    self.add(node)
            self.last = {"node": node}
            if top["kind"] == kind:
                return

    def picture(self):
        facts, raw = self.raster, self.samples
        if not facts.get("m") or not raw:
            return self.note("Pictures that were only linked are left out. Place them again.")
        m, w, h = facts["m"]
        raw = raw.split(b"XI", 1)[-1][1:]
        space = {"/DeviceRGB": ("RGB", 3), "/DeviceCMYK": ("CMYK", 4), "/DeviceGray": ("L", 1)}.get(facts.get("space", "").strip())
        if not space or len(raw) < w * h * space[1]:
            return self.note("Some pictures could not be read and are left out.")
        size = w * h * space[1]
        shot = Image.frombytes(space[0], (w, h), raw[:size])
        if space[0] == "CMYK":
            shot = shot.convert("RGB")
        if len(raw) >= size + w * h:
            shot.putalpha(Image.frombytes("L", (w, h), raw[size:size + w * h]))
        self.count += 1
        name = f"native{self.count}.png"
        shot.save(self.keep / name)
        self.last = None
        self.add(self.dressed(self.new("image", src=name, w=w, h=h, pixels=w, m=[m[0], m[1], -m[2], -m[3], m[4], m[5]])))

    # ---- text

    def write(self, facts):
        if self.stories is None:
            self.stories = [Stories(data, origin) for data, origin in text_documents(self.raw)]
        try:
            text = self.stories[1 if facts.get("FreeUndo") else 0].text(facts["StoryIndex"], facts.get("FrameIndex", 0))
        except (AttributeError, IndexError, KeyError, TypeError, ValueError):
            return self.note("Some text could not be read and is left out.")
        if not text or not text["text"].strip():
            return None
        if text.pop("mixed"):
            self.note("Text with several styles in one object has one style now.")
        self.note("Text is set anew with the fonts of this computer, so lines can look a little different.")
        self.last = None
        self.add({**self.dressed(self.new("text", stroke=None, tracking=0, redo=True)), **text})


def walk(nodes):
    for node in nodes:
        yield node
        yield from walk(node.get("children", []))


def turned(nodes, flip):
    """Illustrator counts upwards, the page downwards."""
    over = [1, 0, 0, -1, 0, 0]
    shape = lambda parts: [{"closed": p["closed"], "p": [[c for i in (0, 2, 4) for c in flip(a[i], a[i + 1])] for a in p["p"]]} for p in parts]
    for node in nodes:
        for key in ("fill", "stroke"):
            if node.get(key) and node[key].get("kind"):
                node[key] = {**node[key], "m": [round(v, 6) for v in mul(node[key]["m"], over)]}
        if node["type"] == "path":
            node["shape"] = shape(node["shape"])
        elif node["type"] == "image":
            node["m"] = [round(v, 6) for v in mul(node["m"], over)]
        elif node["type"] == "text":
            node["m"] = [round(v, 6) for v in mul(mul(over, node["m"]), over)]
        elif "children" in node:
            turned(node["children"], flip)
            if "clip" in node:
                node["clip"]["shape"] = shape(node["clip"]["shape"])
    return nodes


def text_documents(raw):
    """The two stores of text in a file: (data, origin)."""
    a, b = raw.find(b"%AI11_BeginTextDocument"), raw.find(b"%AI11_EndTextDocument")
    part = raw[a:b] if 0 <= a < b else b""
    origin = re.search(rb"([-\d.]+) ([-\d.]+) /RulerOrigin", part)
    for m in re.finditer(rb"/ASCII85Decode ,(.*?)~>", part, re.S):
        body = re.sub(rb"[\r\n]+%?", b"", m[1])
        yield base64.a85decode(body), tuple(float(v) for v in origin.groups()) if origin else (0, 0)


def parse(raw):
    """The text store: << /key value >>, [ list ], numbers, names, and strings."""
    whole = re.compile(rb"\s*(<<|>>|\[|\]|\(|/[^\s()\[\]<>/]*|[^\s()\[\]<>/]+)", re.S)
    place, root = 0, {}
    pile, name = [root], [None]

    def put(value):
        if isinstance(pile[-1], list):
            pile[-1].append(value)
        elif name[-1] is None:
            name[-1] = value
        else:
            pile[-1][name[-1]] = value
            name[-1] = None
    while m := whole.match(raw, place):
        token, place = m[1], m.end()
        if token in (b"<<", b"["):
            box = {} if token == b"<<" else []
            put(box)
            pile.append(box)
            name.append(None)
        elif token in (b">>", b"]"):
            if len(pile) > 1:
                pile.pop()
                name.pop()
        elif token == b"(":
            out = bytearray()
            while place < len(raw) and raw[place] != 41:
                if raw[place] == 92:
                    place += 1
                out.append(raw[place])
                place += 1
            place += 1
            put(out[2:].decode("utf-16-be", "replace") if out.startswith(b"\xfe\xff") else out.decode("latin-1"))
        elif token.startswith(b"/"):
            put(token[1:].decode("latin-1"))
        else:
            n = number(token)
            put(n if n is not None else token == b"true")
    return root


def dig(value, *path):
    for step in path:
        value = value[step]
    return value


class Stories:
    def __init__(self, raw, origin):
        self.data, self.origin = parse(raw), origin
        self.fonts = [dig(f, "0", "0", "0") for f in dig(self.data, "0", "1", "0")]
        self.usual = [self.features(sheet, kind) for sheet, kind in ((("0", "5", "0"), "6"), (("0", "6", "0"), "5"))]

    def features(self, path, kind):
        try:
            first = dig(self.data, *path)[0]["0"]
            return first.get(kind) or first.get("5") or {}
        except (KeyError, IndexError, TypeError, AttributeError):
            return {}

    def sheet(self, which, kind):
        try:
            return dig(self.data, "0", {"5": "6", "6": "5"}[kind], "0")[which]["0"]
        except (KeyError, IndexError, TypeError):
            return {}

    def text(self, story, frame):
        body = dig(self.data, "1", "1")[story]
        words_ = dig(body, "0", "0")
        words_ = words_ if isinstance(words_, str) else words_["0"]
        frames = [int(f["0"] if isinstance(f, dict) else f) for f in dig(body, "1", "0")]
        place = dig(self.data, "0", "8", "0")[frames[frame]]["0"]
        m = (place.get("2") or {}).get("2") or ONE
        anchor = place.get("0") or [0, 0]

        def runs(key, kind):
            out = []
            for run in dig(body, "0", key, "0"):
                inner = run["0"]["0"]
                if isinstance(inner, float):  # the number of a style that several texts share
                    inner = self.sheet(int(inner), kind)
                out.append((inner.get(kind) or {}, int(run["1"])))
            return out
        letters, paragraphs = runs("6", "6"), runs("5", "5")
        look, lines = {**self.usual[0], **letters[0][0]}, {**self.usual[1], **paragraphs[0][0]}
        shown = {str({k: s.get(k) for k in ("0", "1", "8", "53")}) for s, n in letters if n > 1}
        size, wide, high = look.get("1", 12), look.get("6", 1) or 1, look.get("7", 1) or 1
        x, y = at(m, *anchor)
        color = None
        if look.get("56", True):
            v = [float(c) for c in dig(look["53"], "0", "1")]
            color = paint(*{5: ("cmyk", v[1:]), 4: ("rgb", v[1:]), 2: ("gray", v[1:])}[len(v)])
        # The store counts downwards from its own origin.
        ox, oy = self.origin
        matrix = [m[0] * wide, -m[1] * wide, -m[2] * high, m[3] * high, x - ox, oy - y]
        leading = 1.2 if look.get("4", True) else look.get("5", size * 1.2) / size / high
        return {"text": self.lines(body, words_).rstrip("\n"), "font": {"name": self.fonts[int(look.get("0", 0))]}, "size": round(size, 3), "tracking": look.get("8", 0), "leading": round(leading, 3),
                "align": {0: "left", 1: "right", 2: "center"}.get(int(lines.get("0", 0)), "left"), "m": matrix, "fill": color, "mixed": len(shown) > 1}

    def lines(self, body, text):
        """Text in a frame gets the line breaks that Illustrator had made."""
        out, place = [], 0
        try:
            for frame in self.found(dig(body, "1", "2"), "F"):
                for row in self.found(frame, "L"):
                    count = sum(int(dig(s, "15", "0")) for s in self.found(row, "S"))
                    out.append(text[place:place + count].rstrip(" \r\n\x03"))
                    place += count
        except (KeyError, TypeError, ValueError, IndexError):
            out = []
        if out and place >= len(text.rstrip("\r")):
            return "\n".join(out)
        return text.replace("\r", "\n").replace("\x03", "\n")

    def found(self, node, name):
        """All parts of one kind in the composed text."""
        if isinstance(node, dict):
            if node.get("99") == name:
                yield node
                return
            node = list(node.values())
        if isinstance(node, list):
            for child in node:
                yield from self.found(child, name)


def read(raw, keep):
    return Reader(unpack(raw), keep).read()
