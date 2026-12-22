"""Vertical framing for shorts: where the narrow frame goes. Runs on this computer and uses no tokens."""
import faces

TALL = (1080, 1920)


def middle(values):
    ordered = sorted(values)
    return ordered[len(ordered) // 2]


def steer(places, start, share):
    """Turn face positions into a calm path: [[second in the recording, centre 0 to 1], ...].

    The frame holds still while the face stays in a comfort zone, and follows only while the person walks.
    share = width of the vertical frame divided by the width of the picture.
    """
    seen = [f for f in places if f is not None]
    if not seen:
        return [[round(start, 2), 0.5]]
    # The middle of three neighbours drops single wrong faces. Where no face is seen, the frame stays where it was.
    calm = iter([middle(seen[max(0, i - 1):i + 2]) for i in range(len(seen))])
    x, last = [], middle(seen[:3])
    for f in places:
        last = last if f is None else next(calm)
        x.append(last)
    comfort, settled = share * 0.12, share * 0.04
    hold = middle(x[:faces.LOOKS * 2])
    path, i = [[0, hold]], 0
    while i < len(x):
        if abs(x[i] - hold) <= comfort:
            i += 1
            continue
        stop = i
        while stop + faces.LOOKS < len(x) and abs(x[stop + faces.LOOKS] - x[stop]) > settled:
            stop += 1
        goal, arrive = middle(x[stop:stop + faces.LOOKS * 2]), max(stop, i + 2)
        path.append([max(path[-1][0], i - 3), hold])
        path += [[n, sum(x[max(0, n - 2):n + 3]) / len(x[max(0, n - 2):n + 3])] for n in range(i, stop)]
        path.append([arrive, goal])
        hold, i = goal, arrive + 1
    return [[round(start + n / faces.LOOKS, 2), round(c, 4)] for n, c in path]


def share_of(info, size=TALL):
    """How much of the picture's width a frame of this shape keeps."""
    return min(1, info["height"] * size[0] / size[1] / info["width"])


def follow(source, info, spans, progress):
    """One path for each span. Without the face finder, the middle of the picture is used."""
    if not faces.available():
        return {"paths": [[[round(a, 2), 0.5]] for a, _ in spans], "faces": False}
    whole, done, paths, seen = sum(b - a for a, b in spans) or 1, 0, [], False
    for a, b in spans:
        found = faces.track(source, info, a, b, lambda part: progress((done + part * (b - a)) / whole))
        seen = seen or any(found)
        paths.append(steer([f and f[1] for f in found], a, share_of(info)))
        done += b - a
    return {"paths": paths, "faces": seen}
