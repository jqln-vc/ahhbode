"""Living photos: a still picture that moves a little in depth. Everything runs on this computer.

Depth Anything V2 Small (Apache 2.0; the larger versions may not be used commercially) guesses how far away
each part is. Near parts then move more than far ones, along a small circle, so the clip can repeat without a seam.
"""
import math
import subprocess

import models

SECONDS, RATE, SIDE = 6, 30, 1600  # SIDE: longest side of the clip


def _depth(picture):
    """How near each point is, 0 to 1."""
    import cv2
    import numpy
    import onnxruntime
    h, w = picture.shape[:2]
    k = 518 / min(h, w)
    small = cv2.resize(picture, tuple(max(14, min(1036, round(v * k / 14) * 14)) for v in (w, h)), interpolation=cv2.INTER_AREA)
    data = (small.astype("float32") / 255 - (0.485, 0.456, 0.406)) / (0.229, 0.224, 0.225)
    session = onnxruntime.InferenceSession(models.path("depth").read_bytes(), providers=["CPUExecutionProvider"])
    depth = session.run(None, {"image": data.transpose(2, 0, 1)[None].astype("float32")})[0].squeeze()
    low, high = numpy.percentile(depth, (2, 98))
    depth = numpy.clip((depth - low) / max(1e-6, high - low), 0, 1).astype("float32")
    # Near parts grow a little, so their edges are not torn, and steps become slopes.
    depth = cv2.dilate(depth, numpy.ones((5, 5)))
    return cv2.GaussianBlur(cv2.resize(depth, (w, h), interpolation=cv2.INTER_CUBIC), (0, 0), max(h, w) / 70)


def make(source, out, progress=lambda part: None):
    """Write a clip of SECONDS that repeats without a seam."""
    import cv2
    import numpy
    models.require("depth")
    picture = cv2.imdecode(numpy.fromfile(str(source), "uint8"), cv2.IMREAD_COLOR)  # `imread` fails on some Windows paths
    if picture is None:
        raise ValueError("This picture could not be opened.")
    picture = cv2.cvtColor(picture, cv2.COLOR_BGR2RGB)
    k = min(1, SIDE / max(picture.shape[:2]))
    w, h = (max(2, round(v * k / 2) * 2) for v in picture.shape[1::-1])
    picture = cv2.resize(picture, (w, h), interpolation=cv2.INTER_AREA)
    progress(0.05)
    depth = _depth(picture)
    progress(0.35)
    ys, xs = numpy.mgrid[0:h, 0:w].astype("float32")
    reach, frames = 0.018 * max(w, h), SECONDS * RATE
    middle = float(numpy.median(depth))
    job = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{w}x{h}", "-r", str(RATE), "-i", "-", "-vf",
                            "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p", "-c:v", "libx264", "-preset", "veryfast", "-crf", "17", "-g", "15",
                            "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv", "-movflags", "+faststart", "-f", "mp4", str(out)],
                           stdin=subprocess.PIPE)
    try:
        for i in range(frames):
            turn = 2 * math.pi * i / frames
            near = 1.05 + 0.02 * (1 - math.cos(turn)) * depth  # the picture is a little larger than the frame, so no edge shows
            shift = (depth - middle) * reach
            x = (xs - w / 2) / near + w / 2 + shift * math.sin(turn)
            y = (ys - h / 2) / near + h / 2 + shift * 0.45 * math.cos(turn)
            job.stdin.write(cv2.remap(picture, x, y, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT).tobytes())
            progress(0.35 + 0.65 * (i + 1) / frames)
        job.stdin.close()
        if job.wait():
            raise RuntimeError("The picture could not be brought to life.")
    finally:
        if job.poll() is None:
            job.kill()
            job.wait()
    return out
