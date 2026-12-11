"""The speech bench routes (#20, plan "API Contract"). Development only.

Every request passes, in order: the approval guard, the body caps, the signed
state check (``Sessions.check``), the crisis refusal and the manifest gate.
Only then is a provider called (T3, T4, T5, T13). A failure returns a fixed
code and no state, so nothing is signed for a failed attempt.

Audio and text stay in memory. The logs carry the provider key, stage timings,
audio length and reply length only (T6, DAT-7).
"""

import asyncio
import base64
import math
import time
from collections.abc import AsyncIterator, Callable, Mapping
from typing import Annotated, Final, NoReturn

from fastapi import Depends, FastAPI, HTTPException
from pydantic import BaseModel, ConfigDict, Field, StrictInt, StrictStr

from ..content_free_log import log_error, log_event
from ..identity.domain import Student
from ..lifecycle import ConductEnded, Sessions
from ..speech import (
    ProviderTimeoutError,
    SpeechProvider,
    SpeechProviderError,
    UnsupportedAudioError,
)
from ..speech.interface import BYTES_PER_SAMPLE, TRANSCRIPTION_FORMAT
from ..state import MAX_STATE_CHARS
from .clips import ClipLibrary, committed_clips
from .script import LINES

CLIPS_PATH: Final = "/v1/sessions/speech-bench/clips"
TURNS_PATH: Final = "/v1/sessions/speech-bench/turns"

# 20 s of 16 kHz mono s16le, under the 30 s abuse cap (T5-1).
MAX_AUDIO_BYTES: Final = 640_000
# One deadline over STT, the persona and TTS, inside the client's 25 s and the
# gateway's 30 s, so the innermost timeout fires first (AD-3).
BENCH_TURN_DEADLINE_S: Final = 24.0
# Turns one instance runs at once. A turn past this is refused, never queued,
# so waiting audio never piles up in memory.
BENCH_MAX_CONCURRENT_TURNS: Final = 2
_MAX_AUDIO_B64_CHARS: Final = 4 * math.ceil(MAX_AUDIO_BYTES / 3)
_BYTES_PER_MS: Final = TRANSCRIPTION_FORMAT.sample_rate_hz * BYTES_PER_SAMPLE // 1000
# Sent to the provider in 100 ms chunks, the way a client would stream it.
_CHUNK_BYTES: Final = 100 * _BYTES_PER_MS


class _BenchBody(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, hide_input_in_errors=True)

    state: StrictStr = Field(min_length=1, max_length=MAX_STATE_CHARS)


class ClipRequest(_BenchBody):
    index: StrictInt = Field(ge=0, lt=len(LINES))


class BenchTurnRequest(_BenchBody):
    # Checked against the listed bench providers, so an unknown one gets
    # ``provider_not_enabled``.
    provider: StrictStr = Field(max_length=32)
    audio: StrictStr = Field(min_length=1, max_length=_MAX_AUDIO_B64_CHARS)


class ClipResponse(BaseModel):
    audio: str
    # The synthetic reference line the clip reads, for the harness's WER.
    text: str


class Timings(BaseModel):
    stt_ms: int
    persona_ms: int
    tts_first_chunk_ms: int
    tts_ms: int
    total_ms: int


class BenchTurnResponse(BaseModel):
    transcript: str
    reply: str
    state: str
    remaining_ms: int
    audio: str
    timings: Timings


def _refuse(status: int, code: str) -> NoReturn:
    raise HTTPException(status_code=status, detail=code) from None


def _speech_failure(exc: SpeechProviderError | ValueError) -> tuple[int, str]:
    if isinstance(exc, UnsupportedAudioError):
        return 422, "invalid_audio"
    if isinstance(exc, ProviderTimeoutError):
        return 504, "speech_timeout"
    return 503, "speech_unavailable"


def _decoded_audio(text: str) -> bytes:
    """Raw 16 kHz s16le only: non-empty, whole samples, at most 20 s (T5-2)."""
    try:
        audio = base64.b64decode(text, validate=True)
    except ValueError:
        _refuse(422, "invalid_audio")
    if not audio or len(audio) % BYTES_PER_SAMPLE or len(audio) > MAX_AUDIO_BYTES:
        _refuse(422, "invalid_audio")
    return audio


def _elapsed_ms(since: float) -> int:
    return max(0, round((time.perf_counter() - since) * 1000))


async def _chunks(audio: bytes) -> AsyncIterator[bytes]:
    for start in range(0, len(audio), _CHUNK_BYTES):
        yield audio[start : start + _CHUNK_BYTES]


async def _transcript(provider: SpeechProvider, audio: bytes) -> str:
    async for event in provider.transcribe(_chunks(audio)):
        if event.is_final:
            return event.text
    raise SpeechProviderError("speech provider sent no final transcript")


def register_bench_routes(
    app: FastAPI,
    sessions: Sessions,
    providers: Mapping[str, SpeechProvider],
    guard: Callable[..., Student],
    clips: ClipLibrary | None = None,
) -> None:
    """Add the two bench routes to ``app``, each behind ``guard``.

    Added to the app itself, not through an included router, so the route walk
    in ``tests/test_session_access.py`` sees and checks each one.
    """
    library = clips if clips is not None else committed_clips()
    slots = asyncio.Semaphore(BENCH_MAX_CONCURRENT_TURNS)

    def benchable(owner_uid: str, state: str) -> None:
        """The state check, then the crisis refusal, before any audio is touched."""
        checked = sessions.check(owner_uid=owner_uid, state=state)
        scenario = next(
            (s for s in sessions.catalogue.scenarios if s.id == checked.scenario_id),
            None,
        )
        if scenario is None or scenario.crisis:
            _refuse(422, "scenario_unavailable")

    @app.post(CLIPS_PATH, response_model=ClipResponse)
    async def bench_clip(
        body: ClipRequest, student: Annotated[Student, Depends(guard)]
    ) -> ClipResponse:
        benchable(student.uid, body.state)
        audio = library.clip(body.index)
        if audio is None:
            _refuse(503, "speech_unavailable")
        return ClipResponse(
            audio=base64.b64encode(audio).decode("ascii"),
            text=LINES[body.index],
        )

    @app.post(TURNS_PATH, response_model=BenchTurnResponse)
    async def bench_turn(
        body: BenchTurnRequest, student: Annotated[Student, Depends(guard)]
    ) -> BenchTurnResponse:
        started = time.perf_counter()
        provider = providers.get(body.provider)
        if provider is None:
            _refuse(422, "provider_not_enabled")
        # A configured key, never request text (T6).
        name = next(key for key in providers if key == body.provider)
        if slots.locked():
            log_event("speech_bench_busy", severity="WARNING", provider=name)
            _refuse(503, "speech_unavailable")
        # Not locked, so this takes a slot without waiting.
        async with slots:
            audio = _decoded_audio(body.audio)
            benchable(student.uid, body.state)
            if not library.is_synthetic(audio):
                _refuse(422, "audio_not_synthetic")
            try:
                async with asyncio.timeout(BENCH_TURN_DEADLINE_S):
                    return await speech_turn(
                        provider, name, student.uid, body.state, audio, started
                    )
            except TimeoutError as exc:
                # Nothing signed reaches the caller: the new state is dropped.
                _log_failure(
                    ProviderTimeoutError("speech bench turn timed out"), name, exc
                )

    async def speech_turn(
        provider: SpeechProvider,
        name: str,
        owner_uid: str,
        state: str,
        audio: bytes,
        started: float,
    ) -> BenchTurnResponse:
        """STT, the persona turn and TTS, timed stage by stage."""
        try:
            stage = time.perf_counter()
            transcript = await _transcript(provider, audio)
            stt_ms = _elapsed_ms(stage)
        except SpeechProviderError as exc:
            _log_failure(exc, name)

        stage = time.perf_counter()
        turned = await sessions.turn(owner_uid=owner_uid, state=state, text=transcript)
        persona_ms = _elapsed_ms(stage)
        if isinstance(turned, ConductEnded):
            # The session ended for conduct (#33): no reply to speak, no state.
            _refuse(409, "conduct_ended")

        chunks: list[bytes] = []
        first_chunk_ms = 0
        try:
            stage = time.perf_counter()
            async for chunk in provider.synthesize(turned.reply):
                if not chunks:
                    first_chunk_ms = _elapsed_ms(stage)
                chunks.append(chunk)
            tts_ms = _elapsed_ms(stage)
            if not chunks:
                raise SpeechProviderError("speech provider sent no audio")
        except (SpeechProviderError, ValueError) as exc:
            _log_failure(exc, name)

        timings = Timings(
            stt_ms=stt_ms,
            persona_ms=persona_ms,
            tts_first_chunk_ms=first_chunk_ms,
            tts_ms=tts_ms,
            total_ms=_elapsed_ms(started),
        )
        log_event(
            "speech_bench_turn",
            provider=name,
            **timings.model_dump(),
            audio_ms=len(audio) // _BYTES_PER_MS,
            chars=len(turned.reply),
        )
        return BenchTurnResponse(
            transcript=transcript,
            reply=turned.reply,
            state=turned.state,
            remaining_ms=turned.remaining_ms,
            audio=base64.b64encode(b"".join(chunks)).decode("ascii"),
            timings=timings,
        )


def _log_failure(
    exc: SpeechProviderError | ValueError,
    provider: str,
    cause: BaseException | None = None,
) -> NoReturn:
    status, code = _speech_failure(exc)
    log_error("speech_bench_failed", cause or exc, code=code, provider=provider)
    _refuse(status, code)
