"""Fakes for lifecycle tests: a settable clock, a scripted persona, a spy grader
and an in-memory grading record (#68).

The conduct classifier double lives in ``tests/conduct_fakes.py``.

Everything is synthetic, and nothing touches the network or a store.
"""

import asyncio
from collections.abc import Coroutine, Mapping, Sequence
from dataclasses import dataclass, field, replace
from datetime import datetime
from typing import Any

from cst_session.grading import GradingRecordUnavailable, GradingUnavailable
from cst_session.handoff import CompletedSession
from cst_session.lifecycle import Sessions, Turned
from cst_session.persona import (
    PersonaFailure,
    PersonaMessage,
    PersonaReply,
    PersonaUnavailable,
)
from cst_session.scenarios import Catalogue, load_catalogue
from cst_session.scenarios.prompts import Prompts, load_prompts
from cst_session.state import StateCodec
from tests.conduct_fakes import FakeConduct
from tests.state_fixtures import KEY

OWNER = "synthUid001"
OTHER_OWNER = "synthUid002"
T0 = 1_790_000_000_000
LIMIT_MS = 10 * 60_000
GRACE_MS = 60_000


def run[T](coroutine: Coroutine[Any, Any, T]) -> T:
    return asyncio.run(coroutine)


class FakeClock:
    def __init__(self, now_ms: int = T0) -> None:
        self.now = now_ms

    def now_ms(self) -> int:
        return self.now

    def at(self, elapsed_ms: int) -> None:
        self.now = T0 + elapsed_ms


@dataclass
class PersonaCall:
    system_prompt: str
    history: list[PersonaMessage]


@dataclass
class FakePersona:
    """Replies from a script, records each call, and can move the clock or fail."""

    reply_text: str = "I guess it has been a stressful term."
    failure: PersonaFailure | None = None
    clock: FakeClock | None = None
    advance_ms: int = 0
    calls: list[PersonaCall] = field(default_factory=list)

    async def reply(
        self, *, system_prompt: str, history: Sequence[PersonaMessage]
    ) -> PersonaReply:
        self.calls.append(PersonaCall(system_prompt, list(history)))
        if self.clock is not None:
            self.clock.now += self.advance_ms
        if self.failure is not None:
            raise PersonaUnavailable(self.failure, status_code=503)
        return PersonaReply(text=self.reply_text)


def synthetic_report(scenario_id: str = "routine_intake") -> dict[str, object]:
    """A minimal live-shaped ``cst.report`` 2.x stand-in. The lifecycle never reads it."""
    return {
        "contract": "cst.report",
        "contract_version": "2.0.0",
        "synthetic": False,
        "state": "pending",
        "scenario": {"id": scenario_id, "version": "1.0.0"},
        "modality": "text",
    }


@dataclass
class SpyGrader:
    received: list[CompletedSession] = field(default_factory=list)
    available: bool = False
    failure: GradingUnavailable | None = None
    report: Mapping[str, object] | None = None
    capacity: bool = True

    def has_capacity(self) -> bool:
        return self.capacity

    async def grade(self, session: CompletedSession) -> Mapping[str, object]:
        self.received.append(session)
        if self.failure is not None:
            raise self.failure
        if not self.available:
            raise GradingUnavailable()
        return self.report or synthetic_report(session.scenario.id)


@dataclass
class FakeGradingRecords:
    """The grading record in memory: create-only, first writer wins.

    ``claim_failures`` and ``close_failures`` make that many calls fail first.
    """

    records: dict[str, datetime] = field(default_factory=dict)
    calls: list[tuple[str, str, datetime]] = field(default_factory=list)
    claim_failures: int = 0
    close_failures: int = 0

    async def claim(self, session_id: str, expires_at: datetime) -> bool:
        self.calls.append(("claim", session_id, expires_at))
        if self.claim_failures:
            self.claim_failures -= 1
            raise GradingRecordUnavailable()
        return self._create(session_id, expires_at)

    async def close(self, session_id: str, expires_at: datetime) -> bool:
        self.calls.append(("close", session_id, expires_at))
        if self.close_failures:
            self.close_failures -= 1
            raise GradingRecordUnavailable()
        return self._create(session_id, expires_at)

    def _create(self, session_id: str, expires_at: datetime) -> bool:
        if session_id in self.records:
            return False
        self.records[session_id] = expires_at
        return True


@dataclass
class Harness:
    sessions: Sessions
    clock: FakeClock
    persona: FakePersona
    grader: SpyGrader
    conduct: FakeConduct
    catalogue: Catalogue
    prompts: Prompts
    codec: StateCodec
    records: FakeGradingRecords | None = None


def harness(
    *,
    catalogue: Catalogue | None = None,
    persona: FakePersona | None = None,
    conduct: FakeConduct | None = None,
    key: bytes = KEY,
    records: FakeGradingRecords | None = None,
) -> Harness:
    """The lifecycle with fakes. ``records`` set means live grading is configured."""
    clock = FakeClock()
    persona = persona if persona is not None else FakePersona()
    persona.clock = clock
    grader = SpyGrader()
    conduct = conduct if conduct is not None else FakeConduct()
    catalogue = catalogue if catalogue is not None else load_catalogue()
    prompts = load_prompts()
    codec = StateCodec(key)
    sessions = Sessions(
        catalogue=catalogue,
        prompts=prompts,
        codec=codec,
        persona=persona,
        grader=grader,
        conduct=conduct,
        clock=clock,
        records=records,
    )
    return Harness(
        sessions, clock, persona, grader, conduct, catalogue, prompts, codec, records
    )


def live_harness(**kwargs: Any) -> Harness:
    """Live grading configured: a reporting grader and an empty grading record."""
    h = harness(records=FakeGradingRecords(), **kwargs)
    h.grader.available = True
    return h


def with_release(catalogue: Catalogue, scenario_id: str, released: bool) -> Catalogue:
    return Catalogue(
        tuple(
            replace(scenario, released=released)
            if scenario.id == scenario_id
            else scenario
            for scenario in catalogue.scenarios
        )
    )


def crisis_released_catalogue() -> Catalogue:
    """The committed catalogue with ``crisis_risk`` released, for crisis-path tests.

    The shipped config holds crisis_risk back (owner decision CD-6, #183), but its
    opt-in, persona, safeguards and refusals stay built and tested against this.
    """
    return with_release(load_catalogue(), "crisis_risk", released=True)


def with_version(catalogue: Catalogue, scenario_id: str, version: str) -> Catalogue:
    return Catalogue(
        tuple(
            replace(scenario, version=version)
            if scenario.id == scenario_id
            else scenario
            for scenario in catalogue.scenarios
        )
    )


def started(h: Harness, scenario_id: str = "routine_intake", **kwargs: Any) -> str:
    options: dict[str, Any] = {
        "crisis_opt_in": scenario_id == "crisis_risk",
        "save_transcript": True,
    }
    options.update(kwargs)
    return h.sessions.start(owner_uid=OWNER, scenario_id=scenario_id, **options).state


def take_turns(h: Harness, token: str, count: int, step_ms: int = 1_000) -> str:
    for number in range(count):
        h.clock.now += step_ms
        result = run(
            h.sessions.turn(
                owner_uid=OWNER, state=token, text=f"Student turn {number}."
            )
        )
        assert isinstance(result, Turned)
        token = result.state
    return token
