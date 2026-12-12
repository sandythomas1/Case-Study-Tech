"""G9 live check helper (#213): state mapping and output, with a synthetic grading double."""

import asyncio
import io
from typing import Any

from cst_grading.contracts import accept_handoff
from tools.live_check import SCENARIOS, WRITTEN_STATES, check, fixture, main, report


class FixedGrading:
    """Returns the given state per call and records which scenarios were graded."""

    def __init__(self, *states: Any) -> None:
        self._states = list(states)
        self.scenarios: list[str] = []

    async def grade(self, body: bytes) -> dict[str, Any]:
        self.scenarios.append(accept_handoff(body).scenario.id)
        return {"state": self._states.pop(0), "strengths": [{"text": "synthetic feedback"}]}


def test_fixtures_are_the_two_mvp_scenarios() -> None:
    assert set(SCENARIOS) == {"routine_intake", "resistant_client"}
    for scenario in SCENARIOS:
        assert accept_handoff(fixture(scenario)).scenario.id == scenario


def test_check_grades_each_scenario_and_reads_only_the_state() -> None:
    grading = FixedGrading("narrative_only", "failed")
    results = asyncio.run(check(grading))
    assert grading.scenarios == ["routine_intake", "resistant_client"]
    assert results == [("routine_intake", "narrative_only"), ("resistant_client", "failed")]


def test_non_string_state_reads_as_unknown() -> None:
    results = asyncio.run(check(FixedGrading(None, {"x": 1})))
    assert [state for _, state in results] == ["unknown", "unknown"]


def test_every_written_state_passes() -> None:
    out = io.StringIO()
    results = [(f"s{i}", state) for i, state in enumerate(sorted(WRITTEN_STATES))]
    assert report(results, out) == 0
    assert out.getvalue().count("PASS") == len(WRITTEN_STATES)
    assert out.getvalue().endswith("G9 passed.\n")


def test_failed_or_unknown_state_fails_and_prints_no_feedback() -> None:
    for bad in ("failed", "unknown", "pending"):
        out = io.StringIO()
        assert report([("routine_intake", "narrative_only"), ("resistant_client", bad)], out) == 1
        assert f"FAIL  resistant_client: {bad}" in out.getvalue()
        assert "do not roll" in out.getvalue()
        assert "synthetic feedback" not in out.getvalue()


def test_no_results_fails() -> None:
    assert report([], io.StringIO()) == 1


def test_main_prints_only_verdict_lines_for_a_full_report() -> None:
    """End to end through main(): a report full of feedback still prints states only."""
    grading = FixedGrading("narrative_only", "narrative_only")
    projects: list[str] = []

    async def live(project: str) -> list[tuple[str, str]]:
        projects.append(project)
        return await check(grading)

    out = io.StringIO()
    assert main(["--project", "synthetic-project"], out, live) == 0
    assert projects == ["synthetic-project"]
    assert out.getvalue().splitlines() == [
        "PASS  routine_intake: narrative_only",
        "PASS  resistant_client: narrative_only",
        "G9 passed.",
    ]
