"""How long the conduct check and the persona took, on one log line (#289).

On a spoken turn the two run together (#287), so the turn waits for the slower
one. The line needs each call's own time, to show what the turn took and what it
would have taken with one call after the other.
"""

import asyncio
import json
from typing import Any

import pytest

from cst_session.lifecycle import Turned
from cst_session.voice import VOICE_TURNS_PATH
from tests.api_fakes import TOKEN
from tests.lifecycle_fakes import OWNER, Harness, harness, started
from tests.test_voice_turn_api import HEARD, SpyProvider, log_lines, voice_app

CHECK_MS = 2_100
PERSONA_MS = 1_700


def timed(h: Harness, *, spoken: bool) -> Harness:
    """Each call moves the clock by its own time when it ends.

    Spoken, the persona ends first and the check ``CHECK_MS`` after both began.
    Typed, they run one after the other.
    """
    check, reply = h.conduct.assess, h.persona.reply
    persona_done = asyncio.Event()

    async def slow_check(**kwargs: Any) -> Any:
        if spoken:
            await persona_done.wait()
        h.clock.now += CHECK_MS - (PERSONA_MS if spoken else 0)
        return await check(**kwargs)

    async def slow_reply(**kwargs: Any) -> Any:
        h.clock.now += PERSONA_MS
        persona_done.set()
        return await reply(**kwargs)

    h.conduct.assess = slow_check  # type: ignore[method-assign]
    h.persona.reply = slow_reply  # type: ignore[method-assign]
    return h


@pytest.mark.parametrize("spoken", [True, False])
def test_a_turn_reports_each_calls_own_time(spoken: bool) -> None:
    h = harness()
    token = started(h)
    timed(h, spoken=spoken)

    turned = asyncio.run(
        h.sessions.turn(owner_uid=OWNER, state=token, text="Hello.", spoken=spoken)
    )

    assert isinstance(turned, Turned)
    assert (turned.conduct_ms, turned.persona_ms) == (CHECK_MS, PERSONA_MS)


def test_the_voice_line_carries_both_times_and_no_words(
    capsys: pytest.CaptureFixture[str],
) -> None:
    h = harness()
    token = started(h)
    target = voice_app(h=timed(h, spoken=True))
    capsys.readouterr()

    assert target.turn(token).status_code == 200

    lines = log_lines(capsys)
    (line,) = [line for line in lines if line["event"] == "voice_turn"]
    assert line["conduct_ms"] == CHECK_MS
    assert line["persona_ms"] == PERSONA_MS
    words = {key for key, value in line.items() if not isinstance(value, int)}
    assert words == {"severity", "message", "event"}
    assert HEARD not in json.dumps(lines)
    assert h.persona.reply_text not in json.dumps(lines)


def test_the_times_never_reach_the_app() -> None:
    h = harness()
    spoken = voice_app(h=h).turn(started(h)).json()
    typed = voice_app(h=h).client.post(
        VOICE_TURNS_PATH.replace("voice-turns", "turns"),
        json={"state": started(h), "text": "Hello."},
        headers={"Authorization": f"Bearer {TOKEN}"},
    )

    assert "reply" in spoken and "reply" in typed.json()
    assert "conduct_ms" not in spoken and "persona_ms" not in spoken
    assert "conduct_ms" not in typed.json() and "persona_ms" not in typed.json()


def test_a_turn_whose_reply_was_not_spoken_has_no_speech_time(
    capsys: pytest.CaptureFixture[str],
) -> None:
    """Speech that fails at once would otherwise look like fast speech."""
    target = voice_app(SpyProvider(synthesize_chunks=0))
    token = started(target.h)
    capsys.readouterr()

    target.turn(token)

    (line,) = [line for line in log_lines(capsys) if line["event"] == "voice_turn"]
    assert "tts_ms" not in line
    assert "conduct_ms" in line and "total_ms" in line
