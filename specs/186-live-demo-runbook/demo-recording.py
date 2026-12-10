"""Records the #186 demo: a transcript of `scripts/demo_preflight.py` proving AC2 and AC3.

Each scene runs the real command first (argument lists, no shell), asserts its exit code and
lines, and then replays the actual output in a captioned terminal page. The AC3 scenes call the live
dev environment (status codes only), and `unreachable.py` makes one dependency unreachable. AC1, the
dry run on the dev web app, needs the owner's signed-in demo student and is recorded separately.

    uv run --no-project --python 3.12 --with playwright==1.58.0 \
        python specs/186-live-demo-runbook/demo-recording.py OUT_DIR

The video goes to OUT_DIR. Encode it with the pr-demo skill's to_gif.py.
"""

import html
import os
import re
import subprocess
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

REPO = Path(__file__).resolve().parents[2]
SCRIPT = "scripts/demo_preflight.py"
HELPER = "specs/186-live-demo-runbook/unreachable.py"
RUNBOOK = REPO / "docs" / "runbooks" / "live-demo.md"
PYTHON = sys.executable
BASE_ENV = {k: v for k, v in os.environ.items() if k != "VIRTUAL_ENV"}


def run(args: list[str], expect: int) -> list[str]:
    proc = subprocess.run(
        [PYTHON, *args], check=False, cwd=REPO, capture_output=True, text=True,
        encoding="utf-8", errors="replace", env=BASE_ENV, timeout=600,
    )
    out = proc.stdout + proc.stderr
    assert proc.returncode == expect, f"{args} exited {proc.returncode}, expected {expect}\n{out}"
    assert "Bearer" not in out and "ya29." not in out, "a credential reached the output"
    return [*out.rstrip("\n").splitlines(), f"exit code {proc.returncode}"]


def status_of(lines: list[str], name: str) -> str:
    return next(line for line in lines if name in line)[:4]


def scene_healthy() -> list[tuple[str, list[str]]]:
    out = run([SCRIPT], expect=0)
    assert sum(line.startswith("PASS") for line in out) == 5, out
    return [(f"$ python {SCRIPT}", out)]


def scene_session_down() -> list[tuple[str, list[str]]]:
    out = run([HELPER, "gateway"], expect=1)
    assert status_of(out, "session service") == "FAIL", out
    assert any("session service: no answer" in line for line in out), out
    return [(f"$ python {HELPER} gateway   # the gateway points at a closed port", out)]


def scene_gemini_down() -> list[tuple[str, list[str]]]:
    out = run([HELPER, "gemini"], expect=1)
    assert status_of(out, "Gemini") == "FAIL", out
    assert status_of(out, "session service") == "PASS", out
    assert any("Agent Platform didn't answer" in line for line in out), out
    return [(f"$ python {HELPER} gemini   # Agent Platform points at a closed port", out)]


def scene_owner_step() -> list[tuple[str, list[str]]]:
    lines = RUNBOOK.read_text(encoding="utf-8").splitlines()
    start = next(i for i, line in enumerate(lines) if line.startswith("3. **Owner-only step"))
    stop = next(i for i in range(start + 1, len(lines)) if lines[i].startswith("4. "))
    step = [line for line in lines[start:stop] if line.strip()]
    joined = " ".join(" ".join(step).split())
    assert "Nothing in this repository automates this step" in joined, step
    source = (REPO / SCRIPT).read_text(encoding="utf-8")
    writes = [m for m in re.findall(r'method="([A-Z]+)"', source) if m != "GET"]
    assert writes == [] and "access/" not in source and "firestore" not in source.lower()
    return [
        ("$ docs/runbooks/live-demo.md, section 2", step),
        (f"$ check {SCRIPT}: HTTP methods other than GET, access/ records, Firestore",
         ["none found: the script only reads health and catalogue endpoints"]),
    ]


def scene_tests() -> list[tuple[str, list[str]]]:
    out = run(["-m", "unittest", "scripts/ci/tests/test_demo_preflight.py", "-v"], expect=0)
    test_line = re.compile(r"^(\w+) \([\w.]*test_demo_preflight\.(\w+)\.\w+\)")
    picked = [
        test_line.sub(r"\2.\1", line)
        for line in out
        if (m := test_line.match(line)) and m.group(2) in ("PreflightTest", "FetchStatusTest",
                                                            "HeadersTest", "GcloudTokenTest")
    ]
    summary = [line for line in out if line.startswith("Ran ") or line == "OK"]
    assert summary[-1] == "OK" and len(picked) >= 15, out
    return [(f"$ python -m unittest scripts/ci/tests/test_demo_preflight.py -v", [*summary, *picked])]


SCENES = [
    ("AC3 · Healthy dev environment: every pre-flight check passes (live, status codes only)",
     scene_healthy),
    ("AC3 · Session service unreachable: the check fails clearly and exits 1", scene_session_down),
    ("AC3 · Gemini unreachable: the check fails clearly and exits 1", scene_gemini_down),
    ("AC2 · The runbook names the owner-only approval step, and nothing automates it",
     scene_owner_step),
    ("Unit tests: failure messages, retries, token only to Agent Platform, no redirects", scene_tests),
]


def colour(line: str) -> str:
    if line.startswith("PASS") or line in ("OK", "exit code 0") or line.endswith("... ok") \
            or line.startswith("Pre-flight passed") or line.startswith("none found"):
        return "#86efac"
    if line.startswith("FAIL") or "FAILED" in line or line.startswith("exit code 1"):
        return "#fca5a5"
    return "#e5e7eb"


def scene_html(caption: str, blocks: list[tuple[str, list[str]]], small: bool) -> str:
    size = "12px/1.35" if small else "15px/1.55"
    body = "".join(
        f'<div class="l" style="color:#93c5fd;margin-top:10px">{html.escape(cmd)}</div>'
        + "".join(f'<div class="l" style="color:{colour(line)}">{html.escape(line) or "&nbsp;"}</div>'
                  for line in lines)
        for cmd, lines in blocks
    )
    return (
        f'<body style="margin:0;background:#0b1220;color:#e5e7eb;font:{size} Consolas,monospace;'
        'padding:20px 28px 80px">'
        '<h2 style="font:600 22px system-ui,sans-serif;margin:0 0 6px">Live-demo pre-flight (#186)'
        " · real runs of scripts/demo_preflight.py</h2>"
        f"{body}"
        '<div style="position:fixed;left:0;right:0;bottom:0;padding:14px 24px;'
        'background:rgba(17,24,39,.95);color:#fff;font:600 20px system-ui,sans-serif">'
        f"{html.escape(caption)}</div>"
        "<style>.l{visibility:hidden;white-space:pre-wrap;overflow:hidden}</style></body>"
    )


REVEAL_JS = """async (ms) => {
  for (const el of document.querySelectorAll('.l')) {
    el.style.visibility = 'visible';
    await new Promise(r => setTimeout(r, ms));
  }
}"""


def assert_no_local_paths(blocks: list[tuple[str, list[str]]]) -> None:
    for cmd, lines in blocks:
        for line in [cmd, *lines]:
            assert str(REPO) not in line and "\\Users\\" not in line, f"local path on screen: {line}"


def main(out_dir: Path) -> None:
    scenes = [(caption, build()) for caption, build in SCENES]
    for _, blocks in scenes:
        assert_no_local_paths(blocks)
    with sync_playwright() as p:
        browser = p.chromium.launch()
        context = browser.new_context(
            viewport={"width": 1280, "height": 800},
            record_video_dir=str(out_dir),
            record_video_size={"width": 1280, "height": 800},
        )
        page = context.new_page()
        for caption, blocks in scenes:
            count = sum(len(lines) + 1 for _, lines in blocks)
            page.set_content(scene_html(caption, blocks, small=count > 22))
            page.evaluate(REVEAL_JS, min(200, 1800 // count))
            page.wait_for_timeout(4500)
        context.close()
        browser.close()


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("usage: demo-recording.py OUT_DIR")
    main(Path(sys.argv[1]))
