"""Find the speaker's face in a recording. Runs on this computer and uses no tokens."""
import importlib.util
import subprocess
from pathlib import Path

import engine

MODEL = Path(__file__).resolve().parent / "assets" / "face_detector.tflite"
LOOKS = 4  # looks per second


def available():
    return importlib.util.find_spec("mediapipe") is not None and MODEL.is_file()


def squares(width, height):
    """Overlapping squares over the picture.

    The detector shrinks its input to 128 x 128. In a whole wide frame a face then becomes too small to find.
    """
    side, extra = min(width, height), abs(width - height)
    steps = -(-extra * 2 // side)
    offsets = [round(extra * i / steps) for i in range(steps + 1)] if steps else [0]
    return [(o, 0, side) if width >= height else (0, o, side) for o in offsets]


def choose(found, last):
    """The largest clear face, with a preference for the one followed so far. found = [(x, y, height, score)]"""
    def weight(f):
        near = last is not None and abs(f[0] - last[0]) < 0.12 and abs(f[1] - last[1]) < 0.15
        return f[2] * f[3] * (1.6 if near else 1)
    return max(found, key=weight)[:3] if found else None


def track(source, info, start, end, progress=lambda part: None):
    """The speaker's face, LOOKS times a second: [(second, x, y, height) or None, ...].

    x and y are the middle of the face. All places are fractions of the picture. None: no face was seen.
    """
    import mediapipe as mp
    import numpy as np
    from mediapipe.tasks.python import BaseOptions, vision
    height = 360
    width = max(2, round(info["width"] / info["height"] * height / 2) * 2)
    options = vision.FaceDetectorOptions(base_options=BaseOptions(model_asset_buffer=MODEL.read_bytes()), min_detection_confidence=0.6)
    result, last, size = [], None, width * height * 3
    command = ["ffmpeg", "-v", "error", "-hwaccel", "auto", "-ss", f"{start:.3f}", "-t", f"{end - start:.3f}", "-i", str(source), "-an",
               "-vf", f"fps={LOOKS},scale={width}:{height}", "-pix_fmt", "rgb24", "-f", "rawvideo", "-"]
    with vision.FaceDetector.create_from_options(options) as detector, \
            subprocess.Popen(command, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL) as job:
        engine.RUNNING.add(job)
        try:
            while len(raw := job.stdout.read(size)) == size:
                picture, found = np.frombuffer(raw, np.uint8).reshape(height, width, 3), []
                for x, y, side in squares(width, height):
                    part = np.ascontiguousarray(picture[y:y + side, x:x + side])
                    for face in detector.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=part)).detections:
                        box = face.bounding_box
                        found.append(((x + box.origin_x + box.width / 2) / width, (y + box.origin_y + box.height / 2) / height,
                                      box.height / height, face.categories[0].score))
                face = choose(found, last)
                last = face or last
                result.append(face and (start + len(result) / LOOKS, *face))
                progress(min(1, len(result) / LOOKS / max(0.1, end - start)))
        finally:
            job.kill()
            engine.RUNNING.discard(job)
    return result
