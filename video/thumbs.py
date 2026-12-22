"""Pictures for thumbnails: good moments of the speaker, and the speaker cut out. No tokens used."""
import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import engine
import faces

MODEL = Path(__file__).resolve().parent / "assets" / "face_landmarks.task"
WIDE = 640


def rgb(source, info, at, width):
    """One picture as an array. The same second always gives the same picture, at any size."""
    import numpy as np
    width = min(width, info["width"]) // 2 * 2
    height = max(2, round(info["height"] * width / info["width"] / 2) * 2)
    raw = engine.run(["ffmpeg", "-v", "error", "-threads", "2", "-ss", f"{at:.3f}", "-i", source, "-an", "-frames:v", "1",
                      "-vf", f"{engine.ordinary(info, (width, height))}scale={width}:{height}:in_color_matrix={info.get('matrix', 'auto')}", "-pix_fmt", "rgb24", "-f", "rawvideo", "-"], cwd=engine.table_folder(info))
    return np.frombuffer(raw, np.uint8).reshape(height, width, 3) if len(raw) == width * height * 3 else None


def moments(spans, most=96):
    """Seconds spread evenly over the parts that are still in the video: [(recording, second)]."""
    whole = sum(b - a for _, a, b in spans)
    count = int(max(18, min(most, whole / 2)))
    result = []
    for i in range(count):
        left = whole * (i + 0.5) / count
        for m, a, b in spans:
            if left < b - a:
                result.append((m, round(a + left, 2)))
                break
            left -= b - a
    return result


def judge(landmarker, picture):
    """The largest face and how well it would do on a thumbnail, or None."""
    import mediapipe as mp
    import numpy as np
    high, wide = picture.shape[:2]
    best = None
    for x, y, side in faces.squares(wide, high):
        part = np.ascontiguousarray(picture[y:y + side, x:x + side])
        seen = landmarker.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=part))
        for points, looks in zip(seen.face_landmarks, seen.face_blendshapes):
            xs, ys = [p.x * side for p in points], [p.y * side for p in points]
            left, right, top, bottom = max(0, min(xs)), min(side, max(xs)), max(0, min(ys)), min(side, max(ys))
            if right - left < 8 or best and bottom - top <= best["h"] * high * 1.02:
                continue
            look = {c.category_name: c.score for c in looks}
            blink = max(look["eyeBlinkLeft"], look["eyeBlinkRight"])
            smile = (look["mouthSmileLeft"] + look["mouthSmileRight"]) / 2
            lively = max(smile, look["browInnerUp"], look["jawOpen"] * 0.7)
            grey = part[int(top):int(bottom), int(left):int(right)].mean(axis=2)
            edges = float(np.abs(np.diff(grey, axis=0)).mean() + np.abs(np.diff(grey, axis=1)).mean())
            nose, middle = points[1].x * side, (left + right) / 2
            turned = abs(nose - middle) / (right - left)
            best = {"x": (x + middle) / wide, "y": (y + (top + bottom) / 2) / high, "h": (bottom - top) / high, "edges": edges,
                    "score": 1.2 * lively - 2.5 * max(0, blink - 0.25) - 1.5 * max(0, turned - 0.12), "mood": [smile, look["jawOpen"], look["browInnerUp"], turned]}
    return best


def pick(found, count=9):
    """The best ones, not two that look the same or are seconds apart. found = [{..., "place"}] with place from 0 to 1."""
    if not found:
        return []
    sharp = sorted(f["edges"] for f in found)[len(found) // 2] or 1
    ranked = sorted(found, key=lambda f: f["score"] + 0.8 * min(1.2, f["edges"] / sharp), reverse=True)

    def near(a, b):
        return abs(a["place"] - b["place"]) < 0.02 or (abs(a["place"] - b["place"]) < 0.08 and sum(abs(p - q) for p, q in zip(a["mood"], b["mood"])) < 0.25)
    kept = []
    for f in ranked:
        if len(kept) < count and not any(near(f, k) for k in kept):
            kept.append(f)
    kept += [f for f in ranked if f not in kept][:count - len(kept)]
    return kept


def best(spans, media, progress):
    """Nine good moments: [{"m", "at", "x", "y", "h"}]. Without the face finder, nine evenly spread ones."""
    if not faces.available():
        return [{"m": m, "at": at, "x": 0.5, "y": 0.4, "h": 0.3} for m, at in moments(spans, 9)[:9]]
    import cv2  # noqa: F401  MediaPipe loads it from several threads otherwise
    from mediapipe.tasks.python import BaseOptions, vision
    options = vision.FaceLandmarkerOptions(base_options=BaseOptions(model_asset_buffer=MODEL.read_bytes()), output_face_blendshapes=True, num_faces=2)
    times, found = moments(spans), []
    with ThreadPoolExecutor(3) as pool, vision.FaceLandmarker.create_from_options(options) as landmarker:
        pictures = pool.map(lambda t: rgb(media[t[0]]["source"], media[t[0]], t[1], WIDE), times)
        for i, ((m, at), picture) in enumerate(zip(times, pictures)):
            face = judge(landmarker, picture) if picture is not None else None
            if face:
                found.append(dict(face, m=m, at=at, place=i / len(times)))
            progress((i + 1) / len(times))
    chosen = pick(found) or [{"m": m, "at": at, "x": 0.5, "y": 0.4, "h": 0.3} for m, at in times[::max(1, len(times) // 9)][:9]]
    return [{k: f[k] if k == "m" else round(float(f[k]), 4) for k in ("m", "at", "x", "y", "h")} for f in chosen]


def find_face(picture):
    """The largest face in one picture, or None."""
    from mediapipe.tasks.python import BaseOptions, vision
    options = vision.FaceLandmarkerOptions(base_options=BaseOptions(model_asset_buffer=MODEL.read_bytes()), output_face_blendshapes=True, num_faces=2)
    with vision.FaceLandmarker.create_from_options(options) as landmarker:
        return judge(landmarker, picture)


def recolor(picture, color):
    """The same colors as the preview and the export."""
    import numpy as np
    look = np.array(engine.color_matrix(color), np.float32)
    return np.clip(picture.astype(np.float32) @ look[:, :3].T + look[:, 3] * 255, 0, 255).round().astype(np.uint8)


def panel(picture, x, y):
    """The part that holds the real picture, without dark or plain bars: (left, top, right, bottom) in pixels.

    A phone call recorded on a wide screen is a narrow picture between two bars. x and y are a point inside it, usually the face.
    """
    import cv2
    import numpy as np
    high, wide = picture.shape[:2]
    small = cv2.cvtColor(cv2.resize(picture, (max(2, round(wide * 360 / high)), 360), interpolation=cv2.INTER_AREA), cv2.COLOR_RGB2GRAY).astype(np.float32)
    rows, columns = small.shape
    cx, cy = min(columns - 1, max(0, round(x * columns))), min(rows - 1, max(0, round(y * rows)))

    def reach(flat, start, step, end, need):
        """Walk outwards until a bar begins: several plain lines in a row."""
        run = 0
        for i in range(start, end, step):
            run = run + 1 if flat[i] else 0
            if run == need:
                return i - step * (need - 1)
        return end

    band = small[max(0, cy - rows // 8):cy + rows // 8]  # around the face, so a small second picture does not count
    flat = (band.std(axis=0) < 4) & (np.abs(np.diff(band.mean(axis=0), prepend=band.mean(axis=0)[:1])) < 3)
    left, right = reach(flat, cx, -1, -1, 9) + 1, reach(flat, cx, 1, columns, 9)
    # A plain wall is no bar: a bar is as plain all the way to the side of the picture, or ends in a sharp straight line.
    def edge(at):
        return 1 < at < columns - 1 and np.abs(small[:, at + 1] - small[:, at - 2])[max(0, cy - rows // 4):cy + rows // 4].mean() > 12
    left, right = left if edge(left) else 0, right if edge(right) else columns
    if right - left < columns * 0.15:
        left, right = 0, columns
    middle = small[:, left:right]
    flat = middle.std(axis=1) < 4
    top, bottom = reach(flat, cy, -1, -1, 5) + 1, reach(flat, cy, 1, rows, 5)
    if (left, right) == (0, columns) or bottom - top < rows * 0.3:
        top, bottom = (0, rows) if bottom - top < rows * 0.3 else (top if top > rows * 0.03 else 0, bottom if bottom < rows * 0.97 else rows)
    k = high / rows
    inset = 2 if (left, right) != (0, columns) else 0  # a soft line between picture and bar stays outside
    return (round((left + inset) * wide / columns), round((top + (top > 0)) * k), round((right - inset) * wide / columns), round((bottom - (bottom < rows)) * k))


def soften(alpha, box):
    """Round the shoulders where the side of a narrow picture cuts them off, so no hard corner is left."""
    import cv2
    import numpy as np
    left, top, right, bottom = box
    part = alpha[top:bottom, left:right]
    k = 300 / part.shape[1]
    small = (cv2.resize(part, (300, max(2, round(part.shape[0] * k))), interpolation=cv2.INTER_AREA) > 0.5).astype(np.uint8)
    if not (small[:, :3].any() or small[:, -3:].any()):
        return alpha
    r = 45
    room = cv2.copyMakeBorder(cv2.copyMakeBorder(small, 0, 2 * r, 0, 0, cv2.BORDER_REPLICATE), 2 * r, 0, 2 * r, 2 * r, cv2.BORDER_CONSTANT)
    round_ = cv2.morphologyEx(room, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1)))[2 * r:-2 * r, 2 * r:-2 * r]
    keep = np.ones(small.shape, np.float32)
    for side, near in ((small[:, 0], np.s_[:, :r + 4]), (small[:, -1], np.s_[:, -r - 4:])):
        rows = np.flatnonzero(side)
        if len(rows):
            zone = np.zeros(small.shape, bool)
            zone[near] = True
            zone[:max(0, rows[0] - r)] = False
            keep[zone & (round_ == 0)] = 0
    keep = cv2.GaussianBlur(keep, (0, 0), 1.6)
    result = np.zeros_like(alpha)  # beside the narrow picture there is only bar
    result[top:bottom, left:right] = np.minimum(part, np.clip(cv2.resize(keep, (part.shape[1], part.shape[0]), interpolation=cv2.INTER_LINEAR) * 2 - 1, 0, 1))
    return result


def save_picture(file, data, *how):
    import cv2
    done, packed = cv2.imencode(file.suffix, data, how)
    if not done:
        raise RuntimeError("This picture could not be saved.")
    file.write_bytes(packed.tobytes())


def save_mask(file, alpha):
    """White where something is kept, clear elsewhere. The page draws with it."""
    import cv2
    import numpy as np
    sheet = np.full((*alpha.shape, 4), 255, np.uint8)
    sheet[:, :, 3] = (alpha * 255).astype(np.uint8)
    save_picture(file, sheet, cv2.IMWRITE_PNG_COMPRESSION, 2)


def island(alpha, x=None, y=None):
    """One connected shape of a mask: the one at a point, or the largest. None if there is none."""
    import cv2
    import numpy as np
    _, parts, facts, _ = cv2.connectedComponentsWithStats((alpha > 0.5).astype(np.uint8))
    if len(facts) < 2:
        return None
    main = int(parts[y, x]) if x is not None else 1 + int(facts[1:, 4].argmax())
    if not main or facts[main, 4] < alpha.size * 0.0003:
        return None
    return alpha * cv2.dilate((parts == main).astype(np.uint8), np.ones((9, 9), np.uint8))


def still(source, info, at, color, cut, folder, name):
    """One moment in high quality, and with `cut` a mask of the speaker."""
    import cv2
    picture = rgb(source, info, at, 3840)
    if picture is None:
        raise RuntimeError("This picture could not be read.")
    folder.mkdir(parents=True, exist_ok=True)
    high, wide = picture.shape[:2]
    if faces.available():
        small = cv2.resize(picture, (max(2, round(wide * 540 / high)), 540), interpolation=cv2.INTER_AREA)
        face = find_face(small)
        box = panel(picture, face["x"], face["y"]) if face else (0, 0, wide, high)
    else:
        box = (0, 0, wide, high)
    if cut:
        import person
        alpha = island(person.mask(picture))
        save_mask(folder / f"{name}-mask.png", soften(alpha, box) if alpha is not None else picture[:, :, 0] * 0.0)
    save_picture(folder / f"{name}.jpg", recolor(picture, color)[:, :, ::-1], cv2.IMWRITE_JPEG_QUALITY, 95)
    facts = {"panel": [round(box[0] / wide, 5), round(box[1] / high, 5), round(box[2] / wide, 5), round(box[3] / high, 5)]}
    (folder / f"{name}.json").write_text(json.dumps(facts), encoding="utf-8")


def thing(source, info, at, x, y, file):
    """A mask of what is at one point: a person, or any object."""
    import cv2
    import numpy as np
    import models
    import person
    picture = rgb(source, info, at, 1920)
    if picture is None:
        raise RuntimeError("This picture could not be read.")
    high, wide = picture.shape[:2]
    px, py = min(wide - 1, int(x * wide)), min(high - 1, int(y * high))
    found = island(person.mask(picture), px, py)
    if found is None:
        left, top, right, bottom = panel(picture, x, y)
        if not (left <= px < right and top <= py < bottom):
            left, top, right, bottom = 0, 0, wide, high
        part = picture[top:bottom, left:right]
        spot = np.zeros((512, 512), np.float32)
        cv2.circle(spot, (int((px - left) * 512 / (right - left)), int((py - top) * 512 / (bottom - top))), 3, 1.0, -1)
        seen = cv2.resize(part, (512, 512), interpolation=cv2.INTER_AREA).astype(np.float32) / 255
        finder = cv2.dnn.readNetFromTFLite(np.frombuffer(models.path("object").read_bytes(), np.uint8))  # OpenCV cannot open a path with other letters on Windows
        finder.setInput(np.dstack([seen, spot]).transpose(2, 0, 1)[None])
        rough = cv2.resize(finder.forward().reshape(512, 512), (right - left, bottom - top), interpolation=cv2.INTER_LINEAR)
        fine = cv2.ximgproc.guidedFilter(guide=part, src=rough, radius=max(4, (bottom - top) // 180), eps=60.0)
        found = np.zeros((high, wide), np.float32)
        found[top:bottom, left:right] = np.clip((fine - 0.35) / 0.4, 0, 1)
        found = island(found, px, py)
        if found is None:
            raise RuntimeError("Nothing clear was found there. Click its middle, or use the brush.")
    file.parent.mkdir(parents=True, exist_ok=True)
    save_mask(file, found)
