"""Screen, print, or grey: which numbers a color gets when the drawing is saved."""
import io
from pathlib import Path

from PIL import Image, ImageCms

PROFILE = Path(__file__).resolve().parent.parent / "shared" / "files" / "color" / "ISOcoated_v2_300_bas.icc"  # both apps use this one


class Inks:
    def __init__(self, mode):
        self.mode, self.seen = mode if mode in ("rgb", "cmyk", "grey") else "rgb", {}
        self.profile = PROFILE.read_bytes() if PROFILE.exists() else None
        self.change = None
        if self.mode == "cmyk" and self.profile:
            self.change = ImageCms.buildTransform(ImageCms.createProfile("sRGB"), ImageCms.ImageCmsProfile(io.BytesIO(self.profile)), "RGB", "CMYK",
                                                  ImageCms.Intent.RELATIVE_COLORIMETRIC, ImageCms.Flags.BLACKPOINTCOMPENSATION)

    def numbers(self, paint):
        """("rgb" | "cmyk" | "grey", values from 0 to 1). Exact print numbers from a file or from the person stay as they are."""
        r, g, b = (int(paint["rgb"][i:i + 2], 16) for i in (1, 3, 5))
        if self.mode == "grey":
            return "grey", [paint["gray"] if "gray" in paint else round((.2126 * r + .7152 * g + .0722 * b) / 255, 4)]
        if paint.get("cmyk"):
            return "cmyk", paint["cmyk"]
        if self.mode == "rgb":
            return ("grey", [paint["gray"]]) if "gray" in paint else ("rgb", [round(v / 255, 5) for v in (r, g, b)])
        if r == g == b:  # greys and black use black ink only, so that small text prints sharp
            return "cmyk", [0, 0, 0, round(1 - r / 255, 4)]
        if (r, g, b) not in self.seen:
            if self.change:
                self.seen[r, g, b] = [round(v / 255, 4) for v in ImageCms.applyTransform(Image.new("RGB", (1, 1), (r, g, b)), self.change).getpixel((0, 0))]
            else:
                k = 1 - max(r, g, b) / 255
                self.seen[r, g, b] = [round((1 - v / 255 - k) / (1 - k), 4) for v in (r, g, b)] + [round(k, 4)]
        return "cmyk", self.seen[r, g, b]

    def picture(self, picture):
        if self.mode == "grey":
            return picture.convert("L")
        if self.mode == "cmyk":
            return ImageCms.applyTransform(picture, self.change) if self.change else picture.convert("CMYK")
        return picture
