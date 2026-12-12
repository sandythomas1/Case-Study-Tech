"""Owner decision 2026-12-11, "Allow citation-only (Recommended)" (#36, accepted gap vs plan §3.5).

With no contextual verdict, written feedback whose every quote and turn reference traces to the
transcript is delivered as narrative_only. Numbers need an affirmative contextual verdict.
Synthetic handoffs and grader responses only.
"""

import asyncio
import copy
import json

import pytest
from check_report_contract import check_report

from cst_grading.contracts import accept_handoff
from tests.fakes import (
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
from tests.test_application import _configured

NUMERICAL_KEYS = {"categories", "overall", "scale"}


class UnreachableCalibration:
    """Approves nothing; fails the test if the application consults it at all."""

    def allows(self, *args):
        pytest.fail("Calibration was consulted without an affirmative contextual verdict")


def _no_verdict_app(scenario, data, receipt):
    kwargs = {"scenario": scenario, "grader": SyntheticGrader(data), "evidence": None,
              "calibration": UnreachableCalibration(), "receipt": receipt}
    if scenario == "crisis_risk":
        kwargs["crisis"] = SyntheticCrisis(synthetic_safety("not_determined"))
    return _configured(**kwargs)


def _traceable(scenario):
    session = accept_handoff(handoff(scenario))
    data = proposal_dict(session, approved_anchors())
    if scenario == "crisis_risk":
        abstain_scenario_category(data)
    return session, data


@pytest.mark.parametrize("scenario", ["routine_intake", "resistant_client", "crisis_risk"])
def test_traceable_citations_without_verdict_deliver_narrative_without_numbers(scenario):
    session, data = _traceable(scenario)
    receipt = SyntheticReceipt()
    report = asyncio.run(_no_verdict_app(scenario, data, receipt).grade(handoff(scenario)))

    assert report["state"] == "narrative_only"
    assert report["strengths"] == data["strengths"]
    assert report["next_steps"] == data["next_steps"]
    assert "numerical_results_not_enabled" in report["limitations"]
    assert not NUMERICAL_KEYS & report.keys()
    assert report["score_record_saved"] is False
    assert receipt.candidates == []
    for item in (*report["strengths"], *report["next_steps"]):
        assert item["evidence"]
        for citation in item["evidence"]:
            turn = session.turns[citation["turn"] - 1]
            assert turn.index == citation["turn"]
            assert citation["speaker"] == turn.speaker
            assert citation["quote"] in turn.text
    assert check_report(report, approved_anchors().rubric()) == []


def _fabricate(data, where, defect):
    if where in ("strengths", "next_steps"):
        citation = data[where][0]["evidence"][0]
    elif where == "criterion":
        data["categories"][0]["criteria"][0]["evidence"] = copy.deepcopy(
            data["categories"][0]["criteria"][0]["evidence"])
        citation = data["categories"][0]["criteria"][0]["evidence"][0]
    else:
        citation = data["categories"][0]["support"][0]["evidence"]
    if defect == "turn":
        citation["turn"] = 500
    elif defect == "speaker":
        citation["speaker"] = "client"
    else:
        citation["quote"] = "Invented transcript wording"


@pytest.mark.parametrize("scenario", ["routine_intake", "crisis_risk"])
@pytest.mark.parametrize("where", ["strengths", "next_steps", "criterion", "support"])
@pytest.mark.parametrize("defect", ["turn", "speaker", "quote"])
def test_any_fabricated_citation_without_verdict_fails_grading_with_no_score(scenario, where, defect):
    _, data = _traceable(scenario)
    data = json.loads(json.dumps(data))  # unshare citation dicts so one defect stays local
    _fabricate(data, where, defect)
    receipt = SyntheticReceipt()
    report = asyncio.run(_no_verdict_app(scenario, data, receipt).grade(handoff(scenario)))

    assert report["state"] == "failed"
    assert report["failure"] == {"reason": "evidence_check", "conversation_available": False}
    assert report["actions"] == ["new_practice"]
    assert report["score_record_saved"] is False
    assert not {"strengths", "next_steps", "safety"} & report.keys()
    assert not NUMERICAL_KEYS & report.keys()
    assert receipt.candidates == []


class _Answer:
    def __init__(self, answer):
        self.answer = answer

    async def validate(self, **kwargs):
        if isinstance(self.answer, Exception):
            raise self.answer
        return self.answer


@pytest.mark.parametrize(
    ("validator", "state"),
    [
        (None, "narrative_only"),
        (_Answer(False), "failed"),
        (_Answer(None), "failed"),
        (_Answer(1), "failed"),
        (_Answer("true"), "failed"),
        (_Answer(RuntimeError("validator down")), "failed"),
    ],
    ids=["no_validator", "rejected", "none", "truthy_int", "truthy_str", "error"],
)
def test_numbers_never_appear_without_an_affirmative_verdict(validator, state):
    # Every other gate is open: approved rubric, exact-configuration approval, working receipt.
    receipt = SyntheticReceipt()
    report = asyncio.run(_configured(evidence=validator, receipt=receipt).grade(handoff()))
    assert report["state"] == state
    assert not NUMERICAL_KEYS & report.keys()
    assert report["score_record_saved"] is False
    assert receipt.candidates == []


def test_affirmative_verdict_is_the_only_path_to_numbers():
    receipt = SyntheticReceipt()
    report = asyncio.run(
        _configured(evidence=SyntheticSemanticValidator(), receipt=receipt).grade(handoff())
    )
    assert report["state"] == "scored"
    assert report.keys() >= NUMERICAL_KEYS
    assert len(receipt.candidates) == 1
