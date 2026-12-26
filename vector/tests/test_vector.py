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

sys.path[:0] = [str(Path(__file__).resolve().parent.parent), str(Path(__file__).resolve().parents[2] / "shared")]
import pikepdf  # noqa: E402
import pypdfium2 as pdfium  # noqa: E402
from PIL import Image, ImageChops, ImageDraw  # noqa: E402

import pdf_read  # noqa: E402
import server  # noqa: E402
import shape_tools  # noqa: E402
from shapes import rect  # noqa: E402
from text import engine, hyphen  # noqa: E402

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


def every(nodes):
    for node in nodes:
        yield node
        yield from every(node.get("children", []))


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
        self.assertIsNone(same["lost"])
        self.assertIn("inside", same["font"])  # still the font of the file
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

    def test_illustrator_files_without_a_pdf(self):
        dots = bytes([255, 0, 0, 0, 255, 0])
        native = ("%!PS-Adobe-3.0 \r%%Creator: Adobe Illustrator(R) 24.0\r%AI9_ColorModel: 1\r%%BeginSetup\r%AI5_BeginGradient: (Sky)\r(Sky) 0 2 Bd\r[\r"
                  "%_0 0 0 0 1 0 0 2 1 6 50 100 Bs\r%_0 0 0 0 0 0 1 2 1 6 50 0 Bs\r%AI5_EndGradient\r"
                  "%_100 50 /RealPoint\r%_ (PositionPoint1) ,\r%_300 -250 /RealPoint\r%_ (PositionPoint2) ,\r%_; ,\r%_; (ArtboardArray) ,\r%%EndSetup\r"
                  "%AI5_BeginLayer\r1 1 1 1 0 0 1 0 79 128 255 0 50 0 Lb\r(Back \\(1\\)) Ln\r0 .5 1 0 k 1 0 0 0 K 3 w 0 XR\r110 40 m 150 40 L 150 0 L 110 0 L 110 40 L b\r"
                  "%_/Square :\r%_1 0 0 0 k 0 0 m 9 9 L f\r"
                  "*u 160 40 m 200 40 L 200 0 L 160 0 L f 1 XR 170 30 m 190 30 L 190 10 L 170 10 L f *U 0 XR\r"
                  "q 210 40 m 250 40 L 250 0 L f 210 20 m 230 40 250 20 230 0 C 210 20 l W n Q\r"
                  "Bb 1 (Sky) 0 0 0 1 1 0 0 1 0 0 Bg 60 0 0 60 110 -40 Xm 110 -20 m 170 -20 L 170 -60 L 110 -60 L f 0 BB\r"
                  "%AI5_BeginRaster\r/DeviceRGB XN\r[10 0 0 10 200 -20 ] 2 1 0 Xh\r%%BeginData: 9\rXI\n").encode() + dots + b"%%EndData\rXH\r%AI5_EndRaster\rLB\r%AI5_EndLayer--\r%%Trailer\r%%EOF"
        self.check_native(server.open_file(native, "old.ai"))
        import zlib
        pdf = pikepdf.new()
        page = pdf.add_blank_page(page_size=(200, 300))
        packed = b"%!PS-Adobe-3.0\r%AI12_CompressedData" + zlib.compress(native)
        private = {f"/AIPrivateData{i + 1}": pdf.make_stream(packed[at:at + 200]) for i, at in enumerate(range(0, len(packed), 200))}
        page.PieceInfo = pikepdf.Dictionary(Illustrator=pikepdf.Dictionary(Private=pikepdf.Dictionary({**private, "/NumBlock": len(private)})))
        page.Resources = pikepdf.Dictionary(Font=pikepdf.Dictionary(F=pikepdf.Dictionary(Type=pikepdf.Name.Font, Subtype=pikepdf.Name.Type1, BaseFont=pikepdf.Name.Helvetica)))
        page.Contents = pdf.make_stream(b"BT /F 9 Tf 10 100 Td (This is an Adobe Illustrator File that was saved without PDF Content.) Tj ET")
        out = io.BytesIO()
        pdf.save(out)
        self.check_native(server.open_file(out.getvalue(), "new.ai"))

    def check_native(self, opened):
        data = opened["drawing"]
        self.assertEqual([(100, -50, 200, 300)], [(b["x"], b["y"], b["w"], b["h"]) for b in data["artboards"]])
        self.assertEqual(["Back (1)"], [l["name"] for l in data["layers"]])
        square, ring, cut, ramp, shot = data["layers"][0]["children"]
        self.assertEqual([0, .5, 1, 0], square["fill"]["cmyk"])
        self.assertEqual((3, 4, True), (square["width"], len(square["shape"][0]["p"]), square["shape"][0]["closed"]))
        self.assertEqual(2, len(ring["shape"]))
        self.assertEqual((1, 1), (len(cut["children"]), len(cut["clip"]["shape"])))
        view = picture(export(data, opened["key"], bleed=False), 0, 1)
        self.assertEqual((255, 255, 255), view.getpixel((80, 30)))  # the hole of the ring
        left, right = view.getpixel((13, 90)), view.getpixel((67, 90))
        self.assertTrue(left[2] > 200 > left[0] and right[0] > 200 > right[2], (left, right))
        self.assertEqual([(255, 0, 0), (0, 255, 0)], [view.getpixel((x, 75)) for x in (105, 115)])

    def test_empty_lines_in_text(self):
        self.assertGreater(text("One\n\nTwo", 0, 0)["box"][3], 40)

    def test_places_for_the_writing_mark(self):
        words = " Olá 😀\n\ndois"
        lines = server.draw_text(text(words, 0, 0))["lines"]
        self.assertEqual([len(w.encode("utf-16-le")) // 2 + 1 for w in words.split("\n")], [len(l["x"]) for l in lines])
        self.assertEqual(lines[0]["x"], sorted(lines[0]["x"]))
        broken = server.draw_text({**text("", 0, 0), "text": "many words in a narrow frame", "wrap": 60})["lines"]
        self.assertEqual(len("many words in a narrow frame") + 1, sum(len(l["x"]) for l in broken))

    def test_what_the_eraser_leaves(self):
        rub = lambda one, points: server.erase({"shapes": [{"shape": [{"closed": False, "p": [[0, 0] * 3, [100, 0] * 3]}], **one}], "points": points, "width": 20})["left"][0]
        across, beside = [[50, -30], [50, 30]], [[0, 14], [100, 14]]
        self.assertIsNone(rub({"line": {"width": 2}}, beside))
        thin = rub({"line": {"width": 2, "cap": "round"}}, across)
        self.assertEqual((2, []), (len(thin["lines"]), thin["ink"]))
        self.assertAlmostEqual(39, thin["lines"][0][0]["p"][-1][0], delta=.1)  # the round end reaches the circle, not into it
        self.assertEqual(([], 1), (rub({"line": {"width": 12}}, beside)["lines"], len(rub({"line": {"width": 12}}, beside)["ink"])))
        self.assertEqual({"fill": [], "lines": [], "ink": []}, rub({"line": {"width": 4}}, [[-20, 0], [120, 0]]))

    def test_words_are_divided(self):
        divided = lambda word, language: "-".join(word[a:b] for a, b in zip((0, *hyphen.places(word, language)), (*hyphen.places(word, language), len(word))))
        self.assertEqual("hy-phen-ation", divided("hyphenation", "en"))
        self.assertEqual("de-sen-vol-vi-mento", divided("desenvolvimento", "pt"))
        self.assertIn("-", divided("університет", "uk"))
        self.assertEqual((), hyphen.places("Wort", "de"))

    def test_lines_fill_their_frame(self):
        server.ready()
        words = "Many quiet words stand in this narrow frame and every line but the last one reaches both of its sides"
        out = engine.layout({"text": words, "style": {"fontSize": 10, "language": "en"}, "paragraph": {"justification": "justify-left", "autoHyphenate": True}, "frames": [{"width": 120}]})
        self.assertGreater(len(out["lines"]), 3)
        edges = [max(g["m"][4] for g in out["glyphs"] if abs(g["m"][5] - line["y"]) < .1) for line in out["lines"]]
        self.assertTrue(all(e > 105 for e in edges[:-1]), edges)

    def test_detailed_text_in_files(self):
        look = {"runs": [{"n": 5, "s": {"fontSize": 34, "fill": {"rgb": "#cc0033"}, "underline": True}}, {"n": 6, "s": {"baselineShift": 6, "horizontalScale": 1.5, "characterRotation": 12}}]}
        rich = text("Large lifted and plain words", 10, 60, wrap=180, height=90, para={"spaceAfter": 6, "justification": "justify-left"}, **look)
        rich.update({k: v for k, v in server.draw_text(dict(rich)).items() if k in ("d", "box", "bits")})
        around = text("Along a curve", 0, 0, along={"path": [{"closed": False, "p": [[20, 220, 20, 220, 60, 160], [180, 220, 140, 160, 180, 220]]}], "start": 0, "end": 1})
        self.assertEqual({"#cc0033", None}, {(b.get("fill") or {}).get("rgb") for b in rich["bits"]})
        data = drawing(rich, around)
        view = picture(export(data, self.key))
        colors = {c for _, c in view.getcolors(1 << 20)}
        self.assertIn((204, 0, 51), colors)
        self.assertLess(different(view, picture(export(data, self.key, "ai"))), .001)
        back = server.open_file(export(data, self.key), "a.pdf")
        self.assertLess(different(view, picture(export(back["drawing"], back["key"]))), .001)
        self.assertIn(b"#cc0033", export(data, self.key, "svg"))

    def test_text_flows_through_frames(self):
        words = "One text that is far too long for a single small frame and goes on in the next one until the end"
        server.ready()
        first = {**text("", 0, 0, size=10, wrap=80, height=40, top=0), "text": words, "next": ["second"]}
        second = {**first, "id": "second", "text": "", "next": None, "from": first["id"], "m": [1, 0, 0, 1, 100, 0], "height": 200}
        out = engine.layout({"text": words, "style": {"fontSize": 12}, "frames": [{"width": 80, "height": 40, "top": 0}, {"width": 80, "height": 200, "top": 0}]})
        self.assertEqual({0, 1}, {line["frame"] for line in out["lines"]})
        self.assertFalse(out["rest"])
        done = server.draw_text({**first, "chain": [second]})
        self.assertTrue(done["d"] and done["chain"][0]["d"] and not done["rest"])
        self.assertEqual(" ", words[done["cut"][0] - 1])  # the second frame starts with a whole word
        self.assertTrue(engine.layout({"text": words, "style": {"fontSize": 12}, "frames": [{"width": 80, "height": 40, "top": 0}]})["rest"])

    def test_large_words_push_a_line_down(self):
        server.ready()
        words = "small words small words LARGE small words at the end"
        round_ = [rect(0, 0, 160, 300)]
        lines = engine.layout({"text": words, "style": {"fontSize": 10}, "runs": [{"length": 24, "style": {}}, {"length": 5, "style": {"fontSize": 40}}], "frames": [{"shape": round_}]})["lines"]
        self.assertGreater(len(lines), 1)
        for above, below in zip(lines, lines[1:]):
            self.assertGreaterEqual(below["y"] - below["up"], above["y"] - 1)

    def test_outline_of_a_line(self):
        out = server.outline({"shape": [{"closed": False, "p": [[0, 0] * 3, [100, 0] * 3]}], "width": 10})["shape"]
        points = [a[:2] for p in out for a in p["p"]]
        self.assertEqual((0, -5, 100, 5), (min(x for x, _ in points), min(y for _, y in points), max(x for x, _ in points), max(y for _, y in points)))

    def test_cutting(self):
        two = [{"shape": [rect(0, 0, 100, 100)], "rule": None, "fill": {"rgb": "#000000"}}, {"shape": [rect(50, 0, 100, 100)], "rule": None, "fill": {"rgb": "#000000"}}]
        faces = server.faces({"shapes": two})["faces"]
        self.assertEqual([[0], [0, 1], [1]], sorted(f["of"] for f in faces))
        built = server.build({"shapes": two, "faces": [faces[0]["shape"]]})
        self.assertEqual(2, len(built["left"]))
        self.assertEqual({"divide": 3, "trim": 2, "crop": 1, "minusBack": 1}, {way: len(server.pathfinder({"way": way, "shapes": two})["made"]) for way in ("divide", "trim", "crop", "minusBack")})
        left = server.erase({"shapes": two[:1], "points": [[-20, 50], [120, 50]], "width": 10})["left"][0]
        self.assertEqual(2, len(left["fill"]))
        self.assertEqual(2, len(server.knife({"shapes": two[:1], "line": [{"closed": False, "p": [[30, -5] * 3, [30, 105] * 3]}]})["left"][0]))
        points = [a[:2] for p in server.offset({"shapes": two[:1], "distance": 5, "join": "miter", "miter": 4})["shapes"][0] for a in p["p"]]
        self.assertEqual((-5, 105), (min(x for x, _ in points), max(x for x, _ in points)))

    def traced(self, picture_, **set_):
        raw = io.BytesIO()
        picture_.save(raw, "PNG")
        return server.trace({"key": self.key, "src": server.add_picture(raw.getvalue(), self.key)["src"], "set": set_, "side": 900})

    def test_trace_a_drawing_under_a_lamp(self):
        import numpy as np
        shot = Image.new("L", (900, 600), 255)
        pen = ImageDraw.Draw(shot)
        pen.ellipse((100, 100, 400, 400), outline=40, width=6)
        pen.line((500, 150, 800, 450), fill=150, width=5)  # a faint line
        light = np.linspace(250, 110, 900)[None, :, None] * [1, .95, .85]  # yellow light and a dark side
        noise = np.random.default_rng(1).normal(0, 4, (600, 900, 1))
        photo = Image.fromarray(np.clip(np.asarray(shot)[..., None] / 255 * light + noise, 0, 255).astype("uint8"))
        out = self.traced(photo)
        self.assertEqual(("ink", 1), (out["looks"], out["colors"]))
        self.assertEqual(2, len(out["shapes"]), "the ring and the line, and nothing of the paper")
        self.assertEqual([4, 4], sorted(len(p["p"]) for p in max(out["shapes"], key=lambda s: len(s["shape"]))["shape"]))  # two circles
        lines = self.traced(photo, preset="lines")["shapes"]
        self.assertEqual(2, len(lines))
        self.assertTrue(all(3 < s["width"] < 8 for s in lines), lines)

    def test_trace_artwork(self):
        art = Image.new("RGB", (400, 300), "white")
        pen = ImageDraw.Draw(art)
        pen.rectangle((50, 50, 200, 200), fill="#1d3557")
        pen.ellipse((150, 100, 300, 250), fill="#c98a4b")
        out = self.traced(art)
        self.assertEqual("flat", out["looks"])
        self.assertEqual({"#ffffff", "#1d3557", "#c98a4b"}, {s["fill"] for s in out["shapes"]})
        square = next(s for s in out["shapes"] if s["fill"] == "#1d3557")["shape"][0]["p"]
        self.assertTrue(any(abs(a[0] - 50) < .6 and abs(a[1] - 50) < .6 for a in square), "a sharp corner in its place")

    def test_the_drawing_inside_a_saved_file(self):
        import pikepdf
        whole = self.everything()
        whole["layers"][0]["children"][0]["brush"] = {"name": "Mine"}
        raw = server.make_file({"drawing": whole, "whole": whole, "key": self.key, "format": "ai"})[0]
        back = server.open_file(raw, "a.ai")
        self.assertEqual({"name": "Mine"}, back["drawing"]["layers"][0]["children"][0].get("brush"))
        src = next(n["src"] for n in every(back["drawing"]["layers"]) if n["type"] == "image")
        self.assertTrue((server.folder(back["key"]) / src).is_file())
        with pikepdf.open(io.BytesIO(raw)) as pdf:  # another program changed a page: now the pages count
            pdf.pages[0].contents_add(b"q Q")
            out = io.BytesIO()
            pdf.save(out)
        self.assertFalse(any(n.get("brush") for n in every(server.open_file(out.getvalue(), "a.ai")["drawing"]["layers"])))

    def test_paste_from_another_drawing(self):
        first = server.open_file(export(drawing(text("Fonte", 20, 60), shape(5, 5, 20, 20)), server.new_folder()), "a.pdf")
        node = [n for n in every(first["drawing"]["layers"]) if n["type"] == "text"][0]
        key = server.new_folder()
        moved = server.bring({"key": key, "from": first["key"], "nodes": [node]})["nodes"][0]
        self.assertIn("inside", server.draw_text({**moved, "key": key, "text": "Fon"})["font"])  # the font of the file came along
        self.assertGreater(len(export(drawing(moved), key)), 500)

    def test_files_that_do_not_work(self):
        for raw, words in ((b"nothing", "not a PDF"), (b"%!PS-Adobe-3.0", "not made by Illustrator"), (b"%PDF-1.7 broken", "")):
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
