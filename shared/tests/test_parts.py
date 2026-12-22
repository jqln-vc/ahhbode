"""Checks for getting an app's parts. Run: python shared/tests/test_parts.py"""
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import parts  # noqa: E402

CHILD = "import subprocess, sys, time; subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(60)']); print('Installing', flush=True); time.sleep(60)"


class Finish(unittest.TestCase):
    def setUp(self):
        hold = tempfile.TemporaryDirectory()
        self.addCleanup(hold.cleanup)
        self.place = Path(hold.name)

    def run_code(self, code, limit=2):
        self.lines, began = [], time.time()
        run = subprocess.Popen([sys.executable, "-c", code], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, cwd=self.place)
        try:
            return parts.finish(run, self.place, self.lines.append, limit, 0.3), time.time() - began
        finally:
            self.assertIsNotNone(run.poll())
            if not any("sleep(60)" in str(a) for a in run.args):
                run.stdout.close()

    def test_tells_success_from_failure(self):
        self.assertEqual(self.run_code("print('Collecting six')")[0], True)
        self.assertEqual(self.lines, ["Collecting six\n"])
        self.assertEqual(self.run_code("raise SystemExit(1)")[0], False)

    def test_stops_a_standstill_with_its_children(self):
        done, took = self.run_code(CHILD)
        self.assertIsNone(done)
        self.assertLess(took, 20)

    def test_growing_files_are_progress(self):
        code = "import time\nfor i in range(12):\n    open(f'part{i}', 'w').write('x')\n    time.sleep(0.4)"
        self.assertEqual(self.run_code(code)[0], True)


class Packages(unittest.TestCase):
    """The attempts, with pip and the new environment replaced."""
    def attempts(self, *ends):
        with tempfile.TemporaryDirectory() as hold:
            folder = Path(hold)
            (folder / "requirements.txt").write_text("six\n")
            (folder / ".venv").mkdir()
            made = mock.Mock()
            with mock.patch.object(parts, "finish", side_effect=ends), mock.patch.object(parts.subprocess, "Popen"), mock.patch.object(parts.subprocess, "run", made):
                try:
                    parts.get_packages(folder, lambda part: None)
                    error = ""
                except RuntimeError as wrong:
                    error = str(wrong)
            return made.call_count, error, (folder / ".venv/ready.txt").exists(), (folder / ".venv/unfinished.txt").exists()

    def test_a_standstill_starts_over_once(self):
        self.assertEqual(self.attempts(True), (1, "", True, False))
        self.assertEqual(self.attempts(None, True), (2, "", True, False))
        environments, error, ready, unfinished = self.attempts(None, None)
        self.assertEqual((environments, ready, unfinished), (2, False, True))
        self.assertIn("stood still", error)

    def test_no_connection_is_said_at_once(self):
        self.assertIn("could not be downloaded", self.attempts(False)[1])


if __name__ == "__main__":
    unittest.main()
