"""Combining shapes, and turning pictures into shapes."""
import re

import pathops
from PIL import Image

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


def straighten(part):
    """Curves that are really straight lines become straight lines, and points in the middle of a line go."""
    p, off = part["p"], lambda a, b, q: abs((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0])) / (((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2) ** .5 or 1)
    for a, b in zip(p, p[1:] + p[:1]):
        if off(a, b, a[4:6]) < .05 and off(a, b, b[2:4]) < .05:
            a[4:6], b[2:4] = a[:2], b[:2]
    corner = lambda q: q[2:4] == q[:2] == q[4:6]
    kept = [q for i, q in enumerate(p) if not (corner(q) and p[i - 1][4:6] == p[i - 1][:2] and p[(i + 1) % len(p)][2:4] == p[(i + 1) % len(p)][:2] and off(p[i - 1], p[(i + 1) % len(p)], q) < .02)]
    return {"closed": True, "p": kept if len(kept) > 2 else p}


def trace(path, colors=8, detail=50, smooth=True):
    """[{shape, fill}] in points of a picture of the size it has. One color gives a black and white drawing."""
    import vtracer
    with Image.open(path) as picture:
        rgba = picture.convert("RGBA")
    limit = 1600
    if max(rgba.size) > limit:
        rgba.thumbnail((limit, limit), Image.LANCZOS)
    flat = Image.new("RGBA", rgba.size, "white")
    flat.alpha_composite(rgba)
    flat = flat.convert("RGB")
    if colors <= 1:
        grey = flat.convert("L")
        # The line between dark and light lies where it separates the two groups best (Otsu, 1979).
        counts = grey.histogram()
        total, everything = sum(counts), sum(i * c for i, c in enumerate(counts))
        best, cut, dark, dark_sum = -1, 128, 0, 0
        for i, c in enumerate(counts):
            dark, dark_sum = dark + c, dark_sum + i * c
            if 0 < dark < total:
                spread = dark * (total - dark) * (dark_sum / dark - (everything - dark_sum) / (total - dark)) ** 2
                if spread > best:
                    best, cut = spread, i
        flat = grey.point(lambda v: 0 if v <= cut else 255).convert("RGB")
    else:
        flat = flat.quantize(colors, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).convert("RGB")
    speck = max(1, round((100 - detail) / 100 * 14))
    settings = vtracer.Config(mode="spline" if smooth else "polygon", filter_speckle=speck, color_precision=8, layer_difference=0, path_precision=2, optimize=0)
    text = vtracer.convert_pixels(flat.convert("RGBA").tobytes(), *flat.size, settings)
    out = []
    for tag in re.findall(r"<path[^>]*>", text):
        d, fill = re.search(r'\bd="([^"]*)"', tag)[1], re.search(r'fill="(#[0-9A-Fa-f]{6})"', tag)[1].lower()
        move = re.search(r'translate\((-?[\d.]+)[ ,]+(-?[\d.]+)\)', tag)
        shape = [straighten(p) for p in from_svg_path(d, *(float(v) for v in move.groups()) if move else (0, 0))]
        if colors <= 1 and fill != "#000000" and not out:
            continue  # the paper
        if shape:
            out.append({"shape": shape, "fill": fill})
    return out, rgba.size
