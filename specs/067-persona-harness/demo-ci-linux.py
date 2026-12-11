"""Records the #67 Linux CI fix demo: a transcript of the real Linux test run.

Runs ``linux-check.sh`` in WSL (Ubuntu, Python 3.12, the CI's OS family), asserts
that the fix passes and that plain ``dev`` reproduces CI's two failures, then
replays the actual output in a captioned terminal page.

    uv run --no-project --python 3.12 --with playwright==1.58.0 \
        python specs/067-persona-harness/demo-ci-linux.py OUT_DIR

The video goes to OUT_DIR. Encode it with the pr-demo skill's to_gif.py.
"""

import html
import re
import subprocess
import sys
from pathlib import Path, PurePosixPath

from playwright.sync_api import sync_playwright

REPO = Path(__file__).resolve().parents[2]
DISTRO = "Ubuntu-22.04"


def wsl_path(path: Path) -> str:
    drive, rest = path.drive.rstrip(":").lower(), path.as_posix().split(":", 1)[1]
    return str(PurePosixPath("/mnt", drive) / rest.lstrip("/"))


def run_linux_check() -> list[str]:
    script = wsl_path(REPO / "specs" / "067-persona-harness" / "linux-check.sh")
    done = subprocess.run(
        ["wsl", "-d", DISTRO, "--", "bash", script, wsl_path(REPO)],
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=True,
        timeout=600,
    )
    return [line for line in done.stdout.splitlines() if line.strip()]


def split(lines: list[str]) -> list[tuple[str, list[str]]]:
    """Group output by its ``# heading`` lines."""
    blocks: list[tuple[str, list[str]]] = []
    for line in lines:
        if line.startswith("# "):
            blocks.append((line, []))
        else:
            blocks[-1][1].append(line)
    return blocks


def check(blocks: list[tuple[str, list[str]]]) -> None:
    _, fixed_kill, fixed_suite, control = (lines for _, lines in blocks)
    assert fixed_kill and all(" PASSED" in line for line in fixed_kill), fixed_kill
    assert any(re.search(r"\b\d+ passed\b", line) for line in fixed_suite), fixed_suite
    assert not any("failed" in line for line in fixed_suite), fixed_suite
    assert sum(line.startswith("FAILED ") for line in control) == 2, control
    assert any("2 failed" in line for line in control), control


def colour(line: str) -> str:
    if re.search(r"FAILED|failed", line):
        return "#fca5a5"
    if re.search(r"PASSED|passed", line):
        return "#86efac"
    return "#e5e7eb"


def scene_html(caption: str, blocks: list[tuple[str, list[str]]]) -> str:
    body = "".join(
        f'<div class="l" style="color:#fde68a;margin-top:12px">{html.escape(head)}</div>'
        + "".join(
            f'<div class="l" style="color:{colour(line)}">{html.escape(line)}</div>'
            for line in lines
        )
        for head, lines in blocks
    )
    return (
        '<body style="margin:0;background:#0b1220;color:#e5e7eb;font:14px/1.5 Consolas,monospace;'
        'padding:20px 28px 80px">'
        '<h2 style="font:600 22px system-ui,sans-serif;margin:0 0 6px">Persona harness (#67)'
        " · Windows kill-path tests now pass on Linux CI</h2>"
        f"{body}"
        '<div style="position:fixed;left:0;right:0;bottom:0;padding:14px 24px;'
        'background:rgba(17,24,39,.95);color:#fff;font:600 20px system-ui,sans-serif">'
        f"{html.escape(caption)}</div>"
        "<style>.l{visibility:hidden;white-space:pre-wrap;word-break:break-all}</style></body>"
    )


REVEAL_JS = """async (ms) => {
  for (const el of document.querySelectorAll('.l')) {
    el.style.visibility = 'visible';
    await new Promise(r => setTimeout(r, ms));
  }
}"""


def main(out_dir: Path) -> None:
    lines = run_linux_check()
    blocks = split(lines)
    check(blocks)
    scenes = [
        ("With the fix: both Windows kill-path tests and the whole suite pass on Linux", blocks[:3]),
        ("Control: plain dev reproduces CI's two failures", blocks),
    ]
    with sync_playwright() as p:
        browser = p.chromium.launch()
        context = browser.new_context(
            viewport={"width": 1280, "height": 720},
            record_video_dir=str(out_dir),
            record_video_size={"width": 1280, "height": 720},
        )
        page = context.new_page()
        for caption, shown in scenes:
            page.set_content(scene_html(caption, shown))
            page.evaluate(REVEAL_JS, 150)
            page.wait_for_timeout(3500)
        context.close()
        browser.close()


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("usage: demo-ci-linux.py OUT_DIR")
    main(Path(sys.argv[1]))
