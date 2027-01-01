"""Records the #269 demo: a transcript proving the audit and Expo checks pass (AC1 to AC3).

Each scene runs the real command first (argument lists, no shell), asserts its exit code and
output, and then replays the actual output in a captioned terminal page. Absolute paths are
never shown. The full test suite (the rest of AC3) and AC4 are proven by the PR's own CI run, so
they aren't recorded.

    uv run --no-project --python 3.12 --with playwright==1.58.0 \
        python specs/269-toolchain-advisories/demo-recording.py OUT_DIR

The video goes to OUT_DIR. Encode it with the pr-demo skill's to_gif.py.
"""

import html
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

REPO = Path(__file__).resolve().parents[2]
APP = REPO / "apps" / "student"
NPX = shutil.which("npx")
NPM = shutil.which("npm")
GIT = shutil.which("git")
# dev before this change, so the recording still works after the merge.
BASE = "2a97fb5"
SLOW_TEST = "tests/admin/access-requests-screen.test.tsx"
BUMPED = ("expo", "expo-linking", "expo-router", "expo-sharing", "jest-expo")


def run(args: list[str], cwd: Path, expect: int) -> list[str]:
    proc = subprocess.run(
        args, check=False, cwd=cwd, capture_output=True, text=True, encoding="utf-8",
        errors="replace",
    )
    out = proc.stdout + proc.stderr
    assert proc.returncode == expect, f"{args[1:]} exited {proc.returncode}, expected {expect}\n{out}"
    lines = [line for line in out.splitlines() if line.strip() and not line.startswith("env: ")]
    return [*lines, f"exit code {proc.returncode}"]


def audit(cwd: Path, expect: int) -> list[str]:
    out = run([NPM, "audit", "--audit-level=high"], cwd, expect)
    return [line for line in out if "severity vulnerabilit" in line or re.match(r"^\d+ vulnerabilities", line)
            or line.startswith("exit code")]


def scene_ac1() -> list[tuple[str, list[str]]]:
    assert NPM and GIT, "npm and git must be on PATH"
    with tempfile.TemporaryDirectory() as tmp:
        for name in ("package.json", "package-lock.json"):
            old = subprocess.run([GIT, "show", f"{BASE}:apps/student/{name}"], cwd=REPO, check=True,
                                 capture_output=True)
            (Path(tmp) / name).write_bytes(old.stdout)
        before = audit(Path(tmp), expect=1)
    assert any("high" in line for line in before), before
    after = audit(APP, expect=0)
    assert not any(re.search(r"\b(high|critical)\b", line) for line in after), after
    return [
        ("$ npm audit --audit-level=high   # dev before this change", before),
        ("$ npm audit --audit-level=high   # this branch", after),
    ]


def scene_ac2() -> list[tuple[str, list[str]]]:
    assert NPX and GIT, "npx and git must be on PATH"
    diff = run([GIT, "diff", BASE, "--", "apps/student/package.json"], REPO, expect=0)
    versions = [line for line in diff
                if re.match(r'^[-+]\s+"(' + "|".join(map(re.escape, BUMPED)) + r')":', line)]
    assert len(versions) == 2 * len(BUMPED), versions
    check = run([NPX, "expo", "install", "--check"], APP, expect=0)
    assert "Dependencies are up to date" in check, check
    return [
        ("$ git diff dev -- apps/student/package.json   # version lines", versions),
        ("$ npx expo install --check", check),
    ]


def scene_ac3() -> list[tuple[str, list[str]]]:
    blocks = []
    for name in ("lint", "typecheck"):
        blocks.append((f"$ npm run {name}", run([NPM, "run", name], APP, expect=0)[-1:]))
    # The test that timed out after a clean install. An empty cache makes it compile every route again.
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as cache:
        tests = run([NPX, "jest", "--runInBand", "--selectProjects", "native", "--cacheDirectory", cache,
                     SLOW_TEST], APP, expect=0)
    summary = [line for line in tests if line.startswith(("Test Suites:", "Tests:", "exit code"))]
    assert re.match(r"Tests:\s+\d+ passed, \d+ total", summary[1]), summary
    blocks.append((f"$ npx jest {SLOW_TEST}   # empty cache; this timed out before", summary))
    for platform in ("web", "android", "ios"):
        out = run([NPM, "run", f"export:{platform}"], APP, expect=0)
        assert f"Exported: dist/{platform}" in out, out
        blocks.append((f"$ npm run export:{platform}", [f"Exported: dist/{platform}", out[-1]]))
    return blocks


SCENES = [
    ("AC1 · The security audit passes again: no high or critical finding", scene_ac1),
    ("AC2 · expo install --check reports the dependencies are up to date", scene_ac2),
    ("AC3 · Lint, types, the test that timed out, and the three exports pass", scene_ac3),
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
        '<h2 style="font:600 22px system-ui,sans-serif;margin:0 0 6px">Clear the npm advisories that fail CI'
        " (#269) · real command output</h2>"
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
