"""Tests for scripts/ci/run-gitleaks.sh with a stand-in gitleaks binary (#23; stdlib unittest only)."""

from __future__ import annotations

import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

_SCRIPT = Path(__file__).resolve().parents[1] / "run-gitleaks.sh"
_GIT_BASH = Path("C:/Program Files/Git/bin/bash.exe")


def find_bash() -> str | None:
    # On Windows, `bash` on PATH can be WSL, which can't read these paths.
    if os.name == "nt":
        return str(_GIT_BASH) if _GIT_BASH.exists() else None
    return shutil.which("bash")


BASH = find_bash()

# Colours its level like gitleaks does unless --no-color is passed.
FAKE = """#!/usr/bin/env bash
level="$FAKE_LEVEL"
[[ " $* " == *" --no-color "* ]] || level=$'\\e[31m'"$level"$'\\e[0m'
echo "3:24PM $level message" >&2
echo "attr=${GIT_ATTR_NOSYSTEM:-unset}"
exit "$FAKE_EXIT"
"""


@unittest.skipUnless(BASH, "needs bash (Git Bash on Windows)")
class RunGitleaksTest(unittest.TestCase):
    def run_script(self, mode: str, level: str, code: int) -> subprocess.CompletedProcess[str]:
        assert BASH is not None
        with tempfile.TemporaryDirectory() as tmp:
            fake = Path(tmp) / "gitleaks"
            fake.write_text(FAKE, encoding="utf-8", newline="\n")
            fake.chmod(0o755)
            (Path(tmp) / "source").mkdir()
            return subprocess.run(
                [BASH, "-c", 'export GITLEAKS_BIN="$PWD/gitleaks"; bash "$1" "$2" "$PWD/source"',
                 "run", _SCRIPT.as_posix(), mode],
                cwd=tmp, check=False, capture_output=True, text=True, timeout=60,
                env={**os.environ, "FAKE_LEVEL": level, "FAKE_EXIT": str(code)},
            )

    def test_only_a_clean_and_complete_scan_passes(self) -> None:
        cases = {
            "clean": ("INF", 0, 0),
            "leak": ("WRN", 1, 1),
            "error logged but exit 0": ("ERR", 0, 2),
            "fatal logged but exit 0": ("FTL", 0, 2),
            "crash": ("INF", 139, 139),
        }
        for mode in ("git", "dir"):
            for name, (level, code, expected) in cases.items():
                with self.subTest(name, mode=mode):
                    result = self.run_script(mode, level, code)
                    self.assertEqual(result.returncode, expected, result.stdout + result.stderr)

    def test_the_output_is_shown_and_system_converters_are_off(self) -> None:
        result = self.run_script("git", "INF", 0)
        self.assertIn("INF message", result.stdout)
        self.assertIn("attr=1", result.stdout)

    def test_tee_never_hides_a_failure(self) -> None:
        for name, level, code, tee in (("leak, output lost", "WRN", 1, "cat > /dev/null"),
                                       ("leak, tee fails", "WRN", 1, "cat > /dev/null; exit 1"),
                                       ("clean, tee fails", "INF", 0, "cat > /dev/null; exit 1")):
            with self.subTest(name), tempfile.TemporaryDirectory() as tmp:
                assert BASH is not None
                (Path(tmp) / "source").mkdir()
                for tool, body in (("gitleaks", FAKE), ("tee", f"#!/usr/bin/env bash\n{tee}\n")):
                    (Path(tmp) / tool).write_text(body, encoding="utf-8", newline="\n")
                    (Path(tmp) / tool).chmod(0o755)
                result = subprocess.run(
                    [BASH, "-c", 'export GITLEAKS_BIN="$PWD/gitleaks" PATH="$PWD:$PATH"; '
                     'bash "$1" dir "$PWD/source"', "run", _SCRIPT.as_posix()],
                    cwd=tmp, check=False, capture_output=True, text=True, timeout=60,
                    env={**os.environ, "FAKE_LEVEL": level, "FAKE_EXIT": str(code)},
                )
                self.assertEqual(result.returncode, 1, result.stdout + result.stderr)

    def test_an_unknown_mode_is_refused(self) -> None:
        self.assertEqual(self.run_script("tree", "INF", 0).returncode, 2)


if __name__ == "__main__":
    unittest.main()
