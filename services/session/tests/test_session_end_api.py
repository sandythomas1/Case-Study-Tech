"""``POST /v1/sessions/end`` with live grading (#68 R4, R7): the two response shapes.

- ``{"outcome": "report", "ended_by": ..., "report": <cst.report 2.x>}``, the
  report passed through unread;
- ``{"outcome": "unscored", "reason": ..., "ended_by": ...}`` for every other
  ending.
"""

from typing import Any

from fastapi.testclient import TestClient

from cst_session.api import create_app
from cst_session.grading import GradingFailure, GradingUnavailable
from tests.api_fakes import ORIGIN, Api, FakeAuth, FakeStore
from tests.conduct_fakes import THREAT, FakeConduct
from tests.lifecycle_fakes import live_harness, synthetic_report

ABUSIVE = "Synthetic targeted turn for the end route."


def live_api(**kwargs: Any) -> Api:
    h = live_harness(**kwargs)
    auth, store = FakeAuth(), FakeStore()
    client = TestClient(
        create_app(auth, store, h.sessions, (ORIGIN,)), raise_server_exceptions=False
    )
    return Api(client, auth, store, h)


def one_turn(target: Api) -> str:
    state = target.start().json()["state"]
    target.h.clock.now += 1_000
    reply = target.turn(state)
    assert reply.status_code == 200
    return str(reply.json()["state"])


def test_r4_a_graded_session_returns_the_report_unread() -> None:
    target = live_api()
    report = {**synthetic_report(), "extra_field_the_service_never_reads": [1, 2]}
    target.h.grader.report = report

    response = target.end(one_turn(target))

    assert response.status_code == 200
    assert response.json() == {
        "outcome": "report",
        "ended_by": "student",
        "report": report,
    }
    assert response.headers["cache-control"] == "no-store"


def test_r7_a_failed_grading_is_unscored_grading_failed() -> None:
    target = live_api()
    target.h.grader.failure = GradingUnavailable(GradingFailure.HTTP_ERROR, status_code=500)

    response = target.end(one_turn(target))

    assert response.status_code == 200
    assert response.json() == {
        "outcome": "unscored",
        "reason": "grading_failed",
        "ended_by": "student",
    }


def test_r3_a_second_end_is_unscored_already_ended() -> None:
    target = live_api()
    state = one_turn(target)
    target.end(state)

    assert target.end(state).json() == {
        "outcome": "unscored",
        "reason": "already_ended",
        "ended_by": "student",
    }


def test_ac4_ending_after_a_conduct_ending_is_already_ended_over_http() -> None:
    target = live_api(conduct=FakeConduct(by_turn={ABUSIVE: THREAT}))
    state = one_turn(target)
    target.h.clock.now += 1_000
    ended = target.turn(state, ABUSIVE)
    assert ended.json()["conduct"] == "ended"

    assert target.end(state).json()["reason"] == "already_ended"
    assert target.h.grader.received == []


def test_r10_without_live_grading_the_end_body_is_unchanged() -> None:
    from tests.api_fakes import api

    target = api()

    assert target.end(one_turn(target)).json() == {
        "outcome": "unscored",
        "reason": "grading_unavailable",
        "ended_by": "student",
    }
