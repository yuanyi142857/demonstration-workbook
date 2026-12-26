#!/usr/bin/env python3
"""Checks the workbook: the questions, every formula, and the server. Takes a few seconds.

    python3 check.py

Works on a temporary copy, so your progress.json is never touched. The formula
check needs Node.js and is skipped without it.
"""
import json
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
PORT = 18850
passed = failed = 0


def check(name, ok, detail=""):
    global passed, failed
    if ok:
        passed += 1
    else:
        failed += 1
        print("FAILED  %s  %s" % (name, detail))


def content():
    sheets = json.loads((HERE / "content.json").read_text("utf-8"))
    questions = [(s, e) for s in sheets for e in s["ex"]]
    check("18 worksheets", len(sheets) == 18, len(sheets))
    check("179 exercises", len(questions) == 179, len(questions))
    check("294 questions", sum(len(e.get("p") or [1]) for _, e in questions) == 294)
    check("ids run 1 to 18", [s["id"] for s in sheets] == list(range(1, 19)))
    for s in sheets:
        check("numbering in worksheet %d" % s["id"],
              [e["n"] for e in s["ex"]] == ["%d.%d" % (s["id"], i + 1) for i in range(len(s["ex"]))])
    for _, e in questions:
        text = [e["t"], e.get("h", "")] + e.get("p", [])
        check("dollar signs pair up in " + e["n"], all(t.replace("$$", "").count("$") % 2 == 0 for t in text))
        check("only known tags in " + e["n"], set(re.findall(r"</?([a-zA-Z]+)", re.sub(r"\$[^$]*\$", "", " ".join(text))))
              <= {"br", "em", "strong", "blockquote", "ul", "li"})


def answers():
    """Every question has a nudge, a solution and a checklist, and nothing is left over."""
    have = json.loads((HERE / "answers.json").read_text("utf-8"))
    sheets = json.loads((HERE / "content.json").read_text("utf-8"))
    want = [e["n"] + part for s in sheets for e in s["ex"]
            for part in ("abcdefghijklmnop"[:len(e["p"])] if e.get("p") else [""])]
    check("answers match the questions", list(have) == want, set(have) ^ set(want))
    for n, a in have.items():
        text = [a["nudge"], a["solution"]] + a["check"]
        check("answers for " + n, set(a) == {"nudge", "solution", "check"} and 1 <= len(a["check"]) <= 8
              and all(isinstance(t, str) and t.strip() and t.replace("$$", "").count("$") % 2 == 0 for t in text))


def vercel():
    """The website version must send the same page rules and must not publish private files."""
    conf = json.loads((HERE / "vercel.json").read_text())
    sent = {h["key"]: h["value"] for h in conf["headers"][0]["headers"]}
    csp = re.search(r"CSP = \((.*?)\)\n", (HERE / "demonstration_workbook.py").read_text(), re.S)[1]
    check("same page rules online", sent["Content-Security-Policy"] == "".join(re.findall(r'"([^"]*)"', csp)))
    check("progress.json stays off the website", "progress*" in (HERE / ".vercelignore").read_text().split())


FORMULAS = r"""
const fs = require('fs'), vm = require('vm'), dir = process.argv[1];
const box = vm.createContext({console: {warn() {}, error() {}}});
vm.runInContext('var self = globalThis;' + fs.readFileSync(dir + '/katex/katex.min.js', 'utf8'), box);
const guide = fs.readFileSync(dir + '/app.js', 'utf8').match(/^const LTX=(\[[\s\S]*?^\]);/m)[1];
const strings = [], bad = [];
for (const w of JSON.parse(fs.readFileSync(dir + '/content.json', 'utf8')))
  strings.push(w.note, ...w.ex.flatMap(e => [e.t, e.h, ...(e.p || [])]));
for (const a of Object.values(JSON.parse(fs.readFileSync(dir + '/answers.json', 'utf8')))) strings.push(a.nudge, a.solution, ...a.check);
let n = 0;
const tryIt = tex => { n++; try { box.katex.renderToString(tex, {throwOnError: true, strict: 'ignore'}); } catch (e) { bad.push(tex); } };
for (const s of strings) for (const m of (s || '').matchAll(/\$\$([\s\S]*?)\$\$|\$([^$]*)\$/g)) tryIt(m[1] || m[2]);
for (const [, , items] of vm.runInNewContext(guide)) for (const [, show] of items) tryIt(show.replace(/^\$+|\$+$/g, ''));
console.log(JSON.stringify({n, bad}));
"""


def formulas():
    node = shutil.which("node")
    if not node:
        return print("Skipped the formulas: Node.js isn't installed.")
    out = subprocess.run([node, "-e", FORMULAS, str(HERE)], capture_output=True, text=True, timeout=60)
    result = json.loads(out.stdout) if out.returncode == 0 else {"n": 0, "bad": [out.stderr[-400:]]}
    check("%d formulas" % result["n"], result["n"] > 4000 and not result["bad"], result["bad"][:3])


def ask(path, body=None, host=None, header=True, raw=None):
    data = raw if raw is not None else None if body is None else json.dumps(body).encode()
    req = urllib.request.Request("http://127.0.0.1:%d%s" % (PORT, path), data)
    if header:
        req.add_header("X-Workbook", "1")
    if host:
        req.add_header("Host", host)
    try:
        with urllib.request.urlopen(req, timeout=5) as r:
            return r.status, r.read(), r.headers
    except urllib.error.HTTPError as e:
        return e.code, e.read(), e.headers


def start(folder, *extra):
    p = subprocess.Popen([sys.executable, str(folder / "demonstration_workbook.py"), "--no-open", "--port", str(PORT), *extra],
                         stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    for _ in range(50):
        try:
            if json.loads(ask("/api/ping")[1])["app"] == "demonstration-workbook":
                break
        except OSError:
            time.sleep(0.1)
    return p


def stop(p, sig=signal.SIGTERM):
    p.send_signal(sig)
    return p.communicate(timeout=5)[0]


def server():
    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp) / "app"
        shutil.copytree(HERE, folder, ignore=shutil.ignore_patterns("progress*", ".git", "__pycache__"))
        saved = folder / "progress.json"
        p = start(folder)
        try:
            css = (HERE / "katex" / "katex.min.css").read_text()
            fonts = set(re.findall(r"fonts/[\w-]+\.woff2", css))
            for path in ["/", "/app.js", "/content.json", "/answers.json", "/katex/katex.min.js", "/katex/katex.min.css"] + ["/katex/" + f for f in fonts]:
                check("serves " + path, ask(path)[0] == 200)
            check("20 fonts", len(fonts) == 20, len(fonts))
            check("page rules are sent", "default-src 'none'" in ask("/")[2]["Content-Security-Policy"])
            for path in ["/progress.json", "/demonstration_workbook.py", "/../AGENTS.md", "/katex/../progress.json", "/katex/LICENSE"]:
                check("doesn't serve " + path, ask(path)[0] == 404)
            check("starts empty", json.loads(ask("/api/state")[1]) == {})
            check("refuses another host", ask("/api/state", host="evil.example")[0] == 403)
            good = {"x1_1a": {"status": "done", "answer": "Fix $n$ ☺", "updated": 200}}
            check("refuses a post without the header", ask("/api/state", good, header=False)[0] == 403)
            check("refuses a post from another host", ask("/api/state", good, host="evil.example")[0] == 403)
            check("nothing was saved by those", not saved.exists())
            for raw in [b"{", b"[1]", b"5", b"\xff", b'{"x1_1a":{"updated":NaN}}']:
                check("refuses " + repr(raw), ask("/api/state", raw=raw)[0] == 400)
            check("saves", ask("/api/state", good)[0] == 200 and json.loads(saved.read_text("utf-8")) == good)
            ask("/api/state", {"x1_1a": {"answer": "older", "updated": 100}, "x1_2": {"answer": "new", "updated": 150},
                               "../x": {"updated": 9}, "x9_9": "no", "x9_8": {"updated": "9"}, "x9_7": {}})
            state = json.loads(ask("/api/state")[1])
            check("newest wins, bad records are ignored", set(state) == {"x1_1a", "x1_2"} and state["x1_1a"]["answer"] == "Fix $n$ ☺", state)
            second = subprocess.run([sys.executable, str(folder / "demonstration_workbook.py"), "--no-open", "--port", str(PORT)],
                                    capture_output=True, text=True, timeout=10)
            check("a second start finds the first", "already running" in second.stdout, second.stdout + second.stderr)
        finally:
            out = stop(p, signal.SIGINT)
        check("Ctrl+C stops it cleanly", p.returncode == 0 and "Stopped." in out and "Traceback" not in out, out)
        p = start(folder)
        check("work is still there after a restart", json.loads(ask("/api/state")[1]) == state)
        out = stop(p)
        check("a normal kill stops it cleanly", p.returncode == 0 and "Traceback" not in out, out)
        saved.write_text("{broken")
        p = start(folder)
        kept = list(folder.glob("progress.unreadable-*.json"))
        check("a broken progress file is kept", len(kept) == 1 and kept[0].read_text() == "{broken" and ask("/api/state")[1] == b"{}")
        stop(p, signal.SIGHUP)


content()
answers()
vercel()
formulas()
server()
print("%d checks, %d failed  (Python %s)" % (passed + failed, failed, sys.version.split()[0]))
sys.exit(1 if failed else 0)
