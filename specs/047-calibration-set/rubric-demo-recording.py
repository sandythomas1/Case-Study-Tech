"""Records the rubric 1.1.0 PR demo: a transcript of the real checks and the clarified rules.

Each scene runs the real command first (argument lists, no shell), asserts it passed, and then
replays its actual output in a captioned terminal page. No credential or network is used.

    uv run --no-project --python 3.12 --with playwright==1.58.0 \
        python specs/047-calibration-set/rubric-demo-recording.py OUT_DIR

The video goes to OUT_DIR. Encode it with the pr-demo skill's to_gif.py.
"""

import html
import json
import subprocess
import sys
import textwrap
from pathlib import Path

from playwright.sync_api import sync_playwright

REPO = Path(__file__).resolve().parents[2]
SPEC = REPO / "rubric" / "anchor-spec.v1.json"


def run(args: list[str]) -> list[str]:
    done = subprocess.run(args, cwd=REPO, capture_output=True, text=True, check=False)
    assert done.returncode == 0, (args, done.stdout, done.stderr)
    out = (done.stdout + done.stderr).strip().splitlines()
    return [f"$ {' '.join(args[1:])}"] + out[-3:]


def wrapped(label: str, text: str) -> list[str]:
    return [f"{label}:"] + ["    " + line for line in textwrap.wrap(text, 100)]


def scenes() -> list[tuple[str, list[str]]]:
    spec = json.loads(SPEC.read_text(encoding="utf-8"))
    ep = spec["evidence_policy"]
    assert spec["spec_version"] == "1.1.0" and spec["approval"]["status"] == "proposed"
    first = [f"spec_version {spec['spec_version']} · approval {spec['approval']['status']} (owner approves in review)"]
    first += run([sys.executable, "scripts/ci/check_anchor_spec.py"])
    second = wrapped("Q1 sufficient", ep["criterion_outcomes"]["sufficient"])
    second += wrapped("Q1 insufficient", ep["criterion_outcomes"]["insufficient"])
    third = wrapped("Q3 conflicting evidence", ep["conflicting_evidence_rule"])
    third += wrapped("Q4 uncertain recognition", ep["uncertain_recognition_rule"])
    fourth = wrapped("L1-L3 harm cap", ep["harm_cap_rule"])
    last = run([sys.executable, "scripts/ci/check_report_contract.py"])
    last += run([sys.executable, "-m", "unittest", "discover", "-s", "scripts/ci/tests"])
    return [
        ("Rubric 1.1.0 · the anchor validator passes", first),
        ("Q1 · weak students are rated, not skipped", second),
        ("Q3 + Q4 · mixed patterns and uncertain speech", third),
        ("L1-L3 · harm caps come from single turns", fourth),
        ("Report fixtures moved to 1.1.0 · all CI checks pass", last),
    ]


def scene_html(caption: str, lines: list[str]) -> str:
    body = "\n".join(html.escape(line) for line in lines)
    return f"""<html><body style="margin:0;background:#0f1720;color:#e6edf3;font:18px/1.45 Consolas,monospace">
<div style="background:#1f6f5c;color:#fff;padding:18px 28px;font:600 26px system-ui">{html.escape(caption)}</div>
<pre style="padding:24px 28px;white-space:pre-wrap">{body}</pre></body></html>"""


def main(out_dir: Path) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    all_scenes = scenes()
    with sync_playwright() as p:
        browser = p.chromium.launch()
        context = browser.new_context(
            viewport={"width": 1280, "height": 800},
            record_video_dir=str(out_dir),
            record_video_size={"width": 1280, "height": 800},
        )
        page = context.new_page()
        for caption, lines in all_scenes:
            page.set_content(scene_html(caption, lines))
            page.wait_for_timeout(4200)
        context.close()
        browser.close()


if __name__ == "__main__":
    main(Path(sys.argv[1]))
