"""Records the #20 PR-A demo: a transcript of the offline speech bake-off checks.

Each scene runs the real commands first (argument lists, no shell), asserts they
passed, and then replays their actual output in a captioned terminal page. Only
pytest's per-test lines and summaries, and the swap printout, are shown, so no
local paths appear. Everything is offline: fake providers and fake transports,
no Google or Deepgram call, no `-m live`. The Deepgram key in the swap scene is
a placeholder string, never a real key.

    uv run --no-project --python 3.12 --with playwright==1.58.0 \
        python specs/020-speech-bakeoff/demo-recording.py OUT_DIR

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
SESSION = REPO / "services" / "session"
PYTEST = ("uv", "run", "--frozen", "pytest", "-p", "no:cacheprovider", "--no-header")
SHOWN = re.compile(r"(PASSED|FAILED|ERROR|SKIPPED)|^=+ .*(passed|failed)|^[0-9]+ passed|^  CST_SPEECH_PROVIDER=")
MAIN = "tests/test_session_main.py"
BENCH = "tests/test_speech_bench_api.py"

# Builds the providers from the environment alone, as main.py does at startup.
# Construction makes no network call; the first call would.
SWAP = (
    "from cst_session.speech.adapters.factory import SpeechSettings, build_speech_providers\n"
    "import os\n"
    "for name, p in build_speech_providers(SpeechSettings()).items():\n"
    "    print(f\"  CST_SPEECH_PROVIDER={os.environ['CST_SPEECH_PROVIDER']} -> {name}: \""
    " f'{type(p).__name__}')\n"
)

# (caption, [(kind, args, extra env)]); kind is "v" (each test), "q" (summary) or "py".
SCENES = [
    (
        "T2 · With the bench flag off, the two bench routes do not exist",
        [
            ("v", (MAIN, "-k", "t2_with_the_bench_off"), {}),
            ("v", ("tests/test_session_access.py", "-k", "bench"), {}),
        ],
    ),
    (
        "T2 · Bench on outside the dev project: startup is refused",
        [("v", (MAIN, "-k", "t2_the_bench_outside or t2_the_bench_in_the_dev"), {})],
    ),
    (
        "T3 · A clip outside the manifest gets audio_not_synthetic before any provider call",
        [("v", (BENCH, "-k", "t3_"), {})],
    ),
    (
        "T13 / T4 · Crisis, unapproved, foreign, expired or full states never reach speech",
        [
            ("v", (BENCH, "-k", "t13"), {}),
            ("q", (BENCH, "-k", "t4_"), {}),
        ],
    ),
    (
        "AC5 · The provider is chosen by environment only; no vendor code outside adapters/",
        [
            ("py", (SWAP,), {"CST_SPEECH_PROVIDER": "google"}),
            ("py", (SWAP,), {"CST_SPEECH_PROVIDER": "deepgram",
                             "CST_DEEPGRAM_API_KEY": "placeholder-not-a-key"}),
            ("v", ("tests/test_speech_provider_selection.py", "-k",
                   "selected_provider_is_built_alone or unknown_provider_name "
                   "or no_vendor_name or only_through_the_factory"), {}),
            ("q", ("tests/test_speech_import_boundary.py",), {}),
        ],
    ),
    (
        "AC1 · Google and Deepgram both pass the #64 SpeechProvider contract suite",
        [
            ("q", ("tests/test_google_contract.py",), {}),
            ("q", ("tests/test_deepgram_contract.py",), {}),
            ("q", ("tests/test_fake_speech_contract.py",), {}),
        ],
    ),
]


def run(kind: str, args: tuple[str, ...], extra: dict[str, str]) -> tuple[str, list[str]]:
    env = {
        k: v
        for k, v in os.environ.items()
        if k != "VIRTUAL_ENV" and not k.startswith(("CST_", "GOOGLE_", "GRPC_"))
    }
    env.update(extra)
    if kind == "py":
        env.update({"PYTHONPATH": ".", "CST_PROJECT_ID": "casestudy-tech-dev-2e03d0"})
        command: tuple[str, ...] = ("uv", "run", "--frozen", "python", "-c", *args)
        shown = f"CST_SPEECH_PROVIDER={extra['CST_SPEECH_PROVIDER']} uv run python -c " \
            '"<build_speech_providers(SpeechSettings())>"'
    else:
        command = (*PYTEST, "-v" if kind == "v" else "-q", *args)
        shown = "uv run " + " ".join(a if " " not in a else f'"{a}"' for a in command[3:])
    proc = subprocess.run(command, cwd=SESSION, capture_output=True, text=True, env=env)
    out = proc.stdout + proc.stderr
    assert proc.returncode == 0, f"{' '.join(command[:6])} failed\n{out}"
    lines = [line for line in out.splitlines() if SHOWN.search(line)]
    assert lines, f"no result lines\n{out}"
    if kind == "py":
        provider = extra["CST_SPEECH_PROVIDER"]
        assert len(lines) == 1 and f"-> {provider}:" in lines[0], out
    return f"(services/session) $ {shown}", lines


def scene_html(caption: str, blocks: list[tuple[str, list[str]]]) -> str:
    def colour(line: str) -> str:
        if "FAILED" in line or "ERROR" in line or " failed" in line:
            return "#fca5a5"
        return "#86efac"

    body = "".join(
        f'<div class="l" style="color:#93c5fd;margin-top:10px">{html.escape(cmd)}</div>'
        + "".join(
            f'<div class="l" style="color:{colour(line)}">{html.escape(line)}</div>' for line in lines
        )
        for cmd, lines in blocks
    )
    return (
        '<body style="margin:0;background:#0b1220;color:#e5e7eb;font:13px/1.45 Consolas,monospace;'
        'padding:20px 28px 80px">'
        '<h2 style="font:600 22px system-ui,sans-serif;margin:0 0 6px">Speech bake-off PR-A (#20)'
        " · real offline test runs, fake providers</h2>"
        f"{body}"
        '<div style="position:fixed;left:0;right:0;bottom:0;padding:14px 24px;'
        'background:rgba(17,24,39,.95);color:#fff;font:600 20px system-ui,sans-serif">'
        f"{html.escape(caption)}</div>"
        "<style>.l{visibility:hidden;white-space:pre-wrap}</style></body>"
    )


REVEAL_JS = """async () => {
  for (const el of document.querySelectorAll('.l')) {
    el.style.visibility = 'visible';
    await new Promise(r => setTimeout(r, 50));
  }
}"""


def main(out_dir: Path) -> None:
    scenes = [(caption, [run(*step) for step in steps]) for caption, steps in SCENES]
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
            page.wait_for_timeout(2800)
        context.close()
        browser.close()


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("usage: demo-recording.py OUT_DIR")
    main(Path(sys.argv[1]))
