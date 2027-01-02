"""Shows the new log line and the timing script on made-up spoken turns (#289).

Each turn goes through the real voice route, the real session code and the real
logger. The speech and model calls are fakes that wait, ten times faster than the
live ones. Nothing is sent, and every line is made up.

Run from ``services/session``:

    PYTHONPATH=. uv run --frozen python ../../specs/289-voice-timings/demo-timings.py SCENE
"""

import asyncio
import contextlib
import io
import json
import random
import sys
import tempfile
import time
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

from scripts import voice_timings
from tests.lifecycle_fakes import harness, started
from tests.test_voice_turn_api import SpyProvider, voice_app

TURNS = 30


class WaitingProvider(SpyProvider):
    async def transcribe(self, audio: Any) -> AsyncIterator[Any]:
        await asyncio.sleep(0.07)
        async for event in super().transcribe(audio):
            yield event

    async def synthesize(self, text: str) -> AsyncIterator[bytes]:
        await asyncio.sleep(0.1)
        async for chunk in super().synthesize(text):
            yield chunk


def turns(count: int, silent: int = 0) -> list[dict[str, Any]]:
    """Every log line of ``count`` spoken turns, then ``silent`` turns with no words."""
    chance = random.Random(289)
    h = harness()
    h.clock.now_ms = lambda: round(time.time() * 1000)  # type: ignore[method-assign]
    check, reply = h.conduct.assess, h.persona.reply

    async def waiting_check(**kwargs: Any) -> Any:
        await asyncio.sleep(chance.uniform(0.15, 0.35))
        return await check(**kwargs)

    async def waiting_reply(**kwargs: Any) -> Any:
        await asyncio.sleep(chance.uniform(0.15, 0.30))
        return await reply(**kwargs)

    h.conduct.assess = waiting_check  # type: ignore[method-assign]
    h.persona.reply = waiting_reply  # type: ignore[method-assign]
    target = voice_app(WaitingProvider(), h=h)
    log = io.StringIO()
    with contextlib.redirect_stdout(log):
        for _ in range(count):
            assert target.turn(started(h)).status_code == 200
        target.provider.transcript = " "
        for _ in range(silent):
            assert target.turn(started(h)).status_code == 422
    return [json.loads(line) for line in log.getvalue().splitlines()]


def line() -> None:
    (only,) = [entry for entry in turns(1) if entry["event"] == "voice_turn"]
    for name, value in only.items():
        print(f"{name:<12} {value}")
    assert {"conduct_ms", "persona_ms"} <= set(only)


def report() -> None:
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "lines.json"
        path.write_text(json.dumps([{"jsonPayload": entry} for entry in turns(TURNS, silent=1)]))
        assert voice_timings.main([str(path)]) == 0


def older() -> None:
    lines = [{key: value for key, value in entry.items() if key != "conduct_ms"} for entry in turns(3)]
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "lines.json"
        path.write_text(json.dumps([{"jsonPayload": entry} for entry in lines]))
        said = io.StringIO()
        with contextlib.redirect_stderr(said):
            assert voice_timings.main([str(path)]) == 1
    print(said.getvalue().strip())


if __name__ == "__main__":
    {"line": line, "report": report, "older": older}[sys.argv[1]]()
