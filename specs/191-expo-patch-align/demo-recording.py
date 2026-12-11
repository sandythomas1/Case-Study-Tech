"""Records the #191 demo: a transcript proving the Expo patch alignment (AC1 and AC3).

Each scene runs the real command first (argument lists, no shell), asserts its exit code and
output, and then replays the actual output in a captioned terminal page. Absolute paths are
never shown. AC2 (CI passes) is proven by the PR's own checks, and AC4 (the audit doc entry)
by the diff, so neither is recorded.

    uv run --no-project --python 3.12 --with playwright==1.58.0 \
        python specs/191-expo-patch-align/demo-recording.py OUT_DIR

The video goes to OUT_DIR. Encode it with the pr-demo skill's to_gif.py.
"""

import html
import re
import shutil
import subprocess
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

REPO = Path(__file__).resolve().parents[2]
APP = REPO / "apps" / "student"
NPX = shutil.which("npx")
NPM = shutil.which("npm")
GIT = shutil.which("git")
BUMPED = ("expo", "expo-router", "expo-secure-store", "expo-status-bar", "react-native",
          "react-native-screens")


def run(args: list[str], cwd: Path, expect: int) -> list[str]:
    proc = subprocess.run(
        args, check=False, cwd=cwd, capture_output=True, text=True, encoding="utf-8",
        errors="replace",
    )
    out = proc.stdout + proc.stderr
    assert proc.returncode == expect, f"{args[1:]} exited {proc.returncode}, expected {expect}\n{out}"
    lines = [line for line in out.splitlines() if line.strip() and not line.startswith("env: ")]
    return [*lines, f"exit code {proc.returncode}"]


def scene_ac1() -> list[tuple[str, list[str]]]:
    assert NPX and GIT, "npx and git must be on PATH"
    diff = run([GIT, "diff", "origin/dev", "--", "apps/student/package.json"], REPO, expect=0)
    versions = [line for line in diff
                if re.match(r'^[-+]\s+"(' + "|".join(map(re.escape, BUMPED)) + r')":', line)]
    assert len(versions) == 2 * len(BUMPED), versions
    check = run([NPX, "expo", "install", "--check"], APP, expect=0)
    assert "Dependencies are up to date" in check, check
    return [
        ("$ git diff origin/dev -- apps/student/package.json   # version lines", versions),
        ("$ npx expo install --check   # the CI step that was failing", check),
    ]


def scene_ac3() -> list[tuple[str, list[str]]]:
    assert NPM, "npm must be on PATH"
    audit = run([NPM, "audit", "--audit-level=high"], APP, expect=0)
    audit_summary = [line for line in audit if "vulnerabilit" in line or line.startswith("exit code")]
    assert any("moderate" in line for line in audit_summary), audit
    assert not any(re.search(r"\b(high|critical)\b", line) for line in audit_summary[:-1]), audit
    tests = run([NPM, "test"], APP, expect=0)
    test_summary = [line for line in tests if line.startswith(("Test Suites:", "Tests:", "exit code"))]
    assert re.match(r"Tests:\s+\d+ passed, \d+ total", test_summary[1]), test_summary
    blocks = [
        ("$ npm audit --audit-level=high", audit_summary),
        ("$ npm test", test_summary),
    ]
    for platform in ("web", "android", "ios"):
        out = run([NPM, "run", f"export:{platform}"], APP, expect=0)
        assert f"Exported: dist/{platform}" in out, out
        blocks.append((f"$ npm run export:{platform}", [f"Exported: dist/{platform}", out[-1]]))
    return blocks


SCENES = [
    ("AC1 · expo install --check now reports the dependencies are up to date", scene_ac1),
    ("AC3 · No high/critical audit findings; tests and the web, Android, iOS exports pass", scene_ac3),
]


def assert_no_local_paths(blocks: list[tuple[str, list[str]]]) -> None:
    for cmd, lines in blocks:
        for line in [cmd, *lines]:
            assert str(REPO) not in line and "\\Users\\" not in line, f"local path on screen: {line}"


def colour(line: str) -> str:
    if line.startswith("-"):
        return "#fca5a5"
    if line.startswith("+") or line == "exit code 0" or "up to date" in line or "passed" in line \
            or line.startswith("Exported:"):
        return "#86efac"
    return "#e5e7eb"


def scene_html(caption: str, blocks: list[tuple[str, list[str]]]) -> str:
    body = "".join(
        f'<div class="l" style="color:#93c5fd;margin-top:10px">{html.escape(cmd)}</div>'
        + "".join(f'<div class="l" style="color:{colour(line)}">{html.escape(line)}</div>'
                  for line in lines)
        for cmd, lines in blocks
    )
    return (
        '<body style="margin:0;background:#0b1220;color:#e5e7eb;font:15px/1.55 Consolas,monospace;'
        'padding:20px 28px 80px">'
        '<h2 style="font:600 22px system-ui,sans-serif;margin:0 0 6px">Align the Expo patch versions'
        " (#191) · real command output</h2>"
        f"{body}"
        '<div style="position:fixed;left:0;right:0;bottom:0;padding:14px 24px;'
        'background:rgba(17,24,39,.95);color:#fff;font:600 20px system-ui,sans-serif">'
        f"{html.escape(caption)}</div>"
        "<style>.l{visibility:hidden;white-space:pre;overflow:hidden}</style></body>"
    )


REVEAL_JS = """async (ms) => {
  for (const el of document.querySelectorAll('.l')) {
    el.style.visibility = 'visible';
    await new Promise(r => setTimeout(r, ms));
  }
}"""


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
            page.set_content(scene_html(caption, blocks))
            page.evaluate(REVEAL_JS, min(220, 2200 // count))
            page.wait_for_timeout(5500)
        context.close()
        browser.close()


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("usage: demo-recording.py OUT_DIR")
    main(Path(sys.argv[1]))
