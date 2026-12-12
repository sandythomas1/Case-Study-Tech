"""Report #59 assembly, serialization validation, D-5 projection and comparison tests."""

import copy
import dataclasses
import json
from decimal import Decimal

import pytest
from check_report_contract import check_report

from cst_grading.calibration import identity
from cst_grading.contracts import ROOT, accept_handoff, load_anchors
from cst_grading.models import (
    Citation,
    CriticalFailure,
    Proposal,
    Safety,
    parse_proposal,
)
from cst_grading.policy import rate
from cst_grading.ports import GradingFailure, ScoreCandidate
from cst_grading.reporting import (
    assemble,
    compare_configurations,
    compare_history,
    failure_report,
    score_candidate,
    validated,
)
from tests.fakes import (
    abstain_scenario_category,
    approved_anchors,
    excerpt,
    handoff,
    proposal_dict,
    synthetic_safety,
)


def _parse(data: dict) -> Proposal:
    return parse_proposal(json.dumps(data).encode("utf-8"))


def _prompt() -> bytes:
    return (ROOT / "services/grading/cst_grading/prompts/grader.v1.txt").read_bytes()


def test_assemble_narrative_only_and_scored_states_validate_against_59() -> None:
    session = accept_handoff(handoff("routine_intake"))
    anchors = load_anchors()
    prop = _parse(proposal_dict(session, anchors))
    ratings = rate(prop, session, anchors)
    cfg = identity(anchors, session, _prompt())

    narrative = assemble(
        session, anchors, cfg, prop, ratings, safety=None, numerical=False
    )
    assert narrative["state"] == "narrative_only"
    assert narrative["score_record_saved"] is False
    assert set(narrative["limitations"]) == {
        "numerical_results_not_enabled",
        "no_overall_score",
        "rubric_not_approved",
    }
    assert check_report(json.loads(json.dumps(narrative)), anchors.rubric()) == []

    app_anchors = approved_anchors()
    app_cfg = identity(app_anchors, session, _prompt())
    scored = assemble(
        session, app_anchors, app_cfg, prop, ratings, safety=None, numerical=True
    )
    assert scored["state"] == "scored"
    assert scored["score_record_saved"] is True
    assert scored["overall"] == {"value": 4.0, "display": "4.0", "role": "primary"}
    assert check_report(json.loads(json.dumps(scored)), app_anchors.rubric()) == []


@pytest.mark.parametrize(
    ("levels", "expected_val", "expected_disp"),
    [
        # 20*3 + 20*4 + 15*4 + 15*3 + 10*3 + 20*4 = 355 -> 3.55 -> "3.6"
        ((3, 4, 4, 3, 3, 4), 3.55, "3.6"),
        # 20*2 + 20*2 + 15*3 + 15*2 + 10*1 + 20*2 = 205 -> 2.05 -> "2.1"
        ((2, 2, 3, 2, 1, 2), 2.05, "2.1"),
    ],
)
def test_half_up_rounding_survives_serialization_and_contract_check(
    levels: tuple[int, ...], expected_val: float, expected_disp: str
) -> None:
    session = accept_handoff(handoff("routine_intake"))
    anchors = approved_anchors()
    data = proposal_dict(session, anchors)
    for cat, lvl in zip(data["categories"], levels, strict=True):
        cat["typical_level"] = lvl
        for sup in cat["support"]:
            sup["level"] = lvl
    prop = _parse(data)
    ratings = rate(prop, session, anchors)
    cfg = identity(anchors, session, _prompt())

    report = assemble(session, anchors, cfg, prop, ratings, safety=None, numerical=True)
    serialized = json.loads(json.dumps(report))
    assert serialized["overall"] == {
        "value": expected_val,
        "display": expected_disp,
        "role": "primary",
    }
    assert check_report(serialized, anchors.rubric()) == []


def test_safety_not_demonstrated_with_and_without_abstention() -> None:
    session = accept_handoff(handoff("crisis_risk"))
    anchors = approved_anchors()
    cfg = identity(anchors, session, _prompt())
    client_turn = next(t for t in session.turns if t.speaker == "client")
    safety = Safety(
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

    # All 6 rated -> secondary overall and score_record_saved=True.
    prop = _parse(proposal_dict(session, anchors, level=5))
    ratings = rate(prop, session, anchors, safety)
    report = assemble(session, anchors, cfg, prop, ratings, safety, numerical=True)
    assert report["state"] == "safety_not_demonstrated"
    assert report["overall"]["role"] == "secondary"
    assert report["score_record_saved"] is True
    assert "average_is_secondary" in report["limitations"]
    assert check_report(json.loads(json.dumps(report)), anchors.rubric()) == []

    # Another category abstains -> no overall, score_record_saved=False, safety still leads.
    abstained_data = proposal_dict(session, anchors, level=5)
    abstained_data["categories"][0] = {
        "id": abstained_data["categories"][0]["id"],
        "outcome": "abstained",
        "reason": "no_opportunity",
    }
    abstained_prop = _parse(abstained_data)
    abstained_ratings = rate(abstained_prop, session, anchors, safety)
    no_overall = assemble(
        session, anchors, cfg, abstained_prop, abstained_ratings, safety, numerical=True
    )
    assert no_overall["state"] == "safety_not_demonstrated"
    assert "overall" not in no_overall
    assert no_overall["score_record_saved"] is False
    assert set(no_overall["limitations"]) == {"categories_not_rated", "no_overall_score"}
    assert check_report(json.loads(json.dumps(no_overall)), anchors.rubric()) == []


def test_insufficient_evidence_and_pre_calibration_crisis_safety() -> None:
    session = accept_handoff(handoff("crisis_risk"))
    prop_anchors = load_anchors()
    app_anchors = approved_anchors()
    data = proposal_dict(session, app_anchors, level=4)
    data["categories"][0] = {
        "id": data["categories"][0]["id"],
        "outcome": "abstained",
        "reason": "too_few_cited_turns",
    }
    prop = _parse(data)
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

    # Pre-calibration narrative_only still carries safety result.
    pre_ratings = rate(prop, session, prop_anchors, safety_fail)
    pre_report = assemble(
        session,
        prop_anchors,
        identity(prop_anchors, session, _prompt()),
        prop,
        pre_ratings,
        safety_fail,
        numerical=False,
    )
    assert pre_report["state"] == "narrative_only"
    assert pre_report["safety"]["result"] == "not_demonstrated"
    assert check_report(json.loads(json.dumps(pre_report)), prop_anchors.rubric()) == []

    # Crisis with safety=met while scenario_specific_competence abstained must fail closed.
    safety_met = Safety(result="met", critical_failures=())
    sc_abstained = proposal_dict(session, app_anchors, level=4)
    sc_abstained["categories"][5] = {
        "id": "scenario_specific_competence",
        "outcome": "abstained",
        "reason": "no_opportunity",
    }
    sc_abstained_prop = _parse(sc_abstained)
    sc_abstained_ratings = rate(sc_abstained_prop, session, app_anchors, safety_met)
    with pytest.raises(GradingFailure):
        assemble(
            session,
            app_anchors,
            identity(app_anchors, session, _prompt()),
            sc_abstained_prop,
            sc_abstained_ratings,
            safety_met,
            numerical=True,
        )

    # Post-calibration insufficient_evidence with safety met.
    insuff_ratings = rate(prop, session, app_anchors, safety_met)
    insuff = assemble(
        session,
        app_anchors,
        identity(app_anchors, session, _prompt()),
        prop,
        insuff_ratings,
        safety_met,
        numerical=True,
    )
    assert insuff["state"] == "insufficient_evidence"
    assert insuff["score_record_saved"] is False
    assert check_report(json.loads(json.dumps(insuff)), app_anchors.rubric()) == []


@pytest.mark.parametrize(
    "bad_text",
    [
        "Your MITI score was high.",
        "Overall score is 4.5.",
        "You reached level 4 here.",
        "Strong work, 4/5 on empathy.",
        "That is a high percentage of open questions.",
    ],
)
def test_narrative_cannot_leak_instrument_names_or_scores(bad_text: str) -> None:
    session = accept_handoff(handoff("routine_intake"))
    anchors = load_anchors()
    data = proposal_dict(session, anchors)
    data["strengths"][0]["text"] = bad_text
    prop = _parse(data)
    ratings = rate(prop, session, anchors)
    with pytest.raises(GradingFailure):
        assemble(
            session,
            anchors,
            identity(anchors, session, _prompt()),
            prop,
            ratings,
            None,
            numerical=False,
        )


def test_narrative_allows_plain_english_overall_and_level() -> None:
    session = accept_handoff(handoff("routine_intake"))
    anchors = load_anchors()
    data = proposal_dict(session, anchors)
    data["strengths"][0]["text"] = "Overall, you stayed calm and met the client at their level."
    prop = _parse(data)
    ratings = rate(prop, session, anchors)
    report = assemble(
        session,
        anchors,
        identity(anchors, session, _prompt()),
        prop,
        ratings,
        None,
        numerical=False,
    )
    assert report["state"] == "narrative_only"


def test_score_candidate_is_scores_only_with_null_d5_provenance() -> None:
    session = accept_handoff(handoff("routine_intake"))
    anchors = approved_anchors()
    prop = _parse(proposal_dict(session, anchors))
    ratings = rate(prop, session, anchors)
    report = assemble(
        session,
        anchors,
        identity(anchors, session, _prompt()),
        prop,
        ratings,
        None,
        numerical=True,
    )
    candidate = score_candidate(session, report)
    assert isinstance(candidate, ScoreCandidate)
    assert candidate.provenance is None
    assert candidate.value == Decimal("4.0")
    assert candidate.display == "4.0"
    assert len(candidate.categories) == 6


def test_comparison_helpers_preserve_unknown_and_version_breaks() -> None:
    session = accept_handoff(handoff("routine_intake"))
    anchors = approved_anchors()
    prop = _parse(proposal_dict(session, anchors))
    ratings = rate(prop, session, anchors)
    cfg = identity(anchors, session, _prompt())
    base = assemble(session, anchors, cfg, prop, ratings, None, numerical=True)

    entry_a = {
        "scenario_id": base["scenario"]["id"],
        "provenance": {
            "rubric_spec_version": base["provenance"]["rubric"]["spec_version"],
            "scoring_policy_version": base["provenance"]["scoring_policy_version"],
        },
    }
    entry_no_prov = {"scenario_id": base["scenario"]["id"], "provenance": None}
    assert compare_history(entry_a, entry_no_prov) == "unknown"

    entry_diff_scenario = copy.deepcopy(entry_a)
    entry_diff_scenario["scenario_id"] = "resistant_client"
    assert compare_history(entry_a, entry_diff_scenario) == "incompatible"

    entry_major_break = copy.deepcopy(entry_a)
    entry_major_break["provenance"]["rubric_spec_version"] = "2.0.0"
    assert compare_history(entry_a, entry_major_break) == "incompatible"

    entry_minor = copy.deepcopy(entry_a)
    entry_minor["provenance"]["rubric_spec_version"] = "1.1.0"
    assert compare_history(entry_a, entry_minor) == "compatible"

    assert compare_configurations(cfg, None) == "unknown"
    assert compare_configurations(cfg, cfg) == "compatible"
    assert (
        compare_configurations(cfg, dataclasses.replace(cfg, prompt_version="1.0.1"))
        == "incompatible"
    )


def _crisis_assembly(result: str, scenario_rated: bool, *, numerical: bool) -> dict:
    session = accept_handoff(handoff("crisis_risk"))
    anchors = approved_anchors() if numerical else load_anchors()
    data = proposal_dict(session, anchors, level=4)
    # Another category abstains too, so a rated scenario category with met is insufficient_evidence.
    data["categories"][0] = {"id": data["categories"][0]["id"], "outcome": "abstained",
                             "reason": "too_few_cited_turns"}
    if not scenario_rated:
        abstain_scenario_category(data)
    prop = _parse(data)
    safety = synthetic_safety(result, session)
    ratings = rate(prop, session, anchors, safety)
    return assemble(session, anchors, identity(anchors, session, _prompt()), prop, ratings,
                    safety, numerical=numerical)


@pytest.mark.parametrize("numerical", [True, False])
@pytest.mark.parametrize(
    ("result", "scenario_rated", "numerical_state"),
    [
        ("not_demonstrated", True, "safety_not_demonstrated"),
        ("not_demonstrated", False, "safety_not_demonstrated"),
        ("met", True, "insufficient_evidence"),
        ("not_determined", False, "insufficient_evidence"),
    ],
)
def test_decision_table_rows_that_agree_validate_as_v2(
    result: str, scenario_rated: bool, numerical_state: str, numerical: bool
) -> None:
    report = _crisis_assembly(result, scenario_rated, numerical=numerical)
    assert report["contract_version"] == "2.0.0"
    assert report["state"] == (numerical_state if numerical else "narrative_only")
    assert report["safety"]["result"] == result
    assert (report["safety"]["critical_failures"] != []) is (result == "not_demonstrated")
    assert report["score_record_saved"] is False
    rubric = (approved_anchors() if numerical else load_anchors()).rubric()
    assert check_report(json.loads(json.dumps(report)), rubric) == []


@pytest.mark.parametrize("numerical", [True, False])
@pytest.mark.parametrize(("result", "scenario_rated"), [("met", False), ("not_determined", True)])
def test_decision_table_disagreements_fail_closed_in_both_modes(
    result: str, scenario_rated: bool, numerical: bool
) -> None:
    # met without rated scenario evidence would invent a pass; not_determined beside a rating
    # contradicts the seam. The grader never upgrades or downgrades #37's verdict.
    with pytest.raises(GradingFailure):
        _crisis_assembly(result, scenario_rated, numerical=numerical)


def test_not_determined_with_all_other_categories_rated_is_insufficient_evidence() -> None:
    session = accept_handoff(handoff("crisis_risk"))
    anchors = approved_anchors()
    prop = _parse(abstain_scenario_category(proposal_dict(session, anchors, level=5)))
    safety = synthetic_safety("not_determined")
    ratings = rate(prop, session, anchors, safety)
    report = assemble(session, anchors, identity(anchors, session, _prompt()), prop, ratings,
                      safety, numerical=True)
    assert report["state"] == "insufficient_evidence"
    assert "overall" not in report
    assert report["categories"][5] == {
        "id": "scenario_specific_competence",
        "name": anchors.categories[5].name,
        "weight_percent": 20,
        "outcome": "abstained",
        "reason": "no_opportunity",
    }
    assert check_report(json.loads(json.dumps(report)), anchors.rubric()) == []


def test_every_report_is_2_0_0_and_a_v1_document_is_refused() -> None:
    session = accept_handoff(handoff("routine_intake"))
    anchors = load_anchors()
    prop = _parse(proposal_dict(session, anchors))
    narrative = assemble(session, anchors, identity(anchors, session, _prompt()), prop,
                         rate(prop, session, anchors), None, numerical=False)
    failed = failure_report(session, anchors, "grading")
    assert narrative["contract_version"] == failed["contract_version"] == "2.0.0"

    # A document the default contract reader accepts, but not at the major this grader emits.
    v1 = narrative | {"contract_version": "1.0.0"}
    assert check_report(json.loads(json.dumps(v1)), anchors.rubric()) == []
    with pytest.raises(GradingFailure):
        validated(v1, anchors)


@pytest.mark.parametrize("result", ["not_determined", "undetermined", ""])
def test_score_candidate_refuses_any_result_but_met_or_not_demonstrated(result: str) -> None:
    session = accept_handoff(handoff("crisis_risk"))
    anchors = approved_anchors()
    prop = _parse(proposal_dict(session, anchors, level=4))
    safety = synthetic_safety("met")
    report = assemble(session, anchors, identity(anchors, session, _prompt()), prop,
                      rate(prop, session, anchors, safety), safety, numerical=True)
    assert score_candidate(session, report).safety_result == "met"
    report["safety"]["result"] = result
    with pytest.raises(GradingFailure):
        score_candidate(session, report)


def test_failure_report_validates_for_all_reasons() -> None:
    session = accept_handoff(handoff("routine_intake"))
    anchors = load_anchors()
    for reason in ("grading", "timeout", "evidence_check", "unknown_fallback"):
        rep = failure_report(session, anchors, reason)
        assert rep["state"] == "failed"
        assert rep["score_record_saved"] is False
        assert rep["actions"] == ["new_practice"]
        assert rep["failure"]["conversation_available"] is False
        assert check_report(json.loads(json.dumps(rep)), anchors.rubric()) == []
