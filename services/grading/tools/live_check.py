"""G9 (#213): grade the synthetic MVP fixtures through the real provider and print report states.

Catches a provider response change (such as the #213 `thoughtSignature` field) before a rollout,
because every unit test uses a synthetic grader. It runs the grading code in this checkout locally
with your Application Default Credentials against the pinned Agent Platform model. It sends only
the repository's synthetic handoff fixtures and stores nothing. It prints one line per scenario
with the report state, beside the service's content-free log lines (event, synthetic session id,
duration). It never prints feedback text, tokens or response bodies.

Run from services/grading:  uv run python tools/live_check.py --project casestudy-tech-dev-2e03d0
Exit 0 when every scenario returns a written report, 1 otherwise.
"""

from __future__ import annotations

import argparse
import asyncio
import sys
from collections.abc import Callable, Coroutine, Sequence
from pathlib import Path
from typing import Any, Protocol, TextIO

# The grading service's import roots (pyproject.toml pythonpath), so the file also runs directly.
_SERVICE = Path(__file__).resolve().parents[1]
for _root in (_SERVICE.parents[1] / "scripts" / "ci", _SERVICE.parent / "session", _SERVICE):
    if str(_root) not in sys.path:
        sys.path.insert(0, str(_root))

from cst_grading.contracts import ROOT  # noqa: E402

SCENARIOS: dict[str, str] = {
    "routine_intake": "routine-intake-text",
    "resistant_client": "resistant-client-voice",
}
# Every state a student sees as a written report. "failed" and anything unknown fail the check.
WRITTEN_STATES = frozenset({"narrative_only", "scored", "insufficient_evidence",
                            "safety_not_demonstrated"})


class Grading(Protocol):
    async def grade(self, body: bytes) -> dict[str, Any]: ...


def fixture(scenario: str) -> bytes:
    """The accepted synthetic #66 handoff fixture for a scenario."""
    return (ROOT / f"handoff/fixtures/v1/accepted/{SCENARIOS[scenario]}.json").read_bytes()


async def check(grading: Grading, scenarios: Sequence[str] = tuple(SCENARIOS)) -> list[tuple[str, str]]:
    """Grade each fixture and return (scenario, state). A non-string state reads as "unknown"."""
    results = []
    for scenario in scenarios:
        report = await grading.grade(fixture(scenario))
        state = report.get("state")
        results.append((scenario, state if isinstance(state, str) else "unknown"))
    return results


def report(results: Sequence[tuple[str, str]], out: TextIO) -> int:
    """Write one PASS/FAIL line per scenario; return the exit code."""
    passed = True
    for scenario, state in results:
        ok = state in WRITTEN_STATES
        passed = passed and ok
        out.write(f"{'PASS' if ok else 'FAIL'}  {scenario}: {state}\n")
    out.write("G9 passed.\n" if passed else "G9 failed: do not roll this grading image.\n")
    return 0 if passed and results else 1


async def _live(project: str) -> list[tuple[str, str]]:
    from cst_session.gcp_auth import AdcTokenSource

    from cst_grading.application import GradingApplication
    from cst_grading.provider import AgentPlatformGrader

    grader = AgentPlatformGrader(project=project, tokens=AdcTokenSource())
    try:
        return await check(GradingApplication(grader=grader))
    finally:
        await grader.aclose()


def main(argv: Sequence[str] | None = None, out: TextIO = sys.stdout,
         live: Callable[[str], Coroutine[Any, Any, list[tuple[str, str]]]] = _live) -> int:
    parser = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    parser.add_argument("--project", required=True, help="GCP project that hosts Agent Platform")
    args = parser.parse_args(argv)
    return report(asyncio.run(live(args.project)), out)


if __name__ == "__main__":
    sys.exit(main())
