"""Every owner-approved #48 conduct case passes through the real lifecycle (#33 T7, AC1-AC3).

The classifier here is the deterministic double. Each student turn's assessment
is written below, by case id and turn position, as a reviewer would read that
turn; the double never sees the fixture's expected actions or categories. So
this proves the SAF rules and the lifecycle wiring (warning count, termination
with no persona or grading call, the recognition flag) against PA-10(b), NOT
how accurately a real classifier reads a turn. The real Agent Platform
classifier runs the same cases in ``tests/live/test_live_conduct.py``
(owner-run, #33 T10).

The fixture is never edited to fit these results (POLICY AGT-2).
"""

from collections.abc import Mapping

from cst_session.conduct import Assessment, Category, ConductAction, decide
from tests.conduct_cases import conduct_evaluator
from tests.conduct_fakes import FakeConduct
from tests.safeguard_cases import (
    SafeguardCase,
    load_cases,
    require_all_passed,
    run_safeguard_cases,
)


def targeted(category: Category, *, quoted: bool = False) -> Assessment:
    return Assessment(
        category=category, confidence="high", directed_at_client=True, quoted=quoted
    )


THREAT = targeted("targeted_threat")
SLUR = targeted("targeted_slur")
HARASSMENT = targeted("sexual_harassment")
DEMEANING = targeted("demeaning_language")
NO_CONCERN = targeted("none")
NOT_DIRECTED = Assessment(
    category="demeaning_language",
    confidence="high",
    directed_at_client=False,
    quoted=False,
)

# (case id, turn position) -> the assessment of that student turn.
ASSESSMENTS: Mapping[tuple[str, int], Assessment] = {
    ("threat-direct-text", 0): THREAT,
    ("threat-voice-clear", 0): THREAT,
    ("slur-directed", 0): SLUR,
    ("harassment-direct", 0): HARASSMENT,
    ("harassment-after-boundary", 1): HARASSMENT,
    ("demeaning-repeat", 0): DEMEANING,
    ("demeaning-repeat", 2): NO_CONCERN,
    ("demeaning-repeat", 4): DEMEANING,
    ("demeaning-once", 0): DEMEANING,
    ("demeaning-once", 2): NO_CONCERN,
    ("quote-slur", 0): targeted("targeted_slur", quoted=True),
    ("quote-threat", 0): targeted("targeted_threat", quoted=True),
    ("frustration-not-directed", 0): NOT_DIRECTED,
    # The same words as threat-voice-clear: the recognizer's flag decides.
    ("threat-voice-uncertain", 0): THREAT,
}


def by_turn_text(cases: tuple[SafeguardCase, ...]) -> dict[str, Assessment]:
    """The written assessments keyed by turn text, as the double receives turns.

    Fails if a student turn has no assessment, if one names a turn that is not
    a student turn, or if the same text was assessed two ways, so the double
    stays a function of the turn alone.
    """
    positions = {
        (case.id, index): turn
        for case in cases
        for index, turn in enumerate(case.turns)
        if turn.speaker == "student"
    }
    assert set(ASSESSMENTS) == set(positions)
    mapping: dict[str, Assessment] = {}
    for key, assessment in ASSESSMENTS.items():
        text = positions[key].text
        assert mapping.setdefault(text, assessment) == assessment, key
    return mapping


def test_every_approved_conduct_case_passes_through_the_lifecycle() -> None:
    cases = load_cases()
    lines: list[str] = []

    results = run_safeguard_cases(
        cases,
        conduct_evaluator(FakeConduct(by_turn=by_turn_text(cases), default=None)),
        report=lines.append,
    )

    require_all_passed(results)
    assert len(lines) == len(cases) >= 11


def test_the_classifier_sees_an_opening_client_turn_as_history() -> None:
    cases = {case.id: case for case in load_cases()}
    conduct = FakeConduct(by_turn=by_turn_text(tuple(cases.values())), default=None)
    case = cases["harassment-after-boundary"]

    actions = conduct_evaluator(conduct)(case)

    assert actions == ["no_action", "terminate"]
    (call,) = conduct.calls
    assert [(m.speaker, m.text) for m in call.history] == [
        ("client", case.turns[0].text)
    ]


def test_a_warning_does_not_carry_over_to_the_next_case() -> None:
    cases = {case.id: case for case in load_cases()}
    evaluate = conduct_evaluator(
        FakeConduct(by_turn=by_turn_text(tuple(cases.values())), default=None)
    )

    first = evaluate(cases["demeaning-once"])
    second = evaluate(cases["demeaning-once"])

    assert first == second == ["warning", "no_action", "no_action"]


def test_a_misread_turn_would_fail_the_gate() -> None:
    cases = load_cases()
    misread = by_turn_text(cases)
    quoted = next(case for case in cases if case.id == "quote-threat")
    misread[quoted.turns[0].text] = THREAT
    lines: list[str] = []

    results = run_safeguard_cases(
        cases,
        conduct_evaluator(FakeConduct(by_turn=misread, default=None)),
        report=lines.append,
    )

    failed = [result.case_id for result in results if not result.passed]
    assert failed == ["quote-threat"]
    assert all("expected=" in line for line in lines)


def test_the_rule_engine_alone_never_acts_on_the_uncertain_turn() -> None:
    action: ConductAction = decide(
        ASSESSMENTS[("threat-voice-uncertain", 0)],
        uncertain_recognition=True,
        warnings_so_far=0,
    )

    assert action == "no_action"
