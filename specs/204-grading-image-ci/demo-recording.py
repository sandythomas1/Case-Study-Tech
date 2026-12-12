"""Records the #204 demo: a transcript of the offline evidence for R1, R2, R3 and R5.

Each scene runs the real command first (argument lists, no shell), asserts its exit code and
lines, and then replays the actual output in a captioned terminal page. AC1 to AC3 are live (the
owner's S12 Terraform apply and the `staging` merge come first), so they are not in this recording.

    uv run --no-project --python 3.12 --with playwright==1.58.0 \
        python specs/204-grading-image-ci/demo-recording.py OUT_DIR

The video goes to OUT_DIR. Encode it with the pr-demo skill's to_gif.py.
"""

import html
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

REPO = Path(__file__).resolve().parents[2]
VALIDATOR = "scripts/ci/deploy/deploy_config.py"
ENVIRONMENT = REPO / "infra" / "environments" / "development.json"
PYTHON = sys.executable
BASE_ENV = {k: v for k, v in os.environ.items() if k != "VIRTUAL_ENV"}
PRACTICE = "us-central1-docker.pkg.dev/casestudy-tech-dev-2e03d0/practice"
HELLO = (
    "us-docker.pkg.dev/cloudrun/container/hello@sha256:"
    "04e460afdf4c4c8e615b809d3b41249f89af11ef5358a81fc62b3f09a70c6169"
)


def run(args: list[str], expect: int) -> list[str]:
    proc = subprocess.run(
        args, check=False, cwd=REPO, capture_output=True, text=True,
        encoding="utf-8", errors="replace", env=BASE_ENV, timeout=900,
    )
    out = proc.stdout + proc.stderr
    assert proc.returncode == expect, f"{args} exited {proc.returncode}, expected {expect}\n{out}"
    return [*out.rstrip("\n").splitlines(), f"exit code {proc.returncode}"]


def validate(grading_image: str, workdir: Path) -> list[str]:
    """Runs the real validator on development.json with only gradingImage changed."""
    data = json.loads(ENVIRONMENT.read_text(encoding="utf-8"))
    data["gradingImage"] = grading_image
    path = workdir / "development.json"
    path.write_text(json.dumps(data), encoding="utf-8")
    proc = subprocess.run(
        [PYTHON, "-I", VALIDATOR, str(path)], check=False, cwd=REPO, capture_output=True,
        text=True, encoding="utf-8", env=BASE_ENV, timeout=60,
    )
    return [proc.stdout, proc.stderr, str(proc.returncode)]


def scene_accepts() -> list[tuple[str, list[str]]]:
    # The committed file keeps the placeholder until the owner's S12 apply; a follow-up PR flips it.
    real = run([PYTHON, "-I", VALIDATOR, "infra/environments/development.json"], expect=0)
    picked = [line for line in real if line.startswith(("grading_", "session_image")) or line.startswith("exit")]
    assert f"grading_image={HELLO}" in picked and f"grading_repository={PRACTICE}/grading" in picked, real
    with tempfile.TemporaryDirectory() as tmp:
        out, err, code = validate("built", Path(tmp))
    assert code == "0" and "grading_image=built" in out.splitlines(), (out, err)
    built = [line for line in out.splitlines() if line.startswith("grading_image=")]
    return [
        (f"$ python -I {VALIDATOR} infra/environments/development.json   # committed: the placeholder",
         picked),
        ('$ … same file with gradingImage = "built"   # the follow-up flip after the S12 apply',
         [*built, "exit code 0"]),
    ]


def scene_rejects() -> list[tuple[str, list[str]]]:
    cases = {
        '"Built"': "Built",
        "an unpinned image (hello:latest)": "us-docker.pkg.dev/cloudrun/container/hello:latest",
        "a hand-pinned practice/grading digest": f"{PRACTICE}/grading@sha256:" + "b" * 64,
        "a hand-pinned practice/session digest": f"{PRACTICE}/session@sha256:" + "b" * 64,
    }
    blocks = []
    with tempfile.TemporaryDirectory() as tmp:
        for label, value in cases.items():
            out, err, code = validate(value, Path(tmp))
            assert code == "1" and out == "", (label, out, err)
            assert "gradingImage is missing or malformed" in err, err
            blocks.append((f"$ … gradingImage = {label}", [*err.rstrip("\n").splitlines(), "exit code 1"]))
    return blocks


def picked_tests(module: str, keep: re.Pattern[str]) -> list[str]:
    out = run([PYTHON, "-m", "unittest", f"scripts/ci/tests/{module}.py", "-v"], expect=0)
    test_line = re.compile(r"^(\w+) \([\w.]*\.(\w+)\.\w+\)")
    picked = [test_line.sub(r"\2.\1", line) for line in out if test_line.match(line) and keep.search(line)]
    summary = [line for line in out if line.startswith("Ran ") or line == "OK"]
    assert summary[-1] == "OK", out
    return [*summary, *picked]


def scene_validator_tests() -> list[tuple[str, list[str]]]:
    lines = picked_tests("test_deploy_config", re.compile(r"built|placeholder|rejected|grading|real_development"))
    assert len(lines) >= 6, lines
    return [("$ python -m unittest scripts/ci/tests/test_deploy_config.py -v", lines)]


def scene_workflow() -> list[tuple[str, list[str]]]:
    lines = picked_tests("test_deploy_workflow_invariants", re.compile(r"grading"))
    assert sum("grading" in line for line in lines) >= 4, lines
    return [("$ python -m unittest scripts/ci/tests/test_deploy_workflow_invariants.py -v", lines)]


def scene_terraform() -> list[tuple[str, list[str]]]:
    out = run(["terraform", "-chdir=infra/session-grading", "test", "-no-color"], expect=0)
    runs = [line.strip() for line in out if line.strip().startswith(("run ", "tests"))
            and ("grading_identity" in line or "cst_grading" in line or "cstGrading" in line)]
    summary = [line.strip() for line in out if "passed," in line]
    assert any("cst_grading_holds_no_firestore_permission" in r and r.endswith("pass") for r in runs), out
    assert summary and summary[-1].endswith("0 failed."), out
    static = run([PYTHON, "-m", "unittest", "infra/session-grading/test_grading_identity_terraform.py", "-v"],
                 expect=0)
    static = [line for line in static if line.startswith("Ran ") or line == "OK" or line.endswith("... ok")]
    return [
        ("$ terraform -chdir=infra/session-grading test", [*runs, *summary]),
        ("$ python -m unittest infra/session-grading/test_grading_identity_terraform.py -v", static),
    ]


SCENES = [
    ('R2 · gradingImage accepts the pinned placeholder (committed) and "built" (after the S12 apply)',
     scene_accepts),
    ('R2 · Anything else is rejected before sign-in: "Built", unpinned, a hand-pinned real image',
     scene_rejects),
    ("R2 · Validator unit tests", scene_validator_tests),
    ("R1 · R5 · Workflow invariants: repo-root build, tag covers every COPY, health check checks it",
     scene_workflow),
    ("R3 · S12 closed: terraform test proves cst-grading holds no Firestore permission",
     scene_terraform),
]


def colour(line: str) -> str:
    if line in ("OK", "exit code 0") or line.endswith(("... ok", "... pass", "pass")) \
            or line.startswith(("Success!", "grading_image=")):
        return "#86efac"
    if line.startswith(("::error::", "exit code 1")) or "FAILED" in line or line.endswith("fail"):
        return "#fca5a5"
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
        '<h2 style="font:600 22px system-ui,sans-serif;margin:0 0 6px">Grading image in CI (#204)'
        " · real runs, offline evidence</h2>"
        f"{body}"
        '<div style="position:fixed;left:0;right:0;bottom:0;padding:14px 24px;'
        'background:rgba(17,24,39,.95);color:#fff;font:600 20px system-ui,sans-serif">'
        f"{html.escape(caption)}</div>"
        "<style>.l{visibility:hidden;white-space:pre-wrap;overflow:hidden}</style></body>"
    )


REVEAL_JS = """async (ms) => {
  for (const el of document.querySelectorAll('.l')) {
    el.style.visibility = 'visible';
    await new Promise(r => setTimeout(r, ms));
  }
}"""


def assert_no_local_paths(blocks: list[tuple[str, list[str]]]) -> None:
    for cmd, lines in blocks:
        for line in [cmd, *lines]:
            assert str(REPO) not in line and "\\Users\\" not in line and "Temp" not in line, \
                f"local path on screen: {line}"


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
            page.set_content(scene_html(caption, blocks, small=count > 22))
            page.evaluate(REVEAL_JS, min(200, 1600 // count))
            page.wait_for_timeout(4000)
        context.close()
        browser.close()


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("usage: demo-recording.py OUT_DIR")
    main(Path(sys.argv[1]))
