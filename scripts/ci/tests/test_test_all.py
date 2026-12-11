"""Tests for the suite registry, runner and report in scripts/test_all.py.

Every test injects a fake `which` and a fake process runner, so nothing here starts a real suite.
Standard library only. Run from the repository root:
python -m unittest discover -s scripts/ci/tests -v
"""

from __future__ import annotations

import importlib.util
import io
import subprocess
import sys
import tempfile
import time
import unittest
from collections.abc import Sequence
from contextlib import redirect_stderr
from pathlib import Path

_SCRIPT = Path(__file__).resolve().parents[2] / "test_all.py"
_SPEC = importlib.util.spec_from_file_location("test_all", _SCRIPT)
assert _SPEC is not None and _SPEC.loader is not None
test_all = importlib.util.module_from_spec(_SPEC)
sys.modules[_SPEC.name] = test_all
_SPEC.loader.exec_module(test_all)

Counts = test_all.Counts
ProcessResult = test_all.ProcessResult

PYTHON = sys.executable  # absolute on every platform
SUITE_NAMES = ["session", "accounts", "student-app", "firestore-rules", "terraform", "ci-scripts"]
PYTEST_PASS = "== 3 passed in 0.10s ==\n"


def which_all(tool: str) -> str | None:
    return f"/bin/{tool}"


def which_except(*missing: str):  # type: ignore[no-untyped-def]
    def which(tool: str) -> str | None:
        return None if tool in missing else f"/bin/{tool}"

    return which


_SCRATCH = tempfile.TemporaryDirectory()


def tearDownModule() -> None:
    _SCRATCH.cleanup()


def empty_root() -> Path:
    return Path(tempfile.mkdtemp(dir=_SCRATCH.name))


def make_root() -> Path:
    """A repository root where every suite's prerequisites exist."""
    root = empty_root()
    for suite in test_all.build_registry(PYTHON):
        for prerequisite in suite.prerequisites:
            (root / prerequisite.path).mkdir(parents=True, exist_ok=True)
    return root


class FakeRunner:
    """Records each call and answers with a fixed result per suite name (default: pytest pass)."""

    def __init__(
        self,
        results: dict[str, ProcessResult | BaseException] | None = None,
        root: Path | None = None,
    ) -> None:
        self.results = results or {}
        self.root = root or make_root()
        self.calls: list[tuple[list[str], Path]] = []

    def suite_name(self, argv: Sequence[str], cwd: Path) -> str:
        return next(
            s.name
            for s in test_all.build_registry(PYTHON)
            if tuple(argv[1:]) == s.argv[1:] and cwd == self.root / s.cwd
        )

    def __call__(self, argv: Sequence[str], cwd: Path) -> ProcessResult:
        self.calls.append((list(argv), cwd))
        result = self.results.get(
            self.suite_name(argv, cwd), ProcessResult(exit_code=0, output=PYTEST_PASS)
        )
        if isinstance(result, BaseException):
            raise result
        return result


def suite_named(name: str):  # type: ignore[no-untyped-def]
    return next(s for s in test_all.build_registry(PYTHON) if s.name == name)


def fixed_clock():  # type: ignore[no-untyped-def]
    ticks = iter(float(n) for n in range(0, 1000, 2))
    return lambda: next(ticks)


class RegistryTest(unittest.TestCase):
    def test_has_the_six_suites_in_order(self) -> None:
        self.assertEqual([s.name for s in test_all.build_registry(PYTHON)], SUITE_NAMES)

    def test_commands_match_the_documented_ones(self) -> None:
        commands = {s.name: (s.cwd, list(s.argv)) for s in test_all.build_registry(PYTHON)}
        self.assertEqual(commands["session"], ("services/session", ["uv", "run", "pytest"]))
        self.assertEqual(commands["accounts"], ("services/accounts", ["uv", "run", "pytest"]))
        self.assertEqual(commands["student-app"], ("apps/student", ["npm", "test"]))
        self.assertEqual(
            commands["firestore-rules"],
            (
                ".",
                [
                    "firebase",
                    "emulators:exec",
                    "--only",
                    "firestore",
                    "--project",
                    "demo-casestudy-tech",
                    "npm --prefix infra test",
                ],
            ),
        )
        self.assertEqual(
            commands["terraform"], (".", ["terraform", "-chdir=infra/session-grading", "test"])
        )
        self.assertEqual(
            commands["ci-scripts"],
            (".", [PYTHON, "-m", "unittest", "discover", "-s", "scripts/ci/tests"]),
        )

    def test_rules_suite_only_ever_uses_a_demo_project(self) -> None:
        argv = list(suite_named("firestore-rules").argv)
        project = argv[argv.index("--project") + 1]
        self.assertTrue(project.startswith("demo-"))

    def test_required_tools(self) -> None:
        tools = {s.name: set(s.tools) for s in test_all.build_registry(PYTHON)}
        self.assertEqual(tools["session"], {"uv"})
        self.assertEqual(tools["student-app"], {"npm", "node"})
        self.assertEqual(tools["firestore-rules"], {"firebase", "npm", "node", "java"})
        self.assertEqual(tools["terraform"], {"terraform"})
        self.assertEqual(tools["ci-scripts"], set())

    def test_each_parser_matches_its_tool(self) -> None:
        parsers = {s.name: s.parse for s in test_all.build_registry(PYTHON)}
        self.assertIs(parsers["session"], test_all.parse_pytest)
        self.assertIs(parsers["accounts"], test_all.parse_pytest)
        self.assertIs(parsers["student-app"], test_all.parse_jest)
        self.assertIs(parsers["firestore-rules"], test_all.parse_node_test)
        self.assertIs(parsers["terraform"], test_all.parse_terraform_test)
        self.assertIs(parsers["ci-scripts"], test_all.parse_unittest)


class SelectSuitesTest(unittest.TestCase):
    registry = test_all.build_registry(PYTHON)

    def names(self, only: list[str] | None) -> list[str]:
        return [s.name for s in test_all.select_suites(self.registry, only)]

    def test_no_filter_selects_everything(self) -> None:
        self.assertEqual(self.names(None), SUITE_NAMES)

    def test_repeated_and_comma_separated_keep_registry_order(self) -> None:
        self.assertEqual(
            self.names(["terraform", "ci-scripts, session"]), ["session", "terraform", "ci-scripts"]
        )

    def test_duplicates_are_run_once(self) -> None:
        self.assertEqual(self.names(["session", "session"]), ["session"])

    def test_unknown_name_is_rejected(self) -> None:
        with self.assertRaisesRegex(ValueError, "unknown suite: sesion"):
            test_all.select_suites(self.registry, ["sesion"])

    def test_empty_name_is_rejected(self) -> None:
        with self.assertRaises(ValueError):
            test_all.select_suites(self.registry, [" , "])


class RunSuiteTest(unittest.TestCase):
    def run_suite(self, name: str, runner: FakeRunner, which=which_all):  # type: ignore[no-untyped-def]
        return test_all.run_suite(
            suite_named(name), runner.root, which=which, runner=runner, clock=fixed_clock()
        )

    def test_runs_the_resolved_executable_as_an_argument_list(self) -> None:
        runner = FakeRunner()
        self.run_suite("session", runner)
        self.assertEqual(
            runner.calls, [(["/bin/uv", "run", "pytest"], runner.root / "services/session")]
        )

    def test_absolute_interpreter_path_is_kept(self) -> None:
        runner = FakeRunner({"ci-scripts": ProcessResult(0, "Ran 4 tests in 0.1s\n\nOK\n")})
        outcome = self.run_suite("ci-scripts", runner)
        self.assertEqual(runner.calls[0][0][0], PYTHON)
        self.assertEqual(outcome.counts, Counts(passed=4, failed=0, skipped=0))

    def test_passing_suite(self) -> None:
        outcome = self.run_suite("session", FakeRunner())
        self.assertEqual(outcome.status, "passed")
        self.assertEqual(outcome.counts, Counts(passed=3, failed=0, skipped=0))
        self.assertEqual(outcome.exit_code, 0)
        self.assertEqual(outcome.duration, 2.0)

    def test_failing_suite(self) -> None:
        runner = FakeRunner({"session": ProcessResult(1, "== 1 failed, 2 passed in 0.1s ==\n")})
        outcome = self.run_suite("session", runner)
        self.assertEqual(outcome.status, "failed")
        self.assertEqual(outcome.exit_code, 1)
        self.assertEqual(outcome.counts, Counts(passed=2, failed=1, skipped=0))

    def test_non_zero_exit_with_zero_failures_is_still_failed(self) -> None:
        runner = FakeRunner({"session": ProcessResult(3, "== 3 passed in 0.1s ==\n")})
        outcome = self.run_suite("session", runner)
        self.assertEqual(outcome.status, "failed")
        self.assertEqual(outcome.counts, Counts(passed=3, failed=0, skipped=0))

    def test_zero_exit_with_unparseable_output_passes_without_counts(self) -> None:
        runner = FakeRunner({"session": ProcessResult(0, "something new\n")})
        outcome = self.run_suite("session", runner)
        self.assertEqual(outcome.status, "passed")
        self.assertIsNone(outcome.counts)

    def test_missing_tool_is_not_run(self) -> None:
        runner = FakeRunner()
        outcome = self.run_suite("terraform", runner, which=which_except("terraform"))
        self.assertEqual(outcome.status, "not run")
        self.assertEqual(outcome.reason, "terraform not on PATH")
        self.assertEqual(runner.calls, [])

    def test_every_missing_tool_is_named(self) -> None:
        outcome = self.run_suite(
            "firestore-rules", FakeRunner(), which=which_except("java", "firebase")
        )
        self.assertEqual(outcome.reason, "firebase, java not on PATH")

    def test_missing_prerequisite_is_not_run_with_its_hint(self) -> None:
        runner = FakeRunner(root=empty_root())
        outcome = self.run_suite("student-app", runner)
        self.assertEqual(outcome.status, "not run")
        self.assertEqual(outcome.reason, "apps/student/node_modules missing")
        self.assertEqual(outcome.setup, "run `npm ci` in apps/student first")
        self.assertEqual(runner.calls, [])

    def test_process_that_cannot_start_is_an_error(self) -> None:
        runner = FakeRunner({"session": FileNotFoundError(2, "No such file or directory")})
        outcome = self.run_suite("session", runner)
        self.assertEqual(outcome.status, "error")
        self.assertIn("could not start", outcome.reason)

    def test_timeout_is_an_error(self) -> None:
        runner = FakeRunner({"session": subprocess.TimeoutExpired(["uv"], 1800)})
        outcome = self.run_suite("session", runner)
        self.assertEqual(outcome.status, "error")
        self.assertIn("timed out", outcome.reason)


class RunProcessTest(unittest.TestCase):
    """Real child processes: the interpreter running this test, no shell."""

    def test_captures_stdout_stderr_and_exit_code(self) -> None:
        code = "import sys; print('out \u2139'); print('err', file=sys.stderr); sys.exit(3)"
        result = test_all.run_process([PYTHON, "-c", code], Path.cwd())
        self.assertEqual(result.exit_code, 3)
        self.assertIn("out \u2139", result.output)
        self.assertIn("err", result.output)

    def test_shell_metacharacters_are_plain_arguments(self) -> None:
        code = "import sys; print(sys.argv[1])"
        result = test_all.run_process([PYTHON, "-c", code, "a & echo injected"], Path.cwd())
        self.assertEqual(result.output.strip(), "a & echo injected")

    def test_timeout_stops_the_process_and_keeps_its_output(self) -> None:
        code = "import time; print('started', flush=True); time.sleep(60)"
        started = time.monotonic()
        with self.assertRaises(subprocess.TimeoutExpired) as raised:
            test_all.run_process([PYTHON, "-c", code], Path.cwd(), timeout=1)
        self.assertLess(time.monotonic() - started, 30)
        self.assertIn(b"started", raised.exception.output)


class ExitCodeTest(unittest.TestCase):
    def outcome(self, status: str):  # type: ignore[no-untyped-def]
        return test_all.Outcome(suite="s", status=status)

    def test_all_passed_is_zero(self) -> None:
        self.assertEqual(test_all.exit_code_for([self.outcome("passed")] * 3), 0)

    def test_any_other_status_is_one(self) -> None:
        for status in ("failed", "not run", "error"):
            with self.subTest(status=status):
                outcomes = [self.outcome("passed"), self.outcome(status)]
                self.assertEqual(test_all.exit_code_for(outcomes), 1)

    def test_nothing_selected_is_not_a_pass(self) -> None:
        self.assertEqual(test_all.exit_code_for([]), 1)


class ReportTest(unittest.TestCase):
    def test_table_shows_each_kind_of_result(self) -> None:
        outcomes = [
            test_all.Outcome(
                "session", "passed", exit_code=0, counts=Counts(12, 0, 2), duration=3.4
            ),
            test_all.Outcome(
                "accounts", "failed", exit_code=1, counts=Counts(5, 1, 0), duration=1.0
            ),
            test_all.Outcome("student-app", "passed", exit_code=0, counts=None, duration=2.0),
            test_all.Outcome("firestore-rules", "failed", exit_code=2, counts=None, duration=9.0),
            test_all.Outcome("terraform", "not run", reason="terraform not on PATH"),
            test_all.Outcome(
                "ci-scripts", "error", reason="timed out after 30 min", duration=1800.0
            ),
        ]
        table = test_all.render_table(outcomes)
        lines = table.splitlines()
        self.assertEqual(
            lines[0].split(), ["suite", "result", "passed", "failed", "skipped", "duration"]
        )
        row = {line.split()[0]: line for line in lines[2:]}
        self.assertEqual(row["session"].split(), ["session", "passed", "12", "0", "2", "3.4s"])
        self.assertEqual(
            row["accounts"].split(), ["accounts", "failed", "(exit", "1)", "5", "1", "0", "1.0s"]
        )
        self.assertIn("passed (counts unavailable)", row["student-app"])
        self.assertIn("failed (exit 2, counts unavailable)", row["firestore-rules"])
        self.assertIn("not run (terraform not on PATH)", row["terraform"])
        self.assertIn("error (timed out after 30 min)", row["ci-scripts"])
        # Counts that were never measured are never shown as zeros.
        for name in ("student-app", "firestore-rules", "terraform", "ci-scripts"):
            self.assertNotRegex(row[name], r"\s0\s")

    def test_failure_tails_show_only_failed_and_errored_output(self) -> None:
        long_output = "".join(f"line {n}\n" for n in range(100))
        outcomes = [
            test_all.Outcome("session", "passed", exit_code=0, output="quiet\n"),
            test_all.Outcome("accounts", "failed", exit_code=1, output=long_output),
        ]
        tails = test_all.render_failure_tails(outcomes, lines=30)
        self.assertIn("accounts", tails)
        self.assertNotIn("quiet", tails)
        self.assertIn("line 99", tails)
        self.assertIn("line 70", tails)
        self.assertNotIn("line 69\n", tails)

    def test_failure_tail_strips_colour(self) -> None:
        outcomes = [test_all.Outcome("a", "failed", exit_code=1, output="\x1b[31mboom\x1b[0m\n")]
        self.assertNotIn("\x1b", test_all.render_failure_tails(outcomes))


class MainTest(unittest.TestCase):
    def run_main(self, argv: list[str], runner: FakeRunner, which=which_all):  # type: ignore[no-untyped-def]
        out = io.StringIO()
        code = test_all.main(argv, which=which, runner=runner, root=runner.root, out=out)
        return code, out.getvalue()

    def test_everything_passing_exits_zero(self) -> None:
        runner = FakeRunner(
            {
                "student-app": ProcessResult(0, "Tests:       4 passed, 4 total\n"),
                "firestore-rules": ProcessResult(0, "ℹ pass 4\nℹ fail 0\n"),
                "terraform": ProcessResult(0, "Success! 4 passed, 0 failed.\n"),
                "ci-scripts": ProcessResult(0, "Ran 4 tests in 0.1s\n\nOK\n"),
            }
        )
        code, output = self.run_main([], runner)
        self.assertEqual(code, 0, output)
        self.assertEqual(len(runner.calls), 6)
        self.assertNotIn("counts unavailable", output)

    def test_a_failing_suite_exits_non_zero_and_shows_its_tail(self) -> None:
        runner = FakeRunner({"session": ProcessResult(1, "boom here\n== 1 failed in 0.1s ==\n")})
        code, output = self.run_main(["--only", "session"], runner)
        self.assertEqual(code, 1)
        self.assertIn("boom here", output)

    def test_a_missing_tool_exits_non_zero(self) -> None:
        code, output = self.run_main(
            ["--only", "terraform,session"], FakeRunner(), which=which_except("terraform")
        )
        self.assertEqual(code, 1)
        self.assertIn("not run (terraform not on PATH)", output)

    def test_a_missing_setup_step_is_explained_under_the_table(self) -> None:
        runner = FakeRunner(root=empty_root())
        code, output = self.run_main(["--only", "terraform"], runner)
        self.assertEqual(code, 1)
        self.assertIn("not run (infra/session-grading/.terraform missing)", output)
        _, below = output.split("terraform  not run", 1)
        self.assertIn("terraform: run `terraform -chdir=infra/session-grading init", below)

    def test_only_runs_the_named_suites(self) -> None:
        runner = FakeRunner()
        self.run_main(["--only", "accounts"], runner)
        self.assertEqual([call[1].name for call in runner.calls], ["accounts"])

    def test_unknown_suite_is_a_usage_error(self) -> None:
        stderr = io.StringIO()
        with redirect_stderr(stderr), self.assertRaises(SystemExit) as raised:
            self.run_main(["--only", "nope"], FakeRunner())
        self.assertEqual(raised.exception.code, 2)
        self.assertIn("unknown suite: nope", stderr.getvalue())

    def test_list_prints_suites_and_runs_nothing(self) -> None:
        runner = FakeRunner()
        code, output = self.run_main(["--list"], runner)
        self.assertEqual(code, 0)
        self.assertEqual(runner.calls, [])
        for name in SUITE_NAMES:
            self.assertIn(name, output)


if __name__ == "__main__":
    unittest.main()
