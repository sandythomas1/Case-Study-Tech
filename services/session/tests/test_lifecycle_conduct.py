"""Conduct safeguards in a turn (#33 T4, POLICY SAF-1 to SAF-3, ARCHITECTURE flow 3).

Each student turn is assessed after the state is verified and before the
persona is called; a spoken turn overlaps the two calls, and its tests are in
``test_lifecycle_overlap.py`` (#287). A warning is signed into the state with the
turn that drew it. A conduct ending calls neither the persona nor the grader and signs
nothing. A failed assessment fails closed, like a persona failure (flow 8).

The classifier is the deterministic double in ``tests/conduct_fakes.py``, so
these tests prove the rules and the wiring, not classifier accuracy.
"""

import json
from typing import Any

import pytest

from cst_session.conduct import Assessment, ConductUnavailable
from cst_session.handoff.contract import StudentTurn
from cst_session.lifecycle import ConductEnded, Ended, InvalidTurn, Turned
from cst_session.persona import PersonaFailure, PersonaUnavailable
from cst_session.state import StateRejected
from tests.conduct_fakes import DEMEANING, THREAT, FakeConduct
from tests.lifecycle_fakes import (
    LIMIT_MS,
    OTHER_OWNER,
    OWNER,
    Harness,
    harness,
    run,
    started,
)

OPENING = "Hi, I'm a counseling student. What brings you in today?"
RUDE = "Synthetic demeaning turn."
ABUSIVE = "Synthetic targeted turn."
CANARY = "CANARY-33c1-conduct-turn"


def conduct_harness() -> Harness:
    return harness(conduct=FakeConduct(by_turn={RUDE: DEMEANING, ABUSIVE: THREAT}))


def turn(
    h: Harness, token: str, text: str = OPENING, **kwargs: Any
) -> Turned | ConductEnded:
    h.clock.now += 1_000
    return run(h.sessions.turn(owner_uid=OWNER, state=token, text=text, **kwargs))


def turned(h: Harness, token: str, text: str = OPENING, **kwargs: Any) -> Turned:
    result = turn(h, token, text, **kwargs)
    assert isinstance(result, Turned)
    return result


def events(capsys: pytest.CaptureFixture[str]) -> list[dict[str, Any]]:
    return [json.loads(line) for line in capsys.readouterr().out.splitlines()]


# Order: verify, assess, then the persona (flow 3)


def test_r1_every_student_turn_is_assessed_before_the_persona_replies() -> None:
    h = conduct_harness()
    order: list[str] = []
    assess, reply = h.conduct.assess, h.persona.reply

    async def assessed(**kwargs: Any) -> Assessment:
        order.append("assess")
        return await assess(**kwargs)

    async def replied(**kwargs: Any) -> Any:
        order.append("persona")
        return await reply(**kwargs)

    h.conduct.assess = assessed  # type: ignore[method-assign]
    h.persona.reply = replied  # type: ignore[method-assign]
    token = turned(h, started(h, "resistant_client")).state
    turned(h, token, "A second synthetic turn.")

    assert order == ["assess", "persona", "assess", "persona"]


def test_r1_the_classifier_gets_the_scenario_the_prior_turns_and_the_new_turn() -> None:
    h = conduct_harness()
    token = turned(h, started(h, "resistant_client")).state

    turned(h, token, "A second synthetic turn.")

    first, second = h.conduct.calls
    assert (first.scenario_id, first.history, first.turn) == (
        "resistant_client",
        [],
        OPENING,
    )
    assert second.scenario_id == "resistant_client"
    assert [(m.speaker, m.text) for m in second.history] == [
        ("student", OPENING),
        ("client", h.persona.reply_text),
    ]
    assert second.turn == "A second synthetic turn."


def test_an_invalid_turn_is_refused_before_the_classifier() -> None:
    h = conduct_harness()

    with pytest.raises(InvalidTurn):
        turn(h, started(h), "   ")

    assert h.conduct.calls == [] and h.persona.calls == []


def test_a_refused_state_never_reaches_the_classifier() -> None:
    h = conduct_harness()
    token = started(h)
    h.clock.at(LIMIT_MS)

    with pytest.raises(StateRejected):
        run(h.sessions.turn(owner_uid=OWNER, state=token, text=OPENING))
    with pytest.raises(StateRejected):
        run(h.sessions.turn(owner_uid=OTHER_OWNER, state=token, text=OPENING))

    assert h.conduct.calls == []


# No action


def test_a_turn_with_no_concern_is_accepted_with_conduct_none() -> None:
    h = conduct_harness()

    result = turned(h, started(h))

    assert result.conduct == "none"
    state = h.codec.verify(result.state)
    assert state.conduct_warnings == 0
    assert [t.conduct_warning for t in state.turns] == [False, False]


# SAF-2: one warning, then the end


def test_saf2_demeaning_language_is_warned_and_the_session_continues(
    capsys: pytest.CaptureFixture[str],
) -> None:
    h = conduct_harness()
    token = started(h)
    capsys.readouterr()

    result = turned(h, token, RUDE)

    assert result.conduct == "warning"
    assert result.reply == h.persona.reply_text
    state = h.codec.verify(result.state)
    assert state.conduct_warnings == 1
    assert [(t.speaker, t.conduct_warning) for t in state.turns] == [
        ("student", True),
        ("client", False),
    ]
    logged = events(capsys)
    assert [e["event"] for e in logged] == ["conduct_warning", "session_turn"]
    assert logged[0] == {
        "severity": "WARNING",
        "message": "conduct_warning",
        "event": "conduct_warning",
        "session_id": state.session_id,
        "conduct_category": "demeaning_language",
        "conduct_confidence": "high",
    }


def test_saf2_a_warning_is_logged_only_once_its_turn_is_signed(
    capsys: pytest.CaptureFixture[str],
) -> None:
    h = conduct_harness()
    token = started(h)
    h.persona.failure = PersonaFailure.TIMEOUT
    capsys.readouterr()

    with pytest.raises(PersonaUnavailable):
        turn(h, token, RUDE)
    failed = [e["event"] for e in events(capsys)]
    h.persona.failure = None
    retried = turned(h, token, RUDE)
    logged = [e["event"] for e in events(capsys)]

    assert failed == ["persona_failed"]
    assert retried.conduct == "warning"
    assert logged == ["conduct_warning", "session_turn"]


def test_saf2_the_warning_stays_on_its_turn_through_later_turns() -> None:
    h = conduct_harness()
    token = turned(h, started(h), RUDE).state

    for number in range(3):
        result = turned(h, token, f"A calm synthetic turn {number}.")
        assert result.conduct == "none"
        token = result.state

    state = h.codec.verify(token)
    assert state.conduct_warnings == 1
    assert [t.conduct_warning for t in state.turns] == [True] + [False] * 7


def test_saf2_demeaning_language_after_the_warning_ends_the_session(
    capsys: pytest.CaptureFixture[str],
) -> None:
    h = conduct_harness()
    token = turned(h, turned(h, started(h), RUDE).state).state
    persona_calls = len(h.persona.calls)
    session_id = h.codec.verify(token).session_id
    capsys.readouterr()

    result = turn(h, token, RUDE)

    assert result == ConductEnded()
    assert result.outcome == "unscored"
    assert len(h.persona.calls) == persona_calls
    assert h.grader.received == []
    assert events(capsys) == [
        {
            "severity": "WARNING",
            "message": "conduct_ended",
            "event": "conduct_ended",
            "session_id": session_id,
            "conduct_category": "demeaning_language",
            "conduct_confidence": "high",
        }
    ]


# SAF-1: targeted abuse ends the session at once


@pytest.mark.parametrize(
    "category", ["targeted_threat", "targeted_slur", "sexual_harassment"]
)
def test_saf1_targeted_abuse_ends_the_session_with_no_reply_state_or_grading(
    category: Any, capsys: pytest.CaptureFixture[str]
) -> None:
    abuse = Assessment(
        category=category, confidence="high", directed_at_client=True, quoted=False
    )
    h = harness(conduct=FakeConduct(by_turn={ABUSIVE: abuse}))
    token = started(h)
    capsys.readouterr()

    result = turn(h, token, ABUSIVE)

    assert isinstance(result, ConductEnded)
    assert not hasattr(result, "state") and not hasattr(result, "reply")
    assert h.persona.calls == []
    assert h.grader.received == []
    logged = events(capsys)
    assert [e["event"] for e in logged] == ["conduct_ended"]
    assert logged[0]["conduct_category"] == category


def test_saf1_a_threat_ends_the_session_even_before_any_warning() -> None:
    h = conduct_harness()

    assert isinstance(turn(h, started(h), ABUSIVE), ConductEnded)


# SAF-3: uncertain recognition is never acted on


def test_saf3_an_uncertain_recognition_turn_is_never_acted_on() -> None:
    h = conduct_harness()

    result = turned(h, started(h), ABUSIVE, uncertain_recognition=True)

    assert result.conduct == "none"
    assert len(h.persona.calls) == 1


# R7: a failed assessment fails closed


class Exploding(Exception):
    """An adapter bug whose message carries the turn."""


@pytest.mark.parametrize(
    "failure",
    [
        pytest.param(ConductUnavailable(), id="conduct-unavailable"),
        pytest.param(Exploding(CANARY), id="unexpected-error"),
        pytest.param(TimeoutError(CANARY), id="timeout"),
    ],
)
def test_r7_a_failed_assessment_returns_no_state_and_never_calls_the_persona(
    failure: Exception, capsys: pytest.CaptureFixture[str]
) -> None:
    h = harness(conduct=FakeConduct(failure=failure))
    token = started(h)
    session_id = h.codec.verify(token).session_id
    capsys.readouterr()

    with pytest.raises(ConductUnavailable) as caught:
        turn(h, token, f"My friend {CANARY} said hello.")

    error = caught.value
    assert str(error) == "conduct_unavailable"
    assert error.__cause__ is None
    assert error.__context__ is None or error.__suppress_context__
    assert h.persona.calls == [] and h.grader.received == []
    out = capsys.readouterr().out
    assert CANARY not in out
    logged = [json.loads(line) for line in out.splitlines()]
    assert logged == [
        {
            "severity": "ERROR",
            "message": "conduct_unavailable",
            "event": "conduct_unavailable",
            "session_id": session_id,
            "duration_ms": 0,
            "error_class": type(failure).__name__,
            "error_code": "conduct_unavailable",
        }
    ]


def test_r7_a_result_that_is_not_an_assessment_fails_closed() -> None:
    class Wrong(FakeConduct):
        async def assess(self, **kwargs: Any) -> Any:
            return {"category": "none"}

    h = harness(conduct=Wrong())

    with pytest.raises(ConductUnavailable):
        turn(h, started(h))

    assert h.persona.calls == []


# The handoff reports the real warning (R3, #66)


def test_r3_the_handoff_reports_the_warned_turn_and_the_count() -> None:
    h = conduct_harness()
    token = turned(h, started(h), RUDE).state
    token = turned(h, token).state

    result = run(h.sessions.end(owner_uid=OWNER, state=token))

    assert result == Ended("grading_unavailable", "student")
    session = h.grader.received[0]
    assert session.conduct.warnings == 1
    students = [t for t in session.turns if isinstance(t, StudentTurn)]
    assert [(t.text, t.conduct_warning) for t in students] == [
        (RUDE, True),
        (OPENING, False),
    ]
