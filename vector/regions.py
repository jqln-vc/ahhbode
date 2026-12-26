"""Cutting shapes along each other: Pathfinder, Shape Builder, Eraser, Knife, and offset paths.

Filled shapes go through skia-pathops. Open lines are cut piece by piece, because Skia only knows filled shapes.
"""
import math

import pathops
from fontTools.misc.bezierTools import cubicPointAtT, segmentSegmentIntersections, splitCubicAtT

from shape_tools import CAPS, JOINS, WAYS, outline, to_parts, to_path

DUST = .02  # square points. Smaller leftovers are rounding, not shapes


def op(a, b, way):
    return pathops.op(a, b, WAYS[way], fix_winding=True, keep_starting_points=False)


def joined(paths):
    out = pathops.Path()
    for path in paths:
        out = op(out, path, "unite")
    return out


def size(path):
    return abs(path.area)


def empty(path):
    return not len(path) or size(path) < DUST


def parts_of(path):
    return [] if empty(path) else to_parts(path)


def pieces_of(path):
    """The separate islands of a shape, each with its own holes."""
    out = []
    for ring in sorted((r for r in path.contours if size(r) >= DUST), key=size, reverse=True):
        point = inner_point(ring)
        home = next((o for o in reversed(out) if o[0].contains(point)), None)  # the smallest ring around it
        if home and not any(hole.contains(point) for hole in home[1:]):
            home.append(ring)
        else:
            out.append([ring])
    islands = []
    for outer, *holes in out:
        island = plain(outer)
        for hole in holes:
            island = op(island, plain(hole), "minus")
        islands.append(island)
    return islands


def plain(ring):
    path = pathops.Path(ring, fillType=pathops.FillType.EVEN_ODD)
    path.simplify(fix_winding=True)
    return path


def inner_point(ring):
    """A point that surely lies inside a ring: the middle of the widest stretch on a level that no corner touches."""
    corners = flat(ring)
    levels = sorted({round(y, 4) for _, y in corners})
    best = None
    gaps = sorted(zip(levels, levels[1:]), key=lambda g: g[0] - g[1])[:6]
    for low, high in gaps:
        y = (low + high) / 2
        cuts = sorted(a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1]) for a, b in zip(corners, corners[1:] + corners[:1]) if (a[1] < y) != (b[1] < y))
        for x0, x1 in zip(cuts[::2], cuts[1::2]):
            if best is None or min(x1 - x0, high - low) > best[0]:
                best = (min(x1 - x0, high - low), ((x0 + x1) / 2, y))
    return best[1] if best else corners[0]


def flat(ring, steps=8):
    out = []
    for name, points in ring.segments:
        if name == "moveTo" or name == "lineTo":
            out.append(points[-1])
        elif name in ("curveTo", "qCurveTo"):
            start = out[-1]
            if name == "curveTo" and len(points) == 3:
                out += [cubicPointAtT(start, *points, i / steps) for i in range(1, steps + 1)]
            else:
                out += points
    return out


# ---- faces: every area that the lines of several shapes cut out of each other

def faces(shapes, gaps=False):
    """[(path, the numbers of the shapes that cover it)] from shapes in their order. Open lines without a fill only cut."""
    found, everything = [], pathops.Path()
    lines = [s for s in shapes if only_line(s)]
    for number, one in enumerate(shapes):
        if only_line(one):
            continue
        path = to_path(one["shape"], one.get("rule"))
        path.simplify(fix_winding=True)
        rest, after = path, []
        for area, owners in found:
            both = op(area, path, "intersect")
            if empty(both):
                after.append((area, owners))
                continue
            after.append((both, [*owners, number]))
            alone = op(area, path, "minus")
            if not empty(alone):
                after.append((alone, owners))
            rest = op(rest, area, "minus")
        if not empty(rest):
            after.append((rest, [number]))
        found = after
        everything = op(everything, path, "unite")
    if gaps:  # what the shapes enclose together without covering it
        for island in pieces_of(everything):
            outer = max(island.contours, key=size, default=None)
            if outer is not None:
                hole = op(plain(outer), everything, "minus")
                if not empty(hole):
                    found.append((hole, []))
    out = [(piece, owners) for area, owners in found for piece in pieces_of(area)]
    for line in lines:
        out = [(piece, owners) for area, owners in out for piece in cut(area, line["shape"])]
    return out


def only_line(one):
    return not one.get("fill") and any(not p["closed"] for p in one["shape"])


def cut(area, line):
    """The pieces of an area on both sides of open lines. Curves of the area and of the line stay exact."""
    pieces = [area]
    for part in line:
        if len(part["p"]) < 2:
            continue
        thin = to_path([part], None, whole=False)
        if part["closed"]:
            side = to_path([part], None)
        else:
            side = one_side(part["p"])
        thin.stroke(DUST, CAPS["butt"], JOINS["round"], 4)
        thin.convertConicsToQuads()
        after = []
        for piece in pieces:
            islands = pieces_of(op(piece, thin, "minus"))
            if len(islands) < 2:
                after.append(piece)
                continue
            exact = [q for way in ("intersect", "minus") for q in pieces_of(op(piece, side, way))]
            homes = [[] for _ in islands]
            for q in exact:  # an end inside the area must not cut further than the line goes
                shares = [size(op(q, island, "intersect")) for island in islands]
                homes[shares.index(max(shares))].append(q)
            after += [joined(home) for home in homes if home]
        pieces = after
    return pieces


def one_side(p):
    """Everything on one side of an open line that goes on straight at both ends."""
    def onward(a, b):
        d = math.dist(a, b) or 1
        return b[0] + (b[0] - a[0]) / d * 30000, b[1] + (b[1] - a[1]) / d * 30000

    first, last = p[0], p[-1]
    before = first[4:6] if first[4:6] != first[:2] else p[1][2:4] if p[1][2:4] != p[1][:2] else p[1][:2]
    after = last[2:4] if last[2:4] != last[:2] else p[-2][4:6] if p[-2][4:6] != p[-2][:2] else p[-2][:2]
    start, end = onward(before, first[:2]), onward(after, last[:2])
    a, b = math.atan2(end[1], end[0]), math.atan2(start[1], start[0])
    turn = (b - a) % (2 * math.pi)
    rim = [(math.cos(a + turn * i / 8) * 60000, math.sin(a + turn * i / 8) * 60000) for i in range(9)]
    corner = lambda q: [q[0], q[1]] * 3
    return to_path([{"closed": True, "p": [corner(start), [*first[:2], *first[:2], *first[4:6]], *p[1:-1], [*last[:4], *last[:2]], corner(end), *map(corner, rim)]}], "evenodd")


# ---- Pathfinder

def pathfinder(way, shapes):
    """[{shape, of: the number of the shape whose look it takes, closed}] from back to front."""
    solid = [i for i, s in enumerate(shapes) if not only_line(s)]
    if way == "outline":
        return [{"shape": [{"closed": False, "p": p}], "of": i} for i, p in outlines(shapes)]
    if way == "divide":
        return [{"shape": to_parts(area), "of": owners[-1]} for area, owners in sorted(faces(shapes), key=lambda f: f[1][-1])]
    paths = {i: to_path(shapes[i]["shape"], shapes[i].get("rule")) for i in solid}
    if way == "minusBack":
        rest = paths[solid[-1]]
        for i in solid[:-1]:
            rest = op(rest, paths[i], "minus")
        return [{"shape": to_parts(rest), "of": solid[-1]}]
    frame = None
    if way == "crop":
        frame = paths[solid.pop()]
    above, seen = pathops.Path(), []
    for i in reversed(solid):
        left = op(paths[i], above, "minus")
        above = op(above, paths[i], "unite")
        if frame is not None:
            left = op(left, frame, "intersect")
        if not empty(left):
            seen.insert(0, (i, left))
    if way == "merge":
        alike = {}
        for i, path in seen:
            alike.setdefault(repr(shapes[i].get("fill")), []).append((i, path))
        seen = [(group[-1][0], joined(p for _, p in group)) for group in alike.values()]
    if not seen:
        raise ValueError("Nothing is left of these shapes.")
    return [{"shape": to_parts(path), "of": i} for i, path in seen]


# ---- lines

def segments(part):
    p = part["p"]
    for a, b in zip(p, p[1:] + p[:1] if part["closed"] else p[1:]):
        straight = a[4:6] == a[:2] and b[2:4] == b[:2]
        yield [tuple(a[:2]), tuple(b[:2])] if straight else [tuple(a[:2]), tuple(a[4:6]), tuple(b[2:4]), tuple(b[:2])]


def box(s):
    return min(q[0] for q in s), min(q[1] for q in s), max(q[0] for q in s), max(q[1] for q in s)


def crossings(s, others):
    """Where a segment meets others, as places from 0 to 1."""
    a, found = box(s), set()
    for o in others:
        b = box(o)
        if o is s or a[0] > b[2] + .001 or a[2] < b[0] - .001 or a[1] > b[3] + .001 or a[3] < b[1] - .001:
            continue
        found |= {round(hit.t1, 5) for hit in segmentSegmentIntersections(s, o) if .0005 < hit.t1 < .9995}
    return sorted(found)


def split(s, places):
    if not places:
        return [s]
    if len(s) == 4:
        return [list(q) for q in splitCubicAtT(*s, *places)]
    at = [(s[0][0] + (s[1][0] - s[0][0]) * t, s[0][1] + (s[1][1] - s[0][1]) * t) for t in [0, *places, 1]]
    return [list(q) for q in zip(at, at[1:])]


def chain(pieces):
    """Anchors of an open line from segments that follow each other."""
    out = [[*pieces[0][0]] * 3]
    for s in pieces:
        if len(s) == 4:
            out[-1][4:6] = s[1]
            out.append([*s[3], *s[2], *s[3]])
        else:
            out.append([*s[1]] * 3)
    return [[round(v, 3) for v in a] for a in out]


def outlines(shapes):
    """All lines, cut where they meet: [(number of the shape, anchors)]."""
    every = [(i, part, list(segments(part))) for i, s in enumerate(shapes) for part in s["shape"] if len(part["p"]) > 1]
    pool = [s for _, _, row in every for s in row]
    for i, part, row in every:
        run, runs = [], []
        for s in row:
            for k, piece in enumerate(split(s, crossings(s, pool))):
                if k and run:
                    runs.append(run)
                    run = []
                run.append(piece)
        if part["closed"] and runs and run:
            runs[0] = run + runs[0]
        elif run:
            runs.append(run)
        for r in runs:
            yield i, chain(r)


def without(part, area):
    """What is left of a line outside an area: [{closed, p}]."""
    edges = [s for p in to_parts(area) for s in segments(p)]
    runs, run, whole = [], [], True
    for s in segments(part):
        for piece in split(s, crossings(s, edges)):
            middle = cubicPointAtT(*piece, .5) if len(piece) == 4 else ((piece[0][0] + piece[1][0]) / 2, (piece[0][1] + piece[1][1]) / 2)
            if area.contains(middle):
                whole = False
                if run:
                    runs.append(run)
                run = []
            else:
                run.append(piece)
    if whole:
        return [part]
    if run:
        first = runs[0] if runs else None
        if part["closed"] and first and math.dist(run[-1][-1], first[0][0]) < .001:
            runs[0] = run + first
        else:
            runs.append(run)
    return [{"closed": False, "p": chain(r)} for r in runs]


# ---- Eraser, Knife, Blob Brush, offset

def swept(points, width, square=False):
    """The area a round tip covers on its way."""
    corner = lambda q: [float(q[0]), float(q[1])] * 3
    if len(points) == 1:
        points = [points[0], [points[0][0] + .01, points[0][1]]]
    path = to_path([{"closed": False, "p": [corner(q) for q in points]}], None, whole=False)
    path.stroke(width, CAPS["square" if square else "round"], JOINS["round"], 4)
    path.convertConicsToQuads()
    path.simplify(fix_winding=True)
    return path


def erase(shapes, area, width=math.inf):
    """For each object None if it is not touched, or what is left of it: {fill, lines, ink}, each a list of shapes.

    `line` is the look of its stroke, `ink` the shape a brush painted. `width` is that of the tip."""
    return [rubbed(one, area, width) for one in shapes]


def rubbed(one, area, width):
    fill, line, ink = pathops.Path(), one.get("line"), pathops.Path()
    if one.get("fill"):
        fill = to_path(one["shape"], one.get("rule"))
    if one.get("ink"):
        ink = to_path(one["ink"]["shape"], one["ink"].get("rule"))
        ink.simplify(fix_winding=True)
    elif line:
        ink = stroked(one["shape"], line)
    if empty(op(fill, area, "intersect")) and empty(op(ink, area, "intersect")):
        return None
    left = {"fill": islands_without(fill, area), "lines": [], "ink": []}
    lines = lines_without(one["shape"], line, ink, area, width) if line else None
    if lines is None:
        left["ink"] = islands_without(ink, area)
    else:
        left["lines"] = lines
    return left


def islands_without(path, area):
    return [] if empty(path) else [to_parts(p) for p in pieces_of(op(path, area, "minus"))]


def stroked(shape, look):
    path = pathops.Path()
    parts = [p for p in shape if len(p["p"]) > 1]
    return to_path(outline(parts, **look), None) if parts else path


def lines_without(shape, look, ink, area, width):
    """The lines that are left, or None if lines cannot show it: the tip took one side only, or a dash would begin anew."""
    want, wide = op(ink, area, "minus"), look["width"]
    if empty(op(ink, area, "intersect")):
        return [[p] for p in shape]
    if wide > width:
        return None
    if look.get("cap") in ("round", "square", "projecting"):  # these ends reach further than the line itself
        grown = pathops.Path(area)
        grown.stroke(wide, CAPS["round"], JOINS["round"], 4)
        grown.convertConicsToQuads()
        grown.simplify(fix_winding=True)
        area = op(area, grown, "unite")
    lines = [part for p in shape if len(p["p"]) > 1 for part in without(p, area)]
    if not lines:
        return [] if empty(want) else None
    now = stroked(lines, look)
    wrong = size(op(now, want, "minus")) + size(op(want, now, "minus"))
    ends = 2 * sum(not p["closed"] for p in lines)
    return [[p] for p in lines] if wrong <= DUST + (.4 if wide <= 3 else .04) * wide * wide * ends else None  # thin lines stay lines, also when they are cut at an angle


def knife(shapes, line):
    out = []
    for one in shapes:
        path = to_path(one["shape"], one.get("rule"))
        path.simplify(fix_winding=True)
        pieces = cut(path, line)
        out.append([to_parts(p) for p in pieces] if len(pieces) > 1 else None)
    return out


def offset(shape, rule, distance, join="miter", miter=4):
    """A shape grown or shrunk by a distance. An open line becomes the shape around it."""
    if any(not p["closed"] for p in shape):
        path = to_path(shape, None, whole=False)
        path.stroke(abs(distance) * 2, CAPS["butt"], JOINS.get(join, JOINS["miter"]), miter)
        path.convertConicsToQuads()
        path.simplify(fix_winding=True)
        return to_parts(path)
    path = to_path(shape, rule)
    path.simplify(fix_winding=True)
    edge = pathops.Path(path)
    edge.stroke(abs(distance) * 2, CAPS["butt"], JOINS.get(join, JOINS["miter"]), miter)
    edge.convertConicsToQuads()
    edge.simplify(fix_winding=True)
    return to_parts(op(path, edge, "unite" if distance > 0 else "minus"))
