#!/usr/bin/env python3
"""Demonstration workbook - proof-writing exercises on your own Mac.

    python3 demonstration_workbook.py            start and open the browser
    python3 demonstration_workbook.py --port N   use another port
    python3 demonstration_workbook.py --no-open  don't open the browser

Needs Python 3.9 or newer and nothing else. Works offline. Press Ctrl+C to stop.

Files: content.json (the 18 worksheets), answers.json (nudges, solutions and
checklists), index.html + app.js (the page), katex/ (draws the math),
progress.json (your answers and progress - back this up).

The server answers this computer only.
"""
import argparse
import json
import math
import os
import platform
import re
import signal
import sys
import threading
import time
import urllib.request
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
APP = "demonstration-workbook"
MAX_BODY = 32 * 1024 * 1024


class Progress:
    """Everything you've done, in progress.json: {question: {..., "updated": time}}.

    The newest version of each question's record wins. "_meta" holds the settings.
    """
    KEY = re.compile(r"_meta|x\d+_\d+[a-z]?")

    def __init__(self, path):
        self.path, self.lock, self.items = path, threading.Lock(), {}
        if path.exists():
            try:
                self.items = {k: r for k, r in json.loads(path.read_text("utf-8")).items() if self.valid(k, r)}
            except (ValueError, AttributeError):
                kept = path.with_name("progress.unreadable-%d.json" % time.time())
                path.rename(kept)
                print("progress.json couldn't be read. Kept it as %s and started fresh." % kept.name)

    @classmethod
    def valid(cls, key, record):
        when = record.get("updated") if isinstance(record, dict) else None
        return bool(cls.KEY.fullmatch(key)) and isinstance(when, (int, float)) and math.isfinite(when)

    def merge(self, changes):
        with self.lock:
            new = {k: r for k, r in changes.items()
                   if self.valid(k, r) and r["updated"] >= self.items.get(k, {"updated": 0})["updated"]}
            if new:
                self.items.update(new)
                tmp = self.path.with_suffix(".tmp")
                tmp.write_text(json.dumps(self.items, ensure_ascii=False, indent=1), "utf-8")
                os.replace(tmp, self.path)

    def dump(self):
        with self.lock:
            return json.dumps(self.items)


def no_constants(name):
    raise ValueError(name + " isn't valid JSON")


FILES = {"/": ("index.html", "text/html"), "/app.js": ("app.js", "text/javascript"),
         "/content.json": ("content.json", "application/json"),
         "/answers.json": ("answers.json", "application/json"),
         "/katex/katex.min.js": ("katex/katex.min.js", "text/javascript"),
         "/katex/katex.min.css": ("katex/katex.min.css", "text/css")}
FILES.update({"/katex/fonts/" + f.name: ("katex/fonts/" + f.name, "font/woff2")
              for f in (HERE / "katex" / "fonts").glob("*.woff2")})
CSP = ("default-src 'none'; script-src 'self'; connect-src 'self'; font-src 'self'; "
       "style-src 'self' 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")


class Handler(BaseHTTPRequestHandler):
    progress = None

    def log_message(self, *args):
        pass

    def reply(self, body, kind="application/json", status=200, cache="no-store"):
        body = body if isinstance(body, bytes) else body.encode()
        self.send_response(status)
        self.send_header("Content-Type", kind if kind.startswith("font/") else kind + "; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", cache)
        self.send_header("Content-Security-Policy", CSP)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)

    def refuse(self, status, why):
        self.reply(json.dumps({"error": why}), status=status)

    def local(self):
        """Only this app's own address: stops other sites reaching it by a DNS trick."""
        port = self.server.server_port
        return self.headers.get("Host") in ("127.0.0.1:%d" % port, "localhost:%d" % port)

    def do_GET(self):
        try:
            if not self.local():
                return self.refuse(403, "wrong host")
            path = self.path.split("?")[0]
            if path in FILES:
                name, kind = FILES[path]
                self.reply((HERE / name).read_bytes(), kind,
                           cache="max-age=86400" if path.startswith("/katex/") else "no-store")
            elif path == "/api/state":
                self.reply(self.progress.dump())
            elif path == "/api/ping":
                self.reply(json.dumps({"app": APP}))
            else:
                self.refuse(404, "not found")
        except (BrokenPipeError, ConnectionResetError):
            pass  # the page was closed or reloaded

    def do_POST(self):
        try:
            # Browsers won't let another site send this header here, so no web page
            # you visit can change your progress.
            if not self.local() or self.headers.get("X-Workbook") != "1":
                return self.refuse(403, "not allowed")
            if self.path != "/api/state":
                return self.refuse(404, "not found")
            size = int(self.headers.get("Content-Length") or 0)
            if not 0 <= size <= MAX_BODY:
                return self.refuse(413, "too large")
            self.progress.merge(dict(json.loads(self.rfile.read(size), parse_constant=no_constants)))
            self.reply("{}")
        except (ValueError, TypeError):
            self.refuse(400, "bad request")
        except (BrokenPipeError, ConnectionResetError):
            pass


class Server(ThreadingHTTPServer):
    daemon_threads = True


def already_running(port):
    try:
        with urllib.request.urlopen("http://127.0.0.1:%d/api/ping" % port, timeout=1) as r:
            return json.load(r).get("app") == APP
    except (OSError, ValueError, AttributeError):
        return False


def main():
    ap = argparse.ArgumentParser(description="Demonstration workbook, on your own computer")
    ap.add_argument("--port", type=int, default=8850)
    ap.add_argument("--no-open", action="store_true", help="don't open the browser")
    args = ap.parse_args()

    server = None
    for port in range(args.port, args.port + 20):
        try:
            server = Server(("127.0.0.1", port), Handler)
            break
        except OSError:
            if already_running(port):
                url = "http://127.0.0.1:%d/" % port
                print("The workbook is already running at " + url)
                if not args.no_open:
                    webbrowser.open(url)
                return
    if server is None:
        sys.exit("No free port from %d to %d. Try --port with another number." % (args.port, args.port + 19))

    def stop(*_):
        raise KeyboardInterrupt

    # Ctrl+C, a normal kill, and closing the Terminal window all stop it the same way.
    for sig in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP):
        signal.signal(sig, stop)
    Handler.progress = Progress(HERE / "progress.json")
    url = "http://127.0.0.1:%d/" % server.server_port
    print("Demonstration workbook is running at %s  (Python %s)" % (url, platform.python_version()))
    print("Your work is saved in %s\nPress Ctrl+C to stop." % (HERE / "progress.json"), flush=True)
    if not args.no_open:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")


if __name__ == "__main__":
    main()
