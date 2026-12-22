"""python image/tests/test_server.py. Tries the helper on a port of its own, with the work in a temporary folder."""
import json
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import server  # noqa: E402


class Helper(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.room = tempfile.TemporaryDirectory()
        server.PROJECTS, server.FINISHED, server.BRUSHES = Path(cls.room.name) / "projects", Path(cls.room.name) / "Finished images", Path(cls.room.name) / "brushes"
        cls.web = ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        cls.port = cls.web.server_address[1]
        threading.Thread(target=cls.web.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.web.shutdown()
        cls.web.server_close()
        cls.room.cleanup()

    def call(self, path, method="GET", body=None, **headers):
        request = urllib.request.Request(f"http://127.0.0.1:{self.port}{path}", data=body, method=method, headers=headers)
        try:
            with urllib.request.urlopen(request) as answer:
                return answer.status, answer.read(), answer.headers
        except urllib.error.HTTPError as error:
            return error.code, error.read(), error.headers

    def test_page_and_shared_files(self):
        for path, kind in (("/", "text/html"), ("/app.js", "text/javascript"), ("/shared/files/psd.js", "text/javascript"), ("/shared/files/color/lcms.wasm", "application/wasm")):
            status, _, headers = self.call(path)
            self.assertEqual(status, 200, path)
            self.assertTrue(headers["Content-Type"].startswith(kind), path)

    def test_nothing_outside(self):
        for path in ("/../server.py", "/%2e%2e/server.py", "/shared/files/../../CLAUDE.md", "/api/projects/../../x", "/api/projects/000000000000/info.json", "/..%5cserver.py"):
            self.assertEqual(self.call(path)[0], 404, path)

    def test_other_websites_are_refused(self):
        self.assertEqual(self.call("/api/projects", Origin="https://example.com")[0], 403)
        self.assertEqual(self.call("/api/projects", Host="example.com")[0], 403)
        self.assertEqual(self.call("/api/note", "POST", b"{}", Origin="null")[0], 403)
        self.assertEqual(self.call("/api/projects", Origin=f"http://127.0.0.1:{self.port}")[0], 200)

    def test_project(self):
        made = json.loads(self.call("/api/note", "POST", json.dumps({"name": "Олена à la mer", "width": 5, "height": 4, "mode": "cmyk"}).encode())[1])["id"]
        self.assertEqual(self.call(f"/api/projects/{made}/picture.psd", "PUT", b"8BPS first")[0], 200)
        self.assertEqual(self.call(f"/api/projects/{made}/picture.psd", "PUT", b"8BPS second")[0], 200)
        self.assertEqual(self.call(f"/api/projects/{made}/picture.psd")[1], b"8BPS second")
        found = [p for p in json.loads(self.call("/api/projects")[1]) if p["id"] == made]
        self.assertEqual((found[0]["name"], found[0]["mode"]), ("Олена à la mer", "cmyk"))
        self.assertEqual(sorted(p.name for p in (server.PROJECTS / made).iterdir()), ["info.json", "picture.psd"])
        self.assertEqual(self.call(f"/api/projects/{made}/other.exe", "PUT", b"x")[0], 404)
        self.assertEqual(self.call("/api/delete", "POST", b'{"id": "../x"}')[0], 400)
        self.assertEqual(self.call("/api/delete", "POST", json.dumps({"id": made}).encode())[0], 200)
        self.assertFalse((server.PROJECTS / made).exists())

    def test_brushes(self):
        self.assertEqual(json.loads(self.call("/api/brushes")[1]), [])
        self.assertEqual(self.call("/api/brushes/0123456789ab.json", "PUT", b'{"name": "Mine"}')[0], 200)
        self.assertEqual(json.loads(self.call("/api/brushes")[1]), ["0123456789ab"])
        self.assertEqual(self.call("/api/brushes/0123456789ab.json")[1], b'{"name": "Mine"}')
        for bad in ("/api/brushes/../server.py", "/api/brushes/x.json", "/api/brushes/0123456789ab.exe"):
            self.assertEqual(self.call(bad, "PUT", b"x")[0], 404, bad)
        self.assertEqual(self.call("/api/brushes/delete", "POST", b'{"id": "../server"}')[0], 400)
        self.assertEqual(self.call("/api/brushes/delete", "POST", b'{"id": "0123456789ab"}')[0], 200)
        self.assertEqual(json.loads(self.call("/api/brushes")[1]), [])

    def test_finished_files_replace_nothing(self):
        names = [json.loads(self.call("/api/finished/My%20picture.png", "PUT", bytes([n]))[1])["name"] for n in range(3)]
        self.assertEqual(names, ["My picture.png", "My picture 2.png", "My picture 3.png"])
        self.assertEqual((server.FINISHED / names[0]).read_bytes(), b"\0")
        for asked, kept in (("..%2F..%2Fescape.png", "escape.png"), ("CON.png", "CON picture.png"), ("a%3Ab%3F.png", "a b.png")):
            name = json.loads(self.call(f"/api/finished/{asked}", "PUT", b"x")[1])["name"]
            self.assertEqual(name.strip(". "), kept)
            self.assertTrue((server.FINISHED / name).is_file())
        self.assertFalse(server.busy())


if __name__ == "__main__":
    unittest.main()
