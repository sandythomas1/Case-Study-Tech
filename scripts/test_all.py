"""Run every test suite in the repository and print one summary table (Issue #185).

Usage, from anywhere (paths are relative to the repository root):

    python scripts/test_all.py                      # every suite
    python scripts/test_all.py --only session,terraform
    python scripts/test_all.py --list

Each suite runs its documented command as an argument list (never through a shell string), one
after another. The exit code is 0 only when every selected suite ran and its command exited 0.
A suite whose tool is not on PATH, or whose setup step has not been done, is reported as
"not run" and makes the run fail. The pass/fail verdict comes from each command's exit code;
the passed/failed/skipped counts are parsed from its output and are informational. When the
output cannot be parsed the table says "counts unavailable" rather than showing zeros.

Standard library only; Python 3.12 or later. CI keeps its own jobs in .github/workflows/ci.yml.
"""

from __future__ import annotations

import argparse
import contextlib
import io
import os
import re
import shutil
import signal
import subprocess
import sys
import time
from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Literal, TextIO

REPO_ROOT = Path(__file__).resolve().parents[1]
SUITE_TIMEOUT_SECONDS = 30 * 60
TAIL_LINES = 30
EMULATOR_PROJECT = "demo-casestudy-tech"

Status = Literal["passed", "failed", "not run", "error"]


@dataclass(frozen=True)
class Counts:
    passed: int
    failed: int
    skipped: int


Parser = Callable[[str], Counts | None]


# --- Output parsers ------------------------------------------------------------------------------
# Each takes a suite's combined stdout/stderr and returns its final counts, or None when the
# summary is missing or not in a known shape. They never guess: no summary means None, not zeros.

_ANSI = re.compile(r"\x1b\[[0-9;?]*[A-Za-z]")


def strip_ansi(text: str) -> str:
    """Remove terminal colour codes and carriage returns."""
    return _ANSI.sub("", text).replace("\r", "")


def _lines(output: str) -> list[str]:
    return [line.strip() for line in strip_ansi(output).splitlines()]


def _count_items(text: str) -> dict[str, int] | None:
    """Parse '1 failed, 2 passed' into {'failed': 1, 'passed': 2}; None if any item is odd."""
    counts: dict[str, int] = {}
    for item in text.split(","):
        match = re.fullmatch(r"(\d+) ([a-z]+)", item.strip())
        if match is None:
            return None
        counts[match.group(2)] = counts.get(match.group(2), 0) + int(match.group(1))
    return counts


_PYTEST_SUMMARY = re.compile(r"=*\s*(?P<body>.+?) in [\d.]+s(?: \([\d:]+\))?\s*=*")


def parse_pytest(output: str) -> Counts | None:
    """pytest's final line, e.g. '=== 1 failed, 2 passed, 1 skipped, 1 xfailed in 0.09s ==='.

    Errors count as failed, xfailed as skipped, xpassed as passed; deselected and warnings are
    not tests that ran.
    """
    for line in reversed(_lines(output)):
        match = _PYTEST_SUMMARY.fullmatch(line)
        if match is None:
            continue
        body = match.group("body")
        if body == "no tests ran":
            return Counts(0, 0, 0)
        items = _count_items(body)
        if items is None:
            continue
        return Counts(
            passed=items.get("passed", 0) + items.get("xpassed", 0),
            failed=items.get("failed", 0) + items.get("error", 0) + items.get("errors", 0),
            skipped=items.get("skipped", 0) + items.get("xfailed", 0),
        )
    return None


_JEST_TESTS = re.compile(r"Tests:\s+(?P<body>.+)")


def parse_jest(output: str) -> Counts | None:
    """jest's 'Tests:       1 failed, 2 skipped, 40 passed, 43 total' line.

    Todo counts as skipped.
    """
    for line in reversed(_lines(output)):
        match = _JEST_TESTS.fullmatch(line)
        if match is None:
            continue
        items = _count_items(match.group("body"))
        if items is None or "total" not in items:
            continue
        return Counts(
            passed=items.get("passed", 0),
            failed=items.get("failed", 0),
            skipped=items.get("skipped", 0) + items.get("todo", 0),
        )
    return None


_NODE_COUNT = re.compile(r"(?:ℹ|#)\s+(?P<key>pass|fail|cancelled|skipped|todo)\s+(?P<value>\d+)")


def parse_node_test(output: str) -> Counts | None:
    """node:test's totals: the spec reporter's 'ℹ pass 7' (Node 24's default) or TAP's '# pass 7'.

    Cancelled counts as failed and todo as skipped. Both 'pass' and 'fail' must be present.
    """
    found: dict[str, int] = {}
    for line in _lines(output):
        match = _NODE_COUNT.fullmatch(line)
        if match is not None:
            found[match.group("key")] = int(match.group("value"))
    if "pass" not in found or "fail" not in found:
        return None
    return Counts(
        passed=found["pass"],
        failed=found["fail"] + found.get("cancelled", 0),
        skipped=found.get("skipped", 0) + found.get("todo", 0),
    )


_TERRAFORM_SUMMARY = re.compile(
    r"(?:Success|Failure)! (?P<passed>\d+) passed, (?P<failed>\d+) failed"
    r"(?:, (?P<skipped>\d+) skipped)?\."
)


def parse_terraform_test(output: str) -> Counts | None:
    """terraform test's last line.

    For example 'Success! 5 passed, 0 failed.' or 'Failure! 3 passed, 1 failed, 1 skipped.'
    """
    for line in reversed(_lines(output)):
        match = _TERRAFORM_SUMMARY.fullmatch(line)
        if match is not None:
            return Counts(
                passed=int(match.group("passed")),
                failed=int(match.group("failed")),
                skipped=int(match.group("skipped") or 0),
            )
    return None


_UNITTEST_RAN = re.compile(r"Ran (?P<ran>\d+) tests? in [\d.]+s")
_UNITTEST_VERDICT = re.compile(r"(?:OK|FAILED|NO TESTS RAN)(?: \((?P<details>[^)]*)\))?")


def parse_unittest(output: str) -> Counts | None:
    """unittest's 'Ran 12 tests in 0.3s' followed by 'OK (skipped=2)' or 'FAILED (failures=1, ...)'.

    Errors and unexpected successes count as failed; expected failures as skipped.
    """
    lines = _lines(output)
    ran_at = [i for i, line in enumerate(lines) if _UNITTEST_RAN.fullmatch(line)]
    if not ran_at:
        return None
    ran_match = _UNITTEST_RAN.fullmatch(lines[ran_at[-1]])
    assert ran_match is not None
    ran = int(ran_match.group("ran"))
    for line in lines[ran_at[-1] + 1 :]:
        verdict = _UNITTEST_VERDICT.fullmatch(line)
        if verdict is not None:
            return _unittest_counts(ran, verdict.group("details") or "")
    return None


def _unittest_counts(ran: int, details: str) -> Counts | None:
    found: dict[str, int] = {}
    for item in filter(None, (part.strip() for part in details.split(","))):
        match = re.fullmatch(r"([a-z ]+)=(\d+)", item)
        if match is None:
            return None
        found[match.group(1)] = int(match.group(2))
    failed = found.get("failures", 0) + found.get("errors", 0)
    failed += found.get("unexpected successes", 0)
    skipped = found.get("skipped", 0) + found.get("expected failures", 0)
    return Counts(passed=ran - failed - skipped, failed=failed, skipped=skipped)


# --- Suite registry ------------------------------------------------------------------------------


@dataclass(frozen=True)
class Prerequisite:
    """A path that a one-time setup step creates, and how to create it."""

    path: str
    hint: str


@dataclass(frozen=True)
class Suite:
    name: str
    cwd: str
    argv: tuple[str, ...]
    tools: tuple[str, ...]
    parse: Parser
    prerequisites: tuple[Prerequisite, ...] = ()


def build_registry(python: str = sys.executable) -> tuple[Suite, ...]:
    """Every suite, in run order. `python` is the interpreter used for the CI script tests."""
    return (
        Suite("session", "services/session", ("uv", "run", "pytest"), ("uv",), parse_pytest),
        Suite("accounts", "services/accounts", ("uv", "run", "pytest"), ("uv",), parse_pytest),
        Suite(
            "student-app",
            "apps/student",
            ("npm", "test"),
            ("npm", "node"),
            parse_jest,
            (Prerequisite("apps/student/node_modules", "run `npm ci` in apps/student first"),),
        ),
        Suite(
            "firestore-rules",
            ".",
            (
                "firebase",
                "emulators:exec",
                "--only",
                "firestore",
                "--project",
                EMULATOR_PROJECT,
                "npm --prefix infra test",
            ),
            ("firebase", "npm", "node", "java"),
            parse_node_test,
            (Prerequisite("infra/node_modules", "run `npm ci --prefix infra` first"),),
        ),
        Suite(
            "terraform",
            ".",
            ("terraform", "-chdir=infra/session-grading", "test"),
            ("terraform",),
            parse_terraform_test,
            (
                Prerequisite(
                    "infra/session-grading/.terraform",
                    "run `terraform -chdir=infra/session-grading init -backend=false` first",
                ),
            ),
        ),
        Suite(
            "ci-scripts",
            ".",
            (python, "-m", "unittest", "discover", "-s", "scripts/ci/tests"),
            (),
            parse_unittest,
        ),
    )


def select_suites(registry: Sequence[Suite], only: Iterable[str] | None) -> tuple[Suite, ...]:
    """The suites named in `only` (repeatable, comma-separated), in registry order.

    Raises ValueError for an unknown or empty name.
    """
    if only is None:
        return tuple(registry)
    known = [suite.name for suite in registry]
    wanted: set[str] = set()
    for value in only:
        names = [name.strip() for name in value.split(",")]
        for name in names:
            if name not in known:
                shown = name or "(empty)"
                raise ValueError(f"unknown suite: {shown} (choose from {', '.join(known)})")
            wanted.add(name)
    return tuple(suite for suite in registry if suite.name in wanted)


def display_command(suite: Suite) -> str:
    parts = list(suite.argv)
    if Path(parts[0]).is_absolute():
        parts[0] = Path(parts[0]).stem
    return " ".join(f'"{part}"' if " " in part else part for part in parts)


# --- Running -------------------------------------------------------------------------------------


@dataclass(frozen=True)
class ProcessResult:
    exit_code: int
    output: str


@dataclass(frozen=True)
class Outcome:
    suite: str
    status: Status
    reason: str = ""
    setup: str = ""
    exit_code: int | None = None
    counts: Counts | None = None
    duration: float | None = None
    output: str = ""


Which = Callable[[str], str | None]
Runner = Callable[[Sequence[str], Path], ProcessResult]
Clock = Callable[[], float]


def _decode(raw: bytes | str | None) -> str:
    if raw is None:
        return ""
    return raw if isinstance(raw, str) else raw.decode("utf-8", errors="replace")


def _kill_tree(process: subprocess.Popen[bytes]) -> None:
    """Stop a suite and its children (the emulator, a test worker), not only the direct child."""
    if sys.platform == "win32":
        taskkill = shutil.which("taskkill")
        if taskkill is not None:
            subprocess.run(
                [taskkill, "/F", "/T", "/PID", str(process.pid)],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                check=False,
            )
        process.kill()
    else:
        # The child leads its own process group (start_new_session), so this stops all of it.
        with contextlib.suppress(ProcessLookupError):
            os.killpg(process.pid, signal.SIGKILL)


def _child_environment() -> dict[str, str]:
    """The caller's environment, with Python children writing UTF-8 so output decodes the same
    on Windows (whose default console encoding is a legacy code page) as elsewhere."""
    return {**os.environ, "PYTHONIOENCODING": "utf-8"}


def run_process(
    argv: Sequence[str], cwd: Path, timeout: float = SUITE_TIMEOUT_SECONDS
) -> ProcessResult:
    """Run one command as an argument list and capture stdout and stderr together.

    Raises OSError if it cannot start and subprocess.TimeoutExpired (with the output so far) if it
    runs past `timeout`; the whole process tree is stopped first.
    """
    with subprocess.Popen(
        list(argv),
        cwd=cwd,
        env=_child_environment(),
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        start_new_session=sys.platform != "win32",
    ) as process:
        try:
            raw, _ = process.communicate(timeout=timeout)
        except subprocess.TimeoutExpired:
            _kill_tree(process)
            raw, _ = process.communicate()
            raise subprocess.TimeoutExpired(list(argv), timeout, output=raw) from None
        return ProcessResult(exit_code=process.returncode, output=_decode(raw))


def _not_run_outcome(suite: Suite, root: Path, which: Which) -> Outcome | None:
    """A "not run" outcome when a tool is missing from PATH or a setup step was never done."""
    missing = sorted(tool for tool in suite.tools if which(tool) is None)
    if missing:
        return Outcome(suite.name, "not run", reason=f"{', '.join(missing)} not on PATH")
    for prerequisite in suite.prerequisites:
        if not (root / prerequisite.path).exists():
            reason = f"{prerequisite.path} missing"
            return Outcome(suite.name, "not run", reason=reason, setup=prerequisite.hint)
    return None


def _resolved_argv(suite: Suite, which: Which) -> list[str] | None:
    """The command with its program resolved to a full path (Windows needs npm.cmd, not npm)."""
    program = suite.argv[0]
    if not Path(program).is_absolute():
        resolved = which(program)
        if resolved is None:
            return None
        program = resolved
    return [program, *suite.argv[1:]]


def run_suite(suite: Suite, root: Path, *, which: Which, runner: Runner, clock: Clock) -> Outcome:
    not_run = _not_run_outcome(suite, root, which)
    if not_run is not None:
        return not_run
    argv = _resolved_argv(suite, which)
    if argv is None:
        return Outcome(suite.name, "not run", reason=f"{suite.argv[0]} not on PATH")
    started = clock()
    try:
        result = runner(argv, root / suite.cwd)
    except subprocess.TimeoutExpired as error:
        minutes = round(error.timeout / 60)
        return Outcome(
            suite.name,
            "error",
            reason=f"timed out after {minutes} min",
            duration=clock() - started,
            output=_decode(error.output),
        )
    except OSError as error:
        return Outcome(suite.name, "error", reason=f"could not start: {error.strerror or error}")
    status: Status = "passed" if result.exit_code == 0 else "failed"
    return Outcome(
        suite.name,
        status,
        exit_code=result.exit_code,
        counts=suite.parse(result.output),
        duration=clock() - started,
        output=result.output,
    )


def exit_code_for(outcomes: Sequence[Outcome]) -> int:
    """0 only when at least one suite ran and every one passed."""
    if outcomes and all(outcome.status == "passed" for outcome in outcomes):
        return 0
    return 1


# --- Report --------------------------------------------------------------------------------------

_HEADER = ("suite", "result", "passed", "failed", "skipped", "duration")


def _result_text(outcome: Outcome) -> str:
    if outcome.status in ("not run", "error"):
        return f"{outcome.status} ({outcome.reason})"
    unavailable = outcome.counts is None
    if outcome.status == "passed":
        return "passed (counts unavailable)" if unavailable else "passed"
    suffix = ", counts unavailable" if unavailable else ""
    return f"failed (exit {outcome.exit_code}{suffix})"


def _row(outcome: Outcome) -> tuple[str, ...]:
    counts = outcome.counts
    numbers = (
        ("-", "-", "-")
        if counts is None
        else (
            str(counts.passed),
            str(counts.failed),
            str(counts.skipped),
        )
    )
    duration = "-" if outcome.duration is None else f"{outcome.duration:.1f}s"
    return (outcome.suite, _result_text(outcome), *numbers, duration)


def render_table(outcomes: Sequence[Outcome]) -> str:
    rows = [_HEADER, *(_row(outcome) for outcome in outcomes)]
    widths = [max(len(row[col]) for row in rows) for col in range(len(_HEADER))]

    def line(row: Sequence[str]) -> str:
        cells = [
            cell.ljust(width) if col < 2 else cell.rjust(width)
            for col, (cell, width) in enumerate(zip(row, widths, strict=True))
        ]
        return "  ".join(cells).rstrip()

    separator = "  ".join("-" * width for width in widths)
    return "\n".join([line(rows[0]), separator, *(line(row) for row in rows[1:])])


def render_setup_steps(outcomes: Sequence[Outcome]) -> str:
    """How to do each one-time setup step that kept a suite from running."""
    steps = [f"  {outcome.suite}: {outcome.setup}" for outcome in outcomes if outcome.setup]
    return "\n".join(["Setup needed:", *steps]) if steps else ""


def render_failure_tails(outcomes: Sequence[Outcome], lines: int = TAIL_LINES) -> str:
    """The last `lines` lines of output of every suite that failed or errored."""
    sections: list[str] = []
    for outcome in outcomes:
        if outcome.status not in ("failed", "error") or not outcome.output.strip():
            continue
        tail = strip_ansi(outcome.output).rstrip("\n").splitlines()[-lines:]
        sections.append(f"--- {outcome.suite}: last {len(tail)} lines of output ---")
        sections.extend(tail)
        sections.append("")
    return "\n".join(sections)


# --- Command line --------------------------------------------------------------------------------


def _argument_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="test_all.py",
        description="Run every test suite and print one summary table.",
    )
    parser.add_argument(
        "--only",
        action="append",
        metavar="SUITE",
        help="run only these suites; repeat the flag or separate names with commas",
    )
    parser.add_argument("--list", action="store_true", help="list the suites and exit")
    return parser


def _print_list(suites: Sequence[Suite], out: TextIO) -> None:
    for suite in suites:
        print(f"{suite.name}: {display_command(suite)}  (in {suite.cwd})", file=out)


def main(
    argv: Sequence[str] | None = None,
    *,
    which: Which = shutil.which,
    runner: Runner = run_process,
    root: Path = REPO_ROOT,
    out: TextIO | None = None,
    clock: Clock = time.perf_counter,
) -> int:
    out = out or sys.stdout
    parser = _argument_parser()
    args = parser.parse_args(argv)
    registry = build_registry()
    try:
        suites = select_suites(registry, args.only)
    except ValueError as error:
        parser.error(str(error))
    if args.list:
        _print_list(suites, out)
        return 0

    outcomes: list[Outcome] = []
    for index, suite in enumerate(suites, start=1):
        print(
            f"[{index}/{len(suites)}] {suite.name}: {display_command(suite)}", file=out, flush=True
        )
        outcome = run_suite(suite, root, which=which, runner=runner, clock=clock)
        print(f"      {_result_text(outcome)}", file=out, flush=True)
        outcomes.append(outcome)

    print("", file=out)
    print(render_table(outcomes), file=out)
    for section in (render_setup_steps(outcomes), render_failure_tails(outcomes)):
        if section:
            print("", file=out)
            print(section, file=out)
    passed = sum(outcome.status == "passed" for outcome in outcomes)
    print(f"\n{passed} of {len(outcomes)} suites passed.", file=out)
    return exit_code_for(outcomes)


if __name__ == "__main__":
    if isinstance(sys.stdout, io.TextIOWrapper):
        sys.stdout.reconfigure(errors="replace")
    sys.exit(main())
