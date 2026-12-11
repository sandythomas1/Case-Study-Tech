"""Records the #185 demo: a transcript of `scripts/test_all.py` proving AC1-AC4.

Each scene runs the real command first (argument lists, no shell), asserts its exit code and
table, and then replays the actual output in a captioned terminal page. Absolute paths are
never shown. The AC2 scene adds a deliberately failing test to services/accounts/tests and
always deletes it again, even when the run fails. The AC3 scene removes terraform's directory
from PATH for that one child process only.

AC1 runs `--only ci-scripts,terraform` to stay inside the 30-second GIF; the full six-suite
run is in specs/185-test-all/verification.md.

    uv run --no-project --python 3.12 --with playwright==1.58.0 \
        python specs/185-test-all/demo-recording.py OUT_DIR

The video goes to OUT_DIR. Encode it with the pr-demo skill's to_gif.py.
"""

import html
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

REPO = Path(__file__).resolve().parents[2]
SCRIPT = "scripts/test_all.py"
# The tool is stdlib-only, so the recorder's own Python 3.12 runs it (and its ci-scripts suite).
PYTHON = sys.executable
FAILING_TEST = REPO / "services" / "accounts" / "tests" / "test_zz_qa_deliberate_fail.py"
BASE_ENV = {k: v for k, v in os.environ.items() if k != "VIRTUAL_ENV"}


def run(args: list[str], expect: int, env: dict[str, str] | None = None) -> list[str]:
    proc = subprocess.run(
        [PYTHON, *args], check=False, cwd=REPO, capture_output=True, text=True,
        encoding="utf-8", errors="replace", env=env or BASE_ENV,
    )
    out = proc.stdout + proc.stderr
    assert proc.returncode == expect, f"{args} exited {proc.returncode}, expected {expect}\n{out}"
    return [*out.rstrip("\n").splitlines(), f"exit code {proc.returncode}"]


def assert_no_local_paths(blocks: list[tuple[str, list[str]]]) -> None:
    """Only lines that will be on screen are checked; a suite's full output may hold paths."""
    for cmd, lines in blocks:
        for line in [cmd, *lines]:
            assert str(REPO) not in line and "\\Users\\" not in line, f"local path on screen: {line}"


def table(lines: list[str]) -> list[str]:
    """The summary table, the 'n of m suites passed' line and the exit code."""
    start = next(i for i, line in enumerate(lines) if line.startswith("suite "))
    stop = next(i for i in range(start, len(lines)) if not lines[i].strip())
    end = next(i for i, line in enumerate(lines) if line.endswith("suites passed."))
    return [*lines[start:stop], lines[end], lines[-1]]


def scene_ac1() -> list[tuple[str, list[str]]]:
    listed = run([SCRIPT, "--list"], expect=0)
    names = [line.split(":")[0] for line in listed[:-1]]
    assert names == ["session", "accounts", "student-app", "firestore-rules", "terraform", "ci-scripts"]
    ran = table(run([SCRIPT, "--only", "ci-scripts,terraform"], expect=0))
    assert any(re.match(r"terraform\s+passed\s+\d+\s+0\s+0", line) for line in ran), ran
    assert any(re.match(r"ci-scripts\s+passed\s+\d+\s+0\s+0", line) for line in ran), ran
    return [
        (f"$ python {SCRIPT} --list", [line.split("  (in")[0] for line in listed[:-1]]),
        (f"$ python {SCRIPT} --only ci-scripts,terraform", ran),
    ]


FAILING_SOURCE = '''"""Temporary QA test for #185 AC2. Deleted by the demo recorder."""


def test_qa_deliberate_failure() -> None:
    assert False, "deliberate failure for the #185 demo"
'''


def scene_ac2() -> list[tuple[str, list[str]]]:
    assert not FAILING_TEST.exists()
    FAILING_TEST.write_text(FAILING_SOURCE, encoding="utf-8")
    try:
        out = run([SCRIPT, "--only", "accounts"], expect=1)
    finally:
        FAILING_TEST.unlink()
    assert not FAILING_TEST.exists()
    ran = table(out)
    assert any(re.match(r"accounts\s+failed \(exit 1\)\s+\d+\s+1\s+\d+", line) for line in ran), ran
    tail = [line for line in out if "test_qa_deliberate_failure" in line and "FAILED" in line]
    assert tail, out
    return [
        ("# services/accounts/tests/test_zz_qa_deliberate_fail.py: assert False (temporary)", []),
        (f"$ python {SCRIPT} --only accounts", [*ran, "", *tail[-1:]]),
        ("# the temporary test file is deleted again", []),
    ]


def scene_ac3() -> list[tuple[str, list[str]]]:
    terraform = shutil.which("terraform")
    assert terraform is not None, "terraform must be installed for the AC3 scene to mean anything"
    tf_dir = os.path.normcase(os.path.dirname(terraform))
    path = os.pathsep.join(
        part for part in BASE_ENV.get("PATH", "").split(os.pathsep)
        if part and os.path.normcase(part.rstrip("\\/")) != tf_dir
    )
    env = {**BASE_ENV, "PATH": path}
    ran = table(run([SCRIPT, "--only", "terraform,ci-scripts"], expect=1, env=env))
    assert any(re.match(r"terraform\s+not run \(terraform not on PATH\)", line) for line in ran), ran
    return [
        ("# PATH for this one process, without terraform's directory", []),
        (f"$ python {SCRIPT} --only terraform,ci-scripts", ran),
    ]


def scene_ac4() -> list[tuple[str, list[str]]]:
    out = run(["-m", "unittest", "discover", "-s", "scripts/ci/tests", "-v"], expect=0)
    parser_tests = [
        re.sub(r"^(\w+) \(test_test_all_parsers\.(\w+)\.\w+\)", r"\2.\1", line)
        for line in out
        if re.search(r"\(test_test_all_parsers\.Parse(Pytest|Jest)Test\.", line)
    ]
    assert len(parser_tests) >= 10 and all(line.endswith("... ok") for line in parser_tests)
    summary = [line for line in out if line.startswith("Ran ") or line == "OK"]
    kinds = {kind: sum(f"Parse{kind}Test." in line for line in out)
             for kind in ("Pytest", "Jest", "NodeTest", "TerraformTest", "Unittest")}
    return [
        ("$ python -m unittest discover -s scripts/ci/tests -v   # pytest and jest parser tests",
         [*summary, "parser test classes: " + ", ".join(f"{k} {v}" for k, v in kinds.items()),
          *parser_tests]),
    ]


SCENES = [
    ("AC1 · One command runs every suite and prints one table; exit 0 when all pass", scene_ac1),
    ("AC2 · A deliberately failing test shows in the table and the exit code is 1", scene_ac2),
    ("AC3 · With terraform off PATH its suite is \"not run\" and the exit code is 1", scene_ac3),
    ("AC4 · Unit tests cover the pytest and jest result parsers (plus node:test, terraform)", scene_ac4),
]


def colour(line: str) -> str:
    if line.startswith(("suite ", "---")):
        return "#e5e7eb"
    summary = re.fullmatch(r"(\d+) of (\d+) suites passed\.", line)
    if summary is not None:
        return "#86efac" if summary.group(1) == summary.group(2) else "#fca5a5"
    if "not run" in line or "failed (" in line or "FAILED" in line or line.startswith("exit code 1"):
        return "#fca5a5"
    if re.search(r"\bpassed\b", line) or line.endswith("... ok") or line in ("OK", "exit code 0"):
        return "#86efac"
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
        '<h2 style="font:600 22px system-ui,sans-serif;margin:0 0 6px">Run every test suite with one command'
        " (#185) · real runs of scripts/test_all.py</h2>"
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
            page.set_content(scene_html(caption, blocks, small=count > 26))
            page.evaluate(REVEAL_JS, min(200, 1800 // count))
            page.wait_for_timeout(4200)
        context.close()
        browser.close()


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("usage: demo-recording.py OUT_DIR")
    main(Path(sys.argv[1]))
