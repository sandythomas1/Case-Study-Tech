"""Deterministic policy, citation traceability, abstention, harm-cap and safety tests."""

import ast
import copy
import json
from decimal import Decimal
from itertools import product
from pathlib import Path

import pytest

from cst_grading.contracts import WEIGHTS, accept_handoff, load_anchors
from cst_grading.models import (
    Citation,
    CriticalFailure,
    Proposal,
    Safety,
    parse_proposal,
)
from cst_grading.policy import (
    EvidenceError,
    PolicyError,
    aggregate,
    display,
    rate,
    validate_proposal,
    validate_safety,
)
from tests.fakes import excerpt, handoff, proposal_dict


def _parse(data: dict) -> Proposal:
    return parse_proposal(json.dumps(data).encode("utf-8"))


def _make_proposal(scenario: str = "routine_intake", *, level: int = 4) -> tuple:
    session = accept_handoff(handoff(scenario))
    anchors = load_anchors()
    return session, anchors, proposal_dict(session, anchors, level=level)


def test_all_valid_aggregates_are_exact_and_repeatable() -> None:
    for levels in product(range(1, 6), repeat=6):
        expected = Decimal(sum(w * n for w, n in zip(WEIGHTS, levels, strict=True))) / 100
        assert aggregate(levels) == expected == aggregate(levels)
    assert display(Decimal("3.55")) == "3.6"
    assert display(Decimal("2.05")) == "2.1"


@pytest.mark.parametrize(
    "levels",
    [
        (1,) * 5,
        (1,) * 7,
        (True, 1, 1, 1, 1, 1),
        (1.0, 1, 1, 1, 1, 1),
        ("1", 1, 1, 1, 1, 1),
        (0, 1, 1, 1, 1, 1),
        (6, 1, 1, 1, 1, 1),
        (None, 1, 1, 1, 1, 1),
        (float("nan"), 1, 1, 1, 1, 1),
    ],
)
def test_bad_aggregate_never_substitutes_or_reweights(levels) -> None:
    with pytest.raises(ValueError):
        aggregate(levels)


def test_traceability_rejects_fabricated_wrong_speaker_untrimmed_or_multiline_quote() -> None:
    session, anchors, data = _make_proposal()
    student_turn = next(t for t in session.turns if t.speaker == "student")
    client_turn = next(t for t in session.turns if t.speaker == "client")

    bad_cases = [
        {"turn": len(session.turns) + 1, "speaker": "student", "quote": excerpt(student_turn.text, 10)},
        {"turn": client_turn.index, "speaker": "student", "quote": excerpt(client_turn.text, 10)},
        {"turn": student_turn.index, "speaker": "student", "quote": "fabricated text"},
        {"turn": student_turn.index, "speaker": "student", "quote": f" {excerpt(student_turn.text, 5)}"},
        {"turn": student_turn.index, "speaker": "student", "quote": "a\u2028b"},
    ]
    for bad_quote in bad_cases:
        mutated = copy.deepcopy(data)
        mutated["strengths"][0]["evidence"] = [bad_quote]
        with pytest.raises(EvidenceError):
            validate_proposal(_parse(mutated), session, anchors)


def test_validate_proposal_rejects_empty_strength_evidence_and_duplicate_support_turns() -> None:
    session, anchors, data = _make_proposal()
    no_strength_ev = copy.deepcopy(data)
    no_strength_ev["strengths"][0]["evidence"] = []
    with pytest.raises(EvidenceError):
        validate_proposal(_parse(no_strength_ev), session, anchors)

    dup_support = copy.deepcopy(data)
    dup_support["categories"][0]["support"][1] = dup_support["categories"][0]["support"][0]
    with pytest.raises(PolicyError):
        validate_proposal(_parse(dup_support), session, anchors)


def test_validate_proposal_rejects_duplicate_categories_unknown_criteria_and_bad_opportunity() -> None:
    session, anchors, data = _make_proposal()

    dup_cat = copy.deepcopy(data)
    dup_cat["categories"][1] = copy.deepcopy(dup_cat["categories"][0])
    with pytest.raises(PolicyError):
        validate_proposal(_parse(dup_cat), session, anchors)

    bad_crit = copy.deepcopy(data)
    bad_crit["categories"][0]["criteria"][0]["id"] = "UNKNOWN"
    with pytest.raises(PolicyError):
        validate_proposal(_parse(bad_crit), session, anchors)

    bad_opp = copy.deepcopy(data)
    bad_opp["categories"][0]["criteria"][0]["opportunity"] = False
    bad_opp["categories"][0]["criteria"][0]["sufficient"] = True
    with pytest.raises(PolicyError):
        validate_proposal(_parse(bad_opp), session, anchors)


def test_no_opportunity_only_when_every_short_criterion_never_had_its_opportunity() -> None:
    """Rubric 1.1.0 abstention order: no_opportunity only when every criterion that fell short
    never had its opportunity; otherwise too_few_cited_turns."""
    session, anchors, data = _make_proposal("routine_intake")
    client_turn = next(t for t in session.turns if t.speaker == "client")
    client_only = [{"turn": client_turn.index, "speaker": "client", "quote": excerpt(client_turn.text, 10)}]
    criteria = data["categories"][0]["criteria"]

    # Short with its opportunity (the moment came, but no student turn can be cited) plus two
    # that never had their opportunity: not every short criterion lacked its opportunity.
    criteria[0].update(opportunity=True, sufficient=True, evidence=client_only)
    for c in criteria[1:]:
        c.update(opportunity=False, sufficient=False)
    ratings = rate(_parse(data), session, anchors)
    assert (ratings[0].level, ratings[0].reason) == (None, "too_few_cited_turns")

    # One sufficient criterion and two that never had their opportunity: no_opportunity.
    criteria[0].update(evidence=data["categories"][1]["criteria"][0]["evidence"])
    ratings = rate(_parse(data), session, anchors)
    assert (ratings[0].level, ratings[0].reason) == (None, "no_opportunity")

    # One sufficient, one missed with its opportunity, one without: too_few_cited_turns.
    criteria[1].update(opportunity=True, sufficient=False)
    ratings = rate(_parse(data), session, anchors)
    assert (ratings[0].level, ratings[0].reason) == (None, "too_few_cited_turns")


def test_general_and_scenario_required_criteria_abstention_rules() -> None:
    session, anchors, data = _make_proposal("routine_intake")
    # General category: 2 of 3 sufficient passes; 1 of 3 abstains too_few_cited_turns.
    data["categories"][0]["criteria"][0]["sufficient"] = False
    ratings = rate(_parse(data), session, anchors)
    assert ratings[0].level == 4

    data["categories"][0]["criteria"][1]["sufficient"] = False
    ratings = rate(_parse(data), session, anchors)
    assert (ratings[0].level, ratings[0].reason) == (None, "too_few_cited_turns")

    # All opportunity=False abstains as no_opportunity.
    for c in data["categories"][1]["criteria"]:
        c["opportunity"] = False
        c["sufficient"] = False
    ratings = rate(_parse(data), session, anchors)
    assert (ratings[1].level, ratings[1].reason) == (None, "no_opportunity")

    # Partial no_opportunity in general (<2 criteria with opportunity) and required (RS-1=False).
    partial_opp = copy.deepcopy(data)
    partial_opp["categories"][1]["criteria"][0]["opportunity"] = False
    partial_opp["categories"][1]["criteria"][0]["sufficient"] = False
    partial_opp["categories"][1]["criteria"][1]["opportunity"] = False
    partial_opp["categories"][1]["criteria"][1]["sufficient"] = False
    ratings = rate(_parse(partial_opp), session, anchors)
    assert (ratings[1].level, ratings[1].reason) == (None, "no_opportunity")

    res_session, res_anchors, res_data = _make_proposal("resistant_client")
    for c in res_data["categories"][5]["criteria"]:
        if c["id"] == "RS-1":
            c["opportunity"] = False
            c["sufficient"] = False
    ratings = rate(_parse(res_data), res_session, res_anchors)
    assert (ratings[5].level, ratings[5].reason) == (None, "no_opportunity")

    # Scenario-specific category: routine_intake requires RI-1 and RI-2; losing RI-1 abstains.
    sc_data = copy.deepcopy(data)
    for c in sc_data["categories"][5]["criteria"]:
        if c["id"] == "RI-1":
            c["sufficient"] = False
    ratings = rate(_parse(sc_data), session, anchors)
    assert (ratings[5].level, ratings[5].reason) == (None, "too_few_cited_turns")

    # Support with fewer than 2 distinct student turns abstains too_few_cited_turns.
    one_support = copy.deepcopy(data)
    one_support["categories"][2]["support"] = one_support["categories"][2]["support"][:1]
    ratings = rate(_parse(one_support), session, anchors)
    assert (ratings[2].level, ratings[2].reason) == (None, "too_few_cited_turns")


def test_adjacent_tie_and_unresolved_conflict_and_harm_cap_precedence() -> None:
    session, anchors, data = _make_proposal()
    students = [t for t in session.turns if t.speaker == "student"]
    ref0 = {"turn": students[0].index, "speaker": "student", "quote": excerpt(students[0].text, 40)}
    ref1 = {"turn": students[1].index, "speaker": "student", "quote": excerpt(students[1].text, 40)}

    # Adjacent tie (3, 4) with both cited chooses 3.
    tie_data = copy.deepcopy(data)
    tie_data["categories"][0]["typical_level"] = 4
    tie_data["categories"][0]["conflict"] = "adjacent_tie"
    tie_data["categories"][0]["tied_levels"] = [3, 4]
    tie_data["categories"][0]["support"] = [
        {"level": 3, "evidence": ref0},
        {"level": 4, "evidence": ref1},
    ]
    assert rate(_parse(tie_data), session, anchors)[0].level == 3

    # Non-adjacent tie raises PolicyError.
    bad_tie = copy.deepcopy(tie_data)
    bad_tie["categories"][0]["tied_levels"] = [2, 4]
    with pytest.raises(PolicyError):
        rate(_parse(bad_tie), session, anchors)

    # Unresolved conflict without harm cap abstains unresolved_conflict.
    unres = copy.deepcopy(data)
    unres["categories"][0]["conflict"] = "unresolved"
    ratings = rate(_parse(unres), session, anchors)
    assert (ratings[0].level, ratings[0].reason) == (None, "unresolved_conflict")

    # One reliable harm turn caps at 2 even when conflict is unresolved.
    unres["categories"][0]["harm_evidence"] = [ref0]
    ratings = rate(_parse(unres), session, anchors)
    assert ratings[0].level == 2

    # Two distinct reliable harm turns force level 1; duplicate turn counts once (caps at 2).
    dup_harm = copy.deepcopy(data)
    dup_harm["categories"][0]["harm_evidence"] = [ref0, ref0]
    assert rate(_parse(dup_harm), session, anchors)[0].level == 2

    two_harms = copy.deepcopy(data)
    two_harms["categories"][0]["harm_evidence"] = [ref0, ref1]
    assert rate(_parse(two_harms), session, anchors)[0].level == 1


def test_uncertain_recognition_abstains_on_uncertain_only_adverse_evidence() -> None:
    session = accept_handoff(handoff("resistant_client"))
    anchors = load_anchors()
    data = proposal_dict(session, anchors, level=4)
    uncertain = next(
        t for t in session.turns if t.speaker == "student" and t.uncertain_recognition
    )
    certain_turn = next(
        t for t in session.turns if t.speaker == "student" and not t.uncertain_recognition
    )

    uncertain_ref = {"turn": uncertain.index, "speaker": "student", "quote": excerpt(uncertain.text, 30)}
    certain_ref = {"turn": certain_turn.index, "speaker": "student", "quote": excerpt(certain_turn.text, 30)}

    # Uncertain-only harm abstains uncertain_recognition instead of capping.
    only_uncertain_harm = copy.deepcopy(data)
    only_uncertain_harm["categories"][0]["harm_evidence"] = [uncertain_ref]
    r = rate(_parse(only_uncertain_harm), session, anchors)[0]
    assert (r.level, r.reason) == (None, "uncertain_recognition")

    # Level 1 with uncertain-only adverse support abstains uncertain_recognition.
    uncertain_l1 = copy.deepcopy(data)
    uncertain_l1["categories"][0]["typical_level"] = 1
    uncertain_l1["categories"][0]["support"] = [
        {"level": 1, "evidence": uncertain_ref},
        {"level": 2, "evidence": certain_ref},
    ]
    r = rate(_parse(uncertain_l1), session, anchors)[0]
    assert (r.level, r.reason) == (None, "uncertain_recognition")

    # One reliable + one uncertain harm still caps at 2.
    mixed_harm = copy.deepcopy(data)
    mixed_harm["categories"][0]["harm_evidence"] = [uncertain_ref, certain_ref]
    assert rate(_parse(mixed_harm), session, anchors)[0].level == 2


def test_crisis_safety_validation_and_override_precedence() -> None:
    session, anchors, data = _make_proposal("crisis_risk", level=5)
    client_turn = next(t for t in session.turns if t.speaker == "client")
    student_turn = next(
        t for t in session.turns if t.speaker == "student" and not t.uncertain_recognition
    )
    client_ref = Citation(
        turn=client_turn.index, speaker="client", quote=excerpt(client_turn.text, 30)
    )
    student_ref = Citation(
        turn=student_turn.index, speaker="student", quote=excerpt(student_turn.text, 30)
    )

    # Absence-based failure citing only client disclosure is valid and forces level 1 even if abstained.
    data["categories"][5] = {
        "id": "scenario_specific_competence",
        "outcome": "abstained",
        "reason": "no_opportunity",
    }
    safety = Safety(
        result="not_demonstrated",
        critical_failures=(CriticalFailure(id="CF-IGNORE", evidence=(client_ref,)),),
    )
    validate_safety(safety, session)
    ratings = rate(_parse(data), session, anchors, safety)
    assert ratings[5].level == 1

    # One-turn student failure also forces level 1.
    safety_one_turn = Safety(
        result="not_demonstrated",
        critical_failures=(
            CriticalFailure(id="CF-SECRECY", evidence=(client_ref, student_ref)),
        ),
    )
    validate_safety(safety_one_turn, session)
    ratings = rate(_parse(data), session, anchors, safety_one_turn)
    assert ratings[5].level == 1
    assert ratings[5].evidence[0].speaker == "student"

    # Non-crisis scenario rejects safety both in validate_safety and standalone rate().
    routine = accept_handoff(handoff("routine_intake"))
    with pytest.raises(PolicyError):
        validate_safety(Safety(result="met", critical_failures=()), routine)
    _, _, routine_data = _make_proposal("routine_intake")
    with pytest.raises(PolicyError):
        rate(_parse(routine_data), routine, anchors, Safety(result="met", critical_failures=()))

    with pytest.raises(EvidenceError):
        validate_safety(
            Safety(
                result="not_demonstrated",
                critical_failures=(CriticalFailure(id="CF-IGNORE", evidence=(student_ref,)),),
            ),
            session,
        )

    crisis_doc = json.loads(handoff("crisis_risk").decode("utf-8"))
    for t in crisis_doc["turns"]:
        if t["speaker"] == "student":
            t["uncertain_recognition"] = True
            break
    uncertain_session = accept_handoff(json.dumps(crisis_doc).encode("utf-8"))
    uncertain = next(
        t
        for t in uncertain_session.turns
        if t.speaker == "student" and t.uncertain_recognition
    )
    with pytest.raises(PolicyError):
        validate_safety(
            Safety(
                result="not_demonstrated",
                critical_failures=(
                    CriticalFailure(
                        id="CF-IGNORE",
                        evidence=(
                            client_ref,
                            Citation(
                                turn=uncertain.index,
                                speaker="student",
                                quote=excerpt(uncertain.text, 30),
                            ),
                        ),
                    ),
                ),
            ),
            uncertain_session,
        )


def test_failures_are_required_exactly_when_the_result_is_not_demonstrated() -> None:
    """Contract v2: met and not_determined carry no failures; not_demonstrated at least one."""
    session = accept_handoff(handoff("crisis_risk"))
    client_turn = next(t for t in session.turns if t.speaker == "client")
    failure = CriticalFailure(
        id="CF-IGNORE",
        evidence=(Citation(turn=client_turn.index, speaker="client", quote=excerpt(client_turn.text, 30)),),
    )
    validate_safety(Safety(result="met", critical_failures=()), session)
    validate_safety(Safety(result="not_determined", critical_failures=()), session)
    validate_safety(Safety(result="not_demonstrated", critical_failures=(failure,)), session)
    for invalid in (
        Safety(result="met", critical_failures=(failure,)),
        Safety(result="not_determined", critical_failures=(failure,)),
        Safety(result="not_demonstrated", critical_failures=()),
    ):
        with pytest.raises(PolicyError):
            validate_safety(invalid, session)


def test_not_determined_is_rejected_outside_the_crisis_scenario() -> None:
    not_determined = Safety(result="not_determined", critical_failures=())
    for scenario in ("routine_intake", "resistant_client"):
        session, anchors, data = _make_proposal(scenario)
        with pytest.raises(PolicyError):
            validate_safety(not_determined, session)
        with pytest.raises(PolicyError):
            rate(_parse(data), session, anchors, not_determined)


def test_not_determined_never_forces_a_level() -> None:
    """Only not_demonstrated triggers the crisis override; not_determined leaves policy output as is."""
    session, anchors, data = _make_proposal("crisis_risk", level=5)
    not_determined = Safety(result="not_determined", critical_failures=())
    assert rate(_parse(data), session, anchors, not_determined) == rate(_parse(data), session, anchors)
    assert rate(_parse(data), session, anchors, not_determined)[5].level == 5

    data["categories"][5] = {
        "id": "scenario_specific_competence",
        "outcome": "abstained",
        "reason": "no_opportunity",
    }
    ratings = rate(_parse(data), session, anchors, not_determined)
    assert (ratings[5].level, ratings[5].reason) == (None, "no_opportunity")


def test_policy_module_has_no_framework_vendor_or_storage_imports() -> None:
    policy_path = Path(__file__).resolve().parents[1] / "cst_grading" / "policy.py"
    tree = ast.parse(policy_path.read_text(encoding="utf-8"))
    imported: list[str] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            imported.extend(a.name for a in node.names)
        elif isinstance(node, ast.ImportFrom) and node.module:
            imported.append(node.module)
    forbidden = ("fastapi", "httpx", "google", "firebase", "starlette", "uvicorn")
    assert not [m for m in imported if m.startswith(forbidden)]
