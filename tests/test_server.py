"""Server tests: health, static files, path safety and quit-on-close. Standard library only.
Run: python3 -m unittest discover -s tests"""
import json
import os
import socket
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def free_port():
    s = socket.socket(); s.bind(("127.0.0.1", 0)); p = s.getsockname()[1]; s.close(); return p


class ServerTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.home = tempfile.mkdtemp()
        cls.port = free_port()
        env = dict(os.environ, JV_HOME=cls.home)
        cls.proc = subprocess.Popen([sys.executable, "-m", "jsonviewer.server", "--port", str(cls.port), "--no-browser", "--keep-alive"],
                                    cwd=ROOT, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(50):
            try:
                cls.get("/api/health"); break
            except OSError:
                time.sleep(0.1)

    @classmethod
    def tearDownClass(cls):
        cls.proc.kill(); cls.proc.wait()

    @classmethod
    def get(cls, path, headers=None):
        req = urllib.request.Request(f"http://localhost:{cls.port}{path}", headers=headers or {})
        with urllib.request.urlopen(req, timeout=3) as r:
            return r.status, r.read()

    def test_health_and_page(self):
        from jsonviewer import __version__
        self.assertEqual(json.loads(self.get("/api/health")[1])["version"], __version__)
        self.assertIn(b"JSON View &amp; Plot", self.get("/")[1])
        self.assertIn(b"app-window.js", self.get("/")[1])
        for f in ("core.js", "app.js", "charts.js", "diagram.js", "theme.js", "style.css", "icon.svg", "app-window.js"):
            self.assertEqual(self.get("/" + f)[0], 200)

    def test_no_path_escape_and_local_only(self):
        with self.assertRaises(urllib.error.HTTPError):
            self.get("/../server.py")
        with self.assertRaises(urllib.error.HTTPError) as e:
            self.get("/api/health", {"Origin": "https://evil.example"})
        self.assertEqual(e.exception.code, 403)


class QuitTest(unittest.TestCase):
    def test_quits_after_window_closes(self):
        port = free_port()
        env = dict(os.environ, JV_HOME=tempfile.mkdtemp())
        code = ("import jsonviewer.lifecycle as L; L.GRACE_S = 1.0\n"
                "import jsonviewer.server as s\n"
                "s.Lifecycle.__init__.__defaults__ = (None, 1.0, 180.0)\n"
                f"s.serve({port}, open_browser=False)\n")
        p = subprocess.Popen([sys.executable, "-c", code], cwd=ROOT, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            for _ in range(50):
                try:
                    socket.create_connection(("127.0.0.1", port), 0.2).close(); break
                except OSError:
                    time.sleep(0.1)
            sock = socket.create_connection(("127.0.0.1", port))
            sock.sendall(f"GET /api/window HTTP/1.1\r\nHost: localhost:{port}\r\n\r\n".encode())
            time.sleep(1.5)
            self.assertIsNone(p.poll(), "quit while a window was still open")
            sock.close()
            p.wait(timeout=8)
            self.assertEqual(p.returncode, 0)
        finally:
            if p.poll() is None:
                p.kill()


if __name__ == "__main__":
    unittest.main()
