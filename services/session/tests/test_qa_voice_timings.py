"""QA for #289: real log lines from the voice route, read by the timing script.

``test_voice_timings.py`` feeds the script lines written by hand. These feed it
the lines the service really writes, and check its calculated total against a
real run of one call after the other (a typed turn still works that way).

Time is virtual: the loop jumps to the next timer, so a turn of many seconds
runs at once and every duration is exact. Synthetic, with no network.
"""

import asyncio
import base64
import json
import selectors
from collections.abc import AsyncIterable, AsyncIterator
from dataclasses import dataclass
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import httpx
import pytest

from cst_session import voice
from cst_session.conduct import Assessment, ConductUnavailable
from cst_session.persona import PersonaFailure, PersonaReply, PersonaUnavailable
from cst_session.speech import (
    SYNTHESIS_FORMAT,
    TRANSCRIPTION_FORMAT,
    AudioFormat,
    ProviderUnavailableError,
    TranscriptEvent,
)
from cst_session.voice import VOICE_TURN_DEADLINE_S, VOICE_TURNS_PATH
from scripts import voice_timings
from scripts.voice_timings import Summary, summary
from tests.api_fakes import TOKEN
from tests.conduct_fakes import DEMEANING, NO_CONCERN
from tests.lifecycle_fakes import LIMIT_MS, T0, Harness, harness, started
from tests.test_voice_turn_api import HEARD, REPLY_AUDIO, SPEECH, voice_app

STT_S = 0.7
TTS_S = 0.9
SPEECH_OR_LIMIT = "speech failed, or the turn hit its time limit"
MEASURED = "Whole turn, both calls together (measured)"
ONE_AFTER_THE_OTHER = "Whole turn, one after the other (calculated)"


class JumpingSelector(selectors.SelectSelector):
    """Moves the clock to the next timer instead of waiting for it."""

    now = 0.0

    def select(
        self, timeout: float | None = None
    ) -> list[tuple[selectors.SelectorKey, int]]:
        if timeout is not None and timeout > 0:
            self.now += timeout
            timeout = 0
        return super().select(timeout)


class VirtualLoop(asyncio.SelectorEventLoop):
    def __init__(self) -> None:
        self._jumping = JumpingSelector()
        super().__init__(self._jumping)
        # Windows would otherwise run a timer up to 16 ms early.
        self._clock_resolution = 1e-6

    def time(self) -> float:
        return self._jumping.now


@dataclass
class TimedProvider:
    """Speech that takes its time, and can fail or say nothing."""

    heard: str = HEARD
    stt_s: float = STT_S
    stt_error: Exception | None = None
    chunks: int = 1

    async def transcribe(
        self,
        audio: AsyncIterable[bytes],
        audio_format: AudioFormat = TRANSCRIPTION_FORMAT,
    ) -> AsyncIterator[TranscriptEvent]:
        await asyncio.sleep(self.stt_s)
        if self.stt_error is not None:
            raise self.stt_error
        yield TranscriptEvent(text=self.heard, is_final=True)

    async def synthesize(
        self, text: str, audio_format: AudioFormat = SYNTHESIS_FORMAT
    ) -> AsyncIterator[bytes]:
        await asyncio.sleep(TTS_S)
        for _ in range(self.chunks):
            yield REPLY_AUDIO


@dataclass
class Ran:
    response: httpx.Response
    took_ms: int
    lines: list[dict[str, Any]]

    def line(self, event: str) -> dict[str, Any]:
        (line,) = [line for line in self.lines if line["event"] == event]
        return line

    @property
    def summary(self) -> Summary:
        """What the script makes of these lines, in the shape gcloud saves."""
        return summary([{"jsonPayload": line} for line in self.lines])


@dataclass
class Turns:
    """Runs one turn on the virtual clock, with calls that take their time."""

    monkeypatch: pytest.MonkeyPatch
    capsys: pytest.CaptureFixture[str]

    def run(
        self,
        *,
        spoken: bool = True,
        check_s: float = 2.1,
        persona_s: float = 1.7,
        check: Assessment | Exception = NO_CONCERN,
        persona_error: Exception | None = None,
        provider: TimedProvider | None = None,
        h: Harness | None = None,
        state: str | None = None,
        elapsed_ms: int = 0,
    ) -> Ran:
        h = h if h is not None else harness()
        state = state if state is not None else started(h)

        async def assess(**_: object) -> Assessment:
            await asyncio.sleep(check_s)
            if isinstance(check, Exception):
                raise check
            return check

        async def reply(**_: object) -> PersonaReply:
            await asyncio.sleep(persona_s)
            if persona_error is not None:
                raise persona_error
            return PersonaReply(text="A made-up reply.")

        h.conduct.assess = assess  # type: ignore[method-assign]
        h.persona.reply = reply  # type: ignore[method-assign]
        target = voice_app(provider or TimedProvider(), h=h)  # type: ignore[arg-type]
        body = {"state": state}
        if spoken:
            path, body["audio"] = VOICE_TURNS_PATH, base64.b64encode(SPEECH).decode()
        else:
            path, body["text"] = "/v1/sessions/turns", HEARD

        async def post() -> tuple[httpx.Response, int]:
            loop = asyncio.get_running_loop()
            h.clock.now_ms = lambda: (  # type: ignore[method-assign]
                T0 + elapsed_ms + round(loop.time() * 1000)
            )
            self.monkeypatch.setattr(
                voice, "time", SimpleNamespace(perf_counter=loop.time)
            )
            transport = httpx.ASGITransport(target.client.app)
            began = loop.time()
            async with httpx.AsyncClient(
                transport=transport, base_url="http://session.test"
            ) as client:
                response = await client.post(
                    path, json=body, headers={"Authorization": f"Bearer {TOKEN}"}
                )
            return response, round((loop.time() - began) * 1000)

        self.capsys.readouterr()
        with asyncio.Runner(loop_factory=VirtualLoop) as runner:
            response, took_ms = runner.run(post())
        out = self.capsys.readouterr().out
        return Ran(response, took_ms, [json.loads(line) for line in out.splitlines()])


@pytest.fixture
def turns(monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]) -> Turns:
    return Turns(monkeypatch, capsys)


# --- The times, and the calculated total -------------------------------------------


@pytest.mark.parametrize(
    ("check_s", "persona_s"),
    [(2.1, 1.7), (1.7, 2.1), (2.0, 2.0), (7.9, 0.2), (0.2, 11.0)],
    ids=["check last", "persona last", "together", "slow check", "slow persona"],
)
@pytest.mark.parametrize("check", [NO_CONCERN, DEMEANING], ids=["clear", "warning"])
def test_the_calculated_total_is_what_one_after_the_other_really_takes(
    turns: Turns, check_s: float, persona_s: float, check: Assessment
) -> None:
    spoken = turns.run(check_s=check_s, persona_s=persona_s, check=check)
    # A typed turn still makes the two calls one after the other.
    typed = turns.run(spoken=False, check_s=check_s, persona_s=persona_s, check=check)

    assert spoken.response.status_code == typed.response.status_code == 200
    assert spoken.response.json()["conduct"] == typed.response.json()["conduct"]
    line = spoken.line("voice_turn")
    assert (line["conduct_ms"], line["persona_ms"]) == (
        round(check_s * 1000),
        round(persona_s * 1000),
    )
    assert line["total_ms"] == spoken.took_ms
    speech_ms = line["stt_ms"] + line["tts_ms"]
    assert speech_ms == round((STT_S + TTS_S) * 1000)
    old_total = typed.took_ms + speech_ms
    assert spoken.summary.timed == 1
    assert spoken.summary.rows[MEASURED] == (spoken.took_ms, spoken.took_ms)
    assert spoken.summary.rows[ONE_AFTER_THE_OTHER] == (old_total, old_total)


def test_a_reply_that_was_not_spoken_is_left_out_by_the_script(turns: Turns) -> None:
    ran = turns.run(provider=TimedProvider(chunks=0))

    assert ran.response.status_code == 200 and ran.response.json()["audio"] is None
    assert (ran.summary.timed, ran.summary.untimed) == (0, {"a time is missing": 1})


def test_a_conduct_ending_logs_its_whole_wait_under_its_own_name(turns: Turns) -> None:
    """It isn't the persona's time, so it must not be called that."""
    h = harness()
    warned = turns.run(h=h, check=DEMEANING).response.json()["state"]

    ended = turns.run(h=h, state=warned, check=DEMEANING)

    assert ended.response.json()["conduct"] == "ended"
    line = ended.line("voice_turn_conduct_ended")
    assert set(line) == {"severity", "message", "event", "stt_ms", "duration_ms"}
    assert (line["stt_ms"], line["duration_ms"]) == (700, 2_100)
    assert ended.summary.timed == 0
    assert ended.summary.untimed == {"the session ended for conduct": 1}


# --- Turns that fail ---------------------------------------------------------------


@pytest.mark.parametrize(
    ("failing", "status", "why"),
    [
        ({"check": ConductUnavailable()}, 503, "the conduct check failed"),
        (
            {"persona_error": PersonaUnavailable(PersonaFailure.TIMEOUT)},
            503,
            "the persona failed",
        ),
        (
            {"provider": TimedProvider(stt_error=ProviderUnavailableError("x"))},
            503,
            SPEECH_OR_LIMIT,
        ),
        (
            {"provider": TimedProvider(stt_s=VOICE_TURN_DEADLINE_S + 1)},
            504,
            SPEECH_OR_LIMIT,
        ),
        (
            {"provider": TimedProvider(stt_s=VOICE_TURN_DEADLINE_S - 1)},
            504,
            SPEECH_OR_LIMIT,
        ),
        ({"provider": TimedProvider(heard=" ")}, 422, "nothing was heard"),
        (
            {"elapsed_ms": LIMIT_MS - 1_000},
            409,
            "the session was refused, such as out of time",
        ),
        ({"persona_error": RuntimeError("synthetic")}, 500, "an unexpected error"),
    ],
    ids=[
        "check",
        "persona",
        "speech",
        "deadline in speech",
        "deadline in the calls",
        "nothing heard",
        "out of time during the turn",
        "unexpected error",
    ],
)
def test_a_turn_that_fails_is_counted_once_by_its_reason_and_never_timed(
    turns: Turns, failing: dict[str, Any], status: int, why: str
) -> None:
    ran = turns.run(**failing)

    assert ran.response.status_code == status
    assert (ran.summary.timed, ran.summary.untimed) == (0, {why: 1})


# --- The file, as gcloud and Windows PowerShell save it ----------------------------


def test_whole_and_decimal_numbers_are_both_read(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    saved = """[
      {"jsonPayload": {"audio_ms": 3200, "chars": 80, "conduct_ms": 2100.0,
       "event": "voice_turn", "message": "voice_turn", "persona_ms": 1700,
       "stt_ms": 7e2, "total_ms": 3700, "tts_ms": 900.5}}
    ]"""
    path = tmp_path / "voice-timings.json"
    path.write_bytes(saved.replace("\n", "\r\n").encode("utf-16"))

    assert voice_timings.main([str(path)]) == 0
    out = capsys.readouterr().out
    assert "Turns timed: 1" in out
    assert "3.70" in out and "5.40" in out


def test_a_search_that_found_nothing_is_said_plainly(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    path = tmp_path / "voice-timings.json"
    path.write_bytes("[]\r\n".encode("utf-16"))

    assert voice_timings.main([str(path)]) == 1
    assert "No timed spoken turn in the file." in capsys.readouterr().err
