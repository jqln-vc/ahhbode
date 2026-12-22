"""Combining shapes, outlines of lines, and SVG paths."""
import re

import pathops

from shapes import Pen

WAYS = {"unite": pathops.PathOp.UNION, "minus": pathops.PathOp.DIFFERENCE, "intersect": pathops.PathOp.INTERSECTION, "exclude": pathops.PathOp.XOR}


CAPS = {"butt": pathops.LineCap.BUTT_CAP, "round": pathops.LineCap.ROUND_CAP, "square": pathops.LineCap.SQUARE_CAP}
JOINS = {"miter": pathops.LineJoin.MITER_JOIN, "round": pathops.LineJoin.ROUND_JOIN, "bevel": pathops.LineJoin.BEVEL_JOIN}


def to_path(parts, rule, whole=True):
    """`whole` closes every part, which a filled shape does by itself."""
    path = pathops.Path(fillType=pathops.FillType.EVEN_ODD if rule == "evenodd" else pathops.FillType.WINDING)
    pen = path.getPen()
    for s in parts:
        p = s["p"]
        if len(p) < 2:
            continue
        pen.moveTo(p[0][:2])
        closed = whole or s["closed"]
        for a, b in zip(p, p[1:] + p[:1] if closed else p[1:]):
            pen.lineTo(b[:2]) if a[4:6] == a[:2] and b[2:4] == b[:2] else pen.curveTo(a[4:6], b[2:4], b[:2])
        pen.closePath() if closed else pen.endPath()
    return path


def combine(way, shapes):
    """One shape from several. `shapes` is [{shape, rule}] from back to front; "minus" cuts the front ones out of the first."""
    result = to_path(shapes[0]["shape"], shapes[0].get("rule"))
    for other in shapes[1:]:
        result = pathops.op(result, to_path(other["shape"], other.get("rule")), WAYS[way], fix_winding=True, keep_starting_points=False)
    if len(shapes) == 1:
        result.simplify(fix_winding=True)
    return to_parts(result)


def outline(shape, width, cap="butt", join="miter", miter=10, dash=None):
    """The stroke of a line as a shape of its own."""
    path = to_path(shape, None, whole=False)
    dash = [max(float(v), .01) for v in dash or []]
    path.stroke(width, CAPS.get(cap, CAPS["butt"]), JOINS.get(join, JOINS["miter"]), miter or 10, dash * 2 if len(dash) % 2 else dash or None)
    path.convertConicsToQuads()
    path.simplify(fix_winding=True)
    return to_parts(path)


def to_parts(path):
    pen = Pen()
    path.draw(pen)
    parts = [{"closed": True, "p": [[round(v, 3) for v in a] for a in p["p"]]} for p in pen.parts if len(p["p"]) > 1]
    if not parts:
        raise ValueError("Nothing is left of these shapes.")
    return parts


def from_svg_path(d, dx=0.0, dy=0.0):
    """The absolute M, L, C, and Z that the tracing writes."""
    pen = Pen((1, 0, 0, 1, dx, dy))
    for word, rest in re.findall(r"([MLCZ])([^MLCZ]*)", d):
        v = [float(n) for n in re.findall(r"-?[\d.]+(?:e-?\d+)?", rest)]
        pairs = list(zip(v[::2], v[1::2]))
        if word == "M":
            pen.moveTo(pairs[0])
            for p in pairs[1:]:
                pen.lineTo(p)
        elif word == "L":
            for p in pairs:
                pen.lineTo(p)
        elif word == "C":
            for i in range(0, len(pairs) - 2, 3):
                pen.curveTo(*pairs[i:i + 3])
        elif word == "Z":
            pen.closePath()
    return [{"closed": True, "p": p["p"]} for p in pen.parts if len(p["p"]) > 2]


def any_path(d):
    """Every kind of SVG path, with arcs and open lines."""
    from fontTools.svgLib.path import parse_path
    pen = Pen()
    parse_path(d, pen)
    return pen.parts
