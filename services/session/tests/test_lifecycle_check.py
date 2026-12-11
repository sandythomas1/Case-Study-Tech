"""``Sessions.check``: may this state take another turn? (#20 A5, T4)

The speech bench calls it before any clip lookup or provider call. It runs the
same verification as a turn (MAC, owner, scenario, start time) and the same
time and turn limits, raises the same rejections, and never calls the persona.
"""

import json
from typing import Any

import pytest

from cst_session.lifecycle import Checked
from cst_session.state import (
    MAX_STATE_TURNS,
    Rejection,
    SessionState,
    StateRejected,
    StateTurn,
)
from tests.lifecycle_fakes import (
    LIMIT_MS,
    OTHER_OWNER,
    OWNER,
    Harness,
    crisis_released_catalogue,
    harness,
    started,
    with_version,
)


def resign(h: Harness, token: str, **changes: Any) -> str:
    fields = h.codec.verify(token).model_dump()
    fields.update(changes)
    return h.codec.sign(SessionState.model_validate(fields))


def with_turns(h: Harness, token: str, count: int) -> str:
    speakers = ("student", "client")
    turns = [
        StateTurn(speaker=speakers[i % 2], text="Synthetic.", at_ms=i)  # type: ignore[arg-type]
        for i in range(count)
    ]
    return resign(h, token, turns=[t.model_dump() for t in turns])


def refused(h: Harness, token: object, owner: str = OWNER) -> StateRejected:
    with pytest.raises(StateRejected) as caught:
        h.sessions.check(owner_uid=owner, state=token)
    return caught.value


def test_a_fresh_state_passes_with_its_scenario_and_remaining_time() -> None:
    h = harness()
    token = started(h)
    h.clock.at(1_500)

    assert h.sessions.check(owner_uid=OWNER, state=token) == Checked(
        scenario_id="routine_intake", remaining_ms=LIMIT_MS - 1_500
    )
    assert h.persona.calls == []


def test_the_crisis_scenario_is_reported_so_the_caller_can_refuse_it() -> None:
    h = harness(catalogue=crisis_released_catalogue())
    token = started(h, "crisis_risk")

    assert h.sessions.check(owner_uid=OWNER, state=token).scenario_id == "crisis_risk"


def test_one_millisecond_before_the_limit_passes() -> None:
    h = harness()
    token = started(h)
    h.clock.at(LIMIT_MS - 1)

    assert h.sessions.check(owner_uid=OWNER, state=token).remaining_ms == 1


def test_the_time_limit_is_refused_and_logged(
    capsys: pytest.CaptureFixture[str],
) -> None:
    h = harness()
    token = started(h)
    capsys.readouterr()
    h.clock.at(LIMIT_MS)

    error = refused(h, token)

    assert error.reason is Rejection.TIME_LIMIT
    events = [
        json.loads(line)["event"] for line in capsys.readouterr().out.splitlines()
    ]
    assert events == ["state_rejected_time_limit"]


@pytest.mark.parametrize("count", [MAX_STATE_TURNS - 1, MAX_STATE_TURNS])
def test_a_state_with_no_room_for_a_turn_pair_is_turn_limit(count: int) -> None:
    h = harness()
    token = with_turns(h, started(h), count)

    assert refused(h, token).reason is Rejection.TURN_LIMIT


def test_the_last_turn_pair_under_the_cap_passes() -> None:
    h = harness()
    token = with_turns(h, started(h), MAX_STATE_TURNS - 2)

    h.sessions.check(owner_uid=OWNER, state=token)


def test_another_students_state_is_refused() -> None:
    h = harness()
    assert refused(h, started(h), owner=OTHER_OWNER).reason is Rejection.FOREIGN


def test_a_tampered_or_missing_state_is_refused() -> None:
    h = harness()
    token = started(h)
    for bad in (token[:-2] + "AA", "", None, 5):
        assert refused(h, bad).reason is Rejection.INVALID


def test_a_scenario_version_mismatch_is_refused() -> None:
    h = harness()
    token = started(h)
    stale = harness(catalogue=with_version(h.catalogue, "routine_intake", "9.9.9"))
    stale.clock.now = h.clock.now

    assert refused(stale, token).reason is Rejection.SCENARIO


def test_check_never_signs_or_calls_the_persona() -> None:
    h = harness()
    token = started(h)

    h.sessions.check(owner_uid=OWNER, state=token)

    assert h.persona.calls == [] and h.grader.received == []
