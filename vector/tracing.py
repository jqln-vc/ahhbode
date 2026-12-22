"""Image Trace: pictures into shapes, also photographs and scans of drawings.

1. `look` finds out what the picture is: a drawing on paper, flat artwork, or a photograph.
2. Drawings: the light on the paper is evened out, and the edge of the ink is followed between the pixels.
   Artwork and photographs: a small palette, then the edge of each color.
3. `fit` turns every edge into few points: straight lines, sharp corners, ellipses, and curves.

Lengths are in pixels of the working size until `trace` divides them."""
import math

import numpy as np
from PIL import Image, ImageOps
from scipy import ndimage as nd

PRESETS = {  # as in Illustrator, with what they mean here
    "auto": {}, "highPhoto": {"kind": "color", "colors": 48, "paths": 85, "noise": 6}, "lowPhoto": {"kind": "color", "colors": 16, "paths": 45, "noise": 25},
    "three": {"kind": "color", "colors": 3}, "six": {"kind": "color", "colors": 6}, "sixteen": {"kind": "color", "colors": 16}, "greys": {"kind": "grey", "colors": 8},
    "logo": {"kind": "bw"}, "sketch": {"kind": "bw", "white": True, "light": True}, "silhouettes": {"kind": "bw", "white": True, "fill": True}, "lines": {"kind": "lines"}, "technical": {"kind": "lines", "corners": 95, "paths": 70, "noise": 3},
}
PLAIN = {"kind": "color", "colors": 0, "paths": 60, "corners": 75, "noise": 10, "threshold": 0, "white": False, "light": False, "fill": False}


# ---- edges of a field, between the pixels

T, R, B, L = 0, 1, 2, 3
STEPS = {1: [(L, B)], 2: [(B, R)], 3: [(L, R)], 4: [(R, T)], 6: [(B, T)], 7: [(L, T)], 8: [(T, L)], 9: [(T, B)], 11: [(T, R)], 12: [(R, L)], 13: [(R, B)], 14: [(B, L)]}


def contours(field, level=.5):
    """Closed lines around everything above the level, as arrays of places. Holes run the other way."""
    f = np.pad(field.astype(np.float32), 1, constant_values=min(0, level - .5))
    h, w = f.shape
    on = f >= level
    case = on[:-1, :-1] * 8 + on[:-1, 1:] * 4 + on[1:, 1:] * 2 + on[1:, :-1].astype(np.uint8)
    ys, xs = np.nonzero((case > 0) & (case < 15))
    if not len(ys):
        return []
    c, n, base = case[ys, xs], h * w, ys * w + xs
    ids = np.stack([base, n + base + 1, base + w, n + base])
    start, end = [], []

    def add(mask, steps):
        for a, b in steps:
            start.append(ids[a][mask])
            end.append(ids[b][mask])

    for k, steps in STEPS.items():
        add(c == k, steps)
    joined = (f[ys, xs] + f[ys, xs + 1] + f[ys + 1, xs] + f[ys + 1, xs + 1]) / 4 >= level
    for k, one, two in ((5, [(L, T), (R, B)], [(L, B), (R, T)]), (10, [(T, R), (B, L)], [(T, L), (B, R)])):
        add((c == k) & joined, one)
        add((c == k) & ~joined, two)
    start, end = np.concatenate(start), np.concatenate(end)
    order = np.argsort(start)
    start, end = start[order], end[order]
    step = np.searchsorted(start, end).tolist()
    flat, upright = f.ravel(), start >= n
    a = np.where(upright, start - n, start)
    b = np.where(upright, a + w, a + 1)
    t = np.clip((level - flat[a]) / (flat[b] - flat[a]), .001, .999)
    places = np.stack([a % w + np.where(upright, 0, t), a // w + np.where(upright, t, 0)], 1) - .5  # corners of pixels have whole numbers
    seen, out = bytearray(len(step)), []
    for first in range(len(step)):
        if not seen[first]:
            line, i = [], first
            while not seen[i]:
                seen[i] = 1
                line.append(i)
                i = step[i]
            out.append(places[line])
    return out


def area(p):
    x, y = p[:, 0], p[:, 1]
    return float(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1))) / 2


# ---- few points instead of many

def unit(v):
    return v / (math.hypot(v[0], v[1]) or 1)


GRID = np.linspace(0, 1, 13)
GRID = np.stack([(1 - GRID) ** 3, 3 * (1 - GRID) ** 2 * GRID, 3 * (1 - GRID) * GRID ** 2, GRID ** 3], 1)


def loops(p0, c1, c2, p3, most):
    """A curve can touch all places and still swing out between them. Then it is longer than the line."""
    d = np.diff(GRID @ np.stack([p0, c1, c2, p3]), axis=0)
    return np.hypot(d[:, 0], d[:, 1]).sum() > most


def bezier(pts, tol, t1, t2, out):
    """Philip J. Schneider, "An Algorithm for Automatically Fitting Digitized Curves", Graphics Gems, 1990."""
    n = len(pts)
    p0, p3 = pts[0], pts[-1]
    if n < 4:
        d = math.dist(p0, p3) / 3
        out.append((p0 + t1 * d, p3 + t2 * d, p3))
        return
    step = np.hypot(*np.diff(pts, axis=0).T)
    u = np.concatenate([[0], np.cumsum(step)])
    long = u[-1] or 1
    u /= long
    for turn in range(4):
        s = 1 - u
        b0, b1, b2, b3 = s ** 3, 3 * s * s * u, 3 * s * u * u, u ** 3
        rest = pts - np.outer(b0 + b1, p0) - np.outer(b2 + b3, p3)
        c00, c01, c11 = b1 @ b1, (b1 @ b2) * (t1 @ t2), b2 @ b2
        x0, x1 = b1 @ (rest @ t1), b2 @ (rest @ t2)
        det = c00 * c11 - c01 * c01
        l1, l2 = ((x0 * c11 - x1 * c01) / det, (c00 * x1 - c01 * x0) / det) if abs(det) > 1e-9 else (0, 0)
        if l1 < .01 * long or l2 < .01 * long or l1 > long or l2 > long:
            l1 = l2 = math.dist(p0, p3) / 3
        c1, c2 = p0 + t1 * l1, p3 + t2 * l2
        q = np.outer(b0, p0) + np.outer(b1, c1) + np.outer(b2, c2) + np.outer(b3, p3) - pts
        off = (q * q).sum(1)
        worst = int(off.argmax())
        if off[worst] < tol * tol and not loops(p0, c1, c2, p3, 1.05 * long + 2 * tol):
            out.append((c1, c2, p3))
            return
        if off[worst] > 25 * tol * tol or turn == 3:
            break
        d1 = 3 * (np.outer(s * s, c1 - p0) + np.outer(2 * s * u, c2 - c1) + np.outer(u * u, p3 - c2))
        d2 = 6 * (np.outer(s, c2 - 2 * c1 + p0) + np.outer(u, p3 - 2 * c2 + c1))
        low = (d1 * d1).sum(1) + (q * d2).sum(1)
        u = np.maximum.accumulate(np.clip(u - np.where(np.abs(low) > 1e-9, (q * d1).sum(1) / np.where(low == 0, 1, low), 0), 0, 1))
    cut = min(max(worst, 2), n - 3) if n > 4 else n // 2
    mid = unit(pts[max(cut - 3, 0)] - pts[min(cut + 3, n - 1)])
    bezier(pts[:cut + 1], tol, t1, mid, out)
    bezier(pts[cut:], tol, -mid, t2, out)


def tangent(pts, reach):
    """The direction in which a line leaves its first point."""
    i = min(max(int(np.searchsorted(np.hypot(*(pts - pts[0]).T), reach)), 1), len(pts) - 1)
    return unit(pts[i] - pts[0])


def section(pts, tol, t1=None, t2=None):
    """Curves through a line without corners. A line that is straight stays one line."""
    ends = pts[-1] - pts[0]
    long = math.hypot(*ends)
    if t1 is None and t2 is None and long > 0 and np.abs((pts[:, 0] - pts[0, 0]) * ends[1] - (pts[:, 1] - pts[0, 1]) * ends[0]).max() / long < tol * .8:
        return [(pts[0], pts[-1], pts[-1])]
    out = []
    bezier(pts, tol, tangent(pts, 3.5) if t1 is None else t1, tangent(pts[::-1], 3.5) if t2 is None else t2, out)
    return out


def corners_of(p, closed, sharp, reach=4.):
    """Numbers of the places where the direction jumps."""
    n = len(p)
    size = np.hypot(*np.diff(p, axis=0).T).mean() or 1
    k = max(2, int(round(reach / size)))
    if n < 2 * k + 2 or sharp >= math.pi:
        return []
    if closed:
        back, on = p - np.roll(p, k, 0), np.roll(p, -k, 0) - p
    else:
        back, on = np.zeros_like(p), np.zeros_like(p)
        back[k:-k], on[k:-k] = p[k:-k] - p[:-2 * k], p[2 * k:] - p[k:-k]
    turn = np.abs(np.arctan2(back[:, 0] * on[:, 1] - back[:, 1] * on[:, 0], (back * on).sum(1)))
    top = nd.maximum_filter1d(turn, 2 * k + 1, mode="wrap" if closed else "nearest")
    found, last = [], -n
    for i in np.nonzero((turn == top) & (turn > sharp))[0].tolist():
        if i - last > k:
            found.append(i)
            last = i
    if closed and len(found) > 1 and found[0] + n - found[-1] <= k:
        found.pop()
    return found


def meet(before, after, place, most):
    """The sharp corner that two edges had before the pixels rounded it."""
    lines = []
    for q in (before, after):
        if len(q) < 3:
            return place, False
        c = q.mean(0)
        d = q - c
        xx, yy, xy = (d[:, 0] ** 2).sum(), (d[:, 1] ** 2).sum(), (d[:, 0] * d[:, 1]).sum()
        a = .5 * math.atan2(2 * xy, xx - yy)
        lines.append((c, np.array([math.cos(a), math.sin(a)])))
    (c, d), (e, g) = lines
    det = d[0] * g[1] - d[1] * g[0]
    if abs(det) < .45:  # the end of a stroke, not a corner
        return place, False
    t = ((e[0] - c[0]) * g[1] - (e[1] - c[1]) * g[0]) / det
    spot = c + d * t
    return (spot, True) if math.dist(spot, place) < most else (place, False)


def ellipse(p, tol):
    """Points of an ellipse, when the line is one."""
    x, y = p[:, 0], p[:, 1]
    xn, yn = np.roll(x, -1), np.roll(y, -1)
    k = x * yn - xn * y
    a = k.sum() / 2
    if abs(a) < 12:
        return None
    cx, cy = ((x + xn) * k).sum() / 6 / a, ((y + yn) * k).sum() / 6 / a
    x, y, xn, yn = x - cx, y - cy, xn - cx, yn - cy
    k = x * yn - xn * y
    xx, yy, xy = ((x * x + x * xn + xn * xn) * k).sum() / 12 / a, ((y * y + y * yn + yn * yn) * k).sum() / 12 / a, ((x * yn + 2 * x * y + 2 * xn * yn + xn * y) * k).sum() / 24 / a
    mid, off = (xx + yy) / 2, math.hypot((xx - yy) / 2, xy)
    if mid - off <= 0 or mid + off > 60 * (mid - off):  # a stroke is no ellipse
        return None
    big, small, turn = 2 * math.sqrt(mid + off), 2 * math.sqrt(mid - off), .5 * math.atan2(2 * xy, xx - yy)
    if big - small < max(.03 * big, tol):
        big = small = math.sqrt(big * small)
        turn = 0
    c, s = math.cos(turn), math.sin(turn)
    off = np.abs(np.hypot((x * c + y * s) / big, (y * c - x * s) / small) - 1).max()
    if off > .12 or off * small > max(tol, .012 * big):
        return None
    way, out, h = (1 if a > 0 else -1), [], .5522847498
    for i in range(4):
        q = way * i * math.pi / 2
        u, v = math.cos(q), math.sin(q)
        at = lambda e, f: [cx + e * big * c - f * small * s, cy + e * big * s + f * small * c]
        out.append(at(u, v) + at(u + way * v * h, v - way * u * h) + at(u - way * v * h, v + way * u * h))
    return out


def fit(p, tol, sharp, closed=True):
    """The points of the app: [x, y, handle in, handle out]."""
    if closed:
        round_ = ellipse(p, tol)
        found = corners_of(p, True, sharp)
        if round_ and len(found) < 3:
            return round_
        if not found:
            p = np.concatenate([p, p[:1]])
            t = unit(p[min(2, len(p) - 1)] - p[-min(3, len(p))])
            curves = section(p, tol, t, -t)
            first = p[0]
        else:
            n, sizes = len(p), np.hypot(*(p - np.roll(p, 1, 0)).T)
            near = max(2, int(round(2 / (sizes.mean() or 1))))
            far = near * 4
            spots, met = [], []
            for j, i in enumerate(found):
                room = [(i - found[j - 1]) % n or n, (found[(j + 1) % len(found)] - i) % n or n]
                pick = lambda way, space: p[[(i + way * q) % n for q in range(min(near, space // 3), min(far, space * 2 // 3) + 1)]]
                spot, real = meet(pick(-1, room[0]), pick(1, room[1]), p[i], 3 + 2 * tol)
                spots.append(spot)
                met.append(real)
            curves, first = [], spots[0]
            for j, i in enumerate(found):
                e = found[(j + 1) % len(found)]
                count = (e - i) % n or n
                skip = [near if count > 4 * near and met[q] else 1 for q in (j, (j + 1) % len(found))]
                run = p[[(i + q) % n for q in range(skip[0], count - skip[1] + 1)]]
                curves += section(np.concatenate([[spots[j]], run, [spots[(j + 1) % len(found)]]]), tol)
    else:
        found = [0, *corners_of(p, False, sharp), len(p) - 1]
        curves, first = [], p[0]
        for a, b in zip(found, found[1:]):
            if b > a:
                curves += section(p[a:b + 1], tol)
    if not curves:
        return []
    out = [[*first, *first, *first]]
    for c1, c2, q in curves:
        out[-1][4:] = c1
        out.append([*q, *c2, *q])
    if closed:
        last = out.pop()
        out[0][2:4] = last[2:4]
    return out


# ---- the picture

def lab(rgb):
    v = np.asarray(rgb, np.float32) / 255
    v = np.where(v > .04045, ((v + .055) / 1.055) ** 2.4, v / 12.92)
    xyz = v @ np.array([[.4124, .2126, .0193], [.3576, .7152, .1192], [.1805, .0722, .9505]], np.float32) / np.array([.9505, 1, 1.089], np.float32)
    f = np.where(xyz > .008856, np.cbrt(xyz), 7.787 * xyz + 16 / 116)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)


def paper(pixels):
    """The light on a sheet of paper, per channel: what the picture would be without ink.
    A smooth surface through the bright parts, corrected by the closest paper, which also follows the shadow of a hand."""
    h, w, _ = pixels.shape
    step = max(1, max(h, w) // 160)
    small = np.stack([nd.percentile_filter(nd.uniform_filter(pixels[..., c], step)[::step, ::step], 80, 3) for c in range(3)], -1)
    gy, gx = np.mgrid[-1:1:small.shape[0] * 1j, -1:1:small.shape[1] * 1j]
    terms = np.stack([gx ** i * gy ** j for i in range(4) for j in range(4 - i)], -1).reshape(-1, 10)
    grey = small.mean(-1).ravel()
    keep = grey > np.percentile(grey, 40)
    for _ in range(8):  # ink falls out step by step
        flat = terms @ np.linalg.lstsq(terms[keep], grey[keep], rcond=None)[0]
        keep = grey > flat - max(4, 1.5 * np.std((grey - flat)[keep]) if keep.any() else 0)
        if keep.sum() < 60:
            break
    smooth = np.stack([terms @ np.linalg.lstsq(terms[keep], small[..., c].ravel()[keep], rcond=None)[0] for c in range(3)], -1).reshape(small.shape) if keep.sum() >= 60 else np.full_like(small, 255)
    smooth = np.clip(smooth, 30, 255)
    size = max(5, max(small.shape) // 11 | 1)
    close = np.stack([nd.grey_closing(small[..., c], size) for c in range(3)], -1)
    share_ = close / smooth
    dark = (share_.mean(-1) < .5) | (share_.max(-1) - share_.min(-1) > .14)  # a large painted area, not a shadow
    if dark.any() and not dark.all():  # there the light comes from around it
        wide = nd.binary_dilation(dark, iterations=size // 3)
        if not wide.all():
            fill = close[tuple(nd.distance_transform_edt(wide, return_distances=False, return_indices=True))]
            fill = np.stack([nd.gaussian_filter(fill[..., c], size / 2) for c in range(3)], -1)
            close = np.where(wide[..., None], fill, close)
    close = np.stack([nd.gaussian_filter(close[..., c], 1.5) for c in range(3)], -1)
    return np.stack([np.asarray(Image.fromarray(close[..., c].astype(np.float32)).resize((w, h), Image.BICUBIC)) for c in range(3)], -1)


def even(pixels):
    """White paper everywhere."""
    return np.clip(pixels / np.maximum(paper(pixels), 1) * 255, 0, 255)


def look(pixels):
    """"ink" for a drawing in one color on paper, "drawing" for one in several, "flat" for artwork, "photo" for the rest."""
    s = max(1, max(pixels.shape) // 500)
    small = pixels[::s, ::s]
    sheet = paper(small)
    clean = np.clip(small / np.maximum(sheet, 1) * 255, 0, 255)
    tone = lab(clean)
    under = lab(sheet)
    white = (tone[..., 0] > 88) & (np.hypot(tone[..., 1], tone[..., 2]) < 12) & (np.hypot(under[..., 1], under[..., 2]) < 32)  # paper has little color of its own
    range_ = nd.maximum_filter(small, (3, 3, 1)).max(-1) - nd.minimum_filter(small, (3, 3, 1)).min(-1)
    bins = np.bincount((small.astype(int) // 12 @ np.array([484, 22, 1])).ravel(), minlength=11000)
    if np.sort(bins)[-10:].sum() > .9 * bins.sum() and (range_ < 3).mean() > .6:
        return "flat"
    if white.mean() > .55:
        ink = tone[~white & (tone[..., 0] < 75)]
        return "drawing" if len(ink) > 30 and (np.hypot(ink[:, 1], ink[:, 2]) > 22).mean() > .12 else "ink"
    return "photo"


def otsu(values):
    """The value that separates two groups best (Nobuyuki Otsu, 1979)."""
    counts, edges = np.histogram(values, 256)
    mid = (edges[1:] + edges[:-1]) / 2
    a, total = np.cumsum(counts), counts.sum()
    m = np.cumsum(counts * mid)
    with np.errstate(divide="ignore", invalid="ignore"):
        spread = np.nan_to_num(a * (total - a) * (m / a - (m[-1] - m) / (total - a)) ** 2)
    best = np.nonzero(spread >= spread.max() * .999)[0]
    return float(mid[best].mean())


def ink_field(pixels, order, scale):
    """How much ink is at each place, and the line between ink and paper."""
    grey = pixels @ np.array([.299, .587, .114], np.float32)
    ink = 1 - grey / 255
    ink = nd.gaussian_filter(ink, .45 * max(scale, 1) if not order["light"] else .7 * max(scale, 1))
    if order["threshold"]:
        return ink, 1 - order["threshold"] / 255
    level = otsu(ink)
    if order["light"]:  # half as dark as the darkest place around: faint and strong lines keep their true width
        usual = float(np.median(ink))
        bare, wide = (ink < min(level, usual + 9 * float(np.median(np.abs(ink - usual))) + .01)).astype(np.float32), max(ink.shape) / 40  # the grain of the paper is stronger in a shadow
        soft = lambda v: nd.gaussian_filter(v[::4, ::4], wide / 4)
        count = np.maximum(soft(bare), 1e-3)
        mean = soft(ink * bare) / count
        noise = np.sqrt(np.maximum(soft(ink * ink * bare) / count - mean * mean, 0))
        up = lambda v: np.asarray(Image.fromarray(v.astype(np.float32)).resize(ink.shape[::-1], Image.BILINEAR))
        least = np.maximum(up(mean + 4 * noise), max(.3 * level, .05))
        size = round(5 * max(scale, 1)) | 1
        around = nd.gaussian_filter(nd.maximum_filter(ink, size), size / 3)
        ink = ink - np.maximum(.5 * around, least) + .5
        level = .5
    return ink, level


def drop_small(mask, least, ink=None, level=0):
    """Specks go. With `ink` also marks that are hardly darker than the limit, such as the grain of the paper."""
    marks, count = nd.label(mask, np.ones((3, 3)))
    if not count:
        return mask
    sizes = np.bincount(marks.ravel(), minlength=count + 1)
    good = sizes >= least
    if ink is not None:
        top = nd.maximum(ink, marks, np.arange(count + 1))
        good &= (top > level * 1.12) | (sizes > 60 * least)
    good[0] = False
    return good[marks]


# ---- lines along the middle of the ink

def thin(mask):
    """T. Y. Zhang and C. Y. Suen, "A Fast Parallel Algorithm for Thinning Digital Patterns", 1984."""
    h, w = mask.shape[0] + 2, mask.shape[1] + 2
    m = np.zeros((h, w), np.uint8)
    m[1:-1, 1:-1] = mask
    f = m.ravel()
    around = np.array([-w, -w + 1, 1, w + 1, w, w - 1, -1, -w - 1])
    go, stop = np.zeros(256, bool), np.zeros(256, bool)
    for v in range(256):
        p = [v >> i & 1 for i in range(8)]
        if 2 <= sum(p) <= 6 and sum(not p[i] and p[(i + 1) % 8] for i in range(8)) == 1:
            go[v] = not (p[0] and p[2] and p[4]) and not (p[2] and p[4] and p[6])
            stop[v] = not (p[0] and p[2] and p[6]) and not (p[0] and p[4] and p[6])
    live = np.nonzero(f)[0]
    weight = 1 << np.arange(8)
    while True:
        gone = 0
        for table in (go, stop):
            off = table[(f[live[:, None] + around] * weight).sum(1)]
            f[live[off]] = 0
            gone += off.sum()
            live = live[~off]
        if not gone:
            break
    # one pixel wide also in steps, so that every place has two neighbors
    for i in live.tolist():
        n, e, s, west = f[i - w], f[i + 1], f[i + w], f[i - 1]
        for a, b, c in ((n, e, w - 1), (e, s, -w - 1), (s, west, 1 - w), (west, n, w + 1)):
            if a and b and not f[i + c] and f[i]:
                rest = sum(int(f[i + d]) for d in around)
                if rest <= 3:
                    f[i] = 0
    return m[1:-1, 1:-1].astype(bool)


def middle_lines(mask, least):
    """[(places, width)] along the middle of the strokes. Lines that cross go on straight."""
    h, w = mask.shape
    bones = np.pad(thin(mask), 1)
    wide = np.pad(nd.distance_transform_edt(np.pad(mask, 1))[1:-1, 1:-1], 1)
    w += 2
    f, d = bones.ravel(), wide.ravel()
    around = (-w, 1, w, -1, -w + 1, w + 1, w - 1, -w - 1)
    live = np.nonzero(f)[0].tolist()
    near = {i: [i + a for a in around if f[i + a]] for i in live}
    for i in live:  # a diagonal step beside a straight one is no way of its own
        keep = [j for j in near[i] if abs(j - i) in (1, w)]
        near[i] = keep + [j for j in near[i] if j not in keep and not any(abs(j - k) in (1, w) for k in keep)]
    for i in live:
        near[i] = [j for j in near[i] if i in near[j]]
    knots = {i for i in live if len(near[i]) != 2}
    seen, ways = set(), []
    for i in [*knots, *live]:
        for j in near[i]:
            if (i, j) in seen or (i not in knots and (i in seen)):
                continue
            line, a, b = [i], i, j
            while True:
                seen.update(((a, b), (b, a)))
                line.append(b)
                if b not in knots:
                    seen.add(b)
                if b in knots or b == i:
                    break
                on = [k for k in near[b] if k != a]
                if not on:
                    break
                a, b = b, on[0]
            ways.append(line)
        if not near[i] and d[i] * 2 >= 1:
            ways.append([i])
    ends = lambda: {k: sum((q[0] == k) + (q[-1] == k) for q in ways) for k in {e for q in ways for e in (q[0], q[-1])}}
    count = ends()
    ways = [q for q in ways if not (len(q) > 1 and (count[q[0]] == 1) != (count[q[-1]] == 1) and len(q) < 1.6 * max(d[q[0]], d[q[-1]]) + 2)]  # short hairs at thick places
    # lines through a crossing belong together
    place = lambda k: np.array([k % w - .5, k // w - .5])
    lines = [{"p": q, "ends": [q[0], q[-1]]} for q in ways]

    def heading(q, at_start):
        q = q if at_start else q[::-1]
        skip = min(int(d[q[0]]) + 1, max(len(q) - 2, 0))
        far = min(skip + max(6, int(3 * d[q[0]])), len(q) - 1)
        return unit(place(q[far]) - place(q[skip])) if far > skip else unit(place(q[-1]) - place(q[0]))

    at = {}
    for n, line in enumerate(lines):
        if len(line["p"]) > 1:
            at.setdefault(line["p"][0], []).append((n, True))
            at.setdefault(line["p"][-1], []).append((n, False))
    join = {}
    for spot, here in at.items():
        if len(here) < 2:
            continue
        dirs = [heading(lines[n]["p"], s) for n, s in here]
        pairs = sorted((float(dirs[a] @ dirs[b]), a, b) for a in range(len(here)) for b in range(a))
        used = set()
        for turn, a, b in pairs:
            if a not in used and b not in used and turn < (-.75 if len(here) > 2 else 1) and here[a][0] != here[b][0]:
                used.update((a, b))
                join[here[a]], join[here[b]] = here[b], here[a]
    done, out = set(), []
    for n in range(len(lines)):
        if n in done:
            continue
        # back to an end of the chain
        a, s, turns = n, True, 0
        while (a, s) in join and turns < len(lines):
            b, t = join[(a, s)]
            if b == n:
                break
            a, s, turns = b, not t, turns + 1
        chain, first = [], (a, s)
        while a not in done:
            done.add(a)
            q = lines[a]["p"] if s else lines[a]["p"][::-1]
            chain.append(q)
            if (a, not s) not in join:
                break
            a, s = join[(a, not s)]
        closed = len(chain[0]) > 3 and chain[0][0] == chain[-1][-1] and (len(chain) == 1 or a == first[0])
        widths = np.concatenate([[d[k] for k in q] for q in chain])
        width = float(np.median(widths)) * 2 - .4 if len(widths) > 1 else float(widths[0]) * 2
        pts = []
        for i, q in enumerate(chain):  # the middle bends where lines meet: leave those places out
            r0, r1 = (int(d[q[0]] * 1.1) if i else 0), (int(d[q[-1]] * 1.1) if i < len(chain) - 1 else 0)
            part = q[r0:len(q) - r1] if len(q) > r0 + r1 + 2 else ([] if 0 < i < len(chain) - 1 else q)
            pts += part if not pts or not part or pts[-1] != part[0] else part[1:]
        if len(pts) < 2:
            if widths.max() * widths.max() * 3 > least:
                p = place(chain[0][0])
                out.append((np.array([p - [.05, 0], p + [.05, 0]]), max(width, 1), False))
            continue
        p = np.array([place(k) for k in pts])
        long = len(p)
        soft = min(2.5, long / 8)
        if soft > .5:
            line = nd.gaussian_filter1d(p, soft, axis=0, mode="wrap" if closed else "nearest")
            if not closed:  # the ends stay where they were
                line[0], line[-1] = p[0], p[-1]
            p = line
        if long * width >= least:
            out.append((p[:-1] if closed and long > 6 else p, max(width, .8), closed and long > 6))
    return out


# ---- colors

STRETCH = np.array([1, 1.3, 1.3], np.float32)  # hue counts more than light


def palette(pixels, count, usable, shade=1.):
    """Colors that stand for the picture, the most used first. Rare but different colors count more than their area."""
    bins = (pixels.astype(np.int32) >> 3) @ np.array([1024, 32, 1])
    bins = bins[usable]
    counts = np.bincount(bins, minlength=32768).astype(np.float64)
    used = np.nonzero(counts > max(1, len(bins) * 2e-6))[0]
    colors = lab(np.stack([(used >> 10) * 8 + 4, (used >> 5 & 31) * 8 + 4, (used & 31) * 8 + 4], -1))
    colors *= STRETCH * [shade, 1, 1]
    weight = counts[used] ** .55
    most = count or 14
    centers = [colors[weight.argmax()]]
    off = ((colors - centers[0]) ** 2).sum(1)
    while len(centers) < min(most, len(used)):
        best = (off * weight).argmax()
        if off[best] < 9:
            break
        centers.append(colors[best])
        off = np.minimum(off, ((colors - colors[best]) ** 2).sum(1))
    centers = np.array(centers)
    for _ in range(18):
        own = ((colors[:, None] - centers[None]) ** 2).sum(-1).argmin(1)
        new = np.array([np.average(colors[own == k], axis=0, weights=weight[own == k]) if (own == k).any() else centers[k] for k in range(len(centers))])
        if np.abs(new - centers).max() < .05:
            break
        centers = new
    if not count:  # as many colors as the picture has
        while len(centers) > 2:
            gap = np.sqrt(((centers[:, None] - centers[None]) ** 2).sum(-1)) + np.eye(len(centers)) * 999
            a, b = np.unravel_index(gap.argmin(), gap.shape)
            if gap[a, b] > 14:
                break
            size = [weight[own == k].sum() for k in range(len(centers))]
            keep, away = (a, b) if size[a] >= size[b] else (b, a)
            centers = np.delete(centers, away, 0)
            own = ((colors[:, None] - centers[None]) ** 2).sum(-1).argmin(1)
    return centers / (STRETCH * [shade, 1, 1])


def clear_edges(pixels, reach):
    """Pixels between two colors go to one of them, so that no thin seam of a third color appears."""
    h, w, _ = pixels.shape
    m = reach
    out = np.pad(pixels.astype(np.float32), ((m, m), (m, m), (0, 0)), mode="edge")
    wide = w + 2 * m
    size = 2 * reach + 1
    busy = nd.maximum_filter(pixels, (size, size, 1)) - nd.minimum_filter(pixels, (size, size, 1))
    ys, xs = np.nonzero(busy.max(-1) > 24)
    spots, flat = (ys + m) * wide + xs + m, out.reshape(-1, 3)
    for s in (*range(1, reach + 1), reach):
        for step in (s, s * wide, s * wide + s, s * wide - s):
            a, b, here = flat[spots - step], flat[spots + step], flat[spots]
            way = b - a
            long = (way * way).sum(-1)
            t = ((here - a) * way).sum(-1) / np.maximum(long, 1)
            off = ((here - a - way * t[..., None]) ** 2).sum(-1)
            between = (long > 900) & (t > .04) & (t < .96) & (off < .03 * long + 60)
            flat[spots[between]] = np.where(t[between, None] < .5, a[between], b[between])
    return out[m:-m, m:-m]


def calm(pixels, radius, strength):
    """Quiet areas without soft edges (guided filter: Kaiming He, Jian Sun, Xiaoou Tang, 2010)."""
    v = pixels.astype(np.float32) / 255
    guide = v @ np.array([.299, .587, .114], np.float32)
    box = lambda x: nd.uniform_filter(x, 2 * radius + 1, mode="nearest")
    mean = box(guide)
    var = box(guide * guide) - mean * mean
    out = []
    for c in range(3):
        m = box(v[..., c])
        a = (box(guide * v[..., c]) - mean * m) / (var + strength)
        out.append(box(a) * guide + box(m - a * mean))
    return np.clip(np.stack(out, -1) * 255, 0, 255)


def names(pixels, centers):
    """The number of the closest color for each pixel."""
    grid = np.stack(np.meshgrid(*[np.arange(64) * 4 + 2] * 3, indexing="ij"), -1).reshape(-1, 3)
    table = np.empty(len(grid), np.uint8)
    for i in range(0, len(grid), 32768):
        table[i:i + 32768] = (((lab(grid[i:i + 32768])[:, None] - centers[None]) * STRETCH) ** 2).sum(-1).argmin(1)
    return table[(np.clip(pixels, 0, 255).astype(np.int32) >> 2) @ np.array([4096, 64, 1])]


def mixture(c, a, b):
    way = b - a
    t = float((c - a) @ way) / max(float(way @ way), 1)
    return .1 < t < .9 and math.dist(c, a + way * t) < 14


def settle(marks, count, soft, least, none):
    """Smooth borders between the colors, and no specks."""
    if soft:
        best, out = np.zeros(marks.shape, np.float32), marks.copy()
        for k in range(count):
            f = nd.gaussian_filter((marks == k).astype(np.float32), soft, truncate=2.5)
            better = f > best
            best[better], out[better] = f[better], k
        marks = np.where(none, 255, out)
    small = np.zeros(marks.shape, bool)
    for k in range(count):
        here, n = nd.label(marks == k)
        if n:
            size = np.bincount(here.ravel(), minlength=n + 1)
            size[0] = least
            small |= (size < least)[here]
    if small.any() and not small.all():
        near = nd.distance_transform_edt(small, return_distances=False, return_indices=True)
        marks = marks[tuple(near)]
        marks = np.where(none, 255, marks)
    return marks


def share(pixels, marks, own, higher, colors):
    """How much of each pixel belongs to a color: this finds the edge between the pixels. `higher` is covered by other colors and counts as full."""
    full = own | higher
    field = full.astype(np.float32)
    band = nd.binary_dilation(full, iterations=2) & ~nd.binary_erosion(own, iterations=2) & ~higher
    ys, xs = np.nonzero(band)
    if not len(ys) or full.all():
        return field
    inside = nd.distance_transform_edt(~own, return_distances=False, return_indices=True)[:, ys, xs]
    outside = nd.distance_transform_edt(full, return_distances=False, return_indices=True)[:, ys, xs]
    a, b = colors[marks[tuple(outside)]], colors[marks[tuple(inside)]]
    way = b - a
    t = ((pixels[ys, xs] - a) * way).sum(-1) / np.maximum((way * way).sum(-1), 1)
    now = full[ys, xs]
    field[ys, xs] = np.where(now, np.clip(t, .2, 1), np.clip(t, 0, .8))
    return field


def outlines(mask, tol, sharp, soft, least, clip=None):
    """The shape around a mask, or around a field when `mask` is (field, level)."""
    if isinstance(mask, tuple):
        lines = contours(*mask)
    else:
        rows, columns = np.nonzero(mask.any(1))[0], np.nonzero(mask.any(0))[0]
        y0, y1, x0, x1 = max(rows[0] - 4, 0), rows[-1] + 5, max(columns[0] - 4, 0), columns[-1] + 5
        part = mask[y0:y1, x0:x1].astype(np.float32)
        lines = []
        for p in contours(nd.gaussian_filter(part, soft, mode="nearest") if soft else part):
            p = np.clip(p + [x0 - clip[2], y0 - clip[2]], 0, clip[:2])  # up to the edge of the picture and no further
            p = p[np.abs(p - np.roll(p, 1, 0)).sum(1) > 1e-3]
            lines.append(p)
    out = []
    for p in lines:
        if len(p) > 3 and abs(size := area(p)) >= least:
            points = fit(p, tol, sharp)
            if len(points) > 1:
                out.append((points, size, p))
    return out


def shapes_of(lines):
    """Each outer edge with its holes is one shape."""
    outer = [(q, s, p, [q], p.min(0), p.max(0)) for q, s, p in lines if s > 0]
    outer.sort(key=lambda o: o[1])
    for q, s, p in lines:
        if s < 0:
            x, y = p[0]
            for o in outer:
                if o[1] > -s and (o[4] <= p[0]).all() and (o[5] >= p[0]).all():
                    a, b = o[2], np.roll(o[2], -1, 0)
                    cross = (a[:, 1] > y) != (b[:, 1] > y)
                    if (x < (b[cross, 0] - a[cross, 0]) * (y - a[cross, 1]) / (b[cross, 1] - a[cross, 1]) + a[cross, 0]).sum() % 2:
                        o[3].append(q)
                        break
    return [o[3] for o in reversed(outer)]


def hexa(color):
    return "#" + "".join(f"{int(round(min(255, max(0, v)))):02x}" for v in color)


def trace(path, order=None, side=2000):
    """{shapes: [{shape, fill} or {shape, stroke, width}], w, h, found: what was used}. Places are pixels of the picture."""
    order = order or {}
    with Image.open(path) as picture:
        rgba = ImageOps.exif_transpose(picture).convert("RGBA")
    w0, h0 = rgba.size
    scale = min(side / max(w0, h0), 3)
    size = max(1, round(w0 * scale)), max(1, round(h0 * scale))
    if size != rgba.size:
        rgba = rgba.resize(size, Image.LANCZOS if scale < 1 else Image.BICUBIC, reducing_gap=3 if scale < 1 else None)
    raw = np.asarray(rgba)
    none = raw[..., 3] < 128
    alpha = raw[..., 3:].astype(np.float32) / 255
    pixels = raw[..., :3] * alpha + 255 * (1 - alpha)
    del raw
    preset = order.get("preset", "auto")
    own = dict(PRESETS.get(preset, {}))
    kind = None
    if preset == "auto":
        kind = look(pixels)
        own = {"ink": {"kind": "bw", "light": True, "white": True}, "drawing": {"kind": "color", "light": True, "white": True}, "flat": {"kind": "color"}, "photo": {"kind": "color", "colors": 24, "paths": 60, "noise": 16}}[kind]
    set_ = {**PLAIN, **own, **{k: v for k, v in order.items() if k in PLAIN and v is not None}}
    paths, corners, noise = (float(np.clip(set_[k], 0, 100)) for k in ("paths", "corners", "noise"))
    if set_["kind"] in ("bw", "lines") and "light" not in own and "light" not in order:
        set_["light"] = look(pixels) in ("ink", "drawing")
    grow = max(scale, 1)
    tol = 2.4 * (.14 ** (paths / 100)) * max(1, grow * .7)
    sharp = math.pi if corners < 1 else math.radians(120 - corners)
    least = max(3, noise * max(grow, 1) ** 2 * max(1, max(size) / 1400))
    if set_["light"]:
        pixels = even(pixels)
    out = []
    if set_["kind"] in ("bw", "lines"):
        ink, level = ink_field(pixels, set_, scale)
        least = max(3, least * .45)
        mask = drop_small(ink >= level, least, ink if set_["light"] else None, level)
        color = "#000000"
        if set_["light"] and mask.any():  # a colored pen keeps its color, everything else is black
            tint = np.median(pixels[mask & (pixels.sum(-1) <= np.median(pixels[mask].sum(-1)))], axis=0)
            color = hexa(tint) if tint.max() - tint.min() > 60 else color
        if set_["fill"]:
            mask = nd.binary_fill_holes(mask)
        if set_["kind"] == "lines":
            deep = nd.distance_transform_edt(mask)
            usual = float(np.median(deep[thin(mask)])) if mask.any() else 1
            core = deep > 2.6 * usual + 2
            if core.any():  # filled areas stay areas
                solid = mask & (nd.distance_transform_edt(~core) <= 2.6 * usual + 3)
                out += [{"shape": s, "fill": color} for s in shapes_of(outlines(solid, tol, sharp, .7, least, (*size, 0)))]
                mask = drop_small(mask & ~nd.binary_dilation(solid, iterations=2), max(least, 9 * usual * usual))
            for p, width, closed in middle_lines(mask, least):
                points = fit(p, tol, sharp, closed)
                if len(points) > 1:
                    out.append({"shape": [points], "closed": closed, "stroke": color, "width": width})
            widths = sorted(o["width"] for o in out if "width" in o)
            if widths and widths[int(len(widths) * .85)] < 1.35 * widths[int(len(widths) * .15)] + 1:  # one pen
                for o in out:
                    if "width" in o:
                        o["width"] = widths[len(widths) // 2]
        else:
            field = np.where(nd.binary_dilation(mask, iterations=2), ink, 0) if not set_["fill"] else mask.astype(np.float32)
            lines = outlines((field, level if not set_["fill"] else .5), tol, sharp, 0, least)
            if not set_["white"]:
                out.append({"shape": [[[x, y] * 3 for x, y in ((0, 0), (size[0], 0), size, (0, size[1]))]], "fill": "#ffffff"})
            out += [{"shape": s, "fill": color} for s in shapes_of(lines)]
    else:
        if set_["kind"] == "grey":
            pixels = np.repeat((pixels @ np.array([.299, .587, .114], np.float32))[..., None], 3, 2)
        soft = kind == "photo" or preset in ("highPhoto", "lowPhoto") or kind is None and look(pixels) == "photo"
        if soft:
            pixels = calm(pixels, max(2, round(max(size) / 500 * (1.6 - paths / 100))), .002 + .012 * (1 - paths / 100))
        else:
            fine = np.stack([nd.gaussian_filter(pixels[..., c], .5 * grow) for c in range(3)], -1) if set_["light"] else pixels
            if set_["light"]:
                pixels = np.stack([nd.gaussian_filter(pixels[..., c], 1.1 * grow) for c in range(3)], -1)
            reach = max(2, math.ceil(1.6 * grow))
            seen = pixels = clear_edges(pixels, reach)
            if grow > 1.2:  # thin lines of a small picture get their color back
                blur = np.stack([nd.gaussian_filter(fine[..., c], grow) for c in range(3)], -1)
                pixels = clear_edges(np.clip(fine + .9 * (fine - blur), 0, 255), reach)
        centers = palette(pixels if soft else seen, int(set_["colors"]), ~none, .6 if set_["light"] else 1.)
        marks = names(pixels, centers)
        if not soft and not set_["colors"]:  # a color that is only a thin seam between two others is their mixture
            k = 0
            while k < len(centers) > 2:
                here = marks == k
                body = nd.binary_erosion(here, np.ones((3, 3)), iterations=math.ceil(grow)).sum()
                others = [c for n, c in enumerate(centers) if n != k]
                if body < .05 * here.sum() and any(mixture(centers[k], a, b) for n, a in enumerate(others) for b in others[:n]):
                    centers = np.delete(centers, k, 0)
                    marks = names(pixels, centers)
                    k = 0
                else:
                    k += 1
        marks[none] = 255
        marks = settle(marks, len(centers), (.8 + 1.4 * (1 - paths / 100)) * max(1, max(size) / 1200) if soft else (1. if set_["light"] else .6) * grow, least, none)
        counts = np.bincount(marks.ravel(), minlength=256)[:len(centers)]
        real = np.stack([np.bincount(marks.ravel(), pixels[..., c].ravel(), minlength=256)[:len(centers)] for c in range(3)], -1) / np.maximum(counts, 1)[:, None]
        if not soft:  # the color itself, not its mean with the edges
            for k in np.nonzero(counts)[0]:
                spots = np.nonzero(marks.ravel() == k)[0]
                real[k] = np.median(pixels.reshape(-1, 3)[spots[::len(spots) // 20000 + 1]], axis=0)
        if set_["white"]:
            tone = lab(real)
            for k in range(len(centers)):
                if tone[k, 0] > 88 and math.hypot(tone[k, 1], tone[k, 2]) < 11:
                    marks[marks == k] = 255
                    counts[k] = 0
        rank = [int(k) for k in np.argsort(-counts) if counts[k]]
        above = np.zeros(256, np.int16)
        above[rank] = np.arange(1, len(rank) + 1)
        m = 6  # the colors go on outside, so that edges stay full
        marks = np.pad(marks, m, mode="edge")
        if not soft:
            fine = np.pad(fine, ((m, m), (m, m), (0, 0)), mode="edge")
            real_ = np.full((256, 3), 255, np.float32)
            real_[:len(centers)] = real
        height = above[marks]  # 0 is nothing, 1 the largest color at the bottom
        for n, k in enumerate(rank, 1):
            own_ = height == n
            higher = height > n
            mask = own_ | (higher & nd.binary_dilation(own_, np.ones((3, 3)), iterations=3))  # a little under the colors above, so that no gap shines through
            holes, count = nd.label(higher & ~mask)
            if count:  # holes that other colors cover completely
                edge = np.zeros(count + 1, bool)
                edge[np.unique(holes[nd.binary_dilation(~mask & ~higher)])] = True
                edge[np.unique(np.concatenate([holes[0], holes[-1], holes[:, 0], holes[:, -1]]))] = True
                edge[0] = True
                mask |= ~edge[holes]
            field = mask if soft else share(fine, marks, own_, mask & ~own_, real_)
            lines = outlines(field, tol, sharp, .55 * max(1, grow * .7) if soft else .5, least * .7, (*size, m))
            out += [{"shape": s, "fill": hexa(real[k])} for s in shapes_of(lines)]
    fx, fy = w0 / size[0], h0 / size[1]
    used = set()
    points = 0
    for o in out:
        o["shape"] = [{"closed": o.get("closed", True), "p": [[round(float(v) * (fy if i % 2 else fx), 2) for i, v in enumerate(a)] for a in part]} for part in o["shape"]]
        o.pop("closed", None)
        if "width" in o:
            o["width"] = round(o["width"] * (fx + fy) / 2, 2)
        used.add(o.get("fill") or o.get("stroke"))
        points += sum(len(p["p"]) for p in o["shape"])
    return {"shapes": out, "w": w0, "h": h0, "looks": kind, "set": {k: set_[k] for k in PLAIN}, "colors": len(used), "points": points}
