"""Tests for the summary parsers in scripts/test_all.py.

The samples are the final lines the real tools print (captured from pytest 9, node 24, terraform
1.15 and Python's unittest; jest from its documented reporter format), including the coloured
form. Unparseable output must give None ("counts unavailable"), never zeros. Standard library only.
Run from the repository root: python -m unittest discover -s scripts/ci/tests -v
"""

from __future__ import annotations

import importlib.util
import sys
import unittest
from pathlib import Path

_SCRIPT = Path(__file__).resolve().parents[2] / "test_all.py"
_SPEC = importlib.util.spec_from_file_location("test_all", _SCRIPT)
assert _SPEC is not None and _SPEC.loader is not None
test_all = importlib.util.module_from_spec(_SPEC)
sys.modules[_SPEC.name] = test_all
_SPEC.loader.exec_module(test_all)

Counts = test_all.Counts

ESC = "\x1b"


class StripAnsiTest(unittest.TestCase):
    def test_removes_colour_codes_and_carriage_returns(self) -> None:
        coloured = f"{ESC}[32m2 passed{ESC}[0m in 0.03s{ESC}[0m\r"
        self.assertEqual(test_all.strip_ansi(coloured), "2 passed in 0.03s")

    def test_plain_text_is_unchanged(self) -> None:
        self.assertEqual(test_all.strip_ansi("Ran 3 tests"), "Ran 3 tests")


class ParsePytestTest(unittest.TestCase):
    def test_mixed_result_with_equals_bars(self) -> None:
        output = (
            "FAILED test_sample.py::test_bad - assert 1 == 2\n"
            "ERROR test_sample.py::test_err - RuntimeError: x\n"
            "========= 1 failed, 2 passed, 1 skipped, 1 xfailed, 1 error in 0.09s ==========\n"
        )
        # Errors count as failures; an expected failure counts as skipped.
        self.assertEqual(test_all.parse_pytest(output), Counts(passed=2, failed=2, skipped=2))

    def test_order_from_the_issue(self) -> None:
        output = "=== 12 passed, 1 failed, 2 skipped in 3.4s ===\n"
        self.assertEqual(test_all.parse_pytest(output), Counts(passed=12, failed=1, skipped=2))

    def test_quiet_mode_line_without_bars(self) -> None:
        output = "....\n1 failed, 2 passed, 1 skipped, 1 xfailed, 1 error in 0.04s\n"
        self.assertEqual(test_all.parse_pytest(output), Counts(passed=2, failed=2, skipped=2))

    def test_plural_errors_warnings_and_xpassed(self) -> None:
        output = "== 5 passed, 1 xpassed, 3 warnings, 2 errors in 1.20s (0:00:01) ==\n"
        self.assertEqual(test_all.parse_pytest(output), Counts(passed=6, failed=2, skipped=0))

    def test_deselected_tests_are_not_counted(self) -> None:
        coloured = (
            f"{ESC}[32m======================= {ESC}[32m{ESC}[1m2 passed{ESC}[0m, "
            f"{ESC}[33m4 deselected{ESC}[0m{ESC}[32m in 0.03s{ESC}[0m{ESC}[32m "
            f"======================={ESC}[0m\r\n"
        )
        self.assertEqual(test_all.parse_pytest(coloured), Counts(passed=2, failed=0, skipped=0))

    def test_only_deselected(self) -> None:
        output = "============================ 6 deselected in 0.02s ============================\n"
        self.assertEqual(test_all.parse_pytest(output), Counts(passed=0, failed=0, skipped=0))

    def test_no_tests_ran(self) -> None:
        output = (
            "\n============================ no tests ran in 0.02s ============================\n"
        )
        self.assertEqual(test_all.parse_pytest(output), Counts(passed=0, failed=0, skipped=0))

    def test_uses_the_last_summary_line(self) -> None:
        output = "1 passed in 0.1s\nsomething else\n== 3 passed, 1 failed in 0.2s ==\n"
        self.assertEqual(test_all.parse_pytest(output), Counts(passed=3, failed=1, skipped=0))

    def test_unparseable_output_is_unavailable(self) -> None:
        output = "error: Failed to spawn: `pytest`\n  Caused by: program not found\n"
        self.assertIsNone(test_all.parse_pytest(output))

    def test_empty_output_is_unavailable(self) -> None:
        self.assertIsNone(test_all.parse_pytest(""))


class ParseJestTest(unittest.TestCase):
    def test_failed_skipped_passed(self) -> None:
        output = (
            "Test Suites: 1 failed, 5 passed, 6 total\n"
            "Tests:       1 failed, 2 skipped, 40 passed, 43 total\n"
            "Snapshots:   0 total\n"
            "Time:        3.21 s\n"
            "Ran all test suites.\n"
        )
        self.assertEqual(test_all.parse_jest(output), Counts(passed=40, failed=1, skipped=2))

    def test_all_passed(self) -> None:
        output = "Test Suites: 6 passed, 6 total\nTests:       43 passed, 43 total\n"
        self.assertEqual(test_all.parse_jest(output), Counts(passed=43, failed=0, skipped=0))

    def test_todo_counts_as_skipped(self) -> None:
        output = "Tests:       2 todo, 10 passed, 12 total\n"
        self.assertEqual(test_all.parse_jest(output), Counts(passed=10, failed=0, skipped=2))

    def test_coloured_line(self) -> None:
        output = (
            f"{ESC}[1mTests:{ESC}[22m       {ESC}[1m{ESC}[31m1 failed{ESC}[39m{ESC}[22m, "
            f"{ESC}[1m{ESC}[32m40 passed{ESC}[39m{ESC}[22m, 41 total\n"
        )
        self.assertEqual(test_all.parse_jest(output), Counts(passed=40, failed=1, skipped=0))

    def test_suite_line_alone_is_not_test_counts(self) -> None:
        output = "Test Suites: 1 failed, 1 total\n"
        self.assertIsNone(test_all.parse_jest(output))

    def test_no_tests_found_is_unavailable(self) -> None:
        self.assertIsNone(test_all.parse_jest("No tests found, exiting with code 1\n"))


class ParseNodeTestTest(unittest.TestCase):
    SPEC_REPORTER = (
        "✔ the checks catch what they look for (positive controls) (0.2026ms)\n"
        "ℹ tests 7\n"
        "ℹ suites 0\n"
        "ℹ pass 7\n"
        "ℹ fail 0\n"
        "ℹ cancelled 0\n"
        "ℹ skipped 0\n"
        "ℹ todo 0\n"
        "ℹ duration_ms 75.0963\n"
    )

    def test_spec_reporter_default_in_node_24(self) -> None:
        self.assertEqual(
            test_all.parse_node_test(self.SPEC_REPORTER), Counts(passed=7, failed=0, skipped=0)
        )

    def test_coloured_spec_reporter(self) -> None:
        coloured = "".join(
            f"{ESC}[34m{line}{ESC}[39m\n" for line in self.SPEC_REPORTER.splitlines()
        )
        self.assertEqual(test_all.parse_node_test(coloured), Counts(passed=7, failed=0, skipped=0))

    def test_tap_reporter(self) -> None:
        output = (
            "1..12\n# tests 12\n# suites 0\n# pass 9\n# fail 1\n# cancelled 1\n"
            "# skipped 1\n# todo 0\n# duration_ms 76.8\n"
        )
        # A cancelled test counts as failed.
        self.assertEqual(test_all.parse_node_test(output), Counts(passed=9, failed=2, skipped=1))

    def test_todo_counts_as_skipped(self) -> None:
        output = "ℹ pass 3\nℹ fail 0\nℹ skipped 1\nℹ todo 2\n"
        self.assertEqual(test_all.parse_node_test(output), Counts(passed=3, failed=0, skipped=3))

    def test_inside_firebase_emulator_output(self) -> None:
        output = (
            "i  emulators: Starting emulators: firestore\n"
            "i  Running script: npm --prefix infra test\n"
            "ℹ tests 4\nℹ pass 3\nℹ fail 1\nℹ skipped 0\nℹ todo 0\n"
            "✖ failing tests:\n"
            'Error: Script "npm --prefix infra test" exited with code 1\n'
        )
        self.assertEqual(test_all.parse_node_test(output), Counts(passed=3, failed=1, skipped=0))

    def test_missing_pass_line_is_unavailable(self) -> None:
        self.assertIsNone(test_all.parse_node_test("ℹ fail 1\n"))

    def test_connection_refused_is_unavailable(self) -> None:
        output = "Error: connect ECONNREFUSED 127.0.0.1:8085\n"
        self.assertIsNone(test_all.parse_node_test(output))


class ParseTerraformTestTest(unittest.TestCase):
    def test_success(self) -> None:
        output = "tests\\a.tftest.hcl... pass\n\nSuccess! 5 passed, 0 failed.\n"
        self.assertEqual(
            test_all.parse_terraform_test(output), Counts(passed=5, failed=0, skipped=0)
        )

    def test_failure_with_skipped(self) -> None:
        output = "Failure! 3 passed, 1 failed, 1 skipped.\n"
        self.assertEqual(
            test_all.parse_terraform_test(output), Counts(passed=3, failed=1, skipped=1)
        )

    def test_coloured_failure(self) -> None:
        output = (
            f"{ESC}[0mtests\\a.tftest.hcl... {ESC}[31mfail{ESC}[0m{ESC}[0m\n\n"
            f"{ESC}[31mFailure!{ESC}[0m{ESC}[0m 1 passed, 1 failed.\n"
        )
        self.assertEqual(
            test_all.parse_terraform_test(output), Counts(passed=1, failed=1, skipped=0)
        )

    def test_uninitialised_directory_is_unavailable(self) -> None:
        output = (
            "Error: registry.terraform.io/hashicorp/google: there is no package for "
            "registry.terraform.io/hashicorp/google 7.46.2 cached in .terraform\\providers\n"
        )
        self.assertIsNone(test_all.parse_terraform_test(output))


class ParseUnittestTest(unittest.TestCase):
    def test_ok(self) -> None:
        output = "....\n------\nRan 242 tests in 1.015s\n\nOK\n"
        self.assertEqual(test_all.parse_unittest(output), Counts(passed=242, failed=0, skipped=0))

    def test_ok_with_skipped(self) -> None:
        output = "Ran 12 tests in 0.3s\n\nOK (skipped=2)\n"
        self.assertEqual(test_all.parse_unittest(output), Counts(passed=10, failed=0, skipped=2))

    def test_failed_with_every_kind(self) -> None:
        output = (
            "Ran 5 tests in 0.001s\n\n"
            "FAILED (failures=1, errors=1, skipped=1, expected failures=1)\n"
        )
        # An expected failure counts as skipped, like pytest's xfailed.
        self.assertEqual(test_all.parse_unittest(output), Counts(passed=1, failed=2, skipped=2))

    def test_unexpected_success_counts_as_failed(self) -> None:
        output = "Ran 3 tests in 0.01s\n\nFAILED (unexpected successes=1)\n"
        self.assertEqual(test_all.parse_unittest(output), Counts(passed=2, failed=1, skipped=0))

    def test_no_tests_ran(self) -> None:
        output = "Ran 0 tests in 0.000s\n\nNO TESTS RAN\n"
        self.assertEqual(test_all.parse_unittest(output), Counts(passed=0, failed=0, skipped=0))

    def test_ran_line_without_verdict_is_unavailable(self) -> None:
        self.assertIsNone(test_all.parse_unittest("Ran 5 tests in 0.1s\n"))

    def test_import_error_is_unavailable(self) -> None:
        self.assertIsNone(test_all.parse_unittest("ModuleNotFoundError: No module named 'x'\n"))


if __name__ == "__main__":
    unittest.main()
