"""Checks for the engine and the local server. Run: python -m unittest discover tests"""
import hashlib
import importlib.util
import json
import os
import re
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
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
os.environ.setdefault("EDITOR_ENCODER", "libx264")
import claude_link
import engine
import extras
import faces
import looks
import overlays
import picker
import projects
import server
import shorts
import thumbs
import tweak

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

    def export(self, *parts, layers=(), captions=None, info=None):
        segments = [{"m": "a", "in": a, "out": b, "color": {}, "volume": 100} for a, b in parts]
        with tempfile.TemporaryDirectory(dir=self.folder) as work:
            out = Path(work) / "out.mp4"
            engine.export(segments, {"a": info or self.info}, Path(work), out, lambda p: None, layers, captions)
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

    def test_camera_and_mkv_files_keep_every_frame(self):
        for name in ("camera.mts", "screen.mkv"):  # their sound begins a little before the picture
            path = self.folder / name
            engine.run(["ffmpeg", "-v", "error", "-y", "-i", self.video, "-c:v", "libx264", "-preset", "ultrafast", "-g", "30", "-c:a", "aac", path])
            numbers, _ = self.export((2, 3), (10, 11), info=dict(engine.probe(path), source=str(path)))
            self.assertEqual(len(numbers), 50)
            for part, first in ((numbers[:25], 50), (numbers[25:], 250)):
                self.assertEqual(part, list(range(part[0], part[0] + 25)))
                self.assertAlmostEqual(part[0], first, delta=1)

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

    @unittest.skipUnless(importlib.util.find_spec("cv2"), "OpenCV is not installed")
    def test_look_keeps_every_frame(self):
        import numpy
        item, before = dict(self.info, id="a"), (looks._see, looks.CACHE)
        looks._see, looks.CACHE = lambda picture: numpy.ones((256, 256), "float32"), self.folder / "cache"  # the speaker fills the frame
        try:
            look = {"kind": "look", "style": "outline", "color": "#b5573a", "m": "a", "s": 10.0, "from": .6, "to": 1.6}
            with tempfile.TemporaryDirectory(dir=self.folder) as work:
                engine.export([{"m": "a", "in": a, "out": b, "color": {}, "volume": 100} for a, b in ((2, 3), (10, 11))], {"a": item}, Path(work), Path(work) / "out.mp4", lambda p: None, [look])
                self.assertEqual(frame_numbers(Path(work) / "out.mp4"), [*range(50, 75), *range(250, 275)])
            name, first = looks.preview(item, self.video, 4, 6, look, lambda p: None)
            self.assertEqual(looks.preview(item, self.video, 4.5, 5, look, lambda p: self.fail("made again")), (name, first))
        finally:
            looks._see, looks.CACHE = before

    @unittest.skipUnless(importlib.util.find_spec("cv2"), "OpenCV is not installed")
    def test_words_of_a_look_open_from_any_folder(self):
        folder = self.folder / "Відео é"  # on Windows, OpenCV cannot open such a path by itself
        folder.mkdir()
        words = folder / "words.png"
        engine.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "color=white:s=64x32,format=rgba", "-frames:v", "1", words])
        painter = looks.Painter({"style": "natural", "color": "#b5573a", "words": str(words), "wide": .5, "high": .25}, (128, 72), 25)
        self.assertEqual(painter.words.shape, (18, 64, 4))

    def test_zoom_and_music_keep_every_frame(self):
        music = self.folder / "tune.wav"
        engine.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "sine=r=44100", "-t", "0.7", music])
        layers = [{"kind": "zoom", "from": .4, "to": 1.4, "k0": 1.0, "k1": 1.04, "x": .5, "y": .5},
                  {"kind": "music", "source": music, "from": .5, "to": 2, "src": 0, "volume": 100, "gain": [1.0] * 10 + [0.0] * 30}]
        segments = [{"m": "a", "in": a, "out": b, "color": {}, "volume": 0, "denoise": True} for a, b in ((2, 3), (10, 11))]
        with tempfile.TemporaryDirectory(dir=self.folder) as work:
            out = Path(work) / "out.mp4"
            engine.export(segments, {"a": self.info}, Path(work), out, lambda p: None, layers)
            self.assertEqual(frame_numbers(out), [*range(50, 75), *range(250, 275)])
            raw = array("h", engine.run(["ffmpeg", "-v", "error", "-i", out, "-vn", "-ac", "1", "-ar", "8000", "-f", "s16le", "-"]))
        loud = [max(map(abs, raw[int(t * 8000):int(t * 8000) + 800])) for t in (.2, .8, 1.5)]
        self.assertLess(loud[0], 50)
        self.assertGreater(loud[1], 1000)
        self.assertLess(loud[2], 50)

    def test_drawing_plays_in_step_across_a_cut(self):
        frames = self.folder / "drawing.frames"  # 25 a second: clear for one second, then white
        frames.write_bytes(engine.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "color=black@0:s=32x64:r=25:d=1,format=rgba", "-f", "lavfi",
                                       "-i", "color=white:s=32x64:r=25:d=1,format=rgba", "-filter_complex", "concat=n=2", "-c:v", "png", "-f", "image2pipe", "-"]))
        layer = {"kind": "frames", "source": frames, "from": .4, "to": 1.8, "move": "none", "box": [11 / 12, 0, 1 / 12, 1, 0]}
        numbers, _ = self.export((2, 3), (10, 11), layers=[layer])
        self.assertEqual(numbers, [n | 2048 if 35 <= i < 45 else n for i, n in enumerate([*range(50, 75), *range(250, 275)])])

    def test_speech_cannot_act_as_a_caption_command(self):
        self.assertEqual(overlays.plain("{\\an8} one\\N two\n"), "(/an8) one/N two")

    def test_neutral_color_changes_nothing(self):
        matrix = engine.color_matrix({})
        self.assertEqual([[round(v, 6) for v in row] for row in matrix], [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]])


def patches(path, extra, *codec):
    """Two seconds with a red, a green, a blue, and a grey corner, and a beep at one second."""
    parts = "".join(f"drawbox={x}:{y}:160:120:{c}:fill," for x, y, c in ((0, 0, "0xc82828"), (160, 0, "0x28a03c"), (0, 120, "0x283cb4"), (160, 120, "0x808080")))
    engine.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "color=black:s=320x240:r=25:d=2,format=gbrp", "-f", "lavfi", "-i",
                "sine=r=48000:d=2,volume='between(t,1,1.1)':eval=frame", "-vf", parts + extra, *codec, "-c:a", "aac", path])


class Formats(unittest.TestCase):
    """Unusual recordings must come out as common video with the same colors, shape, and timing."""
    COLORS = [(200, 40, 40), (40, 160, 60), (40, 60, 180), (128, 128, 128)]
    X264 = ("-c:v", "libx264", "-preset", "ultrafast")

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.folder = Path(self.temp.name)

    def export(self, path, **options):
        item = dict(engine.probe(path), source=str(path), id="a")
        out = self.folder / "out.mov"
        with tempfile.TemporaryDirectory(dir=self.folder) as work:
            engine.export([{"m": "a", "in": 0.4, "out": 1.6, "color": {}, "volume": 100}], {"a": item}, Path(work), out, lambda p: None, **options)
        return item, out

    def check(self, path, size, near=10, **options):
        item, out = self.export(path, **options)
        w, h = size
        raw = engine.run(["ffmpeg", "-v", "error", "-i", out, "-vf", "scale=in_color_matrix=bt709", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"])
        self.assertEqual(len(raw), w * h * 3 * 30)
        for (x, y), color in zip(((1, 1), (3, 1), (1, 3), (3, 3)), self.COLORS):
            at = (10 * h * w + h * y // 4 * w + w * x // 4) * 3
            for got, wanted in zip(raw[at:at + 3], color):
                self.assertAlmostEqual(got, wanted, delta=near)
        sound = array("h", engine.run(["ffmpeg", "-v", "error", "-i", out, "-vn", "-ac", "1", "-ar", "8000", "-f", "s16le", "-"]))
        self.assertAlmostEqual(next(i for i, v in enumerate(sound) if abs(v) > 1500) / 8000, 0.6, delta=0.035)
        return item

    def test_colors_of_older_and_full_range_recordings(self):
        for matrix, space, span in (("bt601", "smpte170m", "tv"), ("bt709", "bt709", "pc")):
            path = self.folder / f"{matrix}{span}.mp4"
            patches(path, f"scale=out_color_matrix={matrix}:out_range={span},format=yuv{'j' if span == 'pc' else ''}420p,setparams=range={span}:colorspace={space}", *self.X264)
            self.check(path, (320, 240))

    def test_hdr_becomes_ordinary_color(self):
        path = self.folder / "hdr.mov"
        patches(path, "scale=out_color_matrix=bt709:out_range=tv,format=yuv444p10le,setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709,"
                "zscale=t=linear:npl=203,format=gbrpf32le,zscale=p=2020:t=smpte2084:m=2020_ncl:r=tv:npl=203,format=yuv420p10le",
                "-c:v", "libx265", "-preset", "ultrafast", "-x265-params", "log-level=error", "-color_primaries", "bt2020", "-color_trc", "smpte2084", "-colorspace", "bt2020nc")
        self.assertEqual(self.check(path, (320, 240), near=20)["hdr"], "pq")
        self.check(path, (160, 120), near=20, scaled=(160, 120))

    def test_camera_files_and_pixels_that_are_not_square(self):
        path = self.folder / "camera.mts"
        patches(path, "scale=240:240:out_color_matrix=bt709:out_range=tv,setsar=4/3,format=yuv420p,setparams=colorspace=bt709", *self.X264, "-g", "12")
        self.assertTrue(self.check(path, (320, 240))["stream"])

    def test_every_kind_of_file(self):
        path = self.folder / "plain.mp4"
        patches(path, "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,setparams=colorspace=bt709", *self.X264)
        for kind, codecs in {"mp4": ["h264", "aac"], "small": ["hevc", "aac"], "edit": ["prores", "pcm_s16le"]}.items():
            self.check(path, (320, 240), kind=kind)
            found = json.loads(engine.run(["ffprobe", "-v", "error", "-show_entries", "stream=codec_name", "-of", "json", self.folder / "out.mov"]))
            self.assertEqual([s["codec_name"] for s in found["streams"]], codecs)

    def test_only_the_sound(self):
        path = self.folder / "plain.mp4"
        patches(path, "format=yuv420p", *self.X264)
        item, out = dict(engine.probe(path), source=str(path)), self.folder / "out.mp3"
        music = {"kind": "music", "source": path, "from": 0, "to": 1, "src": 0, "volume": 50, "gain": [1.0] * 20}
        for layers in ((), [music]):
            with tempfile.TemporaryDirectory(dir=self.folder) as work:
                engine.export([{"m": "a", "in": 0, "out": 2, "color": {}, "volume": 100}], {"a": item}, Path(work), out, lambda p: None, layers, kind="sound")
            self.assertAlmostEqual(engine.sound_length(out), 2, delta=0.1)

    def test_uneven_and_very_high_frame_rates(self):
        for average, base, wanted in (("30000/1001", "30000/1001", 30000 / 1001), ("107/5", "25/1", 25), ("2987/100", "90000/1", 30000 / 1001),
                                      ("240/1", "240/1", 60), ("15/1", "15/1", 15), ("0/0", "0/0", 30)):
            self.assertAlmostEqual(engine.steady_rate(average, base), wanted, places=3)


class Shorts(unittest.TestCase):
    def test_frame_holds_still_then_follows_a_walk(self):
        seated = [0.3 + 0.01 * (i % 3) for i in range(40)]
        walk = [0.3 + 0.05 * i for i in range(1, 9)]
        path = shorts.steer(seated + walk + [0.7] * 20, 10, 0.3164)
        self.assertEqual(path[0][1], path[1][1])  # no movement while seated
        self.assertGreater(path[1][0], 19)
        self.assertAlmostEqual(path[-1][1], 0.7, delta=0.01)

    def test_one_wrong_face_and_missing_faces_do_not_move_the_frame(self):
        self.assertEqual(len(shorts.steer([0.4] * 10 + [0.9] + [None] * 6 + [0.4] * 10, 0, 0.3164)), 1)
        self.assertEqual(shorts.steer([None] * 8, 5, 0.3164), [[5, 0.5]])

    def test_answers_of_the_wrong_shape_give_no_shorts(self):
        facts = {"usage": {}, "resets_at": None}
        for message, shorts_found in (('```json\n{"shorts":[{"from":"S1"}],"thumbnail":["a"]}\n```', 1), ('{"shorts":"none"}', 0), ("No.", 0)):
            with mock.patch.object(claude_link, "_send", return_value=(message, facts)):
                answer = claude_link.find_shorts("text")
            self.assertEqual(len(answer["shorts"]), shorts_found)
            self.assertIsInstance(answer["thumbnail"], list)

    def test_vertical_export_follows_a_long_path(self):
        """The picture is a slope from black to white, so its brightness tells where the frame was."""
        with tempfile.TemporaryDirectory() as folder:
            work = Path(folder)
            engine.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "color=black:s=640x360:r=25:d=20,format=gray,geq=lum='16+X*219/640'",
                        "-pix_fmt", "yuv420p", "-c:v", "libx264", "-preset", "ultrafast", work / "slope.mp4"])
            info = dict(engine.probe(work / "slope.mp4"), source=work / "slope.mp4")
            path = [[i / 10, 0.2 + 0.6 * i / 200] for i in range(201)]  # far more points than FFmpeg can nest
            seg = {"m": "a", "in": 0, "out": 20, "color": {}, "volume": 100, "crop": path}
            engine.export([seg], {"a": info}, work, work / "out.mp4", lambda p: None, size=(90, 160))
            raw = engine.run(["ffmpeg", "-v", "error", "-i", work / "out.mp4", "-vf", "scale=1:1,format=gray", "-f", "rawvideo", "-"])
        self.assertEqual(len(raw), 500)
        for i in (0, 125, 250, 499):
            self.assertAlmostEqual((raw[i] - 16) / 219, 0.2 + 0.6 * i / 500, delta=0.03)


class Thumbnails(unittest.TestCase):
    def test_moments_stay_inside_the_kept_parts(self):
        spans = [("a", 10, 20), ("b", 100, 130)]
        found = thumbs.moments(spans)
        self.assertEqual(len(found), 20)
        self.assertTrue(all(any(m == k and a <= at <= b for k, a, b in spans) for m, at in found))
        self.assertEqual({m for m, _ in found}, {"a", "b"})

    def test_good_moments_differ(self):
        def face(place, score, mood):
            return {"place": place, "score": score, "edges": 5, "mood": mood}
        smile, calm = [1, 0, 0, 0], [0, 0, 0, 0]
        first, twin, other, closed = face(0.5, 2, smile), face(0.51, 1.9, smile), face(0.9, 1, calm), face(0.1, -2, calm)
        self.assertEqual(thumbs.pick([closed, twin, other, first], 3), [first, other, closed])
        self.assertEqual(len(thumbs.pick([first, twin], 9)), 2)
        self.assertEqual(thumbs.pick([]), [])

    @unittest.skipUnless(faces.available(), "MediaPipe is not installed")
    def test_a_narrow_call_is_found_between_its_bars(self):
        import numpy as np
        noise = np.random.default_rng(1).integers(40, 220, (108, 192, 3), np.uint8).repeat(10, 0).repeat(10, 1)
        self.assertEqual(thumbs.panel(noise, 0.5, 0.5), (0, 0, 1920, 1080))
        call = np.full_like(noise, 14)
        call[60:1000, 700:1240] = noise[60:1000, 700:1240]
        call[780:1000, 1500:1880] = 230  # the small second picture
        for got, wanted in zip(thumbs.panel(call, 0.5, 0.4), (700, 60, 1240, 1000)):
            self.assertAlmostEqual(got, wanted, delta=16)

    @unittest.skipUnless(faces.available(), "MediaPipe is not installed")
    def test_cut_off_shoulders_become_round(self):
        import numpy as np
        alpha = np.zeros((600, 1000), np.float32)
        alpha[100:300, 440:560] = 1  # the head
        alpha[300:600, 300:700] = 1  # shoulders, cut off at both sides of the narrow picture
        round_ = thumbs.soften(alpha, (300, 0, 700, 600))
        self.assertLess(round_[303, 303], 0.1)
        self.assertGreater(round_[590, 303], 0.9)
        self.assertGreater(round_[110, 445], 0.9)
        self.assertTrue((thumbs.soften(alpha, (0, 0, 1000, 600)) == alpha).all())

    @unittest.skipUnless(faces.available(), "MediaPipe is not installed")
    def test_face_files_load_and_an_empty_wall_has_no_face(self):
        with tempfile.TemporaryDirectory() as folder:
            wall = str(Path(folder) / "wall.mp4")
            engine.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "color=gray:size=640x360:rate=10:duration=2", wall])
            info = {"width": 640, "height": 360, "duration": 2, "source": wall}
            self.assertFalse(any(faces.track(wall, info, 0, 2)))
            self.assertEqual(len(thumbs.best([("a", 0, 2)], {"a": info}, lambda part: None)), 9)

    def test_colors_match_the_export(self):
        import numpy as np
        color = {"brightness": 20, "contrast": 10, "saturation": -30, "temperature": 40, "tint": 5}
        got = thumbs.recolor(np.array([[[200, 100, 50]]], np.uint8), color)[0, 0]
        for value, row in zip(got, engine.color_matrix(color)):
            self.assertAlmostEqual(value / 255, min(1, max(0, row[0] * 200 / 255 + row[1] * 100 / 255 + row[2] * 50 / 255 + row[3])), delta=0.003)


class Projects(unittest.TestCase):
    CLIP = {"id": "c", "m": "a", "in": 0, "out": 12}

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.folder = Path(temp.name)
        patch = mock.patch.object(projects, "FOLDER", self.folder)
        patch.start()
        self.addCleanup(patch.stop)

    def test_the_project_of_an_earlier_version_is_kept(self):
        self.assertIsNone(projects.current())
        (self.folder / "project.json").write_text(json.dumps({"name": "Kept", "segs": [self.CLIP]}), encoding="utf-8")
        name = projects.current()["id"]
        # The earlier version saves without an id, and knows only this one file.
        projects.save({"name": "Kept", "segs": [self.CLIP, self.CLIP]})
        self.assertEqual((projects.current()["id"], len(projects.current()["segs"])), (name, 2))
        projects.handle({"do": "new"})
        self.assertEqual(projects.current()["segs"], [])
        projects.handle({"do": "open", "id": name})
        self.assertEqual((projects.current()["name"], len(projects.current()["segs"])), ("Kept", 2))

    def test_late_saves_stay_in_their_own_project(self):
        first = projects.save({"name": "One", "segs": [self.CLIP]})["id"]
        listed = projects.handle({"do": "new"})
        self.assertNotEqual(listed["open"], first)
        projects.save({"id": first, "name": "One, changed", "segs": [self.CLIP]})
        self.assertEqual(projects.current()["name"], "Untitled film")
        self.assertIn("One, changed", [p["name"] for p in projects.handle({"do": "list"})["projects"]])
        projects.handle({"do": "remove", "id": first})
        projects.save({"id": first, "name": "Back again", "segs": [self.CLIP]})
        self.assertEqual([p["id"] for p in projects.handle({"do": "list"})["projects"]], [listed["open"]])

    def test_copies_empty_projects_and_wrong_names(self):
        first = projects.save({"name": "One", "segs": [self.CLIP]})["id"]
        self.assertEqual({p["name"] for p in projects.handle({"do": "copy", "id": first})["projects"]}, {"One", "One copy"})
        projects.handle({"do": "new"})
        self.assertEqual(len(projects.handle({"do": "open", "id": first})["projects"]), 2)  # the empty one is gone
        for wrong in ({"do": "remove", "id": first}, {"do": "open", "id": "../../project"}, {"do": "open"}):
            with self.assertRaises(ValueError):
                projects.handle(wrong)

    def test_a_damaged_file_does_not_lose_the_project(self):
        projects.save({"name": "One", "segs": [self.CLIP]})
        (self.folder / "project.json").write_text('{"name": "On', encoding="utf-8")
        self.assertEqual(projects.current()["name"], "One")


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



class Page(unittest.TestCase):
    def test_no_name_is_used_by_two_scripts(self):
        """The scripts share one global scope, so a second script with the same name would not run at all."""
        web, owner = Path(server.__file__).parent / "web", {}
        for name in re.findall(r'<script src="([^"]+)"', (web / "index.html").read_text(encoding="utf-8")):
            for word in re.findall(r"^(?:async )?(?:const|let|class|function\*?) (\w+)", (web / name).read_text(encoding="utf-8"), re.M):
                self.assertIn(owner.setdefault(word, name), (name,), word)


class OwnVersions(unittest.TestCase):
    """Changes that the person's Claude makes to the editor itself."""

    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        for patch in (mock.patch.dict(os.environ, EDITOR_DATA=self.folder.name), mock.patch.object(tweak, "RESTART", [lambda: None])):
            patch.start()
            self.addCleanup(patch.stop)

    def ask(self, edit, problems=("",)):
        def change(folder, wish, report):
            edit(Path(folder))
            return {"reply": "Done.", "usage": {"input": 1, "cached": 0, "output": 1}}
        with mock.patch.object(claude_link, "change", change), mock.patch.object(tweak, "trial", side_effect=problems):
            return tweak.make("A wish", lambda part: None)

    def test_a_change_goes_to_a_copy_and_can_be_taken_back(self):
        before = tweak.digest(tweak.ROOT / "web")

        def edit(folder):
            (folder / "web" / "style.css").write_text("changed")
            (folder / "tweak.py").write_text("broken")
        made = self.ask(edit)
        self.assertTrue(made["changed"])
        self.assertEqual(tweak.folder(), tweak.ROOT)  # not used before the person says so
        with mock.patch.object(tweak, "busy", return_value=False):
            tweak.handle({"do": "use", "id": made["id"]})
        own = tweak.folder()
        self.assertEqual((own / "web" / "style.css").read_text(), "changed")
        self.assertEqual((own / "tweak.py").read_bytes(), (tweak.ROOT / "tweak.py").read_bytes())
        self.assertEqual(tweak.digest(tweak.ROOT / "web"), before)
        for _ in range(3):  # its page never reports that it opened
            tweak.starting()
        self.assertEqual(tweak.folder(), tweak.ROOT)
        self.assertIn("went back", tweak.status()["notice"])

    def test_an_answer_without_a_change_and_a_failed_check_leave_nothing_behind(self):
        self.assertFalse(self.ask(lambda folder: None)["changed"])
        with self.assertRaises(RuntimeError):
            self.ask(lambda folder: (folder / "server.py").write_text("broken"), ("bad", "still bad"))
        self.assertEqual([p.name for p in tweak.home().iterdir()] if tweak.home().exists() else [], [])


if __name__ == "__main__":
    unittest.main()
