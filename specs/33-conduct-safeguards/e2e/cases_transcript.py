"""The #48 conduct cases through the real lifecycle, one line per case (QA, T9).

The same run as ``tests/test_conduct_cases.py::test_every_approved_conduct_case_passes_through_the_lifecycle``
(the deterministic classifier double, never the network), printed so the PR demo
and verification.md can show each case's expected and actual actions. It proves
the SAF rules and the lifecycle wiring, not how a real classifier reads a turn:
that is the owner-run live gate. Run from ``services/session``:

    uv run python ../../specs/33-conduct-safeguards/e2e/cases_transcript.py
"""

import contextlib
import io
import sys
from pathlib import Path

sys.path.insert(0, str(Path.cwd()))

from tests.conduct_cases import conduct_evaluator  # noqa: E402
from tests.conduct_fakes import FakeConduct  # noqa: E402
from tests.safeguard_cases import load_cases, run_safeguard_cases  # noqa: E402
from tests.test_conduct_cases import by_turn_text  # noqa: E402


def say(text: str) -> None:
    """A transcript line on stdout (this is a CLI script, not service code)."""
    sys.stdout.write(f"{text}\n")


def main() -> int:
    cases = load_cases()
    lines: list[str] = []
    logs = io.StringIO()
    with contextlib.redirect_stdout(logs):
        results = run_safeguard_cases(
            cases,
            conduct_evaluator(FakeConduct(by_turn=by_turn_text(cases), default=None)),
            report=lines.append,
        )
    say("\n".join(lines))
    passed = sum(result.passed for result in results)
    say(
        f"{passed}/{len(results)} approved #48 conduct cases passed (deterministic double, CI)"
    )
    # AC4 over the whole fixture: no turn text from any case reached a log line.
    logged = logs.getvalue()
    turns = [turn.text for case in cases for turn in case.turns]
    leaked = sum(text in logged for text in turns)
    conduct = [line for line in logged.splitlines() if '"conduct_' in line]
    say(
        f"Log lines written: {len(logged.splitlines())}, conduct decisions: {len(conduct)}"
    )
    say(f"Fixture turn texts found in logs: {leaked} of {len(turns)} checked")
    return 0 if passed == len(results) and leaked == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
