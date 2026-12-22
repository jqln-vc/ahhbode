"""Checks of the helper with made-up drawings only. Run in this folder: python -m unittest discover tests"""
import io
import json
import re
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import pikepdf  # noqa: E402
import pypdfium2 as pdfium  # noqa: E402
from PIL import Image, ImageChops, ImageDraw  # noqa: E402

import pdf_read  # noqa: E402
import server  # noqa: E402
import shape_tools  # noqa: E402
from shapes import rect  # noqa: E402

PLACE = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
server.DATA = Path(PLACE.name) / "data"
server.DRAWINGS, server.FINISHED = server.DATA / "drawings", Path(PLACE.name) / "Finished drawings"
ONE = [1, 0, 0, 1, 0, 0]


def shape(x, y, w, h, **look):
    return {"id": f"s{x}{y}", "type": "path", "shape": [rect(x, y, w, h)], "fill": {"rgb": "#cc0033"}, "stroke": None, "opacity": 1, **look}


def text(words, x, y, **look):
    node = {"id": f"t{x}{y}", "type": "text", "text": words, "size": 20, "font": {"name": "Arial"}, "align": "left", "tracking": 0, "leading": 1.2, "m": [1, 0, 0, 1, x, y], "fill": {"rgb": "#112244"}, "stroke": None, "opacity": 1, **look}
    done = server.draw_text(dict(node))
    return {**node, **{k: done[k] for k in ("d", "box", "font")}}


def drawing(*nodes, pages=1, **more):
    boards = [{"id": f"b{i}", "name": f"Page {i + 1}", "x": i * 240, "y": 0, "w": 200, "h": 300, "bleed": 9, "margin": 0, "columns": 1} for i in range(pages)]
    return {"name": "Test", "mode": "rgb", "artboards": boards, "layers": [{"id": "l1", "type": "layer", "name": "First", "visible": True, "locked": False, "children": list(nodes)}, {"id": "l2", "type": "layer", "name": "Second", "visible": True, "locked": False, "children": [shape(150, 250, 20, 20)]}], **more}


def export(data, key, kind="pdf", **more):
    return server.make_file({"drawing": data, "key": key, "format": kind, **more})[0]


def picture(raw, page=0, scale=2):
    doc = pdfium.PdfDocument(raw)
    out = doc[page].render(scale=scale).to_pil().convert("RGB")
    doc.close()
    return out


def different(a, b):
    """Share of pixels that clearly differ."""
    return sum(ImageChops.difference(a, b).convert("L").histogram()[40:]) / (a.width * a.height)


class Drawings(unittest.TestCase):
    def setUp(self):
        self.key = server.new_folder()

    def everything(self):
        shot = Image.new("RGB", (60, 40), "white")
        ImageDraw.Draw(shot).ellipse((5, 5, 35, 35), fill="#0a7")
        raw = io.BytesIO()
        shot.save(raw, "PNG")
        src = server.add_picture(raw.getvalue(), self.key)["src"]
        gradient = {"kind": "linear", "p": [20, 0, 120, 0], "m": ONE, "stops": [{"at": 0, "rgb": "#ff0000"}, {"at": 1, "rgb": "#0000ff"}], "rgb": "#ff0000"}
        return drawing(shape(20, 20, 100, 40, fill=gradient), shape(20, 80, 60, 60, stroke={"rgb": "#004400"}, width=4, dash=[8, 4], opacity=.5, blend="multiply"), text("Olá Привіт", 20, 180), text("Many words in a frame", 110, 90, wrap=70),
                       {"id": "i", "type": "image", "src": src, "w": 60, "h": 40, "m": [1, .2, -.2, 1, 30, 200], "opacity": 1}, {"id": "g", "type": "group", "name": "Cut", "children": [shape(120, 200, 60, 60, fill={"rgb": "#ffaa00"})], "clip": {"shape": [rect(130, 210, 20, 20)], "rule": "nonzero"}, "opacity": 1})

    def test_a_saved_pdf_opens_again_the_same(self):
        first = export(self.everything(), self.key)
        back = server.open_file(first, "again.pdf")
        self.assertEqual(["First", "Second"], [l["name"] for l in back["drawing"]["layers"]])
        words = [n["text"] for l in back["drawing"]["layers"] for n in server.walk(l["children"]) if n["type"] == "text"]
        self.assertIn("Olá Привіт", words)
        self.assertLess(different(picture(first), picture(export(back["drawing"], back["key"]))), .001)

    def test_words_of_an_opened_file_can_change(self):
        back = server.open_file(export(drawing(text("Letters", 20, 100)), self.key), "a.pdf")
        node = next(n for l in back["drawing"]["layers"] for n in server.walk(l["children"]) if n["type"] == "text")
        same = server.draw_text({**json.loads(json.dumps(node)), "text": "resets", "key": back["key"]})
        self.assertIn("codes", same)  # still the font of the file
        other = server.draw_text({**json.loads(json.dumps(node)), "text": "Wx", "key": back["key"]})
        self.assertIn("W", other["lost"])

    def test_colors_for_print(self):
        data = drawing(shape(10, 10, 50, 50, fill={"rgb": "#000000"}), shape(70, 10, 50, 50, fill={"rgb": "#00aaee", "cmyk": [1, 0, 0, 0]}), text("Color", 10, 120), shape(10, 150, 50, 50, fill={"rgb": "#d26a45"}))
        for mode, wrong in (("cmyk", rb" (rg|RG|g|G)\s"), ("grey", rb" (rg|RG|k|K)\s"), ("rgb", rb" (g|G)\s")):
            with self.subTest(mode), pikepdf.open(io.BytesIO(export(data, self.key, mode=mode))) as pdf:
                words = pdf.pages[0].Contents.read_bytes()
                self.assertIsNone(re.search(wrong, words), words[:500])
                if mode == "cmyk":
                    self.assertRegex(words, rb"\b0 0 0 1 k")  # pure black uses black ink only
                    self.assertRegex(words, rb"\b1 0 0 0 k")  # chosen inks stay
                    self.assertIn("/OutputIntents", pdf.Root)
        grey = picture(export(self.everything(), self.key, mode="grey"))
        self.assertLess(max(max(p) - min(p) for _, p in grey.getcolors(1 << 24)), 4)

    def test_marks_bleed_and_booklet(self):
        with pikepdf.open(io.BytesIO(export(drawing(pages=6), self.key, marks=True, bleed=True))) as pdf:
            page, trim = pdf.pages[0], [float(v) for v in pdf.pages[0].TrimBox]
            self.assertAlmostEqual(200, trim[2] - trim[0], 2)
            self.assertAlmostEqual(218, float(page.BleedBox[2] - page.BleedBox[0]), 2)
        pages = [shape(240 * i, 0, 200, 300, fill={"rgb": f"#{(i + 1) * 25:02x}0000"}) for i in range(6)]
        raw = export(drawing(*pages, pages=6), self.key, booklet=True, bleed=True)
        self.assertEqual(4, len(pdfium.PdfDocument(raw)))
        reds = [[picture(raw, sheet, 1).getpixel((x, 150))[0] // 25 for x in (100, 320)] for sheet in range(4)]
        self.assertEqual([[10, 1], [2, 10], [6, 3], [4, 5]], reds)  # 10 is empty paper
        self.assertEqual([4, 5], [picture(raw, 3, 1).getpixel((x, 150))[0] // 25 for x in (207, 211)])  # nothing between the pages

    def test_other_formats(self):
        data = self.everything()
        self.assertIn(b"<path", export(data, self.key, "svg"))
        clear = Image.open(io.BytesIO(export(data, self.key, "png", dpi=144, clear=True)))
        self.assertEqual((400, 600), clear.size)
        self.assertEqual(0, clear.getpixel((2, 2))[3])
        self.assertEqual("L", Image.open(io.BytesIO(export(data, self.key, "jpg", mode="grey"))).mode)

    def test_shapes(self):
        two = [{"shape": [rect(0, 0, 80, 80)]}, {"shape": [rect(40, 40, 80, 80)]}]
        self.assertEqual([8, 6, 4], [len(shape_tools.combine(way, two)[0]["p"]) for way in ("unite", "minus", "intersect")])
        arc = shape_tools.any_path("M0 0h10a5 5 0 0 1 0 10z")
        self.assertTrue(arc[0]["closed"] and len(arc[0]["p"]) >= 4)

    def test_files_that_do_not_work(self):
        for raw, words in ((b"nothing", "not a PDF"), (b"%!PS-Adobe-3.0", "older kind"), (b"%PDF-1.7 broken", "")):
            with self.assertRaises(ValueError) as caught:
                server.open_file(raw, "x.pdf")
            self.assertIn(words, str(caught.exception))

    def test_deleted_drawings_are_kept_aside(self):
        server.save_drawing(self.key, drawing())
        self.assertIn(self.key, [d["key"] for d in server.drawings()["drawings"]])
        server.remove({"key": self.key})
        self.assertNotIn(self.key, [d["key"] for d in server.drawings()["drawings"]])
        self.assertTrue((server.DATA / "deleted" / self.key / "drawing.json").is_file())


class Page(unittest.TestCase):
    def test_only_this_computer(self):
        web = server.start(0)
        threading.Thread(target=web.serve_forever, daemon=True).start()
        base = f"http://127.0.0.1:{web.server_address[1]}"
        self.addCleanup(web.server_close)
        self.addCleanup(web.shutdown)
        with urllib.request.urlopen(base) as page:
            self.assertIn(b"Ahhbode Vector", page.read())
        for path, headers in (("/", {"Host": "bad.example"}), ("/", {"Origin": "https://bad.example"}), ("/%2e%2e/server.py", {}), ("/drawings/..%2f..%2fserver.py", {})):
            with self.subTest(path=path, headers=headers), self.assertRaises(urllib.error.HTTPError):
                urllib.request.urlopen(urllib.request.Request(base + path, headers=headers))


if __name__ == "__main__":
    unittest.main()
