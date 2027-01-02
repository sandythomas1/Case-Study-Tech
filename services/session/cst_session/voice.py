"""The live voice turn route (#219): speech in, the persona turn, speech out.

``POST /v1/sessions/voice-turns`` takes the signed state and what the student
said as raw 16 kHz s16le mono PCM. It transcribes it with the configured speech
provider (``CST_SPEECH_PROVIDER``, Google for the MVP per OQ-01), runs the
same ``Sessions.turn`` as a text turn, conduct safeguards included (#33), and
synthesizes the reply, its sentences at the same time (#288).

Every request passes, in order: the approval guard, the body caps, the audio
check, the signed state check and the crisis refusal (CD-6). Only then is the
provider called. A failure returns a fixed code and no state, so nothing is
signed for a failed attempt. A reply that can't be spoken still comes back,
with ``audio`` null, so the app shows it as text (#43 R5).

Audio and text stay in memory. The logs carry stage timings, the audio length,
and the reply length; an unspoken reply or a conduct end has its own event
name, because the log allow-list takes numbers and fixed ids only (POLICY
DAT-1, DAT-7).
"""

import asyncio
import base64
import math
import time
from collections.abc import AsyncIterator, Callable
from typing import Annotated, Final, Literal, NoReturn, Self

from fastapi import Depends, FastAPI, HTTPException
from pydantic import BaseModel, ConfigDict, Field, StrictStr, model_validator

from .content_free_log import log_error, log_event
from .identity.domain import Student
from .lifecycle import ConductEnded, Sessions
from .sentences import spoken_parts
from .speech import (
    ProviderTimeoutError,
    SpeechProvider,
    SpeechProviderError,
    UnsupportedAudioError,
)
from .speech.interface import BYTES_PER_SAMPLE, TRANSCRIPTION_FORMAT
from .state import MAX_STATE_CHARS

VOICE_TURNS_PATH: Final = "/v1/sessions/voice-turns"

# 20 s of 16 kHz mono s16le: a long spoken turn, and the abuse cap (T5-1).
MAX_AUDIO_BYTES: Final = 640_000
# One deadline over STT, the persona and TTS, inside the client's 28 s and the
# gateway's 30 s, so the innermost timeout fires first (AD-3).
VOICE_TURN_DEADLINE_S: Final = 26.0
# Turns one instance runs at once. A turn past this is refused, never queued,
# so waiting audio never piles up in memory.
MAX_CONCURRENT_VOICE_TURNS: Final = 4
# Time kept back after speech synthesis, so a slow synthesis gives up first and
# the reply still comes back as text inside the turn deadline (#43 R5).
_TTS_MARGIN_S: Final = 1.0
# Speech calls one turn makes at once (#288). With the turn limit above, one
# instance never has more than 16 open.
MAX_PARALLEL_PARTS: Final = 4
# The request body cap for this path, set in api.PATH_BODY_CAPS.
VOICE_TURN_BODY_CAP: Final = 2 * 1024 * 1024
_MAX_AUDIO_B64_CHARS: Final = 4 * math.ceil(MAX_AUDIO_BYTES / 3)
_BYTES_PER_MS: Final = TRANSCRIPTION_FORMAT.sample_rate_hz * BYTES_PER_SAMPLE // 1000
# Sent to the provider in 100 ms chunks, the way a client would stream it.
_CHUNK_BYTES: Final = 100 * _BYTES_PER_MS


class VoiceTurnRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, hide_input_in_errors=True)

    state: StrictStr = Field(min_length=1, max_length=MAX_STATE_CHARS)
    audio: StrictStr = Field(min_length=1, max_length=_MAX_AUDIO_B64_CHARS)


class VoiceTurnResponse(BaseModel):
    """One spoken turn's outcome.

    ``heard`` is what the student was heard to say. On a conduct end (#33)
    ``reply``, ``state``, ``remaining_ms`` and ``audio`` are null, exactly as a
    text turn's reply, state and time left are. ``audio`` is also null when the
    reply couldn't be spoken: base64 24 kHz s16le mono PCM otherwise.
    """

    heard: str
    reply: str | None
    state: str | None
    remaining_ms: int | None
    conduct: Literal["none", "warning", "ended"]
    audio: str | None

    @model_validator(mode="after")
    def _continuing_turns_alone_carry_a_reply_and_state(self) -> Self:
        carried = (self.reply, self.state, self.remaining_ms)
        if self.conduct == "ended":
            if any(value is not None for value in carried) or self.audio is not None:
                raise ValueError("a conduct ending carries no reply, state or audio")
        elif any(value is None for value in carried):
            raise ValueError("a continuing turn carries a reply, state and time left")
        return self


def _refuse(status: int, code: str) -> NoReturn:
    raise HTTPException(status_code=status, detail=code) from None


def _speech_failure(exc: SpeechProviderError | ValueError) -> tuple[int, str]:
    if isinstance(exc, UnsupportedAudioError):
        return 422, "invalid_audio"
    if isinstance(exc, ProviderTimeoutError):
        return 504, "speech_timeout"
    return 503, "speech_unavailable"


def _fail(
    exc: SpeechProviderError | ValueError, cause: BaseException | None = None
) -> NoReturn:
    status, code = _speech_failure(exc)
    log_error("voice_turn_failed", cause or exc, code=code)
    _refuse(status, code)


def decoded_audio(text: str) -> bytes:
    """Raw 16 kHz s16le only: non-empty, whole samples, at most 20 s."""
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


async def spoken_audio(
    provider: SpeechProvider, reply: str, budget_s: float
) -> bytes | None:
    """The reply as audio, or None when it can't be spoken in ``budget_s`` (#43 R5).

    Its sentences are spoken at the same time and joined in order (#288), so it
    takes about as long as the slowest one. If any part fails, is empty or is
    late, all the audio is dropped, so the app never plays half a reply. No
    call is still running when this returns.
    """
    limit = asyncio.Semaphore(MAX_PARALLEL_PARTS)

    async def speak(part: str) -> bytes:
        async with limit:
            audio = b"".join([chunk async for chunk in provider.synthesize(part)])
        if not audio:
            raise SpeechProviderError("speech provider sent no audio")
        return audio

    # A reply with nothing to say goes to the provider whole, which refuses it.
    parts = spoken_parts(reply) or [reply]
    calls = [asyncio.create_task(speak(part)) for part in parts]
    try:
        async with asyncio.timeout(max(0.0, budget_s)):
            return b"".join(await asyncio.gather(*calls))
    except TimeoutError as exc:
        log_error("voice_reply_unspoken", exc, code="speech_timeout")
        return None
    except (SpeechProviderError, ValueError) as exc:
        _status, code = _speech_failure(exc)
        log_error("voice_reply_unspoken", exc, code=code)
        return None
    finally:
        for call in calls:
            call.cancel()
        # Waits for them to stop, so no call outlives the turn.
        await asyncio.gather(*calls, return_exceptions=True)


def register_voice_routes(
    app: FastAPI,
    sessions: Sessions,
    provider: SpeechProvider,
    guard: Callable[..., Student],
) -> None:
    """Add the voice turn route to ``app``, behind ``guard``.

    Added to the app itself, not through an included router, so the route walk
    in ``tests/test_session_access.py`` sees and checks it.
    """
    slots = asyncio.Semaphore(MAX_CONCURRENT_VOICE_TURNS)
    # One turn per student at a time on this instance, so one account can't
    # hold every slot or loop paid speech calls in parallel.
    speaking: set[str] = set()

    def speakable(owner_uid: str, state: str) -> None:
        """The state check, then the crisis refusal, before any audio is heard."""
        checked = sessions.check(owner_uid=owner_uid, state=state)
        scenario = next(
            (s for s in sessions.catalogue.scenarios if s.id == checked.scenario_id),
            None,
        )
        # No speech path is cleared for self-harm content yet (CD-6).
        if scenario is None or scenario.crisis:
            _refuse(422, "scenario_unavailable")

    @app.post(VOICE_TURNS_PATH, response_model=VoiceTurnResponse)
    async def voice_turn(
        body: VoiceTurnRequest, student: Annotated[Student, Depends(guard)]
    ) -> VoiceTurnResponse:
        started = time.perf_counter()
        if slots.locked() or student.uid in speaking:
            log_event("voice_turn_busy", severity="WARNING")
            _refuse(503, "speech_unavailable")
        # Not locked, so this takes a slot without waiting.
        speaking.add(student.uid)
        try:
            async with slots:
                audio = decoded_audio(body.audio)
                speakable(student.uid, body.state)
                try:
                    async with asyncio.timeout(VOICE_TURN_DEADLINE_S):
                        return await spoken_turn(
                            student.uid, body.state, audio, started
                        )
                except TimeoutError as exc:
                    # Nothing signed reaches the caller: the new state is dropped.
                    _fail(ProviderTimeoutError("voice turn timed out"), exc)
        finally:
            speaking.discard(student.uid)

    async def spoken_turn(
        owner_uid: str, state: str, audio: bytes, started: float
    ) -> VoiceTurnResponse:
        stage = time.perf_counter()
        try:
            heard = await _transcript(provider, audio)
        except SpeechProviderError as exc:
            _fail(exc)
        stt_ms = _elapsed_ms(stage)
        if not heard.strip():
            # Silence or noise: nothing reaches the persona, and the app
            # listens again with the same state.
            log_event(
                "voice_turn_unheard",
                stt_ms=stt_ms,
                audio_ms=len(audio) // _BYTES_PER_MS,
            )
            _refuse(422, "nothing_heard")

        stage = time.perf_counter()
        turned = await sessions.turn(
            owner_uid=owner_uid, state=state, text=heard, spoken=True
        )
        persona_ms = _elapsed_ms(stage)
        if isinstance(turned, ConductEnded):
            log_event("voice_turn_conduct_ended", stt_ms=stt_ms, persona_ms=persona_ms)
            return VoiceTurnResponse(
                heard=heard,
                reply=None,
                state=None,
                remaining_ms=None,
                conduct="ended",
                audio=None,
            )

        stage = time.perf_counter()
        budget_s = (
            VOICE_TURN_DEADLINE_S - (time.perf_counter() - started) - _TTS_MARGIN_S
        )
        reply_audio = await spoken_audio(provider, turned.reply, budget_s)
        tts_ms = _elapsed_ms(stage)
        log_event(
            "voice_turn",
            stt_ms=stt_ms,
            persona_ms=persona_ms,
            tts_ms=tts_ms,
            total_ms=_elapsed_ms(started),
            audio_ms=len(audio) // _BYTES_PER_MS,
            chars=len(turned.reply),
        )
        return VoiceTurnResponse(
            heard=heard,
            reply=turned.reply,
            state=turned.state,
            remaining_ms=turned.remaining_ms,
            conduct=turned.conduct,
            audio=None
            if reply_audio is None
            else base64.b64encode(reply_audio).decode("ascii"),
        )
