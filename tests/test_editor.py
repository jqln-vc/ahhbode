"""Checks for the engine and the local server. Run: python -m unittest discover tests"""
import json
import os
import subprocess
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from array import array
from http.server import ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
os.environ.setdefault("EDITOR_ENCODER", "libx264")
import engine
import overlays
import server

RATE, FRAMES, W, H = 25, 1700, 384, 64


def numbered_video(path):
    """Each frame carries its own number as 12 black or white blocks."""
    job = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "gray", "-s", f"{W}x{H}", "-r", str(RATE),
                            "-i", "-", "-f", "lavfi", "-i", "sine=r=48000", "-shortest", "-pix_fmt", "yuv420p", "-c:v", "libx264",
                            "-preset", "ultrafast", "-c:a", "aac", str(path)], stdin=subprocess.PIPE)
    for i in range(FRAMES):
        job.stdin.write(b"".join((b"\xeb" if i >> k & 1 else b"\x10") * 32 for k in range(12)) * H)
    job.stdin.close()
    if job.wait():
        raise RuntimeError("The test video could not be made.")


def frame_numbers(path):
    raw = engine.run(["ffmpeg", "-v", "error", "-i", path, "-vf", "format=gray", "-f", "rawvideo", "-"])
    return [sum((raw[k * W * H + W * 32 + j * 32 + 16] > 128) << j for j in range(12)) for k in range(len(raw) // (W * H))]


class Editor(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = tempfile.TemporaryDirectory()
        cls.folder = Path(cls.temp.name)
        cls.video = cls.folder / "numbers.mp4"
        numbered_video(cls.video)
        cls.info = dict(engine.probe(cls.video), source=str(cls.video))

    @classmethod
    def tearDownClass(cls):
        cls.temp.cleanup()

    def export(self, *parts, layers=(), captions=None):
        segments = [{"m": "a", "in": a, "out": b, "color": {}, "volume": 100} for a, b in parts]
        with tempfile.TemporaryDirectory(dir=self.folder) as work:
            out = Path(work) / "out.mp4"
            engine.export(segments, {"a": self.info}, Path(work), out, lambda p: None, layers, captions)
            data = json.loads(engine.run(["ffprobe", "-v", "error", "-show_entries", "stream=duration", "-of", "json", out]))
            return frame_numbers(out), [float(s["duration"]) for s in data["streams"]]

    def test_long_export_keeps_every_frame(self):
        numbers, lengths = self.export((3.37, 66.2))
        self.assertEqual(numbers, list(range(numbers[0], numbers[0] + len(numbers))))
        self.assertAlmostEqual(lengths[0], 62.84, delta=0.05)
        self.assertAlmostEqual(lengths[0], lengths[1], delta=0.03)

    def test_cuts_join_at_the_right_frames(self):
        numbers, _ = self.export((2, 3), (10, 11))
        self.assertEqual(numbers, [*range(50, 75), *range(250, 275)])

    def test_layers_keep_every_frame_and_show_only_in_their_time(self):
        picture = self.folder / "white.png"
        engine.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "color=white:s=32x64", "-frames:v", "1", picture])
        layer = {"kind": "picture", "source": picture, "from": 1.0, "to": 1.52, "move": "none", "box": [11 / 12, 0, 1 / 12, 1, 0]}
        captions = {"style": "fill", "color": "#e2a865", "px": 1, "lines": [
            {"from": 0.2, "to": 1.9, "y": 0, "wide": 5, "rows": [], "words": [[0.2, 1, "{\\an8}"], [1, 1.8, "text"]]}]}
        numbers, lengths = self.export((2, 3), (10, 11), layers=[layer], captions=captions)
        plain = [*range(50, 75), *range(250, 275)]
        self.assertEqual(numbers, [n | 2048 if 25 <= i < 38 else n for i, n in enumerate(plain)])
        self.assertAlmostEqual(lengths[0], lengths[1], delta=0.03)

    def test_sound_of_a_video_on_top_plays_only_in_its_time(self):
        video = {"kind": "video", "source": str(self.video), "src": 4, "from": .5, "to": 1.5, "move": "none", "box": [.5, 0, .5, 1, 0], "volume": 100, "audio": True, "matrix": "bt709"}
        segments = [{"m": "a", "in": 2, "out": 4, "color": {}, "volume": 0}]
        with tempfile.TemporaryDirectory(dir=self.folder) as work:
            out = Path(work) / "out.mp4"
            engine.export(segments, {"a": self.info}, Path(work), out, lambda p: None, [video], None)
            raw = array("h", engine.run(["ffmpeg", "-v", "error", "-i", out, "-vn", "-ac", "1", "-ar", "8000", "-f", "s16le", "-"]))
        loud = [max(map(abs, raw[int(t * 8000):int(t * 8000) + 800])) for t in (.2, 1, 1.8)]
        self.assertLess(loud[0], 50)
        self.assertGreater(loud[1], 1000)
        self.assertLess(loud[2], 50)

    def test_speech_cannot_act_as_a_caption_command(self):
        self.assertEqual(overlays.plain("{\\an8} one\\N two\n"), "(/an8) one/N two")

    def test_neutral_color_changes_nothing(self):
        matrix = engine.color_matrix({})
        self.assertEqual([[round(v, 6) for v in row] for row in matrix], [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]])


class LocalServer(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def status(self, path, **headers):
        request = urllib.request.Request(f"http://127.0.0.1:{self.server.server_address[1]}{path}", headers=headers)
        try:
            with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(request) as answer:
                return answer.status
        except urllib.error.HTTPError as error:
            error.close()
            return error.code

    def test_layers_from_the_page_are_checked(self):
        good = {"kind": "picture", "asset": "x.png", "from": 0, "to": 1, "move": "fade", "box": [0, 0, 1, 1, 0]}
        for bad in ({"asset": "../server.py"}, {"asset": "none.png"}, {"to": float("nan")}, {"kind": "other"}, {"box": [0, 0, 0, 1, 0]}):
            with self.assertRaises((ValueError, KeyError)):
                server.clean_layers([{**good, **bad}])

    def test_page_loads(self):
        self.assertEqual(self.status("/"), 200)

    def test_other_sites_and_files_are_refused(self):
        self.assertEqual(self.status("/api/state", Host="example.test"), 403)
        self.assertEqual(self.status("/api/state", Origin="http://example.test"), 403)
        self.assertEqual(self.status("/..%2fserver.py"), 404)
        self.assertEqual(self.status("/media/..%2f..%2fserver.py"), 404)


if __name__ == "__main__":
    unittest.main()
