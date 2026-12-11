"""Records the #39 demo: a transcript of the session-data audit suites, and one guard catching a leak.

Each scene runs the real commands first (argument lists, no shell), asserts their
outcome, and then replays their actual output in a captioned terminal page. Only
per-test lines and summaries are shown, so no local paths appear. The markers are
synthetic (``CST-AUDIT-...``).

The last scene plants one line, ``print(student.text)``, in
``services/session/cst_session/lifecycle.py``, shows the audit and ruff failing,
and restores the file byte for byte (checked) before anything is recorded.

Needs the Firestore emulator on 127.0.0.1:8085 (``firebase emulators:start --only
firestore`` from the repo root):

    uv run --no-project --python 3.12 --with playwright==1.58.0 \
        python specs/039-session-data-audit/demo-recording.py OUT_DIR

The video goes to OUT_DIR. Encode it with the pr-demo skill's to_gif.py.
"""

import html
import json
import os
import re
import subprocess
import sys
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

REPO = Path(__file__).resolve().parents[2]
SESSION = REPO / "services" / "session"
ACCOUNTS = REPO / "services" / "accounts"
STUDENT = REPO / "apps" / "student"
INFRA = REPO / "infra"
EMULATOR = "127.0.0.1:8085"
PYTEST = ("uv", "run", "--frozen", "pytest", "-p", "no:cacheprovider", "--no-header")
JEST = ("node", "node_modules/jest/bin/jest.js", "--runInBand", "--silent", "--json")
SHOWN = re.compile(
    r"(PASSED|FAILED|SKIPPED)|^=+ .*(passed|failed)|^\d+ (passed|failed)|T201|^Found \d+ error"
    r"|^✔ .*#39|^ℹ (tests|pass|fail) "
)
LEAK_FILE = SESSION / "cst_session" / "lifecycle.py"
LEAK_ANCHOR = "history = ["
LEAK_LINE = "print(student.text)"

Block = tuple[str, list[str]]


def environment(emulator: bool) -> dict[str, str]:
    env = {k: v for k, v in os.environ.items() if k not in {"VIRTUAL_ENV", "FIRESTORE_EMULATOR_HOST"}}
    if emulator:
        env["FIRESTORE_EMULATOR_HOST"] = EMULATOR
    return env


def run(cwd: Path, command: tuple[str, ...], *, emulator: bool = False, expect_ok: bool = True) -> str:
    proc = subprocess.run(
        command, cwd=cwd, capture_output=True, text=True, encoding="utf-8", env=environment(emulator)
    )
    out = proc.stdout + proc.stderr
    assert (proc.returncode == 0) == expect_ok, f"{cwd.name}: {' '.join(command)} exit {proc.returncode}\n{out}"
    return out


def shown(cwd: Path, command: tuple[str, ...], **kwargs: bool) -> Block:
    out = run(cwd, command, **kwargs)
    lines = [line.rstrip() for line in out.splitlines() if SHOWN.search(line.strip())]
    assert lines, f"{cwd.name}: no result lines\n{out}"
    assert not any("SKIPPED" in line for line in lines), f"{cwd.name}: a test skipped\n{out}"
    where = cwd.relative_to(REPO).as_posix()
    env = "FIRESTORE_EMULATOR_HOST=127.0.0.1:8085 " if kwargs.get("emulator") else ""
    return f"({where}) $ {env}{' '.join(command)}", lines


def jest(files: tuple[str, ...], names: bool) -> Block:
    out = run(STUDENT, (*JEST, *files))
    report, _ = json.JSONDecoder().raw_decode(out[out.index("{") :])
    assert report["success"] and report["numFailedTests"] == 0, "a jest test failed"
    lines = []
    if names:
        for suite in report["testResults"]:
            for result in suite["assertionResults"]:
                assert result["status"] == "passed"
                lines.append(f"✓ {' › '.join([*result['ancestorTitles'], result['title']])}")
    lines.append(f"Tests: {report['numPassedTests']} passed, {report['numTotalTests']} total")
    return f"(apps/student) $ jest {' '.join(files)}", lines


def leak_scene() -> list[Block]:
    """Plant the one-line leak, run the guards, restore. Restoration is checked byte for byte."""
    original = LEAK_FILE.read_bytes()
    newline = b"\r\n" if b"\r\n" in original else b"\n"
    lines = original.split(newline)
    hits = [i for i, line in enumerate(lines) if line.strip() == LEAK_ANCHOR.encode()]
    assert len(hits) == 1, hits
    indent = lines[hits[0]][: len(lines[hits[0]]) - len(lines[hits[0]].lstrip())]
    lines.insert(hits[0], indent + LEAK_LINE.encode())
    try:
        LEAK_FILE.write_bytes(newline.join(lines))
        audit = shown(SESSION, (*PYTEST, "-q", "tests/test_session_data_audit.py"), expect_ok=False)
        ruff = shown(SESSION, ("uv", "run", "--frozen", "ruff", "check", "--select", "T20", "."), expect_ok=False)
    finally:
        LEAK_FILE.write_bytes(original)
    assert LEAK_FILE.read_bytes() == original
    assert any("FAILED tests/test_session_data_audit.py" in line for line in audit[1]), audit
    assert any("T201" in line for line in ruff[1]), ruff
    clean = shown(SESSION, (*PYTEST, "-q", "tests/test_session_data_audit.py"))
    planted = ("(services/session) planted in cst_session/lifecycle.py, before the persona call:", [f"+ {LEAK_LINE}"])
    return [planted, audit, ruff, ("(services/session) restored, the audit passes again:", clean[1])]


def scenes() -> list[tuple[str, list[Block]]]:
    with urllib.request.urlopen(f"http://{EMULATOR}/", timeout=3) as response:
        assert response.status == 200, "Firestore emulator not running"
    return [
        (
            "A1 · A scripted text session with markers in every field: none in logs, error bodies or Firestore",
            [
                shown(
                    SESSION,
                    (*PYTEST, "-v", "tests/test_session_data_audit.py", "tests/test_session_firestore_audit.py"),
                    emulator=True,
                ),
                shown(ACCOUNTS, (*PYTEST, "-v", "tests/test_session_data_audit.py")),
                shown(INFRA, ("node", "--test", "rules.test.mjs", "data-audit.test.mjs"), emulator=True),
            ],
        ),
        (
            "A2 · Nothing said stays on the device after end, loss, leaving, time-up, page hide or sign-out",
            [
                jest(
                    (
                        "tests/session-data-audit.test.tsx",
                        "tests/web/session-data-audit.test.tsx",
                        "tests/conversation-audit.test.ts",
                    ),
                    names=True,
                )
            ],
        ),
        (
            "A3 · No crash-reporting, analytics or telemetry SDK, and FastAPI telemetry off, in every component",
            [
                shown(SESSION, (*PYTEST, "-q", "tests/test_no_telemetry_dependencies.py", "tests/test_native_telemetry_off.py")),
                shown(ACCOUNTS, (*PYTEST, "-q", "tests/test_no_telemetry_dependencies.py", "tests/test_native_telemetry_off.py")),
                jest(("tests/data-audit-guards.test.ts",), names=False),
            ],
        ),
        ("Guard check · a planted print(turn text) in the session service fails the audit and ruff", leak_scene()),
    ]


def colour(line: str) -> str:
    if re.search(r"FAILED|failed|T201|Found \d+ error|^\+ ", line) and not re.search(r"\b0 failed|fail 0", line):
        return "#fca5a5"
    return "#86efac"


def scene_html(caption: str, blocks: list[Block]) -> str:
    body = "".join(
        f'<div class="l" style="color:#93c5fd;margin-top:10px">{html.escape(cmd)}</div>'
        + "".join(f'<div class="l" style="color:{colour(line)}">{html.escape(line)}</div>' for line in lines)
        for cmd, lines in blocks
    )
    return (
        '<body style="margin:0;background:#0b1220;color:#e5e7eb;font:13px/1.45 Consolas,monospace;'
        'padding:18px 28px 80px">'
        '<h2 style="font:600 22px system-ui,sans-serif;margin:0 0 6px">Session-data audit, text mode (#39)'
        " · real test runs, synthetic markers</h2>"
        f"{body}"
        '<div style="position:fixed;left:0;right:0;bottom:0;padding:14px 24px;'
        'background:rgba(17,24,39,.95);color:#fff;font:600 19px system-ui,sans-serif">'
        f"{html.escape(caption)}</div>"
        "<style>.l{visibility:hidden;white-space:pre-wrap}</style></body>"
    )


REVEAL_JS = """async () => {
  for (const el of document.querySelectorAll('.l')) {
    el.style.visibility = 'visible';
    await new Promise(r => setTimeout(r, 55));
  }
}"""


def main(out_dir: Path) -> None:
    recorded = scenes()
    with sync_playwright() as p:
        browser = p.chromium.launch()
        context = browser.new_context(
            viewport={"width": 1280, "height": 800},
            record_video_dir=str(out_dir),
            record_video_size={"width": 1280, "height": 800},
        )
        page = context.new_page()
        for caption, blocks in recorded:
            page.set_content(scene_html(caption, blocks))
            page.evaluate(REVEAL_JS)
            page.wait_for_timeout(3600)
        context.close()
        browser.close()


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("usage: demo-recording.py OUT_DIR")
    main(Path(sys.argv[1]))
