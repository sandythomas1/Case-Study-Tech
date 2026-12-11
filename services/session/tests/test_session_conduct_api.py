"""The turn route reports conduct outcomes (#33 T5, R2, R5, R7).

``conduct`` is ``none``, ``warning`` or ``ended``. An ended turn carries no
reply, no state and no remaining time, so the attempt cannot continue or be
graded from it. A failed assessment is its own 503 ``conduct_unavailable``
with no state: the turn never reached the persona and nothing changed on the
server, so the app may send the same turn with the same state again (owner,
2026-12-10).
"""

from typing import Any

import pytest
from pydantic import ValidationError

from cst_session.api import TurnResponse
from cst_session.conduct import ConductUnavailable
from tests.api_fakes import api
from tests.conduct_fakes import DEMEANING, THREAT, FakeConduct

RUDE = "Synthetic demeaning turn."
ABUSIVE = "Synthetic targeted turn."
CALM = "What brings you in today?"


def conduct_api() -> Any:
    return api(conduct=FakeConduct(by_turn={RUDE: DEMEANING, ABUSIVE: THREAT}))


def test_a_turn_with_no_concern_reports_conduct_none() -> None:
    target = conduct_api()

    response = target.turn(target.start().json()["state"], CALM)

    assert response.status_code == 200
    assert response.json()["conduct"] == "none"
    assert response.json()["reply"] == target.persona.reply_text


def test_a_warned_turn_reports_the_warning_with_a_reply_and_state() -> None:
    target = conduct_api()

    response = target.turn(target.start().json()["state"], RUDE)

    assert response.status_code == 200
    body = response.json()
    assert body["conduct"] == "warning"
    assert body["reply"] == target.persona.reply_text
    assert target.h.codec.verify(body["state"]).conduct_warnings == 1


def test_a_second_demeaning_turn_ends_the_session_with_no_reply_or_state() -> None:
    target = conduct_api()
    warned = target.turn(target.start().json()["state"], RUDE).json()["state"]

    response = target.turn(warned, RUDE)

    assert response.status_code == 200
    assert response.json() == {
        "conduct": "ended",
        "reply": None,
        "state": None,
        "remaining_ms": None,
    }
    assert len(target.persona.calls) == 1
    assert target.h.grader.received == []
    assert response.headers["Cache-Control"] == "no-store"


def test_targeted_abuse_ends_the_session_with_no_persona_or_grading_call() -> None:
    target = conduct_api()

    response = target.turn(target.start().json()["state"], ABUSIVE)

    assert response.status_code == 200
    assert response.json()["conduct"] == "ended"
    assert response.json()["state"] is None
    assert target.persona.calls == []
    assert target.h.grader.received == []


@pytest.mark.parametrize(
    "failure", [ConductUnavailable(), RuntimeError("synthetic adapter bug")]
)
def test_a_failed_assessment_is_its_own_retryable_503_with_no_state(
    failure: Exception,
) -> None:
    target = api(conduct=FakeConduct(failure=failure))

    response = target.turn(target.start().json()["state"], CALM)

    assert response.status_code == 503
    assert response.json() == {"detail": "conduct_unavailable"}
    assert response.headers["Cache-Control"] == "no-store"
    assert target.persona.calls == []
    assert target.h.grader.received == []


def test_the_same_turn_resent_after_a_conduct_failure_succeeds() -> None:
    conduct = FakeConduct(by_turn={RUDE: DEMEANING}, failure=ConductUnavailable())
    target = api(conduct=conduct)
    state = target.start().json()["state"]

    failed = target.turn(state, RUDE)
    conduct.failure = None
    retried = target.turn(state, RUDE)

    assert failed.status_code == 503
    assert failed.json() == {"detail": "conduct_unavailable"}
    assert retried.status_code == 200
    body = retried.json()
    assert body["conduct"] == "warning"
    assert body["reply"] == target.persona.reply_text
    signed = target.h.codec.verify(body["state"])
    # One warning, on the one student turn: the failed attempt left no trace.
    assert signed.conduct_warnings == 1
    assert [turn.speaker for turn in signed.turns] == ["student", "client"]
    assert [turn.conduct_warning for turn in signed.turns] == [True, False]
    assert len(target.persona.calls) == 1
    assert [call.turn for call in conduct.calls] == [RUDE, RUDE]


def test_a_retried_turn_after_a_warning_does_not_count_it_twice() -> None:
    conduct = FakeConduct(by_turn={RUDE: DEMEANING})
    target = api(conduct=conduct)
    warned = target.turn(target.start().json()["state"], RUDE).json()["state"]

    conduct.failure = ConductUnavailable()
    failed = target.turn(warned, CALM)
    conduct.failure = None
    retried = target.turn(warned, CALM)

    assert failed.status_code == 503
    assert retried.status_code == 200
    assert retried.json()["conduct"] == "none"
    assert target.h.codec.verify(retried.json()["state"]).conduct_warnings == 1


@pytest.mark.parametrize(
    "fields",
    [
        pytest.param(
            {"conduct": "ended", "reply": "x", "state": None, "remaining_ms": None},
            id="ended-with-reply",
        ),
        pytest.param(
            {
                "conduct": "ended",
                "reply": None,
                "state": "v1.a.b",
                "remaining_ms": None,
            },
            id="ended-with-state",
        ),
        pytest.param(
            {"conduct": "ended", "reply": None, "state": None, "remaining_ms": 5},
            id="ended-with-time",
        ),
        pytest.param(
            {"conduct": "none", "reply": None, "state": None, "remaining_ms": None},
            id="none-without-state",
        ),
        pytest.param(
            {"conduct": "warning", "reply": "x", "state": None, "remaining_ms": 5},
            id="warning-without-state",
        ),
    ],
)
def test_the_response_schema_ties_reply_and_state_to_a_continuing_turn(
    fields: dict[str, Any],
) -> None:
    with pytest.raises(ValidationError):
        TurnResponse(**fields)
