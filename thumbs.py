"""Pictures for thumbnails: good moments of the speaker, and the speaker cut out. No tokens used."""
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


def recolor(picture, color):
    """The same colors as the preview and the export."""
    import numpy as np
    look = np.array(engine.color_matrix(color), np.float32)
    return np.clip(picture.astype(np.float32) @ look[:, :3].T + look[:, 3] * 255, 0, 255).round().astype(np.uint8)


def still(source, info, at, color, cut, folder, name):
    """One moment in high quality: the whole picture, and with `cut` the person on a clear background."""
    import cv2
    import numpy as np
    picture = rgb(source, info, at, 3840)
    if picture is None:
        raise RuntimeError("This picture could not be read.")
    shown = recolor(picture, color)[:, :, ::-1]
    folder.mkdir(parents=True, exist_ok=True)

    def write(file, data, *how):
        done, packed = cv2.imencode(file.suffix, data, how)
        if not done:
            raise RuntimeError("This picture could not be saved.")
        file.write_bytes(packed.tobytes())
    write(folder / f"{name}.jpg", shown, cv2.IMWRITE_JPEG_QUALITY, 95)
    if not cut:
        return
    import person
    alpha = person.mask(picture)
    # Keep the largest shape only, so nothing else floats beside the person.
    _, parts, facts, _ = cv2.connectedComponentsWithStats((alpha > 0.5).astype(np.uint8))
    if len(facts) < 2 or facts[1:, 4].max() < alpha.size * 0.01:
        raise RuntimeError("No person was found in this picture. Choose another one.")
    main = 1 + int(facts[1:, 4].argmax())
    near = cv2.dilate((parts == main).astype(np.uint8), np.ones((9, 9), np.uint8))
    x, y, wide, high = (int(v) for v in facts[main, :4])
    box = np.s_[max(0, y - 4):y + high + 4, max(0, x - 4):x + wide + 4]
    write(folder / f"{name}.png", np.dstack([shown, (alpha * near * 255).astype(np.uint8)])[box], cv2.IMWRITE_PNG_COMPRESSION, 2)
