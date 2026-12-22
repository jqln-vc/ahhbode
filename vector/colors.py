"""Colors of PDF files. The numbers a print shop needs (CMYK, spot colors) are kept beside the color for the screen."""
import json
import math
import re
from pathlib import Path

GRID = json.loads((Path(__file__).parent / "web" / "cmyk.json").read_text())  # screen colors for steps of 25 percent ink
SIDE = 5


def cmyk_to_rgb(c, m, y, k):
    """Screen color of four inks, between the nearest measured steps. web/color.js does the same."""
    out = [0.0, 0.0, 0.0]
    place = [min(max(v, 0), 1) * (SIDE - 1) for v in (c, m, y, k)]
    low = [min(int(v), SIDE - 2) for v in place]
    for corner in range(16):
        share, index = 1.0, 0
        for i in range(4):
            up = corner >> i & 1
            part = place[i] - low[i]
            share *= part if up else 1 - part
            index = index * SIDE + low[i] + up
        if share:
            for i in range(3):
                out[i] += GRID[index * 3 + i] * share
    return "#" + "".join(f"{round(v):02x}" for v in out)


def rgb(r, g, b):
    return "#" + "".join(f"{round(min(max(float(v), 0), 1) * 255):02x}" for v in (r, g, b))


def lab_to_rgb(l, a, b, white):
    m = (l + 16) / 116
    curve = lambda t: t ** 3 if t > 6 / 29 else 108 / 841 * (t - 4 / 29)
    # The usual step from the white of the file to the white of the screen (D65), one factor for each axis.
    x, y, z = (curve(v) * w for v, w in zip((m + a / 500, m, m - b / 200), (.9505, 1, 1.089)))
    line = (3.2406 * x - 1.5372 * y - .4986 * z, -.9689 * x + 1.8758 * y + .0415 * z, .0557 * x - .2040 * y + 1.0570 * z)
    return rgb(*(12.92 * v if v <= .0031308 else 1.055 * v ** (1 / 2.4) - .055 for v in (max(v, 0) for v in line)))


class Function:
    """The four kinds of functions in PDF: samples, a power curve, pieces, and a small calculator."""

    def __init__(self, obj):
        import pikepdf
        if isinstance(obj, pikepdf.Array):
            self.each = [Function(o) for o in obj]
            return
        self.each = None
        self.kind = int(obj.FunctionType)
        self.domain = [float(v) for v in obj.Domain]
        self.range = [float(v) for v in obj.get("/Range", [])]
        if self.kind == 0:
            self.size, self.bits = [int(v) for v in obj.Size], int(obj.BitsPerSample)
            self.encode = [float(v) for v in obj.get("/Encode", [v for s in self.size for v in (0, s - 1)])]
            self.decode = [float(v) for v in obj.get("/Decode", self.range)]
            self.data = obj.read_bytes()
        elif self.kind == 2:
            self.c0, self.c1 = [float(v) for v in obj.get("/C0", [0])], [float(v) for v in obj.get("/C1", [1])]
            self.n = float(obj.N)
        elif self.kind == 3:
            self.parts = [Function(o) for o in obj.Functions]
            self.bounds, self.encode = [float(v) for v in obj.Bounds], [float(v) for v in obj.Encode]
        elif self.kind == 4:
            words = iter(re.findall(r"[{}]|[^\s{}]+", re.sub(rb"%[^\r\n]*", b"", obj.read_bytes()).decode("latin-1")))
            next(words)
            self.program = self._block(words)
        else:
            raise ValueError("unknown function")

    def _block(self, words):
        out = []
        for w in words:
            if w == "}":
                return out
            out.append(self._block(words) if w == "{" else w)
        return out

    def __call__(self, *given):
        if self.each is not None:
            return [v for f in self.each for v in f(*given)]
        x = [min(max(v, self.domain[2 * i]), self.domain[2 * i + 1]) for i, v in enumerate(given)]
        out = getattr(self, f"_kind{self.kind}")(x)
        if self.range:
            out = [min(max(v, self.range[2 * i]), self.range[2 * i + 1]) for i, v in enumerate(out[-(len(self.range) // 2):])]
        return out

    def _sample(self, index):
        start = index * self.bits
        first, last = start // 8, (start + self.bits + 7) // 8
        return (int.from_bytes(self.data[first:last].ljust(last - first, b"\0"), "big") >> (last * 8 - start - self.bits)) & ((1 << self.bits) - 1)

    def _kind0(self, x):
        n = len(self.range) // 2
        place = []
        for i, v in enumerate(x):
            d0, d1, e0, e1 = *self.domain[2 * i:2 * i + 2], *self.encode[2 * i:2 * i + 2]
            place.append(min(max(e0 + (v - d0) * (e1 - e0) / ((d1 - d0) or 1), 0), self.size[i] - 1))
        out = [0.0] * n
        for corner in range(1 << len(x)):
            share, index, step = 1.0, 0, 1
            for i, v in enumerate(place):
                low = min(int(v), max(self.size[i] - 2, 0))
                up = corner >> i & 1
                share *= v - low if up else 1 - (v - low)
                index += min(low + up, self.size[i] - 1) * step
                step *= self.size[i]
            if share:
                for j in range(n):
                    out[j] += share * self._sample(index * n + j)
        top = (1 << self.bits) - 1
        return [self.decode[2 * j] + v * (self.decode[2 * j + 1] - self.decode[2 * j]) / top for j, v in enumerate(out)]

    def _kind2(self, x):
        t = x[0] ** self.n if x[0] or self.n else 1
        return [a + t * (b - a) for a, b in zip(self.c0, self.c1)]

    def _kind3(self, x):
        i = sum(x[0] >= b for b in self.bounds)
        edges = [self.domain[0], *self.bounds, self.domain[1]]
        a, b, e0, e1 = edges[i], edges[i + 1], self.encode[2 * i], self.encode[2 * i + 1]
        return self.parts[i](e0 + (x[0] - a) * (e1 - e0) / (b - a) if b > a else e0)

    def _kind4(self, x):
        s = list(x)
        self._run(self.program, s)
        return [float(v) for v in s]

    def _run(self, program, s):
        two = {"add": lambda a, b: a + b, "sub": lambda a, b: a - b, "mul": lambda a, b: a * b, "div": lambda a, b: a / b if b else 0,
               "idiv": lambda a, b: int(a / b) if b else 0, "mod": lambda a, b: math.fmod(a, b) if b else 0, "exp": lambda a, b: a ** b,
               "atan": lambda a, b: math.degrees(math.atan2(a, b)) % 360, "eq": lambda a, b: a == b, "ne": lambda a, b: a != b, "gt": lambda a, b: a > b,
               "ge": lambda a, b: a >= b, "lt": lambda a, b: a < b, "le": lambda a, b: a <= b, "and": lambda a, b: a & b, "or": lambda a, b: a | b,
               "xor": lambda a, b: a ^ b, "bitshift": lambda a, b: a << b if b >= 0 else a >> -b}
        one = {"neg": lambda a: -a, "abs": abs, "ceiling": math.ceil, "floor": math.floor, "round": lambda a: math.floor(a + .5), "truncate": int, "cvi": int, "cvr": float,
               "sqrt": lambda a: math.sqrt(max(a, 0)), "sin": lambda a: math.sin(math.radians(a)), "cos": lambda a: math.cos(math.radians(a)),
               "ln": lambda a: math.log(a) if a > 0 else 0, "log": lambda a: math.log10(a) if a > 0 else 0, "not": lambda a: not a if isinstance(a, bool) else ~a}
        for i, w in enumerate(program):
            if isinstance(w, list):
                continue
            if w in two:
                b, a = s.pop(), s.pop()
                s.append(two[w](a, b))
            elif w in one:
                s.append(one[w](s.pop()))
            elif w == "if":
                if s.pop():
                    self._run(program[i - 1], s)
            elif w == "ifelse":
                self._run(program[i - 2] if s.pop() else program[i - 1], s)
            elif w == "pop":
                s.pop()
            elif w == "exch":
                s[-1], s[-2] = s[-2], s[-1]
            elif w == "dup":
                s.append(s[-1])
            elif w == "copy":
                n = int(s.pop())
                s.extend(s[-n:] if n else [])
            elif w == "index":
                s.append(s[-1 - int(s.pop())])
            elif w == "roll":
                j, n = int(s.pop()), int(s.pop())
                if n:
                    j %= n
                    s[-n:] = s[-j:] + s[-n:-j] if j else s[-n:]
            elif w in ("true", "false"):
                s.append(w == "true")
            else:
                s.append(float(w) if "." in w or "e" in w.lower() else int(w))


class Space:
    """A color space. `paint(values)` gives {"rgb": "#...", ...} with the print colors kept beside it."""

    def __init__(self, obj, named=None):
        import pikepdf
        if isinstance(obj, pikepdf.Name) and named is not None and str(obj) in named:
            obj = named[str(obj)]
        self.base = self.function = None
        name = str(obj[0]) if isinstance(obj, pikepdf.Array) else str(obj)
        self.kind = {"/DeviceGray": "gray", "/CalGray": "gray", "/G": "gray", "/DeviceRGB": "rgb", "/CalRGB": "rgb", "/RGB": "rgb", "/DeviceCMYK": "cmyk", "/CMYK": "cmyk",
                     "/Lab": "lab", "/ICCBased": "icc", "/Separation": "spot", "/DeviceN": "inks", "/NChannel": "inks", "/Indexed": "indexed", "/I": "indexed", "/Pattern": "pattern"}.get(name)
        if self.kind is None:
            raise ValueError(f"unknown color space {name}")
        self.size = {"gray": 1, "rgb": 3, "cmyk": 4, "lab": 3, "spot": 1, "indexed": 1}.get(self.kind, 0)
        if self.kind == "icc":
            self.size = int(obj[1].N)
            self.kind = {1: "gray", 3: "rgb", 4: "cmyk"}[self.size]
            if "/Alternate" in obj[1] and str(obj[1].Alternate) == "/Lab":
                self.kind = "lab"
        if self.kind == "lab":
            self.white = [float(v) for v in obj[1].get("/WhitePoint", [.9642, 1, .8249])] if isinstance(obj[1], pikepdf.Dictionary) else [.9642, 1, .8249]
        elif self.kind in ("spot", "inks"):
            self.names = [str(obj[1])[1:]] if self.kind == "spot" else [str(n)[1:] for n in obj[1]]
            self.size = len(self.names)
            self.base, self.function = Space(obj[2], named), Function(obj[3])
        elif self.kind == "indexed":
            self.base = Space(obj[1], named)
            self.table = bytes(obj[3]) if isinstance(obj[3], pikepdf.String) else obj[3].read_bytes()
        elif self.kind == "pattern" and isinstance(obj, pikepdf.Array) and len(obj) > 1:
            self.base = Space(obj[1], named)

    def first(self):
        """The color before any color is chosen: black, or full ink for spot colors."""
        return {"cmyk": [0, 0, 0, 1], "spot": [1], "inks": [1] * self.size}.get(self.kind, [0] * max(self.size, 1))

    def paint(self, v):
        v = [float(x) for x in v]
        if self.kind == "gray":
            return {"rgb": rgb(v[0], v[0], v[0]), "gray": round(v[0], 4)}
        if self.kind == "rgb":
            return {"rgb": rgb(*v)}
        if self.kind == "cmyk":
            v = [round(min(max(x, 0), 1), 4) for x in v]
            return {"rgb": cmyk_to_rgb(*v), "cmyk": v}
        if self.kind == "lab":
            return {"rgb": lab_to_rgb(*v, self.white)}
        if self.kind == "indexed":
            n = self.base.size
            raw = self.table[int(v[0]) * n:int(v[0]) * n + n].ljust(n, b"\0")
            return self.base.paint([b / 255 for b in raw])
        if self.kind in ("spot", "inks"):
            if set(self.names) == {"None"}:
                return None
            out = self.base.paint(self.function(*v))
            if self.kind == "spot" and self.names[0] != "All" and out:
                full = self.base.paint(self.function(1.0))
                if "cmyk" in full:
                    out = {"rgb": out["rgb"], "cmyk": out.get("cmyk"), "spot": {"name": self.names[0], "tint": round(v[0], 4), "cmyk": full["cmyk"]}}
            return out
        raise ValueError("no plain color")
