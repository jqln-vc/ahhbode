"""Points of outlines. A part is {"closed": bool, "p": [[x, y, inX, inY, outX, outY], ...]}: anchors with their two handles."""
import math

ONE = (1, 0, 0, 1, 0, 0)


def at(m, x, y):
    return m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]


def tidy(values, digits=3):
    return [int(v) if v == int(v) else v for v in (round(float(v), digits) for v in values)]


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
