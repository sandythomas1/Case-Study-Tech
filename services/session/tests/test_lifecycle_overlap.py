"""A spoken turn's conduct check and persona call run together (#287).

The owner approved this for spoken turns only (2027-01-01, #178). The check still
decides: nothing from the persona call is signed, returned or logged until the
check clears. Each test holds one or both calls open, so it sets the order in
which they finish. ``Held`` also records whether a call was cancelled.
"""

import asyncio
import gc
import json
from collections.abc import Awaitable, Callable, Coroutine
from dataclasses import dataclass, field
from typing import Any

import pytest

from cst_session.conduct import Assessment, ConductUnavailable
from cst_session.lifecycle import ConductEnded, Turned
from cst_session.persona import PersonaFailure, PersonaUnavailable
from tests.conduct_fakes import DEMEANING, NO_CONCERN, FakeConduct
from tests.lifecycle_fakes import (
    OWNER,
    FakeGradingRecords,
    FakePersona,
    Harness,
    harness,
    started,
)

TURN = "Synthetic spoken turn."
REPLY_CANARY = "CANARY-287-reply"
# Long enough for every ready callback to run, and never a real wait.
SETTLE_LOOPS = 20
# Stops a scenario that would otherwise wait forever, so a broken overlap fails.
HANG_LIMIT_S = 5.0

CHECK_FIRST = "check finishes first"
PERSONA_FIRST = "persona finishes first"
ORDERS = (CHECK_FIRST, PERSONA_FIRST)


@dataclass
class Held:
    """Wraps a call so that it starts, then waits to be let go."""

    call: Callable[..., Awaitable[Any]]
    count: int = 0
    finished: bool = False
    cancelled: bool = False
    gate: asyncio.Event = field(default_factory=asyncio.Event)

    @property
    def started(self) -> bool:
        return self.count > 0

    async def __call__(self, **kwargs: Any) -> Any:
        self.count += 1
        try:
            await self.gate.wait()
            return await self.call(**kwargs)
        except asyncio.CancelledError:
            self.cancelled = True
            raise
        finally:
            self.finished = True


def play[T](scenario: Coroutine[Any, Any, T]) -> T:
    return asyncio.run(asyncio.wait_for(scenario, HANG_LIMIT_S))


async def settle() -> None:
    for _ in range(SETTLE_LOOPS):
        await asyncio.sleep(0)


def held(h: Harness) -> tuple[Held, Held]:
    check, persona = Held(h.conduct.assess), Held(h.persona.reply)
    h.conduct.assess = check  # type: ignore[method-assign]
    h.persona.reply = persona  # type: ignore[method-assign]
    return check, persona


def speak(h: Harness, token: str) -> "asyncio.Task[Turned | ConductEnded]":
    return asyncio.ensure_future(
        h.sessions.turn(owner_uid=OWNER, state=token, text=TURN, spoken=True)
    )


async def finish_in(order: str, check: Held, persona: Held) -> None:
    first, second = (check, persona) if order == CHECK_FIRST else (persona, check)
    first.gate.set()
    await settle()
    second.gate.set()


def events(capsys: pytest.CaptureFixture[str]) -> list[dict[str, Any]]:
    return [json.loads(line) for line in capsys.readouterr().out.splitlines()]


def warned_once(h: Harness) -> str:
    """A state that already holds the session's one warning."""
    h.conduct.by_turn = {TURN: DEMEANING}
    token = started(h)
    first = asyncio.run(
        h.sessions.turn(owner_uid=OWNER, state=token, text=TURN, spoken=True)
    )
    assert isinstance(first, Turned) and first.conduct == "warning"
    return first.state


def scripted(
    assessment: Assessment = NO_CONCERN, *, failure: BaseException | None = None
) -> Harness:
    return harness(
        conduct=FakeConduct(by_turn={TURN: assessment}, failure=failure),
        persona=FakePersona(reply_text=f"{REPLY_CANARY} said the client."),
    )


# R1, R7: together for speech, in order for text


def test_r1_both_calls_are_in_flight_at_once_on_a_spoken_turn() -> None:
    async def scenario() -> None:
        h = scripted()
        check, persona = held(h)
        task = speak(h, started(h))
        await settle()

        assert check.started and persona.started
        assert not check.finished and not persona.finished

        check.gate.set()
        persona.gate.set()
        assert isinstance(await task, Turned)

    play(scenario())


def test_r7_a_text_turn_starts_the_persona_only_after_the_check_clears() -> None:
    async def scenario() -> None:
        h = scripted()
        check, persona = held(h)
        task = asyncio.ensure_future(
            h.sessions.turn(owner_uid=OWNER, state=started(h), text=TURN)
        )
        await settle()
        assert check.started and not persona.started

        check.gate.set()
        await settle()
        assert persona.started

        persona.gate.set()
        assert isinstance(await task, Turned)

    play(scenario())


def test_r2_a_finished_reply_waits_for_the_check() -> None:
    async def scenario() -> None:
        h = scripted()
        check, persona = held(h)
        task = speak(h, started(h))
        await settle()
        persona.gate.set()
        await settle()

        assert persona.finished and not task.done()

        check.gate.set()
        result = await task
        assert isinstance(result, Turned)
        assert REPLY_CANARY in result.reply

    play(scenario())


# R5: the same outcome as the calls in order, whichever finishes first


@pytest.mark.parametrize("order", ORDERS)
@pytest.mark.parametrize(
    ("assessment", "conduct"), [(NO_CONCERN, "none"), (DEMEANING, "warning")]
)
def test_r5_a_cleared_or_warned_turn_matches_the_calls_in_order(
    order: str,
    assessment: Assessment,
    conduct: str,
    capsys: pytest.CaptureFixture[str],
) -> None:
    in_order = scripted(assessment)
    expected = asyncio.run(
        in_order.sessions.turn(owner_uid=OWNER, state=started(in_order), text=TURN)
    )
    expected_events = [e["event"] for e in events(capsys)]
    h = scripted(assessment)

    async def scenario() -> Turned | ConductEnded:
        check, persona = held(h)
        task = speak(h, started(h))
        await settle()
        await finish_in(order, check, persona)
        ended = await task
        assert (check.count, persona.count) == (1, 1)
        return ended

    result = play(scenario())

    assert isinstance(result, Turned) and isinstance(expected, Turned)
    assert (result.reply, result.conduct, result.remaining_ms) == (
        expected.reply,
        conduct,
        expected.remaining_ms,
    )
    assert expected.conduct == conduct
    assert h.codec.verify(result.state).turns == (
        in_order.codec.verify(expected.state).turns
    )
    assert [e["event"] for e in events(capsys)] == expected_events


@pytest.mark.parametrize("order", ORDERS)
def test_r3_a_conduct_ending_drops_the_reply_and_stops_the_call(
    order: str, capsys: pytest.CaptureFixture[str]
) -> None:
    records = FakeGradingRecords()
    h = harness(
        conduct=FakeConduct(),
        persona=FakePersona(reply_text=f"{REPLY_CANARY} said the client."),
        records=records,
    )
    token = warned_once(h)
    capsys.readouterr()

    async def scenario() -> tuple[Turned | ConductEnded, Held]:
        check, persona = held(h)
        task = speak(h, token)
        await settle()
        if order == PERSONA_FIRST:
            persona.gate.set()
            await settle()
            assert persona.finished
        check.gate.set()
        return await task, persona

    result, persona = play(scenario())

    assert result == ConductEnded()
    assert persona.finished
    assert persona.cancelled is (order == CHECK_FIRST)
    assert [call[0] for call in records.calls] == ["close"]
    out = capsys.readouterr().out
    assert REPLY_CANARY not in out and TURN not in out
    assert [json.loads(line)["event"] for line in out.splitlines()] == ["conduct_ended"]


@pytest.mark.parametrize("order", ORDERS)
def test_r3_a_failed_check_drops_the_reply_and_stops_the_call(
    order: str, capsys: pytest.CaptureFixture[str]
) -> None:
    h = scripted(failure=ConductUnavailable())
    token = started(h)
    capsys.readouterr()

    async def scenario() -> Held:
        check, persona = held(h)
        task = speak(h, token)
        await settle()
        if order == PERSONA_FIRST:
            persona.gate.set()
            await settle()
        check.gate.set()
        with pytest.raises(ConductUnavailable):
            await task
        return persona

    persona = play(scenario())

    assert persona.finished
    assert persona.cancelled is (order == CHECK_FIRST)
    assert [e["event"] for e in events(capsys)] == ["conduct_unavailable"]


@pytest.mark.parametrize("order", ORDERS)
def test_r5_a_persona_failure_is_reported_once_the_check_clears(
    order: str, capsys: pytest.CaptureFixture[str]
) -> None:
    h = scripted()
    h.persona.failure = PersonaFailure.TIMEOUT
    token = started(h)
    capsys.readouterr()

    async def scenario() -> None:
        check, persona = held(h)
        task = speak(h, token)
        await settle()
        await finish_in(order, check, persona)
        with pytest.raises(PersonaUnavailable) as caught:
            await task
        assert caught.value.code is PersonaFailure.TIMEOUT
        assert caught.value.__cause__ is None

    play(scenario())

    assert [e["event"] for e in events(capsys)] == ["persona_failed"]


def test_r3_a_persona_failure_never_hides_a_conduct_ending(
    capsys: pytest.CaptureFixture[str],
) -> None:
    h = scripted()
    token = warned_once(h)
    h.persona.failure = PersonaFailure.HTTP_ERROR
    capsys.readouterr()

    async def scenario() -> Turned | ConductEnded:
        check, persona = held(h)
        task = speak(h, token)
        await settle()
        await finish_in(PERSONA_FIRST, check, persona)
        return await task

    assert play(scenario()) == ConductEnded()
    assert [e["event"] for e in events(capsys)] == ["conduct_ended"]


def drop_a_broken_persona_call(when: str) -> None:
    """Fail the check while the persona adapter has a bug.

    It is its own function so that nothing keeps the dropped call alive after
    it. asyncio reports an unread error only when the call is collected.
    """
    h = scripted(failure=ConductUnavailable())

    async def broken(**_kwargs: Any) -> Any:
        if when == "before the check":
            raise RuntimeError(REPLY_CANARY)
        try:
            await asyncio.Event().wait()
        finally:
            raise RuntimeError(REPLY_CANARY)

    h.persona.reply = broken  # type: ignore[method-assign]

    async def scenario() -> None:
        check = Held(h.conduct.assess)
        h.conduct.assess = check  # type: ignore[method-assign]
        task = speak(h, started(h))
        await settle()
        check.gate.set()
        with pytest.raises(ConductUnavailable):
            await task

    play(scenario())


@pytest.mark.parametrize("when", ["before the check", "while it is stopped"])
def test_r3_a_dropped_adapter_bug_is_never_logged_by_the_event_loop(
    when: str, caplog: pytest.LogCaptureFixture, capsys: pytest.CaptureFixture[str]
) -> None:
    """A task error that nobody reads is printed by asyncio, message and all."""
    drop_a_broken_persona_call(when)
    gc.collect()

    captured = capsys.readouterr()
    assert REPLY_CANARY not in caplog.text + captured.out + captured.err


# R4, R6: deadlines


def test_r6_a_deadline_stops_both_calls() -> None:
    async def scenario() -> None:
        h = scripted()
        check, persona = held(h)
        token = started(h)
        with pytest.raises(TimeoutError):
            async with asyncio.timeout(0.01):
                await h.sessions.turn(
                    owner_uid=OWNER, state=token, text=TURN, spoken=True
                )

        assert check.cancelled and persona.cancelled

    play(scenario())


@pytest.mark.parametrize("order", ORDERS)
def test_r5_a_deadline_with_one_call_finished_drops_the_turn(
    order: str, capsys: pytest.CaptureFixture[str]
) -> None:
    h = scripted()
    token = started(h)
    capsys.readouterr()

    async def scenario() -> tuple[Held, Held]:
        check, persona = held(h)
        finished, running = (
            (check, persona) if order == CHECK_FIRST else (persona, check)
        )
        task = speak(h, token)
        await settle()
        finished.gate.set()
        await settle()
        assert finished.finished and not running.finished

        # What a deadline does to the turn it guards.
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task
        return finished, running

    finished, running = play(scenario())

    assert running.cancelled and not finished.cancelled
    assert events(capsys) == []


def test_r4_a_deadline_right_after_the_ending_still_leaves_the_record() -> None:
    """The persona call is slow to stop, and the deadline lands while it does."""
    records = FakeGradingRecords()
    h = harness(conduct=FakeConduct(), records=records)
    token = warned_once(h)
    stopping = asyncio.Event()

    async def stubborn(**_kwargs: Any) -> Any:
        try:
            await asyncio.Event().wait()
        finally:
            stopping.set()
            await asyncio.sleep(0.05)

    async def scenario() -> None:
        h.persona.reply = stubborn  # type: ignore[method-assign]
        check = Held(h.conduct.assess)
        h.conduct.assess = check  # type: ignore[method-assign]
        task = speak(h, token)
        await settle()
        check.gate.set()
        await stopping.wait()
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task
        await settle()

    play(scenario())

    assert [call[0] for call in records.calls] == ["close"]
    assert len(records.records) == 1


@pytest.mark.parametrize("outcome", ["ended", "check failed"])
def test_r6_a_turn_answers_only_after_a_slow_persona_call_has_stopped(
    outcome: str,
) -> None:
    h = harness(conduct=FakeConduct())
    token = warned_once(h)
    if outcome == "check failed":
        h.conduct.failure = ConductUnavailable()
    stopped = False

    async def slow_to_stop(**_kwargs: Any) -> Any:
        nonlocal stopped
        try:
            await asyncio.Event().wait()
        finally:
            await settle()
            stopped = True

    async def scenario() -> None:
        h.persona.reply = slow_to_stop  # type: ignore[method-assign]
        check = Held(h.conduct.assess)
        h.conduct.assess = check  # type: ignore[method-assign]
        task = speak(h, token)
        await settle()
        check.gate.set()
        await asyncio.gather(task, return_exceptions=True)
        assert stopped
        assert asyncio.all_tasks() == {asyncio.current_task()}

    play(scenario())
