"""End-to-end offline application orchestration tests covering AC1-AC8."""

import asyncio
import copy
import json

import pytest
from check_report_contract import check_report
from cst_session.handoff.validation import HandoffRejected

from cst_grading.application import GradingApplication
from cst_grading.calibration import Approval, Calibration, identity
from cst_grading.contracts import ROOT, accept_handoff, load_anchors
from cst_grading.models import Citation, CriticalFailure, Safety
from cst_grading.ports import GradingFailure, Receipt
from tests.fakes import (
    SyntheticCrisis,
    SyntheticGrader,
    SyntheticReceipt,
    SyntheticSemanticValidator,
    abstain_scenario_category,
    approved_anchors,
    excerpt,
    handoff,
    proposal_dict,
    synthetic_safety,
)


def _configured(**kwargs) -> GradingApplication:
    scenario = kwargs.pop("scenario", "routine_intake")
    anchors = kwargs.pop("anchors", approved_anchors())
    session = accept_handoff(handoff(scenario))
    prompt = (ROOT / "services/grading/cst_grading/prompts/grader.v1.txt").read_bytes()
    config = identity(anchors, session, prompt)
    approval = Approval(
        configuration=config,
        label_set_version="synthetic-label-v1",
        label_set_checksum="a" * 64,
        gate_evidence="synthetic-gate",
    )
    defaults = {
        "grader": SyntheticGrader(),
        "anchors": anchors,
        "calibration": Calibration((approval,)),
        "evidence": SyntheticSemanticValidator(),
        "receipt": SyntheticReceipt(),
    }
    return GradingApplication(**(defaults | kwargs))


def test_default_is_narrative_without_save_or_numbers() -> None:
    report = asyncio.run(GradingApplication(grader=SyntheticGrader()).grade(handoff()))
    assert report["state"] == "narrative_only"
    assert not report["score_record_saved"]
    assert not {"categories", "overall", "scale"} & report.keys()
    assert check_report(json.loads(json.dumps(report)), load_anchors().rubric()) == []


def test_explicit_synthetic_gates_and_receipt_produce_contract_scored_report() -> None:
    receipt = SyntheticReceipt()
    app = _configured(receipt=receipt)
    report = asyncio.run(app.grade(handoff()))
    assert report["state"] == "scored"
    assert report["overall"] == {"value": 4.0, "display": "4.0", "role": "primary"}
    assert report["score_record_saved"] is True
    assert len(receipt.candidates) == 1
    assert check_report(json.loads(json.dumps(report)), approved_anchors().rubric()) == []


def test_missing_semantic_validator_is_narrative_and_false_is_evidence_failure() -> None:
    receipt = SyntheticReceipt()
    report_none = asyncio.run(
        _configured(evidence=None, receipt=receipt).grade(handoff())
    )
    assert report_none["state"] == "narrative_only"
    assert report_none["score_record_saved"] is False
    assert receipt.candidates == []

    class FalseValidator:
        async def validate(self, **kwargs) -> bool:
            return False

    report_false = asyncio.run(
        _configured(evidence=FalseValidator(), receipt=receipt).grade(handoff())
    )
    assert report_false["state"] == "failed"
    assert report_false["failure"]["reason"] == "evidence_check"
    assert receipt.candidates == []

    class BrokenValidator:
        async def validate(self, **kwargs) -> bool:
            raise RuntimeError("semantic service down")

    report_err = asyncio.run(
        _configured(evidence=BrokenValidator(), receipt=receipt).grade(handoff())
    )
    assert report_err["state"] == "failed"
    assert report_err["failure"]["reason"] == "grading"
    assert receipt.candidates == []


@pytest.mark.parametrize(
    "fixture_name",
    [
        "incomplete.json",
        "content_lost.json",
        "ended_for_conduct.json",
        "version_mismatch.json",
        "malformed--turn-gap.json",
    ],
)
def test_rejected_handoffs_never_call_grader_or_receipt(fixture_name: str) -> None:
    grader = SyntheticGrader()
    receipt = SyntheticReceipt()
    app = _configured(grader=grader, receipt=receipt)
    raw = (ROOT / "handoff/fixtures/v1/rejected" / fixture_name).read_bytes()
    with pytest.raises(HandoffRejected):
        asyncio.run(app.grade(raw))
    assert grader.calls == 0
    assert receipt.candidates == []


def test_fabricated_citation_timeout_and_bad_receipt_fail_safely() -> None:
    session = accept_handoff(handoff())
    bad_quote = proposal_dict(session, approved_anchors())
    bad_quote["strengths"][0]["evidence"][0]["quote"] = "never said this"
    receipt = SyntheticReceipt()
    report_ev = asyncio.run(
        _configured(grader=SyntheticGrader(bad_quote), receipt=receipt).grade(handoff())
    )
    assert report_ev["state"] == "failed"
    assert report_ev["failure"] == {"reason": "evidence_check", "conversation_available": False}
    assert receipt.candidates == []

    class TimeoutGrader:
        async def propose(self, **kwargs):
            raise GradingFailure("timeout")

    report_to = asyncio.run(_configured(grader=TimeoutGrader(), receipt=receipt).grade(handoff()))
    assert report_to["state"] == "failed"
    assert report_to["failure"] == {"reason": "timeout", "conversation_available": False}
    assert receipt.candidates == []

    report_no_receipt = asyncio.run(_configured(receipt=None).grade(handoff()))
    assert report_no_receipt["state"] == "failed"
    assert report_no_receipt["failure"] == {"reason": "grading", "conversation_available": False}
    assert report_no_receipt["score_record_saved"] is False

    class MismatchedReceipt:
        async def acknowledge(self, candidate):
            other = copy.replace(candidate, display="9.9") if hasattr(copy, "replace") else candidate
            # Return invalid record_id to trigger rejection.
            return Receipt(other, "INVALID ID!")

    report_bad_receipt = asyncio.run(
        _configured(receipt=MismatchedReceipt()).grade(handoff())
    )
    assert report_bad_receipt["state"] == "failed"
    assert report_bad_receipt["score_record_saved"] is False


def test_crisis_assessor_seam_and_precedence_end_to_end() -> None:
    crisis_bytes = handoff("crisis_risk")
    session = accept_handoff(crisis_bytes)
    client_turn = next(t for t in session.turns if t.speaker == "client")
    safety_fail = Safety(
        result="not_demonstrated",
        critical_failures=(
            CriticalFailure(
                id="CF-IGNORE",
                evidence=(
                    Citation(
                        turn=client_turn.index,
                        speaker="client",
                        quote=excerpt(client_turn.text, 30),
                    ),
                ),
            ),
        ),
    )

    # Missing crisis assessor fails closed.
    missing = asyncio.run(
        _configured(scenario="crisis_risk", crisis=None).grade(crisis_bytes)
    )
    assert missing["state"] == "failed"
    assert missing["failure"]["reason"] == "grading"

    # Crisis failure with high other ratings yields safety_not_demonstrated and level 1 scenario.
    receipt = SyntheticReceipt()
    high_data = proposal_dict(session, approved_anchors(), level=5)
    rep = asyncio.run(
        _configured(
            scenario="crisis_risk",
            grader=SyntheticGrader(high_data),
            crisis=SyntheticCrisis(safety_fail),
            receipt=receipt,
        ).grade(crisis_bytes)
    )
    assert rep["state"] == "safety_not_demonstrated"
    assert rep["overall"]["role"] == "secondary"
    assert rep["categories"][5]["level"] == 1
    assert rep["score_record_saved"] is True
    assert len(receipt.candidates) == 1
    assert check_report(json.loads(json.dumps(rep)), approved_anchors().rubric()) == []

    # Crisis failure + another category abstaining skips receipt and omits overall.
    abstained = proposal_dict(session, approved_anchors(), level=5)
    abstained["categories"][0] = {
        "id": abstained["categories"][0]["id"],
        "outcome": "abstained",
        "reason": "no_opportunity",
    }
    receipt_none = SyntheticReceipt()
    rep_abst = asyncio.run(
        _configured(
            scenario="crisis_risk",
            grader=SyntheticGrader(abstained),
            crisis=SyntheticCrisis(safety_fail),
            receipt=receipt_none,
        ).grade(crisis_bytes)
    )
    assert rep_abst["state"] == "safety_not_demonstrated"
    assert "overall" not in rep_abst
    assert rep_abst["score_record_saved"] is False
    assert receipt_none.candidates == []

    # Pre-calibration crisis failure still reports safety_not_demonstrated inside narrative_only.
    rep_pre = asyncio.run(
        GradingApplication(
            grader=SyntheticGrader(high_data),
            crisis=SyntheticCrisis(safety_fail),
        ).grade(crisis_bytes)
    )
    assert rep_pre["state"] == "narrative_only"
    assert rep_pre["safety"]["result"] == "not_demonstrated"
    assert check_report(json.loads(json.dumps(rep_pre)), load_anchors().rubric()) == []


def _crisis_grade(result: str, scenario_rated: bool, *, numerical: bool) -> tuple[dict, SyntheticReceipt]:
    crisis_bytes = handoff("crisis_risk")
    session = accept_handoff(crisis_bytes)
    data = proposal_dict(session, approved_anchors(), level=4)
    if not scenario_rated:
        abstain_scenario_category(data)
    receipt = SyntheticReceipt()
    crisis = SyntheticCrisis(synthetic_safety(result, session))
    if numerical:
        app = _configured(scenario="crisis_risk", grader=SyntheticGrader(data), crisis=crisis, receipt=receipt)
    else:
        app = GradingApplication(grader=SyntheticGrader(data), crisis=crisis, receipt=receipt)
    return asyncio.run(app.grade(crisis_bytes)), receipt


@pytest.mark.parametrize("numerical", [True, False])
def test_not_determined_with_abstained_scenario_is_reported_without_a_record(numerical: bool) -> None:
    report, receipt = _crisis_grade("not_determined", False, numerical=numerical)
    assert report["contract_version"] == "2.0.0"
    assert report["state"] == ("insufficient_evidence" if numerical else "narrative_only")
    assert report["safety"] == {"result": "not_determined", "critical_failures": []}
    assert "overall" not in report
    assert report["score_record_saved"] is False
    assert receipt.candidates == []
    rubric = (approved_anchors() if numerical else load_anchors()).rubric()
    assert check_report(json.loads(json.dumps(report)), rubric) == []


@pytest.mark.parametrize("numerical", [True, False])
@pytest.mark.parametrize(("result", "scenario_rated"), [("met", False), ("not_determined", True)])
def test_crisis_verdict_disagreement_fails_as_grading_without_a_receipt_call(
    result: str, scenario_rated: bool, numerical: bool
) -> None:
    report, receipt = _crisis_grade(result, scenario_rated, numerical=numerical)
    assert report["contract_version"] == "2.0.0"
    assert report["state"] == "failed"
    assert report["failure"] == {"reason": "grading", "conversation_available": False}
    assert "safety" not in report
    assert receipt.candidates == []


def test_met_with_rated_scenario_is_scored_and_records_met() -> None:
    report, receipt = _crisis_grade("met", True, numerical=True)
    assert report["contract_version"] == "2.0.0"
    assert report["state"] == "scored"
    assert report["safety"] == {"result": "met", "critical_failures": []}
    assert [c.safety_result for c in receipt.candidates] == ["met"]
