"""Points, matrices, and outlines shared by reading, writing, and text.

A shape is a list of parts. A part is {"closed": bool, "p": [[x, y, inX, inY, outX, outY], ...]}: anchors with their two
handles, in points, y downward. A matrix is [a, b, c, d, e, f], as in PDF and SVG.
"""
import math

from text.outline import ONE, Pen, at, tidy, to_svg  # noqa: F401  letters use the same points


def mul(m, n):
    """First m, then n."""
    return (m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
            m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5])


def inverse(m):
    det = m[0] * m[3] - m[1] * m[2]
    if abs(det) < 1e-12:
        return None
    return (m[3] / det, -m[1] / det, -m[2] / det, m[0] / det, (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det)


def scale_of(m):
    return math.sqrt(abs(m[0] * m[3] - m[1] * m[2]))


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
