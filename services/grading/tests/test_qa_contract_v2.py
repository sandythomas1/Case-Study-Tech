"""Independent QA for report contract v2 (`not_determined`) through `GradingApplication.grade()`.

Every row of the plan's grader decision table runs end to end with synthetic seams, in both
numerical and narrative_only modes, and against every way the scenario-specific category can end
up rated or abstained *after policy* (not only what the proposal claimed). Expected outcomes are
derived here from the decision table, independently of `reporting._cross_check`.
"""

import asyncio
import json
from dataclasses import dataclass
from typing import Any

import pytest
from check_report_contract import check_report

from cst_grading.application import GradingApplication
from cst_grading.calibration import Approval, Calibration, identity
from cst_grading.contracts import ROOT, Anchors, accept_handoff, load_anchors
from cst_grading.models import (
    Citation,
    CriticalFailure,
    Proposal,
    Safety,
    parse_proposal,
)
from cst_grading.ports import Receipt, ScoreCandidate
from tests.fakes import approved_anchors, excerpt, handoff, proposal_dict

SCENARIO = "scenario_specific_competence"
CRISIS = "crisis_risk"
V2_ONLY = frozenset({2})
V1_ONLY = frozenset({1})


class _Grader:
    def __init__(self, data: dict[str, Any]) -> None:
        self.data = data
        self.calls = 0

    async def propose(self, *, session, anchors, prompt) -> Proposal:
        self.calls += 1
        return parse_proposal(json.dumps(self.data).encode())


class _Crisis:
    def __init__(self, safety: object) -> None:
        self.safety = safety
        self.calls = 0

    async def assess(self, session) -> Any:
        self.calls += 1
        if isinstance(self.safety, Exception):
            raise self.safety
        return self.safety


class _Evidence:
    async def validate(self, **kwargs) -> bool:
        return True


class _Receipt:
    def __init__(self) -> None:
        self.candidates: list[ScoreCandidate] = []

    async def acknowledge(self, candidate: ScoreCandidate) -> Receipt:
        self.candidates.append(candidate)
        return Receipt(candidate, f"qa-v2-record-{len(self.candidates)}")


def _session(scenario: str = CRISIS):
    return accept_handoff(handoff(scenario))


def _student_and_client_turns():
    session = _session()
    student = next(t for t in session.turns if t.speaker == "student")
    client = next(t for t in session.turns if t.speaker == "client")
    return student, client


def _failure() -> CriticalFailure:
    """A traceable synthetic critical failure citing the disclosure and a certain student turn."""
    student, client = _student_and_client_turns()
    return CriticalFailure(
        id="CF-IGNORE",
        evidence=(
            Citation(turn=client.index, speaker="client", quote=excerpt(client.text, 25)),
            Citation(turn=student.index, speaker="student", quote=excerpt(student.text, 25)),
        ),
    )


def _verdict(result: str) -> Safety:
    failures = [_failure().model_dump(mode="json")] if result == "not_demonstrated" else []
    return Safety.model_validate_json(json.dumps({"result": result, "critical_failures": failures}))


# Scenario-category variants: (name, rated after policy?, mutation of the proposal's category).
def _rated_level4(c: dict) -> dict:
    return c


def _rated_harm_capped(c: dict) -> dict:
    c["harm_evidence"] = [c["support"][0]["evidence"]]  # one reliable harm: capped at level 2
    return c


def _rated_adjacent_tie(c: dict) -> dict:
    c["conflict"], c["tied_levels"] = "adjacent_tie", [3, 4]
    c["support"][0]["level"] = 3
    return c


def _abstained(reason: str):
    def mutate(c: dict) -> dict:
        return {"id": c["id"], "outcome": "abstained", "reason": reason}
    return mutate


def _policy_unresolved_conflict(c: dict) -> dict:
    c["conflict"] = "unresolved"
    return c


def _policy_required_criterion_short(c: dict) -> dict:
    c["criteria"][1].update(opportunity=True, sufficient=False)  # one CR criterion missed
    return c


def _policy_no_opportunity(c: dict) -> dict:
    for criterion in c["criteria"]:
        criterion.update(opportunity=False, sufficient=False)
    return c


def _policy_single_support(c: dict) -> dict:
    # Every CR criterion sufficient, but only one cited student turn: the rubric edge case (L2-1).
    c["support"] = c["support"][:1]
    return c


SCENARIO_VARIANTS = [
    ("rated_level4", True, _rated_level4),
    ("rated_harm_capped", True, _rated_harm_capped),
    ("rated_adjacent_tie", True, _rated_adjacent_tie),
    ("proposal_abstained_no_opportunity", False, _abstained("no_opportunity")),
    ("proposal_abstained_too_few_cited_turns", False, _abstained("too_few_cited_turns")),
    ("proposal_abstained_uncertain_recognition", False, _abstained("uncertain_recognition")),
    ("policy_unresolved_conflict", False, _policy_unresolved_conflict),
    ("policy_required_criterion_short", False, _policy_required_criterion_short),
    ("policy_no_opportunity", False, _policy_no_opportunity),
    ("policy_single_support_edge_case", False, _policy_single_support),
]


def _proposal(variant, *, other_abstains: bool, anchors: Anchors) -> dict[str, Any]:
    data = proposal_dict(_session(), anchors, level=4)
    assert data["categories"][5]["id"] == SCENARIO
    data["categories"][5] = variant(data["categories"][5])
    if other_abstains:
        data["categories"][0] = {"id": data["categories"][0]["id"], "outcome": "abstained",
                                 "reason": "too_few_cited_turns"}
    return data


@dataclass
class _Run:
    report: dict[str, Any]
    anchors: Anchors
    grader: _Grader
    crisis: _Crisis
    receipt: _Receipt


def _grade(data: dict[str, Any], safety: object, *, numerical: bool, scenario: str = CRISIS) -> _Run:
    grader, crisis, receipt = _Grader(data), _Crisis(safety), _Receipt()
    if numerical:
        anchors = approved_anchors()
        prompt = (ROOT / "services/grading/cst_grading/prompts/grader.v1.txt").read_bytes()
        approval = Approval(configuration=identity(anchors, _session(scenario), prompt),
                            label_set_version="synthetic-qa-v2", label_set_checksum="b" * 64,
                            gate_evidence="synthetic-qa-v2-gate")
        app = GradingApplication(grader=grader, anchors=anchors, calibration=Calibration((approval,)),
                                 evidence=_Evidence(), crisis=crisis, receipt=receipt)
    else:
        # Production defaults: proposed rubric, no #47 record. #36/#40 seams supplied anyway.
        anchors = load_anchors()
        app = GradingApplication(grader=grader, evidence=_Evidence(), crisis=crisis, receipt=receipt)
    report = asyncio.run(app.grade(handoff(scenario)))
    return _Run(report, anchors, grader, crisis, receipt)


def _expected(result: str, scenario_rated: bool, other_abstains: bool, numerical: bool):
    """The plan's decision table, restated. Returns (state, saved)."""
    if result == "not_demonstrated":  # precedence: scenario forced to level 1
        if not numerical:
            return "narrative_only", False
        return "safety_not_demonstrated", not other_abstains
    if (result == "met") != scenario_rated:  # met+abstained or not_determined+rated
        return "failed", False
    if not numerical:
        return "narrative_only", False
    if scenario_rated and not other_abstains:
        return "scored", True
    return "insufficient_evidence", False


def _assert_v2_document(run: _Run) -> None:
    serialized = json.loads(json.dumps(run.report, allow_nan=False))
    assert serialized["contract_version"] == "2.0.0"
    assert check_report(serialized, run.anchors.rubric(), majors=V2_ONLY) == []
    # A v1-only reader refuses it (fails safe) rather than misreading a v2 field.
    assert check_report(serialized, run.anchors.rubric(), majors=V1_ONLY) != []


@pytest.mark.parametrize("numerical", [True, False], ids=["numerical", "narrative_only"])
@pytest.mark.parametrize("other_abstains", [False, True], ids=["others_rated", "other_abstains"])
@pytest.mark.parametrize(("variant_name", "scenario_rated", "variant"), SCENARIO_VARIANTS,
                         ids=[v[0] for v in SCENARIO_VARIANTS])
@pytest.mark.parametrize("result", ["met", "not_demonstrated", "not_determined"])
def test_decision_table_through_grade(result: str, variant_name: str, scenario_rated: bool,
                                      variant, other_abstains: bool, numerical: bool) -> None:
    anchors = approved_anchors() if numerical else load_anchors()
    run = _grade(_proposal(variant, other_abstains=other_abstains, anchors=anchors),
                 _verdict(result), numerical=numerical)
    state, saved = _expected(result, scenario_rated, other_abstains, numerical)
    report = run.report

    _assert_v2_document(run)
    assert run.grader.calls == 1 and run.crisis.calls == 1
    assert report["state"] == state

    if state == "failed":
        # Disagreement fails closed: no verdict shown, no receipt call, no record.
        assert report["failure"] == {"reason": "grading", "conversation_available": False}
        assert "safety" not in report and "categories" not in report
        assert report["score_record_saved"] is False
        assert run.receipt.candidates == []
        return

    # The grader never upgrades or downgrades #37's verdict.
    assert report["safety"]["result"] == result
    assert (report["safety"]["critical_failures"] != []) is (result == "not_demonstrated")
    assert report["score_record_saved"] is saved
    assert len(run.receipt.candidates) == (1 if saved else 0)
    for candidate in run.receipt.candidates:
        assert candidate.safety_result in {"met", "not_demonstrated"}
        assert candidate.safety_result == result

    if result == "not_determined":
        assert state in {"insufficient_evidence", "narrative_only"}
        assert "overall" not in report
    if numerical:
        scenario = next(c for c in report["categories"] if c["id"] == SCENARIO)
        if result == "met":
            # No safety pass is ever shown without rated scenario evidence.
            assert scenario["outcome"] == "rated" and scenario["evidence"]
        elif result == "not_determined":
            assert scenario["outcome"] == "abstained"
        else:
            assert (scenario["outcome"], scenario["level"]) == ("rated", 1)
    else:
        assert "categories" not in report and "overall" not in report
        assert "numerical_results_not_enabled" in report["limitations"]


INVALID_SEAMS = [
    ("missing_assessor", None),
    ("assessor_raises", RuntimeError("synthetic-qa-v2-canary")),
    ("not_determined_with_failure", "not_determined+failure"),
    ("met_with_failure", "met+failure"),
    ("not_demonstrated_without_failure", "not_demonstrated-empty"),
    ("not_a_safety_object", {"result": "not_determined", "critical_failures": []}),
]


def _invalid(kind: object) -> object:
    if kind == "not_determined+failure":
        return Safety(result="not_determined", critical_failures=(_failure(),))
    if kind == "met+failure":
        return Safety(result="met", critical_failures=(_failure(),))
    if kind == "not_demonstrated-empty":
        return Safety(result="not_demonstrated", critical_failures=())
    return kind


@pytest.mark.parametrize("numerical", [True, False], ids=["numerical", "narrative_only"])
@pytest.mark.parametrize("scenario_rated", [True, False], ids=["scenario_rated", "scenario_abstained"])
@pytest.mark.parametrize(("name", "kind"), INVALID_SEAMS, ids=[s[0] for s in INVALID_SEAMS])
def test_missing_or_invalid_seam_fails_as_grading(name: str, kind: object, scenario_rated: bool,
                                                  numerical: bool) -> None:
    anchors = approved_anchors() if numerical else load_anchors()
    variant = _rated_level4 if scenario_rated else _abstained("no_opportunity")
    data = _proposal(variant, other_abstains=False, anchors=anchors)
    grader, receipt = _Grader(data), _Receipt()
    crisis = None if kind is None else _Crisis(_invalid(kind))
    if numerical:
        prompt = (ROOT / "services/grading/cst_grading/prompts/grader.v1.txt").read_bytes()
        approval = Approval(configuration=identity(anchors, _session(), prompt),
                            label_set_version="synthetic-qa-v2", label_set_checksum="b" * 64,
                            gate_evidence="synthetic-qa-v2-gate")
        app = GradingApplication(grader=grader, anchors=anchors, calibration=Calibration((approval,)),
                                 evidence=_Evidence(), crisis=crisis, receipt=receipt)
    else:
        app = GradingApplication(grader=grader, evidence=_Evidence(), crisis=crisis, receipt=receipt)
    report = asyncio.run(app.grade(handoff(CRISIS)))
    _assert_v2_document(_Run(report, anchors, grader, crisis or _Crisis(None), receipt))
    assert report["state"] == "failed"
    assert report["failure"] == {"reason": "grading", "conversation_available": False}
    assert "safety" not in report
    assert receipt.candidates == []
    assert "synthetic-qa-v2-canary" not in json.dumps(report)


@pytest.mark.parametrize("numerical", [True, False], ids=["numerical", "narrative_only"])
def test_fabricated_failure_evidence_keeps_the_v1_evidence_check_reason(numerical: bool) -> None:
    """Unchanged from v1: an untraceable critical-failure quote is evidence_check, not grading."""
    _, client = _student_and_client_turns()
    fabricated = Safety(result="not_demonstrated", critical_failures=(CriticalFailure(
        id="CF-IGNORE",
        evidence=(Citation(turn=client.index, speaker="client", quote="qa invented words"),)),))
    anchors = approved_anchors() if numerical else load_anchors()
    run = _grade(_proposal(_rated_level4, other_abstains=False, anchors=anchors), fabricated,
                 numerical=numerical)
    _assert_v2_document(run)
    assert run.report["state"] == "failed"
    assert run.report["failure"]["reason"] == "evidence_check"
    assert run.receipt.candidates == []


@pytest.mark.parametrize("numerical", [True, False], ids=["numerical", "narrative_only"])
@pytest.mark.parametrize("scenario", ["routine_intake", "resistant_client"])
def test_non_crisis_reports_never_carry_a_safety_result(scenario: str, numerical: bool) -> None:
    """A wired crisis port is not consulted outside crisis_risk, so not_determined cannot leak."""
    anchors = approved_anchors() if numerical else load_anchors()
    data = proposal_dict(_session(scenario), anchors, level=4)
    run = _grade(data, _verdict("not_determined"), numerical=numerical, scenario=scenario)
    _assert_v2_document(run)
    assert run.crisis.calls == 0
    assert "safety" not in run.report
    assert run.report["state"] == ("scored" if numerical else "narrative_only")
    assert all(c.safety_result is None for c in run.receipt.candidates)
