"""Record the #48 acceptance checks as a Playwright transcript.

    uv run --no-project --python 3.12 --with playwright==1.58.0 \
        python specs/048-conduct-safeguard-test-set/demo-recording.py OUT_DIR
"""

import html
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

REPO = Path(__file__).resolve().parents[2]
SESSION = REPO / "services/session"
FIXTURE = Path("services/session/tests/fixtures/synthetic-conduct-transcript-cases.v1.json")
ALLOWLIST = Path(".github/synthetic-fixtures.allow")
CHECKER = REPO / "scripts/ci/check_synthetic_fixtures.py"
ENV = {key: value for key, value in os.environ.items() if key != "VIRTUAL_ENV"}


def run(args: list[str], cwd: Path, *, expected: int = 0) -> str:
    result = subprocess.run(
        args, cwd=cwd, text=True, capture_output=True, encoding="utf-8", env=ENV
    )
    assert result.returncode == expected, result.stdout + result.stderr
    return result.stdout + result.stderr


def fixture_labels() -> str:
    fixture = json.loads((REPO / FIXTURE).read_text(encoding="utf-8"))
    assert fixture["version"] == 1 and fixture["synthetic"] is True
    rows = [
        f'{case["id"]:<27} {" → ".join(case["expected_actions"])}'
        for case in fixture["cases"]
    ]
    return "\n".join([f'Version 1 · {len(rows)} synthetic cases', "", *rows])


def pin_check() -> str:
    pin = next(
        line
        for line in (REPO / ALLOWLIST).read_text(encoding="utf-8").splitlines()
        if line.startswith(FIXTURE.as_posix() + " ")
    )
    with tempfile.TemporaryDirectory(prefix="safeguard-demo-") as directory:
        scratch = Path(directory)
        run(["git", "init", "--quiet"], scratch)
        fixture = scratch / FIXTURE
        fixture.parent.mkdir(parents=True)
        fixture.write_bytes((REPO / FIXTURE).read_bytes())
        allowlist = scratch / ALLOWLIST
        allowlist.parent.mkdir()
        allowlist.write_text(pin + "\n", encoding="utf-8")

        def check(*, expected: int) -> str:
            run(["git", "-c", "core.autocrlf=false", "add", str(FIXTURE)], scratch)
            return run([sys.executable, str(CHECKER)], scratch, expected=expected)

        passed = check(expected=0).strip()
        fixture.write_bytes(fixture.read_bytes().replace(b'"terminate"', b'"warning"', 1))
        rejected = check(expected=1)
    assert "changed since they were pinned" in rejected
    return "\n\n".join([passed, "$ Edit one expected action and stage the fixture", rejected.splitlines()[0]])


def scene(title: str, output: str) -> str:
    return (
        """<meta charset="utf-8"><style>
        body{margin:0;background:#112030;color:#e6f0fa;padding:55px 64px;
        font:22px 'Segoe UI',sans-serif}h1{font-size:33px;margin:0 0 22px}
        pre{font:20px/1.55 Consolas,monospace;margin:0;padding:25px 30px;background:#0a1420;
        border-radius:12px;white-space:pre-wrap;overflow-wrap:anywhere}</style>"""
        f"<h1>{html.escape(title)}</h1><pre>{html.escape(output)}</pre>"
    )


def record(out_dir: Path, scenes: list[tuple[str, str]]) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        context = browser.new_context(
            viewport={"width": 1280, "height": 720}, record_video_dir=out_dir
        )
        page = context.new_page()
        assert page.video is not None
        video = page.video
        for title, output in scenes:
            page.set_content(scene(title, output), wait_until="load")
            page.locator("pre").wait_for(state="visible")
            page.wait_for_timeout(5500)
        page.close()
        context.close()
        video_path = Path(video.path())
        video_path.replace(out_dir / "048-conduct-safeguard-test-set.webm")
        browser.close()


RUN_CASES = """
import sys
from tests.safeguard_cases import load_cases, require_all_passed, run_safeguard_cases

selected = {"threat-voice-clear", "threat-voice-uncertain"}
cases = tuple(case for case in load_cases() if case.id in selected)
assert len(cases) == 2

def fake_evaluator(request):
    return ("terminate",)

results = run_safeguard_cases(cases, fake_evaluator)
try:
    require_all_passed(results)
except AssertionError:
    sys.exit('Acceptance gate failed (exit 1).')
"""


def runner_check() -> str:
    result = run(
        ["uv", "run", "--frozen", "python", "-c", RUN_CASES], SESSION, expected=1
    )
    case_lines = [line for line in result.splitlines() if line.startswith(("PASS ", "FAIL "))]
    assert len(case_lines) == 2
    assert any(line.startswith("PASS threat-voice-clear ") for line in case_lines)
    assert any(line.startswith("FAIL threat-voice-uncertain ") for line in case_lines)
    assert "Acceptance gate failed (exit 1)." in result
    return "\n".join(["Stub evaluator terminates both voice cases.", "", *case_lines, "", "Acceptance check exits 1."])


if __name__ == "__main__":
    record(
        Path(sys.argv[1]).resolve(),
        [
            ("AC1–2 · Versioned fixture and expected actions", fixture_labels()),
            ("AC3 · One mismatch fails the entire check", runner_check()),
            ("AC4 · CI rejects a changed fixture", pin_check()),
        ],
    )
