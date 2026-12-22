"""Checks for the engine and the local server. Run: python -m unittest discover tests"""
import hashlib
import json
import os
import subprocess
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
os.environ.setdefault("EDITOR_ENCODER", "libx264")
import engine
import extras
import picker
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

    def export(self, *parts):
        segments = [{"m": "a", "in": a, "out": b, "color": {}, "volume": 100} for a, b in parts]
        with tempfile.TemporaryDirectory(dir=self.folder) as work:
            out = Path(work) / "out.mp4"
            engine.export(segments, {"a": self.info}, Path(work), out, lambda p: None)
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

    def test_page_loads(self):
        self.assertEqual(self.status("/"), 200)

    def test_other_sites_and_files_are_refused(self):
        self.assertEqual(self.status("/api/state", Host="example.test"), 403)
        self.assertEqual(self.status("/api/state", Origin="http://example.test"), 403)
        self.assertEqual(self.status("/..%2fserver.py"), 404)
        self.assertEqual(self.status("/media/..%2f..%2fserver.py"), 404)

    def test_an_interrupted_download_continues_and_is_checked(self):
        with tempfile.TemporaryDirectory() as folder:
            page = (server.WEB / "app.js").read_bytes()
            out, url = Path(folder) / "app.js", f"http://127.0.0.1:{self.server.server_address[1]}/app.js"
            (Path(folder) / "app.js.part").write_bytes(page[:1000])
            seen = []
            extras.download(url, out, hashlib.sha256(page).hexdigest(), seen.append)
            self.assertEqual(out.read_bytes(), page)
            self.assertEqual(seen[-1], len(page))
            with self.assertRaises(RuntimeError):
                extras.download(url, Path(folder) / "wrong", "0" * 64)
            self.assertEqual([p.name for p in Path(folder).iterdir()], ["app.js"])

    def test_file_window_answers(self):
        self.assertEqual(picker.split("C:\\a b\\one.mp4\0\0\0"), ["C:\\a b\\one.mp4"])
        self.assertEqual(picker.split("C:\\\0one.mp4\0two.mov\0\0"), ["C:\\one.mp4", "C:\\two.mov"])
        self.assertEqual(picker.split("\0\0"), [])


if __name__ == "__main__":
    unittest.main()
