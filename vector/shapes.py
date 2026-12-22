"""Points, matrices, and outlines shared by reading, writing, and text.

A shape is a list of parts. A part is {"closed": bool, "p": [[x, y, inX, inY, outX, outY], ...]}: anchors with their two
handles, in points, y downward. A matrix is [a, b, c, d, e, f], as in PDF and SVG.
"""
import math

ONE = (1, 0, 0, 1, 0, 0)


def mul(m, n):
    """First m, then n."""
    return (m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
            m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5])


def inverse(m):
    det = m[0] * m[3] - m[1] * m[2]
    if abs(det) < 1e-12:
        return None
    return (m[3] / det, -m[1] / det, -m[2] / det, m[0] / det, (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det)


def at(m, x, y):
    return m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]


def scale_of(m):
    return math.sqrt(abs(m[0] * m[3] - m[1] * m[2]))


def tidy(values, digits=3):
    return [int(v) if v == int(v) else v for v in (round(float(v), digits) for v in values)]


def moved(parts, m):
    return [{"closed": s["closed"], "p": [tidy((*at(m, a[0], a[1]), *at(m, a[2], a[3]), *at(m, a[4], a[5]))) for a in s["p"]]} for s in parts]


def box_of(parts):
    """A box that surely holds the shape: curves never leave their anchors and handles."""
    xs = [v for s in parts for a in s["p"] for v in a[::2]]
    ys = [v for s in parts for a in s["p"] for v in a[1::2]]
    return (min(xs), min(ys), max(xs), max(ys)) if xs else None


def rect(x, y, w, h):
    return {"closed": True, "p": [[px, py] * 3 for px, py in ((x, y), (x + w, y), (x + w, y + h), (x, y + h))]}


def is_rect(parts):
    """The box of a shape that is one upright rectangle, or None."""
    if len(parts) != 1:
        return None
    p = parts[0]["p"]
    if len(p) == 5 and math.dist(p[0][:2], p[4][:2]) < .01:
        p = p[:4]
    if len(p) != 4 or any(abs(a[i] - a[i % 2]) > .01 for a in p for i in range(2, 6)):
        return None
    for i in range(4):
        q = p[(i + 1) % 4]
        if min(abs(p[i][0] - q[0]), abs(p[i][1] - q[1])) > .01:
            return None
    return box_of(parts)


class Pen:
    """Collects an outline. Also accepts the drawing calls of fontTools, with their quadratic curves."""

    def __init__(self, m=ONE):
        self.m, self.parts, self.here = m, [], (0, 0)

    def _add(self, x, y):
        self.here = (x, y)
        x, y = at(self.m, x, y)
        self.parts[-1]["p"].append([x, y, x, y, x, y])

    def moveTo(self, p):
        self.parts.append({"closed": False, "p": []})
        self._add(*p)

    def lineTo(self, p):
        self._again()
        self._add(*p)

    def _again(self):
        """After a closed part, drawing goes on from its first point."""
        if self.parts and self.parts[-1]["closed"]:
            x, y = self.parts[-1]["p"][0][:2]
            self.parts.append({"closed": False, "p": [[x, y] * 3]})
        elif not self.parts:
            self.moveTo(self.here)

    def curveTo(self, *points):
        if len(points) != 3:
            from fontTools.pens.basePen import decomposeSuperBezierSegment
            for piece in decomposeSuperBezierSegment(points):
                self.curveTo(*piece)
            return
        self._again()
        one, two, end = points
        self.parts[-1]["p"][-1][4:6] = at(self.m, *one)
        self._add(*end)
        self.parts[-1]["p"][-1][2:4] = at(self.m, *two)

    def qCurveTo(self, *points):
        from fontTools.pens.basePen import decomposeQuadraticSegment
        if points[-1] is None:  # a TrueType outline without any point on the curve
            first = ((points[-2][0] + points[0][0]) / 2, (points[-2][1] + points[0][1]) / 2)
            self.moveTo(first)
            points = points[:-1] + (first,)
        for q, end in decomposeQuadraticSegment(points):
            (x, y) = self.here
            self.curveTo((x + (q[0] - x) * 2 / 3, y + (q[1] - y) * 2 / 3), (end[0] + (q[0] - end[0]) * 2 / 3, end[1] + (q[1] - end[1]) * 2 / 3), end)

    def closePath(self):
        if not self.parts:
            return
        part = self.parts[-1]
        p = part["p"]
        part["closed"] = True
        if len(p) > 1 and math.dist(p[0][:2], p[-1][:2]) < 1e-3:  # the last point only repeats the first
            p[0][2:4] = p[-1][2:4]
            p.pop()

    def endPath(self):
        pass

    def addComponent(self, name, m):
        raise ValueError(name)


def to_svg(parts, digits=3):
    out = []
    n = lambda *v: " ".join(f"{x:g}" for x in tidy(v, digits))
    for s in parts:
        p = s["p"]
        if not p:
            continue
        out.append("M" + n(*p[0][:2]))
        for a, b in zip(p, p[1:] + p[:1] if s["closed"] else p[1:]):
            straight = a[4:6] == a[:2] and b[2:4] == b[:2]
            if not (straight and s["closed"] and b is p[0]):
                out.append("L" + n(*b[:2]) if straight else "C" + n(*a[4:6], *b[2:4], *b[:2]))
        if s["closed"]:
            out.append("Z")
    return "".join(out)
