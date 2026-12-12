"""Records the #35 demo: a transcript of the AC1-AC8 and contract v2 checks running.

Each scene runs the real commands first (argument lists, no shell), asserts they passed, and then
replays their actual output in a captioned terminal page. Only pytest's per-test lines and
summaries are shown, so no local paths appear. Every test uses synthetic data and synthetic seams.

    uv run --no-project --python 3.12 --with playwright==1.58.0 \
        python specs/035-grading-service/demo-recording.py OUT_DIR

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
GRADING = REPO / "services" / "grading"
PYTEST = ("uv", "run", "--frozen", "pytest", "-v", "-p", "no:cacheprovider", "--no-header")
ROOT_PY = ("uv", "run", "--python", "3.12", "--no-project", "python")
SHOWN = re.compile(r"(PASSED|FAILED|ERROR|SKIPPED)|^=+ .*(passed|failed)|All checks passed|Success:"
                   r"|^\d+ passed|^Ran \d+ tests|^OK$|^FAILED|report contract check")
MAX_LINES = 7  # per command, plus the summary line

# (caption, [(cwd, command)])
SCENES = [
    ("AC1 · Defaults (proposed rubric, no #47 record) give narrative_only, never numbers", [
        ("grading", (*PYTEST, "tests/test_qa_acceptance.py", "tests/test_calibration.py", "-k",
                     "ac1 or default_calibration")),
    ]),
    ("AC2 · Incomplete, lost, conduct-ended, live and failed handoffs: rejected, no port called", [
        ("grading", (*PYTEST, "tests/test_qa_acceptance.py", "tests/test_application.py", "-k",
                     "ac2 or rejected_handoffs")),
    ]),
    ("AC3 · Malformed or fabricated proposals fail safely; thin evidence abstains, no reweighting", [
        ("grading", (*PYTEST, "tests/test_qa_acceptance.py", "tests/test_policy.py", "-k",
                     "ac3 or no_opportunity_only_when")),
    ]),
    ("AC4 · RC-17 aggregate: 5^6 exhaustive, range/type rejection, 3.55 -> 3.6 and 2.05 -> 2.1", [
        ("grading", (*PYTEST, "tests/test_qa_acceptance.py", "tests/test_policy.py", "-k",
                     "ac4 or all_valid_aggregates")),
    ]),
    ("AC5 · The model cannot supply weights, anchors or flags; #65 request governance holds", [
        ("grading", (*PYTEST, "tests/test_qa_acceptance.py", "tests/test_provider_governance.py",
                     "-k", "ac5 or closed_request or redirects")),
    ]),
    ("AC6 · A synthetic crisis failure on a high-average transcript forces the crisis outcome", [
        ("grading", (*PYTEST, "tests/test_qa_acceptance.py", "tests/test_application.py", "-k",
                     "ac6 or crisis_assessor_seam")),
    ]),
    ("AC7 + AC8 · Scores-only candidate, null D-5, version breaks; any drift disables numbers", [
        ("grading", (*PYTEST, "tests/test_qa_acceptance.py", "-k", "ac7 or ac8")),
        ("grading", ("uv", "run", "--frozen", "ruff", "check", ".")),
        ("grading", ("uv", "run", "--frozen", "mypy", ".")),
    ]),
    ("v2 · not_determined only with an abstained scenario category; disagreements fail as grading", [
        ("grading", (*PYTEST, "tests/test_qa_contract_v2.py", "-k",
                     "numerical and others_rated and (rated_level4 or proposal_abstained_no_opportunity)"
                     " or missing_assessor")),
        ("grading", ("uv", "run", "--frozen", "pytest", "-q", "-p", "no:cacheprovider",
                     "tests/test_qa_contract_v2.py")),
    ]),
    ("v2 contract · history and v1 refuse not_determined; v1 fixtures unchanged and still pass", [
        ("root", (*ROOT_PY, "-I", "scripts/ci/check_report_contract.py")),
        ("root", (*ROOT_PY, "-m", "unittest", "scripts.ci.tests.test_report_contract_v2_qa",
                  "scripts.ci.tests.test_check_report_contract")),
    ]),
]


def run(where: str, command: tuple[str, ...]) -> tuple[str, list[str]]:
    env = {k: v for k, v in os.environ.items() if k != "VIRTUAL_ENV"}
    cwd = GRADING if where == "grading" else REPO
    proc = subprocess.run(command, cwd=cwd, capture_output=True, text=True, env=env,
                          encoding="utf-8", errors="replace")
    out = proc.stdout + proc.stderr
    assert proc.returncode == 0, f"{' '.join(command)} failed\n{out}"
    lines = [line.strip() for line in out.splitlines() if SHOWN.search(line.strip())]
    assert lines, f"no result lines\n{out}"
    results = [line for line in lines if re.search(r"PASSED|FAILED|ERROR|SKIPPED", line)
               and not line.startswith("=")]
    summary = [line for line in lines if line not in results]
    shown_results = results[:MAX_LINES]
    if len(results) > MAX_LINES:
        shown_results.append(f"... {len(results) - MAX_LINES} more PASSED")
    shown = " ".join(a if " " not in a else f'"{a}"' for a in command)
    prefix = "(services/grading) " if where == "grading" else ""
    return f"{prefix}$ {shown}", shown_results + summary


def scene_html(caption: str, blocks: list[tuple[str, list[str]]]) -> str:
    def colour(line: str) -> str:
        bad = re.search(r"\bFAILED\b|\bERROR\b|[1-9]\d* failed", line)
        return "#fca5a5" if bad else "#86efac"

    body = "".join(
        f'<div class="l" style="color:#93c5fd;margin-top:10px">{html.escape(cmd)}</div>'
        + "".join(
            f'<div class="l" style="color:{colour(line)}">{html.escape(line)}</div>' for line in lines
        )
        for cmd, lines in blocks
    )
    return (
        '<body style="margin:0;background:#0b1220;color:#e5e7eb;font:13px/1.45 Consolas,monospace;'
        'padding:18px 26px 80px">'
        '<h2 style="font:600 21px system-ui,sans-serif;margin:0 0 6px">Completed-transcript grading (#35)'
        " · real test runs, synthetic data and seams</h2>"
        f"{body}"
        '<div style="position:fixed;left:0;right:0;bottom:0;padding:14px 24px;'
        'background:rgba(17,24,39,.95);color:#fff;font:600 19px system-ui,sans-serif">'
        f"{html.escape(caption)}</div>"
        "<style>.l{visibility:hidden;white-space:pre-wrap}</style></body>"
    )


REVEAL_JS = """async () => {
  for (const el of document.querySelectorAll('.l')) {
    el.style.visibility = 'visible';
    await new Promise(r => setTimeout(r, 40));
  }
}"""


def main(out_dir: Path) -> None:
    scenes = [(caption, [run(w, c) for w, c in runs]) for caption, runs in SCENES]
    with sync_playwright() as p:
        browser = p.chromium.launch()
        context = browser.new_context(
            viewport={"width": 1280, "height": 800},
            record_video_dir=str(out_dir),
            record_video_size={"width": 1280, "height": 800},
        )
        page = context.new_page()
        for caption, blocks in scenes:
            page.set_content(scene_html(caption, blocks))
            page.evaluate(REVEAL_JS)
            page.wait_for_timeout(2400)
        context.close()
        browser.close()


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("usage: demo-recording.py OUT_DIR")
    main(Path(sys.argv[1]))
