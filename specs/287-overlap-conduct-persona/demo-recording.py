"""Records the #287 demo: real turns through the session service, timed.

Each scene runs the real command first, asserts that it passed, and then shows
its actual output in a captioned terminal page. All data is made up.

    uv run --no-project --python 3.12 --with playwright==1.58.0 \
        python specs/287-overlap-conduct-persona/demo-recording.py OUT_DIR

The video goes to OUT_DIR. Encode it with the pr-demo skill's to_gif.py.
"""

import html
import os
import re
import subprocess
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
SERVICE = HERE.parents[1] / "services" / "session"
TURNS = ("python", str(HERE / "demo-turns.py"))
TESTS = ("pytest", "-v", "-p", "no:cacheprovider", "--no-header", "tests/test_lifecycle_overlap.py")
DEMO_LINE = re.compile(r"^(conduct check|persona|typed turn|spoken turn|same reply|first turn|"
                       r"answer after|body|log events|reply in logs|grading record)\b")
TEST_LINE = re.compile(r"PASSED|FAILED|ERROR|=+ .*(passed|failed)")

# (caption, command, what to show, command as shown)
SCENES = [
    ("1 · A spoken turn waits for the slower call, not for both", (*TURNS, "times"), DEMO_LINE,
     "demo-turns.py times"),
    ("2 · The check ends the session: the persona call is stopped and nothing of it is used",
     (*TURNS, "ended"), DEMO_LINE, "demo-turns.py ended"),
    ("3 · The check fails: a retryable error, no reply, and the persona call is stopped",
     (*TURNS, "failed"), DEMO_LINE, "demo-turns.py failed"),
    ("4 · Each outcome is tested with either call finishing first", TESTS, TEST_LINE,
     "pytest tests/test_lifecycle_overlap.py"),
]
HIGHLIGHT = re.compile(r"^(typed turn|spoken turn|persona call|PASSED)")


def run(command: tuple[str, ...], shown: re.Pattern[str]) -> list[str]:
    env = {k: v for k, v in os.environ.items() if k != "VIRTUAL_ENV"}
    env |= {"PYTHONPATH": ".", "PYTHONIOENCODING": "utf-8"}
    proc = subprocess.run(("uv", "run", "--frozen", *command), cwd=SERVICE,
                          capture_output=True, text=True, encoding="utf-8", env=env)
    assert proc.returncode == 0, f"{command} failed\n{proc.stdout}{proc.stderr}"
    lines = [line for line in proc.stdout.splitlines() if shown.search(line)]
    assert lines, f"{command}: nothing to show\n{proc.stdout}"
    return [re.sub(r"^tests\S+::(test_\S+.*?) (PASSED).*", r"\2  \1", line) for line in lines]


def scene_html(caption: str, command: str, lines: list[str], size: int) -> str:
    body = "".join(
        f'<div class="l" style="color:{"#86efac" if HIGHLIGHT.search(line) else "#e5e7eb"}">'
        f"{html.escape(line)}</div>" for line in lines
    )
    return (
        '<body style="margin:0;background:#0b1220;color:#e5e7eb;'
        f'font:{size}px/1.6 Consolas,monospace;padding:20px 28px 80px">'
        '<h2 style="font:600 22px system-ui,sans-serif;margin:0 0 6px">'
        "Spoken turns: conduct check and persona together (#287) · made-up data</h2>"
        f'<div class="l" style="color:#93c5fd;margin:10px 0">$ {html.escape(command)}</div>{body}'
        '<div style="position:fixed;left:0;right:0;bottom:0;padding:14px 24px;'
        'background:rgba(17,24,39,.95);color:#fff;font:600 20px system-ui,sans-serif">'
        f"{html.escape(caption)}</div>"
        "<style>.l{visibility:hidden;white-space:pre-wrap}</style></body>"
    )


REVEAL_JS = """async (ms) => {
  for (const el of document.querySelectorAll('.l')) {
    el.style.visibility = 'visible';
    await new Promise(r => setTimeout(r, ms));
  }
}"""


def main(out_dir: Path) -> None:
    scenes = [(caption, shown_as, run(command, shown))
              for caption, command, shown, shown_as in SCENES]
    with sync_playwright() as p:
        browser = p.chromium.launch()
        context = browser.new_context(
            viewport={"width": 1280, "height": 800},
            record_video_dir=str(out_dir),
            record_video_size={"width": 1280, "height": 800},
        )
        page = context.new_page()
        for caption, shown_as, lines in scenes:
            many = len(lines) > 12
            page.set_content(scene_html(caption, shown_as, lines, 15 if many else 20))
            page.evaluate(REVEAL_JS, 60 if many else 250)
            page.wait_for_timeout(3500)
        context.close()
        browser.close()


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("usage: demo-recording.py OUT_DIR")
    main(Path(sys.argv[1]))
