"""Times real turns through the session service's HTTP routes (#287).

The two model calls are stand-ins that wait as long as the real ones typically
do: 2.1 s for the conduct check and 2.0 s for the persona. Everything else is
the real app: access check, signed state, conduct rules, logs. Speech is a
stand-in that answers at once, and every line is made up.

Run from ``services/session``:

    PYTHONPATH=. uv run --frozen python \
        ../../specs/287-overlap-conduct-persona/demo-turns.py SCENE
"""

import asyncio
import contextlib
import io
import json
import sys
import time
from typing import Any

from tests.api_fakes import TOKEN
from tests.conduct_fakes import DEMEANING, FakeConduct
from tests.lifecycle_fakes import FakeGradingRecords, FakePersona, harness, started
from tests.test_voice_turn_api import HEARD, SpyProvider, Voice, voice_app

from cst_session.conduct import ConductUnavailable

CHECK_S = 2.1
PERSONA_S = 2.0
# For the turns the check stops: a persona that would still be talking.
SLOW_PERSONA_S = 6.0
REPLY = "I guess it has been a stressful term."


class TimedCall:
    """A model call that takes ``seconds`` and says how it finished."""

    def __init__(self, call: Any, seconds: float) -> None:
        self.call, self.seconds, self.outcome = call, seconds, "never started"

    async def __call__(self, **kwargs: Any) -> Any:
        self.outcome = "running"
        try:
            await asyncio.sleep(self.seconds)
        except asyncio.CancelledError:
            self.outcome = "stopped"
            raise
        self.outcome = "finished"
        return await self.call(**kwargs)


def timed_app(persona_s: float = PERSONA_S, **conduct: Any) -> tuple[Voice, TimedCall]:
    h = harness(
        conduct=FakeConduct(**conduct),
        persona=FakePersona(reply_text=REPLY),
        records=FakeGradingRecords(),
    )
    target = voice_app(provider=SpyProvider(), h=h)
    return target, slowed(target, persona_s)


def slowed(target: Voice, persona_s: float) -> TimedCall:
    persona = TimedCall(target.h.persona.reply, persona_s)
    target.h.conduct.assess = TimedCall(  # type: ignore[method-assign]
        target.h.conduct.assess, CHECK_S
    )
    target.h.persona.reply = persona  # type: ignore[method-assign]
    return persona


def timed(send: Any) -> tuple[Any, float, str]:
    logs = io.StringIO()
    begun = time.perf_counter()
    with contextlib.redirect_stdout(logs):
        response = send()
    return response, time.perf_counter() - begun, logs.getvalue()


def text_turn(target: Voice, state: str) -> Any:
    return target.client.post(
        "/v1/sessions/turns",
        json={"state": state, "text": HEARD},
        headers={"Authorization": f"Bearer {TOKEN}"},
    )


def show_stopped(response: Any, seconds: float, logs: str, persona: TimedCall) -> None:
    body = {k: v for k, v in response.json().items() if k != "heard"}
    print(f"answer after    {seconds:.1f} s · HTTP {response.status_code}")
    print(f"body            {json.dumps(body)}")
    print(f"persona call    {persona.outcome} (it would have taken {SLOW_PERSONA_S} s)")
    print(f"log events      {[json.loads(line)['event'] for line in logs.splitlines()]}")
    print(f"reply in logs   {'yes' if REPLY in logs else 'no'}")
    assert persona.outcome == "stopped" and REPLY not in logs + response.text


def times() -> None:
    target, _ = timed_app()
    state = started(target.h)
    typed, typed_s, _ = timed(lambda: text_turn(target, state))
    spoken, spoken_s, _ = timed(lambda: target.turn(state))
    assert typed.status_code == spoken.status_code == 200
    assert typed.json()["reply"] == spoken.json()["reply"] == REPLY
    print(f"conduct check   {CHECK_S} s")
    print(f"persona         {PERSONA_S} s")
    print(f"typed turn      {typed_s:.1f} s   one after the other, as before")
    print(f"spoken turn     {spoken_s:.1f} s   together")
    print("same reply      yes")
    assert typed_s > CHECK_S + PERSONA_S - 0.1 and spoken_s < CHECK_S + 0.6


def ended() -> None:
    target, _ = timed_app(by_turn={HEARD: DEMEANING})
    warned, _, _ = timed(lambda: target.turn(started(target.h)))
    print(f"first turn      conduct: {warned.json()['conduct']}")
    persona = TimedCall(target.h.persona.reply, SLOW_PERSONA_S)
    target.h.persona.reply = persona  # type: ignore[method-assign]
    response, seconds, logs = timed(lambda: target.turn(warned.json()["state"]))
    show_stopped(response, seconds, logs, persona)
    records = target.h.records
    assert records is not None and len(records.records) == 1
    print("grading record  closed, so the session can't be graded")


def failed() -> None:
    target, persona = timed_app(SLOW_PERSONA_S, failure=ConductUnavailable())
    state = started(target.h)
    response, seconds, logs = timed(lambda: target.turn(state))
    show_stopped(response, seconds, logs, persona)


if __name__ == "__main__":
    {"times": times, "ended": ended, "failed": failed}[sys.argv[1]]()
