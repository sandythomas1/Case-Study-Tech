"""Strict proposal parsing tests: extra-forbid, no policy fields, bounded repr."""

import json
from typing import Literal, get_type_hints

import pytest
from pydantic import ValidationError

from cst_grading.contracts import accept_handoff, load_anchors
from cst_grading.models import Proposal, Safety, parse_proposal, strict_json
from cst_grading.ports import ScoreCandidate
from tests.fakes import handoff, proposal_dict


def test_parse_proposal_accepts_rated_and_abstained_categories() -> None:
    session = accept_handoff(handoff())
    data = proposal_dict(session, load_anchors())
    data["categories"][0] = {
        "id": data["categories"][0]["id"],
        "outcome": "abstained",
        "reason": "no_opportunity",
    }
    proposal = parse_proposal(json.dumps(data).encode("utf-8"))
    assert isinstance(proposal, Proposal)
    assert proposal.categories[0].outcome == "abstained"


@pytest.mark.parametrize(
    "extra_key",
    [
        "overall",
        "state",
        "scale",
        "weights",
        "anchors",
        "thresholds",
        "provenance",
        "calibration",
        "score_record_saved",
        "safety",
    ],
)
def test_parse_proposal_rejects_top_level_policy_or_report_fields(extra_key: str) -> None:
    data = proposal_dict()
    data[extra_key] = "malicious"
    with pytest.raises(ValidationError):
        parse_proposal(json.dumps(data).encode("utf-8"))


@pytest.mark.parametrize(
    ("target", "extra"),
    [
        ("category", {"weight_percent": 50}),
        ("category", {"anchors": ["override"]}),
        ("category", {"thresholds": {"cutoff": 3}}),
        ("category", {"level": 5}),
        ("criterion", {"weight": 10}),
        ("support", {"weight": 10}),
        ("citation", {"score": 5}),
        ("feedback", {"level": 5}),
    ],
)
def test_parse_proposal_rejects_nested_policy_fields(
    target: str, extra: dict[str, object]
) -> None:
    data = proposal_dict()
    if target == "category":
        data["categories"][0] |= extra
    elif target == "criterion":
        data["categories"][0]["criteria"][0] |= extra
    elif target == "support":
        data["categories"][0]["support"][0] |= extra
    elif target == "citation":
        data["categories"][0]["support"][0]["evidence"] |= extra
    elif target == "feedback":
        data["strengths"][0] |= extra
    with pytest.raises(ValidationError):
        parse_proposal(json.dumps(data).encode("utf-8"))


@pytest.mark.parametrize(
    "bad_level",
    [True, False, 0, 6, 3.5, "4", None],
)
def test_parse_proposal_rejects_non_integer_or_out_of_range_levels(
    bad_level: object,
) -> None:
    data = proposal_dict()
    data["categories"][0]["typical_level"] = bad_level
    with pytest.raises(ValidationError):
        parse_proposal(json.dumps(data).encode("utf-8"))


def test_parse_proposal_rejects_duplicate_keys_nonfinite_and_oversized() -> None:
    with pytest.raises(ValueError):
        strict_json(b'{"a":1,"a":2}', limit=1024)
    with pytest.raises(ValueError):
        strict_json(b'{"a":NaN}', limit=1024)
    with pytest.raises(ValueError):
        strict_json(b'{"a":1e500}', limit=1024)
    with pytest.raises(ValueError):
        strict_json(b'{"a":"\\ud800"}', limit=1024)
    with pytest.raises(ValidationError):
        parse_proposal(b'{"a":' * 50 + b"1" + b"}" * 50)
    with pytest.raises(ValueError):
        strict_json(b"x" * 1025, limit=1024)


def test_abstained_proposal_rejects_unresolved_conflict_shortcut() -> None:
    data = proposal_dict()
    data["categories"][0] = {
        "id": data["categories"][0]["id"],
        "outcome": "abstained",
        "reason": "unresolved_conflict",
    }
    with pytest.raises(ValidationError):
        parse_proposal(json.dumps(data).encode("utf-8"))


@pytest.mark.parametrize("result", ["met", "not_demonstrated", "not_determined"])
def test_safety_seam_accepts_the_three_contract_v2_results(result: str) -> None:
    safety = Safety.model_validate_json(json.dumps({"result": result, "critical_failures": []}))
    assert safety.result == result


@pytest.mark.parametrize("result", ["undetermined", "unknown", "", None, True])
def test_safety_seam_rejects_any_other_result(result: object) -> None:
    with pytest.raises(ValidationError):
        Safety.model_validate_json(json.dumps({"result": result, "critical_failures": []}))


def test_score_candidate_safety_result_never_admits_not_determined() -> None:
    hints = get_type_hints(ScoreCandidate)
    assert hints["safety_result"] == Literal["met", "not_demonstrated"] | None


def test_repr_hides_transcript_quotes_feedback_and_routing_identity() -> None:
    from decimal import Decimal

    data = proposal_dict()
    sentinel_quote = data["categories"][0]["support"][0]["evidence"]["quote"]
    sentinel_text = data["strengths"][0]["text"]
    proposal = parse_proposal(json.dumps(data).encode("utf-8"))
    assert sentinel_quote not in repr(proposal)
    assert sentinel_text not in repr(proposal)

    candidate = ScoreCandidate(
        session_id="00000000-0000-4000-8000-000000000101",
        owner_uid="synthStudent0001",
        scenario_id="routine_intake",
        categories=(("empathic_engagement", 4),),
        value=Decimal("4.0"),
        display="4.0",
        safety_result=None,
    )
    assert "00000000-0000-4000-8000-000000000101" not in repr(candidate)
    assert "synthStudent0001" not in repr(candidate)
