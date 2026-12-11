"""Records the #184 demo: a transcript of `scripts/ci/board_sync.py` proving AC1-AC4 before merge.

Every scene runs the real commands first (argument lists, no shell), asserts their exit codes and
output, and then replays the actual output in a captioned terminal page.

- Real PR payloads come from `gh api repos/<repo>/pulls/<n>`; board_sync replays them with
  `--dry-run`, which reads Project #1 and changes nothing. The recorder never runs without
  `--dry-run` while a real token is set.
- The owner's token comes from `gh auth token` and is passed to the child process in its
  environment only. It is never shown: every line on screen is checked for it, and the commands
  on screen print `PROJECT_TOKEN=***`.
- AC4 uses no token, then a fake 40-character token, against the real API (it fails at the
  first read with HTTP 401, so it cannot write anything).
- Absolute paths are never shown.

AC1/AC2 "show the Actions run and the board" and AC5 can only be shown after the secret exists and
the PR merges; see specs/184-board-sync/verification.md.

    uv run --no-project --python 3.12 --with playwright==1.58.0 \
        python specs/184-board-sync/demo-recording.py OUT_DIR

The video goes to OUT_DIR. Encode it with the pr-demo skill's to_gif.py.
"""

import html
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

REPO = Path(__file__).resolve().parents[2]
GH_REPO = "sandythomas1/Case-Study-Tech"
SCRIPT = "scripts/ci/board_sync.py"
TESTS = "scripts/ci/tests"
# board_sync is stdlib-only, so the recorder's own Python 3.12 runs it and its tests.
PYTHON = sys.executable
GH = shutil.which("gh")
FAKE_TOKEN = "ghp_" + "Q" * 36
BASE_ENV = {
    k: v
    for k, v in os.environ.items()
    if k not in ("VIRTUAL_ENV", "PROJECT_TOKEN", "GITHUB_TOKEN", "GITHUB_STEP_SUMMARY")
}
BASE_ENV["PYTHONIOENCODING"] = "utf-8"


def owner_token() -> str:
    assert GH is not None, "gh must be on PATH"
    proc = subprocess.run([GH, "auth", "token"], check=True, capture_output=True, text=True)
    token = proc.stdout.strip()
    assert token, "gh is not signed in"
    return token


TOKEN = owner_token()
EVENTS = Path(tempfile.mkdtemp(prefix="board-sync-demo-"))


def fetch_pr(number: int) -> Path:
    assert GH is not None
    proc = subprocess.run(
        [GH, "api", f"repos/{GH_REPO}/pulls/{number}"], check=True, capture_output=True
    )
    path = EVENTS / f"pr{number}.json"
    path.write_bytes(proc.stdout)
    return path


def run(args: list[str], expect: int, env: dict[str, str] | None = None) -> list[str]:
    proc = subprocess.run(
        [PYTHON, *args], check=False, cwd=REPO, capture_output=True, text=True,
        encoding="utf-8", errors="replace", env=env if env is not None else BASE_ENV,
    )
    out = proc.stdout + proc.stderr
    assert proc.returncode == expect, f"{args} exited {proc.returncode}, expected {expect}\n{out}"
    return [*out.rstrip("\n").splitlines(), f"exit code {proc.returncode}"]


def dry_run(number: int, expect: int = 0) -> list[str]:
    event = fetch_pr(number)
    args = [SCRIPT, "--event", str(event), "--repo", GH_REPO, "--dry-run"]
    return run(args, expect, {**BASE_ENV, "PROJECT_TOKEN": TOKEN})


def synthetic_two_refs() -> list[str]:
    """A merged event whose body has two Refs lines naming two Issues not yet at Done in Dev."""
    event = EVENTS / "two-refs.json"
    event.write_text(json.dumps({"action": "closed", "pull_request": {
        "number": 9998, "merged": True, "body": "Two Issues.\n\nRefs #184\nRefs #186\n",
        "merge_commit_sha": "0" * 40, "merged_at": "2026-12-10T08:00:00Z", "html_url": ""}}),
        encoding="utf-8")
    args = [SCRIPT, "--event", str(event), "--repo", GH_REPO, "--dry-run"]
    return run(args, 0, {**BASE_ENV, "PROJECT_TOKEN": TOKEN})


def dry_run_cmd(number: int) -> str:
    return f"$ PROJECT_TOKEN=*** python {SCRIPT} --event pr{number}.json --dry-run   # real PR #{number}"


def unit_tests(pattern: str) -> list[str]:
    out = run(
        ["-m", "unittest", "discover", "-s", TESTS, "-p", "test_board_sync*.py", "-k", pattern, "-v"],
        expect=0,
    )
    lines = [
        re.sub(r"^(\w+) \(test_board_sync\w*\.(\w+)\.\w+\)", r"\2.\1", line)
        for line in out
        if line.endswith("... ok")
    ]
    assert lines, out
    ran = next(line for line in out if line.startswith("Ran "))
    assert "OK" in out, out
    return [*lines, ran, "OK"]


def scene_ac1() -> list[tuple[str, list[str]]]:
    out = dry_run(194)
    assert "- #38: would move In Progress -> Done in Dev (dry run) [ok]" in out, out
    comment = run(
        ["-c", (
            "import importlib.util, pathlib, sys\n"
            f"spec = importlib.util.spec_from_file_location('board_sync', '{SCRIPT}')\n"
            "m = importlib.util.module_from_spec(spec); sys.modules['board_sync'] = m\n"
            "spec.loader.exec_module(m)\n"
            "pr = m.load_pull_request(pathlib.Path(sys.argv[1]))\n"
            "print(m.progress_comment(pr, 'In Progress'))"
        ), str(EVENTS / "pr194.json")],
        expect=0,
    )
    assert any("PR #194 merged into `dev`" in line for line in comment), comment
    tests = unit_tests("moves_and_comments")
    return [
        ("# PR #194 says `Refs #38`; #38 is In Progress on Project #1", []),
        (dry_run_cmd(194), out),
        ("# the progress comment the live run posts on #38 (docs/PROJECT_BOARD.md section 3)",
         comment[:-1]),
        ("$ python -m unittest ... -k moves_and_comments", tests),
    ]


def scene_ac2() -> list[tuple[str, list[str]]]:
    out = dry_run(132)
    assert "- #27: already Done in Dev; left alone [ok]" in out, out
    assert "- #63: already Done in Dev; left alone [ok]" in out, out
    two_open = synthetic_two_refs()
    for issue in (184, 186):
        assert any(re.fullmatch(rf"- #{issue}: would move [\w ]+ -> Done in Dev \(dry run\) \[ok\]", line)
                   for line in two_open), two_open
    tests = unit_tests("two_")
    assert any("test_two_issues_both_move" in line for line in tests), tests
    assert any("test_two_refs_lines_move_both_end_to_end" in line for line in tests), tests
    return [
        ("# PR #132 has two lines: `Refs #27` and `Refs #63` (both already merged by hand)", []),
        (dry_run_cmd(132), out),
        ("# synthetic merged event, body `Refs #184` / `Refs #186` (both still open on the board)", []),
        (f"$ PROJECT_TOKEN=*** python {SCRIPT} --event two-refs.json --dry-run", two_open),
        ("# two Refs lines -> two moves and two comments (fake board, and HTTP client vs a stub API)",
         []),
        ("$ python -m unittest ... -k two_", tests),
    ]


def scene_ac3() -> list[tuple[str, list[str]]]:
    no_refs = dry_run(176)
    assert "No `Refs #<n>` line in the PR body; nothing to do." in no_refs, no_refs
    unmerged = dry_run(111)
    assert "board-sync: the pull request closed without merging; nothing to do." in unmerged, unmerged
    guard = unit_tests("merged_pull_request")
    return [
        ("# PR #176 says only `Closes #20` (no Refs line)", []),
        (dry_run_cmd(176), no_refs),
        ("# PR #111 says `Refs #110` but was closed without merging", []),
        (dry_run_cmd(111), unmerged),
        ("# and the workflow job itself only runs when merged == true", []),
        ("$ python -m unittest ... -k merged_pull_request", guard),
    ]


def scene_ac4() -> list[tuple[str, list[str]]]:
    event = str(EVENTS / "pr194.json")
    args = [SCRIPT, "--event", event, "--repo", GH_REPO]
    missing = run(args, expect=1)
    assert any("PROJECT_TOKEN is empty" in line and "Nothing changed" in line for line in missing)
    bad = run(args, expect=1, env={**BASE_ENV, "PROJECT_TOKEN": FAKE_TOKEN, "GITHUB_TOKEN": FAKE_TOKEN})
    assert any("HTTP 401" in line and "Bad credentials" in line for line in bad), bad
    found = sum(line.count(FAKE_TOKEN) for line in bad) + sum(line.count("QQQQ") for line in bad)
    assert found == 0, bad
    return [
        ("# no secret set (live run, real API)", []),
        (f"$ python {SCRIPT} --event pr194.json", missing),
        ("# a bad token: ghp_ + 36 x 'Q' (fake), live run against api.github.com", []),
        (f"$ PROJECT_TOKEN=ghp_QQQ...Q python {SCRIPT} --event pr194.json", bad),
        ("# is the token anywhere in that output?", [f"occurrences of the token: {found}"]),
    ]


SCENES = [
    ("AC1 · A merged PR with `Refs #38` moves #38 to Done in Dev and comments (real board, dry run)",
     scene_ac1),
    ("AC2 · A PR with two `Refs` lines handles both Issues", scene_ac2),
    ("AC3 · No `Refs` line, or closed without merging: nothing changes", scene_ac3),
    ("AC4 · Missing or bad token: readable error, exit 1, token never printed", scene_ac4),
]


def colour(line: str) -> str:
    if "[FAILED]" in line or line.startswith("exit code 1") or "HTTP 401" in line or "is empty" in line:
        return "#fca5a5"
    if "would move" in line or "-> Done in Dev" in line or line.endswith("... ok"):
        return "#86efac"
    if line in ("OK", "exit code 0") or "nothing to do" in line or "left alone" in line:
        return "#86efac"
    if line.startswith("occurrences of the token: 0"):
        return "#86efac"
    return "#e5e7eb"


def scene_html(caption: str, blocks: list[tuple[str, list[str]]], small: bool) -> str:
    size = "12px/1.35" if small else "14px/1.5"
    body = "".join(
        f'<div class="l" style="color:{"#9ca3af" if cmd.startswith("#") else "#93c5fd"};'
        f'margin-top:8px">{html.escape(cmd)}</div>'
        + "".join(f'<div class="l" style="color:{colour(line)}">{html.escape(line) or "&nbsp;"}</div>'
                  for line in lines)
        for cmd, lines in blocks
    )
    return (
        f'<body style="margin:0;background:#0b1220;color:#e5e7eb;font:{size} Consolas,monospace;'
        'padding:20px 28px 80px">'
        '<h2 style="font:600 22px system-ui,sans-serif;margin:0 0 6px">Board sync on merge into dev'
        " (#184) · real runs of scripts/ci/board_sync.py</h2>"
        f"{body}"
        '<div style="position:fixed;left:0;right:0;bottom:0;padding:14px 24px;'
        'background:rgba(17,24,39,.95);color:#fff;font:600 20px system-ui,sans-serif">'
        f"{html.escape(caption)}</div>"
        "<style>.l{visibility:hidden;white-space:pre-wrap;overflow-wrap:anywhere}</style></body>"
    )


REVEAL_JS = """async (ms) => {
  for (const el of document.querySelectorAll('.l')) {
    el.style.visibility = 'visible';
    await new Promise(r => setTimeout(r, ms));
  }
}"""


def assert_safe(blocks: list[tuple[str, list[str]]]) -> None:
    """No token, no local path and no email address on screen."""
    for cmd, lines in blocks:
        for line in [cmd, *lines]:
            assert TOKEN not in line, "the owner's token would be on screen"
            assert FAKE_TOKEN not in line
            assert str(REPO) not in line and "\\Users\\" not in line and "/Users/" not in line, line
            assert str(EVENTS) not in line, line
            assert not re.search(r"[\w.+-]+@[\w-]+\.[\w.]+", line), f"email-like text: {line}"


def main(out_dir: Path) -> None:
    try:
        scenes = [(caption, build()) for caption, build in SCENES]
    finally:
        shutil.rmtree(EVENTS, ignore_errors=True)
    for _, blocks in scenes:
        assert_safe(blocks)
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
            page.set_content(scene_html(caption, blocks, small=count > 28))
            page.evaluate(REVEAL_JS, min(150, 1500 // count))
            page.wait_for_timeout(4800)
        context.close()
        browser.close()


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("usage: demo-recording.py OUT_DIR")
    main(Path(sys.argv[1]))
