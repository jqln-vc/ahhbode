"""Cut the person out of a picture. Runs on this computer and uses no tokens."""
import faces
import models


def mask(picture):
    """How much each point belongs to a person, 0 to 1. picture = RGB bytes, height x width x 3."""
    models.require("person")
    import cv2
    import mediapipe as mp
    import numpy as np
    from mediapipe.tasks.python import BaseOptions, vision
    height, width = picture.shape[:2]
    small = cv2.resize(picture, (round(width * 720 / min(width, height)), round(height * 720 / min(width, height))), interpolation=cv2.INTER_AREA)
    high, wide = small.shape[:2]
    total, weight = np.zeros((high, wide), np.float32), np.zeros((high, wide), np.float32)
    options = vision.ImageSegmenterOptions(base_options=BaseOptions(model_asset_buffer=models.path("person").read_bytes()), output_confidence_masks=True)
    with vision.ImageSegmenter.create_from_options(options) as cutter:
        for x, y, side in faces.squares(wide, high):  # the model sees 256 x 256, so squares keep more detail
            part = np.ascontiguousarray(small[y:y + side, x:x + side])
            behind = cutter.segment(mp.Image(image_format=mp.ImageFormat.SRGB, data=part)).confidence_masks[0].numpy_view().squeeze()
            ramp = np.minimum(np.arange(side) + 1, side - np.arange(side)).astype(np.float32) ** 2  # the middle of a square knows best
            share = np.tile(ramp, (side, 1)) if wide >= high else np.tile(ramp[:, None], (1, side))
            total[y:y + side, x:x + side] += (1 - behind) * share
            weight[y:y + side, x:x + side] += share
    rough = total / weight
    # Pull the soft edge onto the real one, seen in the picture itself.
    fine = cv2.ximgproc.guidedFilter(guide=small, src=rough, radius=8, eps=60.0)
    return cv2.resize(np.clip((fine - 0.35) / 0.45, 0, 1), (width, height), interpolation=cv2.INTER_LINEAR)
