"""Live grading in the lifecycle (#68 R2, R3, R6, R7, R8, R9, AC3 to AC7).

With a ``GradingRecords`` port injected, end claims the session's grading
record and then grades it; a conduct ending creates the same record. The
grader is the spy from ``lifecycle_fakes`` or the real ``HttpGrader`` over
``httpx.MockTransport``. Nothing leaves the machine.
"""

import asyncio
import gc
import json
from collections.abc import Callable, Iterator
from datetime import UTC, datetime
from typing import Any

import httpx
import pytest

from cst_session import lifecycle
from cst_session.grading import GradingFailure, GradingUnavailable
from cst_session.grading_client import HttpGrader
from cst_session.handoff.contract import ClientTurn, CompletedSession, StudentTurn
from cst_session.lifecycle import (
    END_GRACE_MS,
    FUTURE_START_TOLERANCE_MS,
    ConductEnded,
    Ended,
    Reported,
    Sessions,
    Turned,
)
from cst_session.persona import PersonaMessage
from cst_session.state import SessionState, StateRejected, StateTurn
from tests.conduct_fakes import THREAT, FakeConduct
from tests.lifecycle_fakes import (
    LIMIT_MS,
    OTHER_OWNER,
    OWNER,
    T0,
    FakeClock,
    FakeGradingRecords,
    FakePersona,
    Harness,
    live_harness,
    run,
    started,
    synthetic_report,
    take_turns,
)

ABUSIVE = "Synthetic targeted turn for the record test."
URL = "https://grading-123456789012.us-central1.run.app"
CANARY = "CANARY-68-turn-text-4b1d"
HOUR_MS = 3_600_000


def conduct_live() -> Harness:
    return live_harness(conduct=FakeConduct(by_turn={ABUSIVE: THREAT}))


def end(h: Harness, token: str, owner: str = OWNER) -> Ended | Reported:
    return run(h.sessions.end(owner_uid=owner, state=token))


def turn(h: Harness, token: str, text: str) -> Turned | ConductEnded:
    h.clock.now += 1_000
    return run(h.sessions.turn(owner_uid=OWNER, state=token, text=text))


def session_id(h: Harness, token: str) -> str:
    return h.codec.verify(token).session_id


def events(capsys: pytest.CaptureFixture[str]) -> list[dict[str, Any]]:
    return [json.loads(line) for line in capsys.readouterr().out.splitlines()]


def records(h: Harness) -> FakeGradingRecords:
    assert h.records is not None
    return h.records


# R1, R4: a gradable session is claimed, graded and reported


def test_r4_a_completed_session_is_claimed_then_graded_and_reported() -> None:
    h = live_harness()
    token = take_turns(h, started(h), 2)

    result = end(h, token)

    assert result == Reported("student", synthetic_report())
    assert result.outcome == "report"
    assert result.report == synthetic_report()
    assert [call[:2] for call in records(h).calls] == [
        ("claim", session_id(h, token))
    ]
    assert len(h.grader.received) == 1
    assert "pending" not in repr(result)  # the report is kept out of repr


def test_r3_the_claim_comes_before_the_grader_call() -> None:
    h = live_harness()
    order: list[str] = []
    claim, grade = records(h).claim, h.grader.grade

    async def claimed(*args: Any) -> bool:
        order.append("claim")
        return await claim(*args)

    async def graded(session: CompletedSession) -> Any:
        order.append("grade")
        return await grade(session)

    records(h).claim = claimed  # type: ignore[method-assign,assignment]
    h.grader.grade = graded  # type: ignore[method-assign]

    end(h, take_turns(h, started(h), 1))

    assert order == ["claim", "grade"]


def test_r3_a_second_end_of_the_same_session_is_already_ended() -> None:
    h = live_harness()
    token = take_turns(h, started(h), 1)
    end(h, token)

    assert end(h, token) == Ended("already_ended", "student")
    assert len(h.grader.received) == 1


def test_r3_ended_by_time_limit_is_reported_with_its_cause() -> None:
    h = live_harness()
    token = take_turns(h, started(h), 1)
    h.clock.at(LIMIT_MS + 5_000)

    result = end(h, token)

    assert isinstance(result, Reported) and result.ended_by == "time_limit"


# AC3: conduct-ended, lost and incomplete sessions never call the grader


def test_ac3_a_conduct_ending_creates_the_record_and_never_grades() -> None:
    h = conduct_live()
    token = take_turns(h, started(h), 1)

    result = turn(h, token, ABUSIVE)

    assert result == ConductEnded()
    assert [call[:2] for call in records(h).calls] == [
        ("close", session_id(h, token))
    ]
    assert h.grader.received == []
    assert h.persona.calls[-1].history[-1].text != ABUSIVE


def test_ac3_ending_the_conduct_ended_session_never_calls_the_grader() -> None:
    h = conduct_live()
    token = take_turns(h, started(h), 1)
    turn(h, token, ABUSIVE)

    assert end(h, token) == Ended("already_ended", "student")
    assert h.grader.received == []


@pytest.mark.parametrize("case", ["tampered", "foreign", "expired"])
def test_ac3_an_invalid_foreign_or_expired_state_never_claims_or_grades(
    case: str,
) -> None:
    h = live_harness()
    token = take_turns(h, started(h), 2)
    owner = OWNER
    if case == "tampered":
        token = token[:-2] + ("AA" if token[-2:] != "AA" else "BA")
    elif case == "foreign":
        owner = OTHER_OWNER
    else:
        h.clock.at(LIMIT_MS + END_GRACE_MS)

    with pytest.raises(StateRejected):
        end(h, token, owner)

    assert records(h).calls == []
    assert h.grader.received == []


def test_ac3_an_empty_session_never_claims_or_grades() -> None:
    h = live_harness()

    assert end(h, started(h)) == Ended("empty_session", "student")
    assert records(h).calls == []
    assert h.grader.received == []


def test_ac3_a_session_the_handoff_refuses_never_claims_or_grades() -> None:
    h = live_harness()
    token = take_turns(h, started(h), 1)
    fields = h.codec.verify(token).model_dump()
    fields["owner_uid"] = "synth-uid-001"  # the handoff wants letters and digits
    odd = h.codec.sign(SessionState.model_validate(fields))

    assert end(h, odd, owner="synth-uid-001") == Ended("not_gradable", "student")
    assert records(h).calls == []
    assert h.grader.received == []


# AC4: a replayed state from before a conduct ending is never graded


def test_ac4_a_replayed_pre_conduct_state_is_never_graded() -> None:
    h = conduct_live()
    early = take_turns(h, started(h), 1)
    later = take_turns(h, early, 1)
    assert turn(h, later, ABUSIVE) == ConductEnded()

    # A modified app kept both earlier states and ends the session with each.
    assert end(h, early) == Ended("already_ended", "student")
    assert end(h, later) == Ended("already_ended", "student")
    assert h.grader.received == []


def test_ac4_a_replayed_state_cannot_continue_into_a_gradable_session() -> None:
    h = conduct_live()
    early = take_turns(h, started(h), 1)
    turn(h, early, ABUSIVE)
    # It may keep talking from the replayed state (the state is client-held,
    # AD-1), but the session's record already exists, so it is never graded.
    resumed = take_turns(h, early, 2)

    assert end(h, resumed) == Ended("already_ended", "student")
    assert h.grader.received == []


# R9: /end and a conduct-ending turn race; the first to claim wins


def test_r9_an_end_that_claimed_first_still_lets_the_conduct_ending_stand(
    capsys: pytest.CaptureFixture[str],
) -> None:
    h = conduct_live()
    token = take_turns(h, started(h), 1)
    assert isinstance(end(h, token), Reported)
    capsys.readouterr()

    result = turn(h, token, ABUSIVE)

    assert result == ConductEnded()
    logged = events(capsys)
    assert [e["event"] for e in logged] == ["conduct_ended", "conduct_after_end"]
    assert logged[1]["session_id"] == session_id(h, token)
    assert len(h.grader.received) == 1


def test_r9_a_conduct_ending_that_claimed_first_stops_the_end() -> None:
    h = conduct_live()
    token = take_turns(h, started(h), 1)
    turn(h, token, ABUSIVE)

    assert end(h, token) == Ended("already_ended", "student")


# The conduct marker: bounded retry, never blocks SAF-1


def test_r3_a_failed_marker_write_is_retried_once() -> None:
    h = conduct_live()
    records(h).close_failures = 1
    token = take_turns(h, started(h), 1)

    assert turn(h, token, ABUSIVE) == ConductEnded()
    assert [call[0] for call in records(h).calls] == ["close", "close"]
    assert session_id(h, token) in records(h).records


def test_r3_two_failed_marker_writes_still_end_for_conduct_and_are_logged(
    capsys: pytest.CaptureFixture[str],
) -> None:
    h = conduct_live()
    records(h).close_failures = 5
    token = take_turns(h, started(h), 1)
    capsys.readouterr()

    assert turn(h, token, ABUSIVE) == ConductEnded()

    assert [call[0] for call in records(h).calls] == ["close", "close"]
    logged = events(capsys)
    assert [e["event"] for e in logged] == ["conduct_ended", "grading_record_failed"]
    assert logged[1]["error_code"] == "conduct_record_unavailable"
    assert logged[1]["error_class"] == "GradingRecordUnavailable"


def test_r3_an_unexpected_marker_error_never_blocks_the_conduct_ending() -> None:
    h = conduct_live()

    async def broken(*args: Any) -> bool:
        raise RuntimeError(CANARY)

    records(h).close = broken  # type: ignore[method-assign,assignment]
    token = take_turns(h, started(h), 1)

    assert turn(h, token, ABUSIVE) == ConductEnded()


def test_r3_a_hung_marker_write_is_cut_off_within_the_turn_budget(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(lifecycle, "RECORD_ATTEMPT_S", 0.01)
    h = conduct_live()

    async def hung(*args: Any) -> bool:
        await asyncio.sleep(5)
        return True

    records(h).close = hung  # type: ignore[method-assign,assignment]
    token = take_turns(h, started(h), 1)

    assert turn(h, token, ABUSIVE) == ConductEnded()
    assert lifecycle.RECORD_ATTEMPT_S * lifecycle.CONDUCT_RECORD_ATTEMPTS <= 12


def test_the_marker_budget_fits_the_persona_share_of_the_turn() -> None:
    # Two tries at 4 s each, inside the 12 s the persona would have had.
    assert lifecycle.RECORD_ATTEMPT_S == 4.0
    assert lifecycle.CONDUCT_RECORD_ATTEMPTS == 2


# Claim failures fail closed


def test_r3_a_failed_claim_is_grading_failed_and_never_grades(
    capsys: pytest.CaptureFixture[str],
) -> None:
    h = live_harness()
    records(h).claim_failures = 1
    token = take_turns(h, started(h), 1)
    capsys.readouterr()

    assert end(h, token) == Ended("grading_failed", "student")
    assert h.grader.received == []
    logged = events(capsys)
    assert [e["event"] for e in logged][-1] == "grading_record_failed"
    assert logged[-1]["error_code"] == "grading_record_unavailable"


def test_r3_a_hung_claim_is_grading_failed(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(lifecycle, "RECORD_ATTEMPT_S", 0.01)
    h = live_harness()

    async def hung(*args: Any) -> bool:
        await asyncio.sleep(5)
        return True

    records(h).claim = hung  # type: ignore[method-assign,assignment]

    assert end(h, take_turns(h, started(h), 1)) == Ended("grading_failed", "student")
    assert h.grader.received == []


# The record's expiry is anchored on the verified start


def expected_expiry(started_at_ms: int) -> datetime:
    expires_ms = (
        started_at_ms + LIMIT_MS + END_GRACE_MS + FUTURE_START_TOLERANCE_MS + HOUR_MS
    )
    return datetime.fromtimestamp(expires_ms / 1000, tz=UTC)


@pytest.mark.parametrize("ended_at_ms", [5_000, LIMIT_MS - 1, LIMIT_MS + END_GRACE_MS - 1])
def test_r3_the_claim_expires_an_hour_after_the_session_could_last_end(
    ended_at_ms: int,
) -> None:
    h = live_harness()
    token = take_turns(h, started(h), 1)
    h.clock.at(ended_at_ms)

    end(h, token)

    ((_, _, expires_at),) = records(h).calls
    assert expires_at == expected_expiry(T0)


def test_r3_the_conduct_record_has_the_same_expiry() -> None:
    h = conduct_live()
    token = take_turns(h, started(h), 1)
    turn(h, token, ABUSIVE)

    ((_, _, expires_at),) = records(h).calls
    assert expires_at == expected_expiry(T0)


def test_r3_the_expiry_follows_the_signed_start_not_the_writer_clock() -> None:
    h = live_harness()
    token = take_turns(h, started(h), 1)
    # Another instance whose clock is 3 s behind, inside the start tolerance.
    other = FakeClock(T0 - 3_000)
    h.sessions._clock = other

    end(h, token)

    ((_, _, expires_at),) = records(h).calls
    assert expires_at == expected_expiry(T0)
    assert expires_at.tzinfo is UTC


# AC5 (session half): a grader failure is grading_failed with no score record


@pytest.mark.parametrize("failure", list(GradingFailure))
def test_ac5_any_grader_failure_is_grading_failed(
    failure: GradingFailure, capsys: pytest.CaptureFixture[str]
) -> None:
    h = live_harness()
    h.grader.failure = GradingUnavailable(failure, status_code=503)
    token = take_turns(h, started(h), 1)
    capsys.readouterr()

    assert end(h, token) == Ended("grading_failed", "student")
    # The only write is the claim. The session service never writes a score.
    assert [call[0] for call in records(h).calls] == ["claim"]
    logged = events(capsys)
    assert [e["event"] for e in logged][-2:] == ["grading_requested", "grading_failed"]
    assert logged[-1]["error_code"] == failure.value
    assert logged[-1]["status_code"] == 503


def test_ac5_an_unexpected_grader_error_fails_closed() -> None:
    h = live_harness()

    async def broken(session: CompletedSession) -> Any:
        raise RuntimeError(CANARY)

    h.grader.grade = broken  # type: ignore[method-assign]

    assert end(h, take_turns(h, started(h), 1)) == Ended("grading_failed", "student")


def test_ac5_a_failed_grading_is_not_retried_by_ending_again() -> None:
    h = live_harness()
    h.grader.failure = GradingUnavailable(GradingFailure.TIMEOUT)
    token = take_turns(h, started(h), 1)
    end(h, token)
    h.grader.failure = None

    assert end(h, token) == Ended("already_ended", "student")
    assert len(h.grader.received) == 1


def http_harness(
    handler: Callable[[httpx.Request], Any], persona: FakePersona | None = None
) -> tuple[Sessions, FakeClock, FakeGradingRecords, Harness]:
    """A live lifecycle whose grader is the real ``HttpGrader`` on a mock transport."""
    h = live_harness(persona=persona)
    records = FakeGradingRecords()
    grader = HttpGrader(
        url=URL, tokens=_Tokens(), transport=httpx.MockTransport(handler)
    )
    sessions = Sessions(
        catalogue=h.catalogue,
        prompts=h.prompts,
        codec=h.codec,
        persona=h.persona,
        grader=grader,
        conduct=h.conduct,
        clock=h.clock,
        records=records,
    )
    h.sessions = sessions
    return sessions, h.clock, records, h


class _Tokens:
    def token(self) -> str:
        return "synthetic-id-token-68"


def _report(request: httpx.Request) -> httpx.Response:
    return httpx.Response(200, json=synthetic_report())


async def _slow(request: httpx.Request) -> httpx.Response:
    await asyncio.sleep(5)
    return httpx.Response(200, json=synthetic_report())


def _timeout(request: httpx.Request) -> httpx.Response:
    raise httpx.ReadTimeout("synthetic", request=request)


HTTP_FAILURES: dict[str, Callable[[httpx.Request], Any]] = {
    "timeout": _timeout,
    "500": lambda r: httpx.Response(500, json={"detail": "internal_error"}),
    "503": lambda r: httpx.Response(503, json={"detail": "caller_check_unavailable"}),
    "422 #36 rejection": lambda r: httpx.Response(422, json={"detail": "handoff_rejected"}),
    "bad body": lambda r: httpx.Response(200, content=b"<html>"),
    "oversized": lambda r: httpx.Response(200, content=b"x" * (256 * 1024 + 1)),
    "wrong contract": lambda r: httpx.Response(
        200, json={**synthetic_report(), "contract": "cst.history"}
    ),
    "wrong major": lambda r: httpx.Response(
        200, json={**synthetic_report(), "contract_version": "1.0.0"}
    ),
    "synthetic": lambda r: httpx.Response(200, json={**synthetic_report(), "synthetic": True}),
}


@pytest.mark.parametrize("case", list(HTTP_FAILURES))
def test_ac5_every_http_failure_is_grading_failed_with_no_score_write(case: str) -> None:
    sessions, _, records, h = http_harness(HTTP_FAILURES[case])
    token = take_turns(h, started(h), 1)

    result = run(sessions.end(owner_uid=OWNER, state=token))

    assert result == Ended("grading_failed", "student")
    assert [call[0] for call in records.calls] == ["claim"]


def test_ac5_a_grader_timeout_through_the_deadline_is_grading_failed() -> None:
    h = live_harness()
    records = FakeGradingRecords()
    grader = HttpGrader(
        url=URL, tokens=_Tokens(), timeout_s=0.05, transport=httpx.MockTransport(_slow)
    )
    h.sessions = Sessions(
        catalogue=h.catalogue,
        prompts=h.prompts,
        codec=h.codec,
        persona=h.persona,
        grader=grader,
        conduct=h.conduct,
        clock=h.clock,
        records=records,
    )
    token = take_turns(h, started(h), 1)

    assert end(h, token) == Ended("grading_failed", "student")


# AC6: nothing in the session service holds the transcript once end returns

TRANSCRIPT_TYPES = (
    SessionState,
    StateTurn,
    CompletedSession,
    StudentTurn,
    ClientTurn,
    PersonaMessage,
)


def live_transcript_objects() -> list[object]:
    gc.collect()
    return [obj for obj in gc.get_objects() if isinstance(obj, TRANSCRIPT_TYPES)]


def strings_reachable_from(
    root: object, skip: tuple[object, ...] = (), limit: int = 200_000
) -> Iterator[str]:
    """Every string reachable from ``root`` through attributes and containers.

    ``skip`` names test doubles whose own script holds the canary.
    """
    seen: set[int] = {id(obj) for obj in skip}
    pending: list[object] = [root]
    while pending and len(seen) < limit:
        current = pending.pop()
        if id(current) in seen:
            continue
        seen.add(id(current))
        if isinstance(current, str):
            yield current
            continue
        if isinstance(current, bytes | bytearray):
            yield bytes(current).decode("utf-8", "replace")
            continue
        if isinstance(current, type) or callable(current) and not hasattr(current, "__dict__"):
            continue
        if isinstance(current, dict):
            pending.extend(current.keys())
            pending.extend(current.values())
            continue
        if isinstance(current, list | tuple | set | frozenset):
            pending.extend(current)
            continue
        if hasattr(current, "__dict__"):
            pending.extend(vars(current).values())
        for name in getattr(type(current), "__slots__", ()):
            if hasattr(current, name):
                pending.append(getattr(current, name))


@pytest.mark.parametrize(
    "handler",
    [_report, HTTP_FAILURES["500"], HTTP_FAILURES["bad body"]],
    ids=["reported", "grader 500", "bad body"],
)
def test_ac6_the_session_service_holds_no_transcript_after_end(
    handler: Callable[[httpx.Request], Any],
) -> None:
    persona = FakePersona(reply_text=f"A synthetic reply {CANARY}.")
    sessions, clock, records, h = http_harness(handler, persona)
    token = started(h)
    for _ in range(2):
        clock.now += 1_000
        turned = run(
            sessions.turn(owner_uid=OWNER, state=token, text=f"I said {CANARY}.")
        )
        assert isinstance(turned, Turned)
        token = turned.state
    del turned
    before = {id(obj) for obj in live_transcript_objects()}
    h.persona.calls.clear()  # the test double's own call log, not the service
    h.conduct.calls.clear()

    result = run(sessions.end(owner_uid=OWNER, state=token))

    assert result.outcome in {"report", "unscored"}
    left = [obj for obj in live_transcript_objects() if id(obj) not in before]
    assert left == []
    held = [
        text
        # The persona double's scripted reply holds the canary by design, and the
        # conduct double logs its calls; neither is service code.
        for text in strings_reachable_from(
            (sessions, records), skip=(h.persona, h.conduct)
        )
        if CANARY in text
    ]
    assert held == []


# AC7: no log line carries turn text


def test_ac7_no_log_line_carries_turn_text(
    capsys: pytest.CaptureFixture[str], caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level("DEBUG")
    persona = FakePersona(reply_text=f"A synthetic reply {CANARY}.")
    h = live_harness(
        persona=persona,
        conduct=FakeConduct(by_turn={f"{ABUSIVE} {CANARY}": THREAT}),
    )
    graded = take_turns(h, started(h), 1)
    token = turn(h, graded, f"Plain turn {CANARY}.")
    assert isinstance(token, Turned)
    end(h, token.state)  # reported
    end(h, token.state)  # already_ended
    failing = take_turns(h, started(h), 1)
    h.grader.failure = GradingUnavailable(GradingFailure.BAD_RESPONSE, status_code=200)
    end(h, failing)  # grading_failed
    conduct = take_turns(h, started(h), 1)
    turn(h, conduct, f"{ABUSIVE} {CANARY}")  # conduct ending, record closed
    end(h, conduct)  # already_ended after conduct

    out, err = capsys.readouterr()
    lines = out.splitlines()
    assert {"grading_requested", "grading_completed", "grading_already_ended",
            "grading_failed", "conduct_ended"} <= {json.loads(x)["event"] for x in lines}
    assert CANARY not in out + err
    assert all(CANARY not in record.getMessage() for record in caplog.records)


def test_ac6_the_checks_find_a_grader_that_keeps_the_session() -> None:
    # Positive control: the spy grader records each session, so both checks fire.
    h = live_harness()
    token = take_turns(h, started(h), 1)
    before = {id(obj) for obj in live_transcript_objects()}

    end(h, token)

    left = [obj for obj in live_transcript_objects() if id(obj) not in before]
    assert any(isinstance(obj, CompletedSession) for obj in left)
    assert any(
        "Student turn 0." in text
        for text in strings_reachable_from(h.sessions, skip=(h.persona, h.conduct))
    )


# Fix round 1: capacity before the claim (T5), late record writes (C7)


def test_t5_a_full_grader_fails_before_the_claim_and_leaves_the_session_gradable(
    capsys: pytest.CaptureFixture[str],
) -> None:
    h = live_harness()
    h.grader.capacity = False
    token = take_turns(h, started(h), 1)
    capsys.readouterr()

    assert end(h, token) == Ended("grading_failed", "student")
    assert records(h).calls == []
    assert h.grader.received == []
    logged = events(capsys)
    assert logged[-1]["event"] == "grading_failed"
    assert logged[-1]["error_code"] == "grading_busy"

    h.grader.capacity = True
    assert isinstance(end(h, token), Reported)


def test_c7_the_record_rpc_gives_up_before_the_await_bound() -> None:
    from cst_session.grading import RECORD_RPC_TIMEOUT_S

    assert RECORD_RPC_TIMEOUT_S < lifecycle.RECORD_ATTEMPT_S
    assert lifecycle.RECORD_ATTEMPT_S * lifecycle.CONDUCT_RECORD_ATTEMPTS <= 12


def test_c7_exists_on_the_second_try_is_success_with_no_race_log(
    capsys: pytest.CaptureFixture[str],
) -> None:
    h = conduct_live()
    store = records(h)
    original = store.close
    tries: list[int] = []

    async def lands_late(session_id: str, expires_at: datetime) -> bool:
        tries.append(1)
        created = await original(session_id, expires_at)
        if len(tries) == 1:
            # The first write landed, but its answer was lost.
            raise TimeoutError()
        return created

    store.close = lands_late  # type: ignore[method-assign,assignment]
    token = take_turns(h, started(h), 1)
    capsys.readouterr()

    assert turn(h, token, ABUSIVE) == ConductEnded()

    assert len(tries) == 2
    assert [e["event"] for e in events(capsys)] == ["conduct_ended"]
    assert session_id(h, token) in store.records


def test_r9_exists_on_the_first_try_is_still_the_race_log(
    capsys: pytest.CaptureFixture[str],
) -> None:
    h = conduct_live()
    token = take_turns(h, started(h), 1)
    records(h).records[session_id(h, token)] = expected_expiry(T0)
    capsys.readouterr()

    assert turn(h, token, ABUSIVE) == ConductEnded()
    assert [e["event"] for e in events(capsys)] == ["conduct_ended", "conduct_after_end"]
