"""The persona and grader ports carry fixed messages only (FR-5, FR-6, FR-7)."""

import asyncio

import pytest

from cst_session.conduct import Assessment, ConductUnavailable
from cst_session.conduct.port import ConductFailure
from cst_session.grading import GradingUnavailable, UnavailableGrader
from cst_session.handoff import CompletedSession
from cst_session.persona import (
    PersonaFailure,
    PersonaMessage,
    PersonaReply,
    PersonaUnavailable,
)
from tests.handoff_fixtures import routine


@pytest.mark.parametrize("code", list(PersonaFailure))
def test_a_persona_failure_message_is_its_fixed_code(code: PersonaFailure) -> None:
    error = PersonaUnavailable(code)

    assert error.code is code
    assert str(error) == code.value
    assert error.args == (code.value,)


def test_the_persona_failure_codes_are_the_planned_set() -> None:
    assert {code.value for code in PersonaFailure} == {
        "persona_timeout",
        "persona_unreachable",
        "persona_http_error",
        "persona_auth",
        "persona_bad_response",
        "persona_blocked",
        "persona_bad_reply",
    }


def test_persona_text_is_left_out_of_repr() -> None:
    message = PersonaMessage(speaker="student", text="Synthetic canary 7Q")
    reply = PersonaReply(text="Synthetic canary 8R")

    assert "canary" not in repr(message) and "canary" not in repr(reply)


def test_the_interim_grader_always_reports_grading_unavailable() -> None:
    session = CompletedSession.model_validate(routine())

    with pytest.raises(GradingUnavailable) as caught:
        asyncio.run(UnavailableGrader().submit(session))
    assert str(caught.value) == "grading_unavailable"


def test_a_conduct_failure_message_is_its_fixed_code() -> None:
    error = ConductUnavailable()

    assert error.code == "conduct_unavailable"
    assert str(error) == "conduct_unavailable"
    assert error.args == ("conduct_unavailable",)
    assert error.reason is None and error.status_code is None


def test_a_conduct_failure_reason_is_for_logs_and_never_changes_the_message() -> None:
    error = ConductUnavailable(ConductFailure.BLOCKED, status_code=200)

    assert error.reason is ConductFailure.BLOCKED
    assert error.status_code == 200
    assert str(error) == "conduct_unavailable"
    assert error.args == ("conduct_unavailable",)
    assert {reason.value for reason in ConductFailure} == {
        "conduct_timeout",
        "conduct_unreachable",
        "conduct_http_error",
        "conduct_auth",
        "conduct_bad_response",
        "conduct_blocked",
        "conduct_bad_verdict",
    }


def test_an_assessment_carries_no_turn_text() -> None:
    assessment = Assessment(
        category="demeaning_language",
        confidence="high",
        directed_at_client=True,
        quoted=False,
    )

    assert {name for name in Assessment.__slots__} == {
        "category",
        "confidence",
        "directed_at_client",
        "quoted",
    }
    assert "demeaning_language" in repr(assessment)
