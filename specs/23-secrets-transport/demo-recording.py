"""Records the #23 demo: a transcript of the evidence for AC1, AC2 and AC3.

Each scene runs the real command first (argument lists, no shell), asserts its exit code and
lines, and then replays the actual output in a captioned terminal page. AC1 is a live, read-only
check of the development project with no credential. The fake key in AC2 is random, was never
issued and is never shown. A live key rotation is the owner's, so it is not in this recording.

Needs the three exports in apps/student/dist and the pinned gitleaks at GITLEAKS_BIN.

    uv run --no-project --python 3.12 --with playwright==1.58.0 \
        python specs/23-secrets-transport/demo-recording.py OUT_DIR

The video goes to OUT_DIR. Encode it with the pr-demo skill's to_gif.py.
"""

import html
import os
import re
import secrets
import string
import subprocess
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

REPO = Path(__file__).resolve().parents[2]
CLIENT = REPO / "apps" / "student"
DIST = CLIENT / "dist"
PYTHON = sys.executable
BASH = os.environ.get("BASH_BIN", "C:/Program Files/Git/bin/bash.exe" if os.name == "nt" else "bash")
VENDOR_CHECK = "scripts/ci/check_client_vendor_free.py"
# GIT_ATTR_NOSYSTEM: Git for Windows converts .docx to text in a diff and stops when it can't, which
# cuts the history scan short. The Linux runner has no such converter.
BASE_ENV = {k: v for k, v in os.environ.items() if k != "VIRTUAL_ENV"} | {"GIT_ATTR_NOSYSTEM": "1"}
KEY_CHARS = string.ascii_letters + string.digits + "-_"
ANSI = re.compile(r"\x1b\[[0-9;]*m")

Block = tuple[str, list[str]]


def run(args: list[str], expect: int, cwd: Path = REPO) -> list[str]:
    proc = subprocess.run(
        args, check=False, cwd=cwd, capture_output=True, text=True,
        encoding="utf-8", errors="replace", env=BASE_ENV, timeout=600,
    )
    out = ANSI.sub("", proc.stdout + proc.stderr)
    assert proc.returncode == expect, f"{args[:3]} exited {proc.returncode}, expected {expect}"
    return [*out.rstrip("\n").splitlines(), f"exit code {proc.returncode}"]


def posix(path: Path) -> str:
    text = path.resolve().as_posix()
    return f"/{text[0].lower()}{text[2:]}" if text[1:2] == ":" else text


# Git Bash rewrites /c/... to C:/... for a Windows program, and the wrapper wants /c/... back.
BASE_ENV["GITLEAKS_BIN"] = posix(Path(os.environ["GITLEAKS_BIN"]))


def gitleaks(mode: str, source: Path, leaks: int) -> list[str]:
    """The summary lines of a real gitleaks run, without the clock. Fails on a partial scan."""
    out = run([BASH, "scripts/ci/run-gitleaks.sh", mode, posix(source)], expect=1 if leaks else 0)
    assert not any(re.search(r"\bERR\b", line) for line in out), "gitleaks reported a scan error"
    size = next(int(m[1]) for line in out if (m := re.search(r"scanned ~(\d+) bytes", line)))
    assert size > 1_000_000, "gitleaks scanned almost nothing"
    expected = f"leaks found: {leaks}" if leaks else "no leaks found"
    assert any(line.endswith(expected) for line in out), out[-3:]
    rules = sorted({line.strip() for line in out if line.startswith("RuleID:")})
    summary = [re.sub(r"^.*?(INF|WRN) ", "", line) for line in out
               if re.search(r"commits scanned|scanned ~|leaks found", line)]
    return [*rules, *summary, out[-1]]


def scene_plain_http() -> list[Block]:
    out = run([PYTHON, "-I", "infra/accounts/check_gateway.py"], expect=0)
    plain = [line for line in out if line.startswith("PASS http://")]
    assert len(plain) >= 3 and all("refused or redirected" in line for line in plain), out
    return [("$ python infra/accounts/check_gateway.py   # live, read-only, no credential",
             [*plain, out[-1]])]


def scene_clean() -> list[Block]:
    vendor = run([PYTHON, "-I", VENDOR_CHECK], expect=0)
    return [
        ("$ run-gitleaks.sh git <repo>   # every commit", gitleaks("git", REPO, leaks=0)),
        ("$ run-gitleaks.sh dir apps/student/dist   # web, Android and iOS exports",
         gitleaks("dir", DIST, leaks=0)),
        (f"$ python {VENDOR_CHECK}", vendor),
    ]


def scene_planted() -> list[Block]:
    """A random fake key over real strings in a copy of the real Android bundle."""
    key = "AI" + "za" + "".join(secrets.choice(KEY_CHARS) for _ in range(35))
    bundle = next((DIST / "android").rglob("*.hbc")).read_bytes()
    at = bundle.index(b"useEffect")

    def plant(root: Path, name: str, value: str) -> Path:
        folder = root / name
        folder.mkdir()
        data = value.encode()
        (folder / "android.hbc").write_bytes(bundle[:at] + data + bundle[at + len(data):])
        return folder

    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        packed = plant(root, "packed", key)
        quoted = plant(root, "quoted", f'"{key}"')
        blocks = [
            ("$ run-gitleaks.sh dir quoted   # control: the same key in quotes is found",
             gitleaks("dir", quoted, leaks=1)),
            ("$ run-gitleaks.sh dir packed   # missed: packed between strings, as Hermes does",
             gitleaks("dir", packed, leaks=0)),
            # A relative path, so the output names no local folder.
            ("$ python check_client_vendor_free.py packed   # the new check",
             run([PYTHON, "-I", str(REPO / VENDOR_CHECK), "packed"], expect=1, cwd=root)),
        ]
    shown = [line for _, lines in blocks for line in lines]
    assert any("Google API key in the client" in line for line in shown), "the new check missed the key"
    assert not any(key in line for line in shown), "the key was printed"
    return blocks


def scene_server_keys() -> list[Block]:
    out = run(["node", "--test", "--test-reporter=spec", "infra/transport-secrets.test.mjs"], expect=0)
    from_secret = [re.sub(r" \([\d.]+ms\)$", "", line) for line in out if "server setting" in line]
    assert from_secret and all(line.startswith("✔") for line in from_secret), out

    terraform = "\n".join(
        path.read_text(encoding="utf-8") for path in (REPO / "infra").rglob("*.tf")
        if ".terraform" not in path.parts
    )
    names = sorted(set(re.findall(r'name\s*=\s*"(CST_[A-Z_]*KEY)"', terraform)))
    assert len(names) >= 3, names
    files = [path for target in ("src", "dist") for path in (CLIENT / target).rglob("*") if path.is_file()]
    contents = [path.read_bytes() for path in files]
    counts = {name: sum(name.encode() in data for data in contents) for name in names}
    assert len(files) > 100 and not any(counts.values()), counts

    vendor = run([PYTHON, "-I", VENDOR_CHECK], expect=0)
    return [
        ("$ node --test infra/transport-secrets.test.mjs", [*from_secret, out[-1]]),
        (f"# each server key setting, searched for in {len(files)} client source and bundle files",
         [f"{name:<22} found in {count} client files" for name, count in counts.items()]),
        (f"$ python {VENDOR_CHECK}", vendor),
    ]


SCENES = [
    ("AC1 · Plain HTTP is redirected to HTTPS (301, 302), or refused without a credential (403)",
     scene_plain_http),
    ("AC2 · The repository history and the web, Android and iOS bundles are clean", scene_clean),
    ("AC2 · A fake key packed into a compiled bundle: gitleaks misses it, the new check fails",
     scene_planted),
    ("AC3 · Server keys come from Secret Manager, none is in the client (live rotation not run)",
     scene_server_keys),
]


def colour(line: str) -> str:
    if line.startswith(("::error", "exit code 1", "leaks found")):
        return "#fca5a5"
    if line.startswith(("PASS", "✔", "No vendor", "no leaks found", "exit code 0")):
        return "#86efac"
    return "#e5e7eb"


def scene_html(caption: str, blocks: list[Block]) -> str:
    body = "".join(
        f'<div class="l" style="color:#93c5fd;margin-top:16px">{html.escape(cmd)}</div>'
        + "".join(f'<div class="l" style="color:{colour(line)}">{html.escape(line) or "&nbsp;"}</div>'
                  for line in lines)
        for cmd, lines in blocks
    )
    return (
        '<body style="margin:0;background:#0b1220;color:#e5e7eb;font:17px/1.6 Consolas,monospace;'
        'padding:20px 28px 80px">'
        '<h2 style="font:600 22px system-ui,sans-serif;margin:0 0 6px">'
        "Server-side secrets and encrypted transport (#23) · real runs</h2>"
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

FITS_JS = """() => {
  const last = [...document.querySelectorAll('.l')].at(-1).getBoundingClientRect();
  return last.bottom < innerHeight - 60 && document.documentElement.scrollWidth <= innerWidth;
}"""


def assert_nothing_private(blocks: list[Block]) -> None:
    private = [str(REPO), REPO.as_posix(), "Users", "Temp", Path.home().name]
    for cmd, lines in blocks:
        for line in [cmd, *lines]:
            assert not any(text.lower() in line.lower() for text in private), "local path on screen"
            assert "@" not in line, "an address on screen"


def main(out_dir: Path) -> None:
    scenes = [(caption, build()) for caption, build in SCENES]
    for _, blocks in scenes:
        assert_nothing_private(blocks)
    with sync_playwright() as p:
        browser = p.chromium.launch()
        context = browser.new_context(
            viewport={"width": 1280, "height": 720},
            record_video_dir=str(out_dir),
            record_video_size={"width": 1280, "height": 720},
        )
        page = context.new_page()
        for caption, blocks in scenes:
            count = sum(len(lines) + 1 for _, lines in blocks)
            page.set_content(scene_html(caption, blocks))
            assert page.evaluate(FITS_JS), f"clipped: {caption}"
            page.evaluate(REVEAL_JS, min(200, 1600 // count))
            page.wait_for_timeout(4800)
        context.close()
        browser.close()


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("usage: demo-recording.py OUT_DIR")
    main(Path(sys.argv[1]))
