"""Sets text: lines, columns, frames, shapes, paths. Gives every glyph its place, and every letter a place for the writing mark.

A text:
  text        the words. "\\n" ends a paragraph, "\\u2028" only a line
  style       how all letters look (LETTER below has the names and the usual values, most as in Photoshop files)
  runs        [{length, style}]: other values for some letters, one after the other. Lengths count like JavaScript (UTF-16)
  paragraph   how all paragraphs look (PARAGRAPH below)
  paragraphs  [{...}]: other values, one entry for each paragraph
  frames      where it stands, one or several that the text flows through. Without: a line that starts at 0, 0
              {width, height, top, columns, gutter, inset}  a box. Without `top` the first baseline is at 0, else the box starts there
              {shape: parts, inset}                      inside a closed shape
              {path: parts, start, end, flip, pathAlign}  along a line. start and end are shares of its length, 0 to 1

Lengths are in any unit, y goes down. Fonts are {key} or {name}, with {axes: {wght: 550}} for variable fonts."""
import math
import re
from functools import lru_cache

from . import fonts, hyphen
from .outline import at, to_svg

LETTER = {
    "font": {"name": "Arial"}, "fontSize": 12, "autoLeading": True, "leading": 14.4, "tracking": 0,
    "autoKerning": True, "optical": False, "kerning": None,  # kerning: thousandths after this letter, instead of the font's own
    "baselineShift": 0, "horizontalScale": 1, "verticalScale": 1, "characterRotation": 0, "fauxBold": False, "fauxItalic": False,
    "fontCaps": 0, "fontBaseline": 0, "shift": 0,  # shift: moves only the letter itself, in thousandths. caps: 1 small, 2 all. baseline: 1 above, 2 below
    "underline": False, "strikethrough": False, "ligatures": True, "dLigatures": False, "contextual": True, "features": {}, "language": "", "noBreak": False,
    "fill": None, "stroke": None, "strokeWidth": None,  # nothing: the color of the object
}
PARAGRAPH = {
    "justification": "left",  # left, center, right, justify-left, justify-center, justify-right, justify-all
    "firstLineIndent": 0, "startIndent": 0, "endIndent": 0, "spaceBefore": 0, "spaceAfter": 0, "autoLeading": 1.2,
    "autoHyphenate": False, "hyphenatedWordSize": 6, "preHyphen": 2, "postHyphen": 2, "consecutiveHyphens": 2, "hyphenateCaps": True,
    "wordSpacing": [.8, 1, 1.33], "letterSpacing": [0, 0, 0], "glyphSpacing": [1, 1, 1], "everyLine": True, "hanging": False, "tabs": 36,
}
SMALL, RAISED, RAISE = .7, .583, .333
HANG = {**dict.fromkeys("\"'“”„‘’‚.,-‐*", 1.), **dict.fromkeys("«»‹›–:;!?", .5), "—": .25}


class Cluster:
    """Letters that stand together, usually one."""
    __slots__ = ("a", "b", "text", "glyphs", "wide", "style", "face", "size", "kind", "cut", "shown", "natural")

    def __init__(self, a, b, text, glyphs, wide, style, face, size, kind):
        self.a, self.b, self.text, self.glyphs, self.wide, self.style, self.face, self.size, self.kind = a, b, text, glyphs, wide, style, face, size, kind
        self.cut, self.shown, self.natural = 0, True, wide  # cut: 1 a line may end after it, 2 with a hyphen


def units(c):
    return 2 if ord(c) > 0xFFFF else 1


def styles_of(text):
    """The full style of each letter. Letters that look the same share one."""
    words, base = text["text"], {**LETTER, **{k: v for k, v in (text.get("style") or {}).items() if v is not None}}
    out, left, runs, now = [], 0, iter(text.get("runs") or []), base
    for c in words:
        while left <= 0:
            run = next(runs, None)
            if run is None:
                now, left = base, math.inf
            else:
                own = run.get("style") or {}
                now, left = ({**base, **own} if own else base), run["length"]
        out.append(now)
        left -= units(c)
    return out, base


def key_of(style):
    """What has to be alike for letters to be shaped together."""
    return repr([style[k] for k in ("font", "fontSize", "optical", "autoKerning", "fontCaps", "fontBaseline", "horizontalScale", "ligatures", "dLigatures", "contextual", "features", "language")])


def shaped(words, styles, start, faces):
    """Clusters of a piece of text without line ends."""
    out, i, keys = [], 0, {}
    look = lambda s: keys.setdefault(id(s), key_of(s))
    while i < len(words):
        j = i + 1
        while j < len(words) and (styles[j] is styles[i] or look(styles[j]) == look(styles[i])):
            j += 1
        out += segment(words[i:j], styles[i:j], start + i, faces)
        i = j
    return out


def segment(words, styles, start, faces):
    s = styles[0]
    face = faces(s["font"], words)
    small = s["fontCaps"] == 1 and "smcp" not in face.features
    if small and any(c.islower() for c in words):  # capitals in a smaller size
        out, i = [], 0
        while i < len(words):
            j, low = i, words[i].islower()
            while j < len(words) and words[j].islower() == low:
                j += 1
            out += run_of(words[i:j].upper() if low else words[i:j], [k for k in range(i, j) for _ in (words[k].upper() if low else "x")], words, styles, start, face, SMALL if low else 1)
            i = j
        return out
    if s["fontCaps"] == 2:
        return run_of("".join(c.upper() for c in words), [k for k, c in enumerate(words) for _ in c.upper()], words, styles, start, face, 1)
    return run_of(words, range(len(words)), words, styles, start, face, 1)


def run_of(shown, index, words, styles, start, face, scale):
    s, n = styles[0], len(shown)
    size = s["fontSize"] * scale * (RAISED if s["fontBaseline"] else 1)
    metric = s["autoKerning"] and not s["optical"]
    loose = any(q["tracking"] for q in styles)
    wanted = [("kern", 0, n, metric), ("liga", 0, n, bool(s["ligatures"]) and not loose), ("clig", 0, n, bool(s["ligatures"]) and not loose), ("dlig", 0, n, bool(s["dLigatures"])), ("calt", 0, n, bool(s["contextual"]))]
    if s["fontCaps"] == 1 and scale == 1 and "smcp" in face.features:
        wanted.append(("smcp", 0, n, True))
    wanted += [(tag, 0, n, int(v)) for tag, v in sorted((s["features"] or {}).items())]
    own = {i for i, k in enumerate(index) if styles[k]["kerning"] is not None or styles[k]["noBreak"] and False}
    wanted += [("kern", i, i + 1, False) for i in own]
    out, last = [], None
    marks = face.shape(shown, tuple(wanted), s["language"] or "")
    firsts = sorted({m[1] for m in marks})
    ends = dict(zip(firsts, firsts[1:] + [n]))
    for glyph, first, wide, dx, dy in marks:
        a, b = index[first], (index[ends[first]] if ends[first] < n else index[-1] + 1)
        if last is not None and last[0] == first:
            c = last[1]
            c.glyphs.append((glyph, c.wide + dx * size, dy * size))
            c.wide += wide * size
            continue
        st, text = styles[a], words[a:max(b, a + 1)]
        c = Cluster(start + a, start + max(b, a + 1), text, [(glyph, dx * size, dy * size)], wide * size, st, face, size, "tab" if text == "\t" else "space" if text.isspace() and text not in "\u00a0\u202f" else "")
        out.append(c)
        last = (first, c)
    if s["optical"] and s["autoKerning"]:
        for one, two in zip(out, out[1:]):
            if one.style["kerning"] is None and not one.kind and not two.kind:
                one.wide += optical(face, one.glyphs[-1][0], two.glyphs[0][0]) * size
    for c in out:
        c.wide *= s["horizontalScale"]
        c.wide += ((c.style["kerning"] or 0) + c.style["tracking"]) * c.style["fontSize"] * s["horizontalScale"] / 1000
        c.natural = c.wide
    return out


# ---- kerning by the shape of the letters

LEVELS = 24


@lru_cache(maxsize=4000)
def sides(face, glyph):
    """How far the outline is from the left and the right end of the glyph, at several heights."""
    wide = face.advance(glyph)
    left, right = [None] * LEVELS, [None] * LEVELS
    low, high = -.25, .75
    for part in face.outline(glyph):
        p = part["p"]
        for a, b in zip(p, p[1:] + p[:1]):
            for k in range(9):
                t, s = k / 8, 1 - k / 8
                x = s ** 3 * a[0] + 3 * s * s * t * a[4] + 3 * s * t * t * b[2] + t ** 3 * b[0]
                y = s ** 3 * a[1] + 3 * s * s * t * a[5] + 3 * s * t * t * b[3] + t ** 3 * b[1]
                n = int((y - low) / (high - low) * LEVELS)
                if 0 <= n < LEVELS:
                    left[n] = x if left[n] is None else min(left[n], x)
                    right[n] = wide - x if right[n] is None else min(right[n], wide - x)
    return left, right


def room(face, one, two):
    """The mean distance between two glyphs, where far parts count only up to a limit."""
    a, b = sides(face, one)[1], sides(face, two)[0]
    limit = .28
    gaps = [min(limit, (x if x is not None else limit) + (y if y is not None else limit)) for x, y in zip(a, b) if x is not None or y is not None]
    return sum(gaps) / len(gaps) if gaps else None


@lru_cache(maxsize=60)
def usual_room(face):
    pairs = [room(face, a[0][0], b[0][0]) for a, b in ((face.shape(x), face.shape(y)) for x, y in ("nn", "no", "oo", "HH", "HO")) if a and b]
    pairs = [p for p in pairs if p is not None]
    return sum(pairs) / len(pairs) if pairs else 0


@lru_cache(maxsize=20000)
def optical(face, one, two):
    gap = room(face, one, two)
    return 0 if gap is None else max(-.16, min(.06, (usual_room(face) - gap) * .9))


# ---- lines

class Line:
    __slots__ = ("a", "b", "end", "hyphen", "frame", "x", "y", "wide", "para", "last", "up", "low", "column", "curve", "first")

    def __init__(self, a, b, end, hyphen, para, last, first):
        self.a, self.b, self.end, self.hyphen, self.para, self.last, self.first = a, b, end, hyphen, para, last, first  # clusters a to b, without the spaces at the end up to `end`
        self.frame = self.x = self.y = self.wide = self.up = self.low = self.column = 0
        self.curve = None


def cuts(clusters, para):
    """Marks where lines may end."""
    word = []

    def divide():
        text = "".join(c.text for c in word)
        plain = re.sub(r"^\W+|\W+$", "", text)
        if para["autoHyphenate"] and len(plain) >= para["hyphenatedWordSize"] and plain.isalpha() | bool(re.fullmatch(r"[^\W\d_]+(['’][^\W\d_]+)*", plain)) and (para["hyphenateCaps"] or not plain[0].isupper()):
            skip = text.index(plain[0])
            spots = {skip + p for p in hyphen.places(plain, word[0].style["language"] or guess(plain), para["preHyphen"], para["postHyphen"])}
            n = 0
            for c in word:
                n += len(c.text)
                if n in spots and not c.style["noBreak"]:
                    c.cut = 2
        word.clear()

    for c in clusters:
        if c.kind:
            divide()
            c.cut = 1
        elif c.text[-1] in "-‐–—/" or c.text == "\u200b":
            divide()
            c.cut = 0 if c.style["noBreak"] else 1
        elif c.text == "\u00ad":  # a hyphen that shows only at the end of a line
            divide()
            c.cut, c.shown, c.wide, c.natural = 2, False, 0, 0
        else:
            word.append(c)
    divide()


def guess(word):
    """The language of a word that has none. Portuguese has letters of its own only sometimes, so the app should say it."""
    return "uk" if re.search(r"[Ѐ-ӿ]", word) else "pt" if re.search(r"[ãõçáéíóúâêô]", word.lower()) else "en"


def dash(cluster, faces):
    """The hyphen of a divided word."""
    made = run_of("-", [0], "-", [cluster.style], cluster.b, cluster.face, 1) if cluster.face.has("-") else []
    for c in made:
        c.a = c.b = cluster.b
    return made


def trimmed(clusters, a, b):
    while b > a and clusters[b - 1].kind == "space":
        b -= 1
    return b


def natural(clusters, a, b, para, hyphened, faces, x=0.):
    b = trimmed(clusters, a, b)
    if any(c.kind == "tab" for c in clusters[a:b]):
        start = x
        for c in clusters[a:b]:
            if c.kind == "tab":
                c.wide = c.natural = para["tabs"] - x % para["tabs"] or para["tabs"]
            x += c.natural
        wide = x - start
    else:
        wide = sum(c.natural for c in clusters[a:b])
    if hyphened:
        wide += sum(c.wide for c in dash(clusters[b - 1], faces))
    elif b > a:
        wide -= clusters[b - 1].style["tracking"] * clusters[b - 1].style["fontSize"] / 1000
    if para["hanging"] and b > a:
        wide -= hang(clusters[a], True) + (HANG["-"] * dash(clusters[b - 1], faces)[0].wide if hyphened and dash(clusters[b - 1], faces) else hang(clusters[b - 1], False))
    return wide


def hang(c, start):
    return HANG.get(c.text, 0) * c.wide * (1 if not start or c.text not in ".,:;!?-" else 0)


def indent(para, first):
    return para["startIndent"] + (para["firstLineIndent"] if first else 0)


def fill(clusters, a, wide, para, first, faces):
    """The end of a line that starts at a: as many words as fit."""
    space, best, used = wide - indent(para, first) - para["endIndent"], None, 0.
    limit = space * (1 + 1e-6) + 1e-6
    just = para["justification"].startswith("justify")
    for i in range(a, len(clusters)):
        c = clusters[i]
        used += c.natural
        if c.cut or i == len(clusters) - 1:
            w = natural(clusters, a, i + 1, para, c.cut == 2, faces, indent(para, first))
            give = (1 - para["wordSpacing"][0]) * sum(q.natural for q in clusters[a:trimmed(clusters, a, i + 1)] if q.kind == "space") * .35 if just else 0
            if w <= limit + give:
                best = i + 1
            elif best is not None and w > limit * 1.5:
                break
            elif best is None:
                break
        elif used > limit * 2 and best is not None:
            break
    if best is None:  # a word longer than the line is broken anywhere
        used, best = 0., a + 1
        for i in range(a, len(clusters)):
            used += clusters[i].natural
            if used > limit:
                break
            best = i + 1
        return best, False
    end = best
    while end < len(clusters) and clusters[end].kind == "space":
        end += 1
    return end, clusters[best - 1].cut == 2 and end == best and best < len(clusters)


def balance(clusters, wide, para, faces):
    """All line ends of a paragraph at once, so that the lines are filled evenly.
    Donald E. Knuth and Michael F. Plass, "Breaking Paragraphs into Lines", Software: Practice and Experience, 1981."""
    n, just = len(clusters), para["justification"].startswith("justify")
    total, spaces = [0.], [0.]
    for c in clusters:
        total.append(total[-1] + c.natural)
        spaces.append(spaces[-1] + (c.natural if c.kind == "space" else 0))
    stops = [i + 1 for i, c in enumerate(clusters) if c.cut and (i + 1 == n or clusters[i + 1].kind != "space")]
    if not stops or stops[-1] != n:
        stops.append(n)
    least, _, most = para["wordSpacing"]
    best = {0: (0., None, 0, False)}  # place: (cost, from, hyphens in a row, hyphen)
    live = [0]
    for stop in stops:
        end = trimmed(clusters, 0, stop)
        hyph = stop < n and clusters[stop - 1].cut == 2
        found, away = None, []
        for a in live:
            if a >= stop:
                continue
            space = wide - indent(para, a == 0) - para["endIndent"]
            e = max(end, a)
            rough = total[e] - total[a]
            gaps = spaces[e] - spaces[a]
            if rough - gaps * (1 - least) * (1 if just else 0) > space * 1.02 + 2:
                away.append(a)
                continue
            w = natural(clusters, a, stop, para, hyph, faces, indent(para, a == 0))
            free, last = space - w, stop == n
            if free < -1e-6 and (not just or -free > gaps * (1 - least)):
                continue
            if free >= 0:
                ratio = 0 if last else free / max(gaps * (most - 1), space * .02) if just else free / max(space * .3, 1e-6)
            else:
                ratio = -free / max(gaps * (1 - least), 1e-6)
            row = best[a][2] + 1 if hyph else 0
            if row > para["consecutiveHyphens"] > 0:
                continue
            cost = best[a][0] + (1 + 100 * min(ratio, 12) ** 3) ** 2 + (hyph and 3000 + 4000 * (row > 1)) + (last and a and (w < space * .12) * 2500 + best[a][3] * 9000)
            if found is None or cost < found[0]:
                found = (cost, a, row, hyph)
        live = [a for a in live if a not in away]
        if found:
            best[stop] = found
            live.append(stop)
        elif not live:
            return None
    if n not in best:
        return None
    out, at_ = [], n
    while at_:
        out.append((at_, best[at_][3]))
        at_ = best[at_][1]
    return out[::-1]


def spread(clusters, line, para, wide, faces):
    """Fills a line of justified text: first the spaces, then the letters, then the letter shapes, as far as each may go."""
    part = clusters[line.a:line.b]
    now = natural(clusters, line.a, line.b, para, line.hyphen, faces)
    free = wide - now
    gaps = [c for c in part if c.kind == "space"]
    if not gaps and para["justification"] != "justify-all" or abs(free) < 1e-9:
        return now, 1
    width, narrow = sum(c.natural for c in gaps), free < 0
    step = lambda k, options: (options[2] - options[1]) if not narrow else (options[0] - options[1])
    use = lambda most: (min(free, most) if not narrow else max(free, most))
    more = use(width * step(0, para["wordSpacing"]))
    for c in gaps:
        c.wide = c.natural * (1 + more / width) if width else c.natural
    free -= more
    letters = 0
    if part[:-1]:
        letters = use(sum(c.size for c in part[:-1]) * step(0, para["letterSpacing"]))
        each = letters / sum(c.size for c in part[:-1])
        for c in part[:-1]:
            c.wide += each * c.size
        free -= letters
    scale = 1.
    solid = sum(c.wide for c in part)
    shapes = use(solid * step(0, para["glyphSpacing"])) if solid else 0
    if abs(shapes) > 1e-9:
        scale = 1 + shapes / solid
        for c in part:
            c.wide *= scale
        free -= shapes
    if abs(free) > 1e-9:  # nothing else is left
        if gaps:
            for c in gaps:
                c.wide += free / len(gaps)
        elif len(part) > 1:
            for c in part[:-1]:
                c.wide += free / (len(part) - 1)
    return wide, scale


# ---- frames

def flat(parts, step=16):
    out = []
    for s in parts:
        p, line = s["p"], []
        pairs = list(zip(p, p[1:] + (p[:1] if s.get("closed") else [])))
        for a, b in pairs:
            straight = a[4:6] == a[:2] and b[2:4] == b[:2]
            for k in range(1 if straight else step):
                t = k / step
                u = 1 - t
                line.append((u ** 3 * a[0] + 3 * u * u * t * a[4] + 3 * u * t * t * b[2] + t ** 3 * b[0], u ** 3 * a[1] + 3 * u * u * t * a[5] + 3 * u * t * t * b[3] + t ** 3 * b[1]))
        if not s.get("closed") and p:
            line.append(tuple(p[-1][:2]))
        out.append(line)
    return out


def inside(rings, y0, y1, inset):
    """The free pieces of a band across a shape: [(x0, x1)]."""
    free = None
    count = 5
    for k in range(count):
        y = y0 + (y1 - y0) * k / (count - 1) + 1e-4
        xs = []
        for ring in rings:
            for (x, v), (x2, v2) in zip(ring, ring[1:] + ring[:1]):
                if (v > y) != (v2 > y):
                    xs.append(x + (y - v) * (x2 - x) / (v2 - v))
        xs.sort()
        here = [(a + inset, b - inset) for a, b in zip(xs[::2], xs[1::2]) if b - a > 2 * inset]
        free = here if free is None else [(max(a, c), min(b, d)) for a, b in free for c, d in here if min(b, d) > max(a, c)]
        if not free:
            return []
    return free


class Region:
    """A column, or a shape, that takes lines from top to bottom."""

    def __init__(self, frame, number, column, x, wide, top, bottom, rings=None, inset=0):
        self.frame, self.number, self.column, self.x, self.wide, self.top, self.bottom, self.rings, self.inset = frame, number, column, x, wide, top, bottom, rings, inset


def regions(frames):
    out = []
    for n, f in enumerate(frames):
        inset = f.get("inset") or 0
        if f.get("shape"):
            rings = [r for r in flat(f["shape"]) if len(r) > 2]
            ys = [y for r in rings for _, y in r] or [0]
            xs = [x for r in rings for x, _ in r] or [0]
            out.append(Region(f, n, 0, min(xs), max(xs) - min(xs), min(ys) + inset, max(ys) - inset, rings, inset))
        else:
            columns, gutter = max(1, int(f.get("columns") or 1)), f.get("gutter") or 0
            wide = (f["width"] - 2 * inset - gutter * (columns - 1)) / columns if f.get("width") else None
            top = None if f.get("top") is None else f["top"] + inset
            bottom = (top if top is not None else 0) + f["height"] - (2 * inset if top is not None else 0) if f.get("height") else math.inf
            for c in range(columns):
                out.append(Region(f, n, c, inset + c * ((wide or 0) + gutter), wide, top, bottom))
    return out


def measures(clusters, line, para):
    """(distance to the line before, ascent, descent)"""
    part = clusters[line.a:max(line.end, line.a + 1)] or clusters[-1:]
    leading = max((c.style["fontSize"] * para["autoLeading"] if c.style["autoLeading"] else c.style["leading"]) for c in part)
    return leading, max(c.face.ascent * c.style["fontSize"] for c in part), max(c.face.descent * c.style["fontSize"] for c in part)


class Track:
    """A line that text runs along."""

    def __init__(self, frame):
        part = frame["path"][0]
        ring = flat([part], 24)[0]
        if part.get("closed"):
            ring.append(ring[0])
        if frame.get("flip"):
            ring.reverse()
        self.p, self.s, self.closed = ring, [0.], bool(part.get("closed"))
        for a, b in zip(ring, ring[1:]):
            self.s.append(self.s[-1] + math.dist(a, b))
        self.long = self.s[-1]

    def at(self, s):
        from bisect import bisect_right
        if self.closed and self.long:
            s %= self.long
        i = min(max(bisect_right(self.s, s) - 1, 0), len(self.p) - 2)
        while i > 0 and self.s[i + 1] == self.s[i]:
            i -= 1
        (x, y), (u, v) = self.p[i], self.p[i + 1]
        d = (self.s[i + 1] - self.s[i]) or 1
        t = (s - self.s[i]) / d
        return x + (u - x) * t, y + (v - y) * t, math.atan2(v - y, u - x)


# ---- everything together

def layout(text, faces=fonts.usual_face):
    """{glyphs, bars, lines, box, rest, frames, faces, styles}
    glyphs  [{face, glyph, m, text, style, letter}]: m brings the outline (y up, size 1) to its place. face and style are numbers in the lists
    bars    [{p: four corners, style}]: underlines and strikethrough
    lines   [{frame, y, up, low, a, x}] or, along a path, {spots: [[x, y, angle]]}: x has a place for each letter from a on
    rest    the number of the first letter that has no room, or None"""
    words = text["text"]
    styles, base = styles_of(text)
    frames = text.get("frames") or [{}]
    whole = {**PARAGRAPH, **{k: v for k, v in (text.get("paragraph") or {}).items() if v is not None}}
    own = text.get("paragraphs") or []
    offset = [0]
    for c in words:
        offset.append(offset[-1] + units(c))
    if frames[0].get("path"):
        return along(words, styles, base, frames[0], {**whole, **((own[0] if own else None) or {})}, faces, offset)
    spots = regions(frames)
    same = all(r.rings is None for r in spots) and len({r.wide for r in spots}) == 1
    clusters, lines, start = [], [], 0
    state = {"r": 0, "y": None, "rest": None, "slots": []}
    for number, paragraph in enumerate(words.split("\n")):
        para = {**whole, **{k: v for k, v in ((own[number] if number < len(own) else None) or {}).items() if v is not None}}
        begin, at_ = True, start
        pieces_ = paragraph.split("\u2028")
        for k, piece in enumerate(pieces_):
            part = shaped(piece, styles[at_:at_ + len(piece)], at_, faces)
            cuts(part, para)
            tail = styles[min(at_ + len(piece), len(styles) - 1)] if styles else base
            place(part, para, spots, same, lines, state, begin, k == len(pieces_) - 1, tail, faces, at_, at_ + len(piece))
            clusters += part
            at_ += len(piece) + 1
            begin = False
        start += len(paragraph) + 1
        if state["y"] is not None:
            state["y"] += para["spaceAfter"]
    return collect(lines, styles, base, spots, state["rest"], frames, faces, offset, words)


def place(part, para, spots, same, lines, state, begin, last, tail, faces, first_letter, end_letter):
    """Breaks one paragraph and gives its lines their height."""
    a, first, plan = 0, begin, None
    wide = spots[0].wide
    if same and wide is not None and para["everyLine"] and part and not any(c.kind == "tab" for c in part):
        plan = balance(part, wide, para, faces)
    empty = not part
    if empty:
        face = faces(tail["font"], "")
        part_ = [Cluster(first_letter, first_letter, "", [], 0., tail, face, tail["fontSize"], "space")]
    else:
        part_ = part
    while a < len(part_):
        if state["r"] >= len(spots):
            if state["rest"] is None:
                state["rest"] = part_[a].a
            return
        region = spots[state["r"]]
        if region.wide is None:
            b, hyph = len(part_), False
        elif region.rings is None:
            if plan is not None:
                b, hyph = plan.pop(0)
            else:
                b, hyph = fill(part_, a, region.wide, para, first, faces)
        else:
            b, hyph = a + 1, False
        line = Line(a, trimmed(part_, a, b), b, hyph, para, last and b >= len(part_), first)
        lead, up, low = measures(part_, line, para)
        before = para["spaceBefore"] if first and begin else 0
        y = y0 = state["y"]
        fresh_ = y is None
        if region.rings is None:
            y = (0 if region.top is None else region.top + up) if fresh_ else y + lead + before
            if y + low * .9 > region.bottom + 1e-6 and region.bottom < math.inf:
                state["r"] += 1
                state["y"] = None
                if plan is not None:
                    plan.insert(0, (b, hyph))
                if state["r"] >= len(spots):
                    if state["rest"] is None:
                        state["rest"] = part_[a].a
                    return
                continue
            line.x, line.wide = region.x, region.wide
        else:
            for _ in range(4):  # how high a line is shows only once it is known which words stand in it
                beside = bool(state["slots"])
                if beside:
                    y, (x0, x1) = state["y"], state["slots"].pop(0)
                else:
                    y = region.top + up if fresh_ else y0 + lead + before
                    free = []
                    while y + low <= region.bottom + 1e-6:
                        free = [s for s in inside(region.rings, y - up, y + low, region.inset) if s[1] - s[0] > max(1.6 * part_[a].size, indent(para, first) + para["endIndent"])]
                        if free:
                            break
                        y += lead * .25
                    if not free:
                        break
                    x0, x1 = free[0]
                b, hyph = fill(part_, a, x1 - x0, para, first, faces)
                line = Line(a, trimmed(part_, a, b), b, hyph, para, last and b >= len(part_), first)
                line.x, line.wide = x0, x1 - x0
                now = tuple(map(max, measures(part_, line, para), (lead, up, low)))
                if beside or now == (lead, up, low):
                    break
                lead, up, low = now
            if not beside:
                if not free:
                    state["r"] += 1
                    state["y"] = None
                    continue
                state["slots"] = free[1:]
            if b >= len(part_):
                state["slots"] = []
        line.y, line.up, line.low, line.frame, line.column = y, up, low, region.number, region.column
        state["y"] = y
        lines.append((line, part_, first_letter, end_letter))
        a, first = b, False


def share_of(kind):
    return {"center": .5, "right": 1, "justify-center": .5, "justify-right": 1}.get(kind, 0)


def set_line(line, clusters, faces):
    """The x of every cluster of a line, and the clusters that are shown."""
    para, kind = line.para, line.para["justification"]
    part, extra = clusters[line.a:line.b], dash(clusters[line.b - 1], faces) if line.hyphen else []
    left, scale = line.x + indent(para, line.first), 1
    if line.wide is not None:
        space = line.wide - indent(para, line.first) - para["endIndent"]
        now = natural(clusters, line.a, line.b, para, line.hyphen, faces, indent(para, line.first))
        full = kind.startswith("justify") and (not line.last or kind == "justify-all") and part
        if full or kind.startswith("justify") and now > space:
            now, scale = spread(clusters, line, para, space, faces)
        left += (space - now) * (0 if full else share_of(kind))
    elif kind != "left":
        left -= natural(clusters, line.a, line.b, para, line.hyphen, faces) * share_of(kind)
    if para["hanging"] and part:
        left -= hang(part[0], True)
    out, x = [], left
    for c in (*part, *extra):
        out.append((x, c, scale))
        x += c.wide
    return out, x


def collect(lines, styles, base, spots, rest, frames, faces, offset, words):
    out = Sheet(styles, offset)
    for line, clusters, first, end in lines:
        shown, x = set_line(line, clusters, faces)
        for at_, c, scale in shown:
            out.add(c, at_, line.y, scale, line.frame)
        out.bars_of(shown, x, line.y, line.frame)
        stops = []
        for at_, c, _ in shown:
            if c.b > c.a:
                stops += [at_ + c.wide * k / (c.b - c.a) for k in range(c.b - c.a) for _ in range(units(words[c.a + k]))]
        for c in clusters[line.b:line.end]:
            stops += [x] * (offset[c.b] - offset[c.a])
        a = offset[clusters[line.a].a]
        ends = line.end >= len(clusters)
        if ends:
            stops.append(x)
        out.lines.append({"frame": line.frame, "y": round(line.y, 3), "up": round(line.up, 3), "low": round(line.low, 3), "a": a, "x": [round(v, 3) for v in stops]})
    out.rest = None if rest is None else offset[rest]
    boxes = []
    for n, f in enumerate(frames):
        own = [q for q in out.lines if q["frame"] == n]
        xs = [v for q in own for v in q["x"]] or [0]
        ys = [v for q in own for v in (q["y"] - q["up"], q["y"] + q["low"])] or [-base["fontSize"], base["fontSize"] * .3]
        x0, y0, x1, y1 = min(xs), min(ys), max(xs), max(ys)
        if f.get("shape"):
            r = next(r for r in spots if r.number == n)
            x0, y0, x1, y1 = r.x, r.top - r.inset, r.x + r.wide, r.bottom + r.inset
        elif f.get("width"):
            top = f.get("top")
            x0, x1 = min(x0, 0), max(x1, f["width"])
            y0, y1 = (y0 if top is None else top), (y1 if not f.get("height") else (top or 0) + f["height"])
        boxes.append([round(v, 3) for v in (x0, y0, x1, y1)])
    return out.done(boxes)


def along(words, styles, base, frame, para, faces, offset):
    """One line along a path. Each letter stands upright on the line at its middle."""
    out, track = Sheet(styles, offset), Track(frame)
    flat_words = words.replace("\n", " ").replace("\u2028", " ")
    clusters = shaped(flat_words, styles, 0, faces)
    a, b = (frame.get("start") or 0) * track.long, (1 if frame.get("end") is None else frame["end"]) * track.long
    if b <= a and track.closed:
        b += track.long
    wide = sum(c.wide for c in clusters)
    kind = para["justification"]
    if kind.startswith("justify") and clusters and wide < b - a:
        more = (b - a - wide) / max(len(clusters) - (0 if track.closed else 1), 1)
        for c in clusters:
            c.wide += more
        wide = b - a
    s = a + max(0, b - a - wide) * share_of(kind if not kind.startswith("justify") else "left")
    stops, rest, up, low = [], None, base["fontSize"] * .8, base["fontSize"] * .2
    for c in clusters:
        up, low = max(up, c.face.ascent * c.size), max(low, c.face.descent * c.size)
    lift = {"center": (up - low) / 2, "ascender": up, "descender": -low}.get(frame.get("pathAlign"), 0)
    for c in clusters:
        if s + (0 if c.kind else c.wide) > b + 1e-6:
            rest = c.a
            break
        x, y, turn = track.at(s + c.wide / 2)
        if not track.long:
            break
        cos, sin = math.cos(turn), math.sin(turn)
        m = (cos, sin, -sin, cos, x - cos * c.wide / 2 - sin * lift, y - sin * c.wide / 2 + cos * lift)
        out.add(c, 0, 0, 1, 0, m)
        out.bars_of([(0, c, 1)], c.wide, 0, 0, m)
        for k in range(c.b - c.a):
            q = at(m, c.wide * k / (c.b - c.a), 0)
            stops += [[round(q[0], 3), round(q[1], 3), round(turn, 5)]] * units(words[c.a + k])
        s += c.wide
        after = (*at(m, c.wide, 0), turn)
    else:
        if clusters:
            stops.append([round(v, 5) for v in after])
    if not clusters or not stops:
        x, y, turn = track.at(s)
        stops = [[round(x - math.sin(turn) * lift, 3), round(y + math.cos(turn) * lift, 3), round(turn, 5)]]
    out.lines.append({"frame": 0, "y": 0, "up": round(up, 3), "low": round(low, 3), "a": 0, "spots": stops})
    out.rest = None if rest is None else offset[rest]
    xs, ys = [p[0] for p in track.p], [p[1] for p in track.p]
    return out.done([[round(v, 3) for v in (min(xs) - up, min(ys) - up, max(xs) + up, max(ys) + up)]])


class Sheet:
    """Collects the result."""

    def __init__(self, styles, offset):
        self.glyphs, self.bars, self.lines, self.rest, self.offset = [], [], [], None, offset
        self.faces, self.looks, self.look_of = [], [], {}

    def look(self, s):
        if id(s) not in self.look_of:
            own = {k: s[k] for k in ("fill", "stroke", "strokeWidth", "fauxBold", "fontSize")}
            if own not in self.looks:
                self.looks.append(own)
            self.look_of[id(s)] = self.looks.index(own)
        return self.look_of[id(s)]

    def add(self, c, x, y, scale=1, frame=0, m=None):
        if not c.shown or c.kind == "tab":
            return
        s = c.style
        if c.face not in self.faces:
            self.faces.append(c.face)
        n, look = self.faces.index(c.face), self.look(s)
        wide, high = s["horizontalScale"] * scale, s["verticalScale"]
        y -= s["baselineShift"] + {1: RAISE, 2: -RAISE}.get(s["fontBaseline"], 0) * s["fontSize"]
        turn, slant = -math.radians(s["characterRotation"]), .21 if s["fauxItalic"] else 0
        for i, (glyph, dx, dy) in enumerate(c.glyphs):
            q = (c.size * wide, 0, slant * c.size * high, -c.size * high, dx * wide, -dy * high)
            if turn:
                mid, cos, sin = c.wide / 2, math.cos(turn), math.sin(turn)
                r = (cos, sin, -sin, cos, mid - cos * mid, -sin * mid)
                q = times(q, r)
            q = (*q[:4], q[4] + x + s["shift"] * s["fontSize"] / 1000, q[5] + y)
            if m:
                q = times(q, m)
            self.glyphs.append({"face": n, "glyph": glyph, "m": q, "text": "" if i else c.text.upper() if s["fontCaps"] else c.text, "style": look, "letter": self.offset[c.a], "frame": frame, "space": c.kind == "space"})

    def bars_of(self, shown, end, y, frame, m=None):
        for name in ("underline", "strikethrough"):
            run = None
            for x, c, _ in [*shown, (end, None, 1)]:
                want = c is not None and c.style[name] and (c.style["fontSize"], c.face, self.look(c.style), c.style["baselineShift"])
                if run and run[1] != want:
                    x0, (size, face, look, shift), style = run
                    mid, half = y - shift - (face.under if name == "underline" else face.x_height * .55) * size, face.thick * size / 2
                    corners = [(x0, mid - half), (x, mid - half), (x, mid + half), (x0, mid + half)]
                    self.bars.append({"p": [at(m, *q) if m else q for q in corners], "style": look, "frame": frame})
                    run = None
                if want and not run:
                    run = (x, want, c.style)

    def done(self, boxes):
        return {"glyphs": self.glyphs, "bars": self.bars, "lines": self.lines, "boxes": boxes, "rest": self.rest, "faces": self.faces, "styles": self.looks}


def times(m, n):
    return (m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3], m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5])


def pieces(out, frame=None):
    """The outlines by look: [{parts, style}]. Letters that look alike and follow each other are one piece."""
    made = []

    def into(style):
        if not made or made[-1]["style"] != style:
            made.append({"parts": [], "style": style})
        return made[-1]["parts"]

    for g in out["glyphs"]:
        if (frame is None or g["frame"] == frame) and not g["space"]:
            m = g["m"]
            into(g["style"]).extend({"closed": True, "p": [[v for i in (0, 2, 4) for v in at(m, a[i], a[i + 1])] for a in p["p"]]} for p in out["faces"][g["face"]].outline(g["glyph"]))
    for b in out["bars"]:
        if frame is None or b["frame"] == frame:
            parts = into(b["style"])  # turns the same way as the letters, or the two would cancel each other
            turn = sum(one[0] * two[1] - two[0] * one[1] for p in parts for one, two in zip(p["p"], p["p"][1:] + p["p"][:1]))
            parts.append({"closed": True, "p": [[*q] * 3 for q in (b["p"] if turn >= 0 else b["p"][::-1])]})
    return made


def outlines(text, faces=fonts.usual_face):
    """All letters as closed paths: [{closed, p: [[x, y, inX, inY, outX, outY], ...]}]. Fill them with the rule "nonzero"."""
    return [p for piece in pieces(layout(text, faces)) for p in piece["parts"]]


def svg(parts):
    return to_svg(parts)
