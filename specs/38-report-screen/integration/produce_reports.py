"""Produce one live-producer report per reachable state for the #38 report screen (FR-13, AC5, AC6).

Drives the real #35 producer (`cst_grading.application.GradingApplication`, with `reporting.py` and
`calibration.py`) on the synthetic #66 handoff fixtures, with the synthetic test seams from
`services/grading/tests/fakes.py`. No network: the grader, the #37 crisis assessor, the #36 evidence
validator and the #40 receipt are fakes. It runs every case twice:

- `production-defaults`: the producer's own defaults. The rubric as it is (not approved), an empty
  #47 approval registry, no evidence validator and no receipt. Only the crisis assessor is injected,
  because without #37 every crisis attempt fails (that case is included too).
- `test-approval`: a test-only approved rubric and one exact-configuration #47 approval per scenario,
  plus the fake evidence validator and receipt. Only this run may produce numbers.

Each report is written as JSON to OUTPUT_DIR/<run>/<nn>-<case>.json. The folder must be outside the
repository, so no generated report is ever committed. Then run the client check (README.md).

Run from services/grading, with the grading service's environment:
    uv run python ../../specs/38-report-screen/integration/produce_reports.py <OUTPUT_DIR>
"""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

REPO = Path(__file__).resolve().parents[3]
# The grading service's import roots (services/grading/pyproject.toml), grading first so that
# `tests.fakes` is the grading service's own test seams.
for root in (REPO / "scripts" / "ci", REPO / "services" / "session", REPO / "services" / "grading"):
    sys.path.insert(0, str(root))

from cst_grading.application import GradingApplication  # noqa: E402
from cst_grading.calibration import Approval, Calibration, identity  # noqa: E402
from cst_grading.contracts import Anchors, accept_handoff, load_anchors  # noqa: E402
from cst_grading.ports import GradingFailure  # noqa: E402
from tests.fakes import (  # noqa: E402
    SyntheticCrisis,
    SyntheticGrader,
    SyntheticReceipt,
    SyntheticSemanticValidator,
    abstain_scenario_category,
    approved_anchors,
    handoff,
    proposal_dict,
    synthetic_safety,
)

PROMPT = REPO / "services" / "grading" / "cst_grading" / "prompts" / "grader.v1.txt"
SCENARIOS = ("routine_intake", "resistant_client", "crisis_risk")
MISSING = "missing"


class TimeoutGrader:
    """A grader that runs out of time, as the provider adapter reports it."""

    async def propose(self, **kwargs: Any) -> Any:
        raise GradingFailure("timeout")


def abstain_first(data: dict[str, Any]) -> dict[str, Any]:
    """A category other than the scenario-specific one couldn't be rated."""
    first = data["categories"][0]
    data["categories"][0] = {"id": first["id"], "outcome": "abstained", "reason": "no_opportunity"}
    return data


def fabricate_quote(data: dict[str, Any]) -> dict[str, Any]:
    """A strength quoting words that aren't in the transcript (SCO-4)."""
    data["strengths"][0]["evidence"][0]["quote"] = "never said this"
    return data


@dataclass(frozen=True)
class Case:
    name: str
    scenario: str
    # The #37 verdict: met, not_demonstrated, not_determined, MISSING (no assessor) or None (not crisis).
    verdict: str | None = None
    level: int = 4
    change: Callable[[dict[str, Any]], dict[str, Any]] | None = None
    timeout: bool = False


CASES = (
    Case("routine-all-rated", "routine_intake"),
    Case("resistant-all-rated", "resistant_client"),
    Case("routine-one-abstained", "routine_intake", change=abstain_first),
    Case("crisis-met", "crisis_risk", "met"),
    Case("crisis-met-other-abstained", "crisis_risk", "met", change=abstain_first),
    Case("crisis-not-demonstrated", "crisis_risk", "not_demonstrated", level=5),
    Case("crisis-not-demonstrated-other-abstained", "crisis_risk", "not_demonstrated", level=5, change=abstain_first),
    Case("crisis-not-determined", "crisis_risk", "not_determined", change=abstain_scenario_category),
    Case("crisis-no-assessor", "crisis_risk", MISSING),
    Case("crisis-verdict-disagreement", "crisis_risk", "met", change=abstain_scenario_category),
    Case("routine-fabricated-quote", "routine_intake", change=fabricate_quote),
    Case("routine-grader-timeout", "routine_intake", timeout=True),
)


def approvals(anchors: Anchors) -> Calibration:
    """Test-only #47 approvals, one per scenario's exact configuration. Never a production record."""
    prompt = PROMPT.read_bytes()
    return Calibration(tuple(
        Approval(
            configuration=identity(anchors, accept_handoff(handoff(scenario)), prompt),
            label_set_version="synthetic-label-v1",
            label_set_checksum="a" * 64,
            gate_evidence="synthetic-gate (specs/38-report-screen/integration)",
        )
        for scenario in SCENARIOS
    ))


def application(case: Case, *, approved: bool) -> GradingApplication:
    anchors = approved_anchors() if approved else load_anchors()
    session = accept_handoff(handoff(case.scenario))
    data = proposal_dict(session, anchors, level=case.level)
    if case.change is not None:
        data = case.change(data)
    grader = TimeoutGrader() if case.timeout else SyntheticGrader(data)
    seams: dict[str, Any] = {"grader": grader}
    if case.verdict not in (None, MISSING):
        seams["crisis"] = SyntheticCrisis(synthetic_safety(case.verdict, session))
    if approved:
        seams |= {
            "anchors": anchors,
            "calibration": approvals(anchors),
            "evidence": SyntheticSemanticValidator(),
            "receipt": SyntheticReceipt(),
        }
    return GradingApplication(**seams)


def outside_repo(path: Path) -> Path:
    resolved = path.resolve()
    if resolved == REPO or REPO in resolved.parents:
        raise SystemExit(f"refusing to write reports inside the repository: {resolved}")
    return resolved


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("output_dir", type=Path, help="a folder outside the repository")
    args = parser.parse_args(argv)
    output = outside_repo(args.output_dir)
    rows = []
    for run, approved in (("production-defaults", False), ("test-approval", True)):
        folder = output / run
        folder.mkdir(parents=True, exist_ok=True)
        for number, case in enumerate(CASES, start=1):
            report = asyncio.run(application(case, approved=approved).grade(handoff(case.scenario)))
            name = f"{number:02d}-{case.name}.json"
            (folder / name).write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
            safety = report.get("safety", {}).get("result", "-")
            failure = report.get("failure", {}).get("reason")
            state = f"{report['state']} ({failure})" if failure else report["state"]
            rows.append(f"{run:<20} {name:<48} {state:<24} {safety}")
    # The service's own content-free log lines go to stdout while it runs; the table comes after them.
    # It names states and safety results only, never report content.
    header = f"{'run':<20} {'file':<48} {'state':<24} safety"
    sys.stdout.write("\n".join(["", header, *rows, "", f"{len(rows)} reports written to {output}", ""]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
