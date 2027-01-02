"""The live voice turn route (#219): order, caps, refusals, conduct and logs.

The provider is an in-memory spy and the audio is a synthetic byte pattern, so
no test reaches a vendor or reads a recording. Each refusal asserts that the
provider and the persona were not called, and that no state comes back, so a
failed attempt is never signed.
"""

import asyncio
import base64
import json
from collections.abc import AsyncIterable, AsyncIterator
from dataclasses import dataclass, field
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient

from cst_session import voice
from cst_session.api import PATH_BODY_CAPS, create_app
from cst_session.conduct import ConductUnavailable
from cst_session.identity.domain import AccessState
from cst_session.persona.port import PersonaFailure, PersonaReply
from cst_session.scenarios import Catalogue
from cst_session.speech import (
    SYNTHESIS_FORMAT,
    TRANSCRIPTION_FORMAT,
    AudioFormat,
    ProviderTimeoutError,
    ProviderUnavailableError,
    TranscriptEvent,
    UnsupportedAudioError,
)
from cst_session.state import MAX_STATE_TURNS
from cst_session.voice import (
    MAX_AUDIO_BYTES,
    VOICE_TURN_BODY_CAP,
    VOICE_TURNS_PATH,
    register_voice_routes,
)
from tests.api_fakes import OTHER_TOKEN, TOKEN, FakeAuth, FakeStore
from tests.conduct_fakes import DEMEANING, THREAT
from tests.lifecycle_fakes import (
    LIMIT_MS,
    OWNER,
    FakeGradingRecords,
    Harness,
    crisis_released_catalogue,
    harness,
    started,
)
from tests.test_lifecycle_check import with_turns

HEARD = "SYNTHETIC-HEARD canary words"
SPEECH = bytes(range(256)) * 25
REPLY_AUDIO = bytes(4_800)


@dataclass
class SpyProvider:
    """A provider that records every call and can fail either stage."""

    transcript: str = HEARD
    transcribe_error: Exception | None = None
    synthesize_error: Exception | None = None
    synthesize_chunks: int = 2
    heard: list[bytes] = field(default_factory=list)
    spoken: list[str] = field(default_factory=list)

    @property
    def calls(self) -> int:
        return len(self.heard) + len(self.spoken)

    async def transcribe(
        self,
        audio: AsyncIterable[bytes],
        audio_format: AudioFormat = TRANSCRIPTION_FORMAT,
    ) -> AsyncIterator[TranscriptEvent]:
        async for chunk in audio:
            self.heard.append(chunk)
        if self.transcribe_error is not None:
            raise self.transcribe_error
        yield TranscriptEvent(text=self.transcript, is_final=True)

    async def synthesize(
        self, text: str, audio_format: AudioFormat = SYNTHESIS_FORMAT
    ) -> AsyncIterator[bytes]:
        self.spoken.append(text)
        if self.synthesize_error is not None:
            raise self.synthesize_error
        for _ in range(self.synthesize_chunks):
            yield REPLY_AUDIO


@dataclass
class Voice:
    client: TestClient
    store: FakeStore
    h: Harness
    provider: SpyProvider

    def post(self, body: object, token: str | None = TOKEN) -> Any:
        headers = {} if token is None else {"Authorization": f"Bearer {token}"}
        return self.client.post(VOICE_TURNS_PATH, json=body, headers=headers)

    def turn(self, state: str, audio: bytes = SPEECH, token: str | None = TOKEN) -> Any:
        body = {"state": state, "audio": base64.b64encode(audio).decode()}
        return self.post(body, token)


def voice_app(
    provider: SpyProvider | None = None,
    catalogue: Catalogue | None = None,
    h: Harness | None = None,
    tokens: dict[str, str] | None = None,
) -> Voice:
    h = h if h is not None else harness(catalogue=catalogue)
    store = FakeStore()
    auth = FakeAuth() if tokens is None else FakeAuth(tokens=tokens)
    app = create_app(auth, store, h.sessions)
    spy = provider if provider is not None else SpyProvider()
    register_voice_routes(app, h.sessions, spy, guard=app.state.approval_guard)
    return Voice(TestClient(app, raise_server_exceptions=False), store, h, spy)


def assert_refused(response: Any, status: int, code: str, target: Voice) -> None:
    assert response.status_code == status
    assert response.json() == {"detail": code}
    assert target.provider.calls == 0
    assert target.h.persona.calls == []


def log_lines(capsys: pytest.CaptureFixture[str]) -> list[dict[str, Any]]:
    return [json.loads(line) for line in capsys.readouterr().out.splitlines()]


# --- The happy path ----------------------------------------------------------------


def test_a_voice_turn_returns_what_was_heard_the_reply_its_audio_and_state() -> None:
    target = voice_app()

    response = target.turn(started(target.h))

    assert response.status_code == 200
    body = response.json()
    assert set(body) == {"heard", "reply", "state", "remaining_ms", "conduct", "audio"}
    assert body["heard"] == HEARD
    assert body["reply"] == target.h.persona.reply_text
    assert body["conduct"] == "none"
    assert body["remaining_ms"] > 0
    assert base64.b64decode(body["audio"]) == REPLY_AUDIO * 2
    # The upload reached the provider whole, in whole-sample chunks.
    assert b"".join(target.provider.heard) == SPEECH
    assert all(len(chunk) % 2 == 0 for chunk in target.provider.heard)
    assert target.provider.spoken == [target.h.persona.reply_text]
    # The persona heard the transcript as the student's turn.
    assert target.h.persona.calls[0].history[-1].text == HEARD


def test_the_returned_state_takes_the_next_voice_and_text_turn() -> None:
    target = voice_app()
    first = target.turn(started(target.h)).json()

    second = target.turn(first["state"]).json()
    text = target.client.post(
        "/v1/sessions/turns",
        json={"state": second["state"], "text": "A typed line after speaking."},
        headers={"Authorization": f"Bearer {TOKEN}"},
    )

    assert text.status_code == 200
    assert len(target.h.persona.calls) == 3


def test_a_voice_turn_logs_numbers_only(capsys: pytest.CaptureFixture[str]) -> None:
    target = voice_app()
    state = started(target.h)
    capsys.readouterr()

    target.turn(state)

    lines = log_lines(capsys)
    dumped = json.dumps(lines)
    assert HEARD not in dumped and target.h.persona.reply_text not in dumped
    (event,) = [line for line in lines if line["event"] == "voice_turn"]
    assert set(event) == {
        "severity",
        "message",
        "event",
        "stt_ms",
        "persona_ms",
        "tts_ms",
        "total_ms",
        "audio_ms",
        "chars",
    }
    assert event["audio_ms"] == len(SPEECH) // 32
    assert event["chars"] == len(target.h.persona.reply_text)


# --- Conduct safeguards (#33) apply to spoken turns ---------------------------------


def test_a_first_demeaning_line_warns_and_the_session_continues() -> None:
    target = voice_app()
    target.h.conduct.default = DEMEANING

    response = target.turn(started(target.h))

    assert response.status_code == 200
    body = response.json()
    assert body["conduct"] == "warning"
    assert body["state"] and body["reply"]


def test_a_first_spoken_threat_is_a_warning_not_an_ending() -> None:
    # SAF-3 + owner decision 2026-12-13 "Warn only on voice": recognition may be
    # wrong, so a spoken turn never ends the session on a first offence.
    target = voice_app()
    target.h.conduct.default = THREAT

    body = target.turn(started(target.h)).json()

    assert body["conduct"] == "warning"
    assert body["state"] and body["reply"]


def test_a_conduct_end_returns_what_was_heard_and_nothing_else() -> None:
    target = voice_app()
    target.h.conduct.default = THREAT
    warned = target.turn(started(target.h)).json()

    response = target.turn(warned["state"])

    assert response.status_code == 200
    assert response.json() == {
        "heard": HEARD,
        "reply": None,
        "state": None,
        "remaining_ms": None,
        "conduct": "ended",
        "audio": None,
    }
    # The persona answered the warned turn only. In production an ending turn may
    # reach it, and its reply is dropped (#287, tests/test_lifecycle_overlap.py).
    assert len(target.h.persona.calls) == 1
    assert len(target.provider.spoken) == 1


def test_a_second_demeaning_line_ends_the_session() -> None:
    target = voice_app()
    target.h.conduct.default = DEMEANING
    first = target.turn(started(target.h)).json()

    second = target.turn(first["state"]).json()

    assert second["conduct"] == "ended"
    assert second["state"] is None


def test_a_failed_assessment_is_the_retryable_conduct_503() -> None:
    target = voice_app()
    target.h.conduct.failure = ConductUnavailable()

    response = target.turn(started(target.h))

    assert response.status_code == 503
    assert response.json() == {"detail": "conduct_unavailable"}
    assert target.h.persona.calls == []
    assert target.provider.spoken == []


# --- The guard and the signed state come before speech -----------------------------


@pytest.mark.parametrize(
    ("setup", "status", "code"),
    [
        ("no_token", 401, "Sign in again."),
        ("pending", 403, "access_not_approved"),
        ("denied", 403, "access_not_approved"),
        ("deleting", 403, "account_deletion_pending"),
        ("store_down", 503, "Service temporarily unavailable."),
    ],
)
def test_an_unauthenticated_or_unapproved_caller_never_reaches_speech(
    setup: str, status: int, code: str
) -> None:
    target = voice_app()
    state = started(target.h)
    token: str | None = TOKEN
    if setup == "no_token":
        token = None
    elif setup == "pending":
        target.store.access[OWNER] = AccessState.PENDING
    elif setup == "denied":
        target.store.access[OWNER] = AccessState.DENIED
    elif setup == "deleting":
        target.store.deletions.add(OWNER)
    else:
        target.store.unavailable = True

    assert_refused(target.turn(state, token=token), status, code, target)


@pytest.mark.parametrize("problem", ["foreign", "expired", "tampered", "full"])
def test_a_foreign_expired_tampered_or_full_state_never_reaches_speech(
    problem: str,
) -> None:
    target = voice_app()
    state = started(target.h)
    token = TOKEN
    if problem == "foreign":
        token = OTHER_TOKEN
    elif problem == "expired":
        target.h.clock.at(LIMIT_MS * 10)
    elif problem == "tampered":
        state = state[:-4] + ("AAAA" if not state.endswith("AAAA") else "BBBB")
    else:
        state = with_turns(target.h, state, MAX_STATE_TURNS)

    response = target.turn(state, token=token)

    assert response.status_code == 409
    assert "state" not in response.json()
    assert target.provider.calls == 0
    assert target.h.persona.calls == []


def test_a_crisis_state_is_refused_before_speech() -> None:
    # Released here so the route's own refusal is what's proved (CD-6).
    target = voice_app(catalogue=crisis_released_catalogue())

    response = target.turn(started(target.h, "crisis_risk"))

    assert_refused(response, 422, "scenario_unavailable", target)


# --- Audio and body checks ----------------------------------------------------------


@pytest.mark.parametrize(
    "audio",
    [
        "not base64!",
        "AAA",
        base64.b64encode(b"\x00").decode(),
        base64.b64encode(bytes(MAX_AUDIO_BYTES + 2)).decode(),
    ],
)
def test_audio_that_is_not_short_raw_pcm_is_refused(audio: str) -> None:
    target = voice_app()

    response = target.post({"state": started(target.h), "audio": audio})

    assert_refused(response, 422, "invalid_audio", target)


@pytest.mark.parametrize(
    "body",
    [
        {"audio": ""},
        {},
        {"audio": "AAAA", "provider": "google"},
        {"audio": 7},
    ],
)
def test_a_malformed_body_is_refused(body: dict[str, Any]) -> None:
    target = voice_app()

    response = target.post({"state": started(target.h), **body})

    assert_refused(response, 400, "invalid_request", target)


def test_the_voice_path_has_the_two_mebibyte_cap() -> None:
    target = voice_app()

    fits = target.post({"state": "A" * (1024 * 1024 + 1024), "audio": "AAAA"})
    too_big = target.post({"state": "A" * VOICE_TURN_BODY_CAP, "audio": "AAAA"})

    assert PATH_BODY_CAPS[VOICE_TURNS_PATH] == VOICE_TURN_BODY_CAP
    assert fits.status_code != 413
    assert too_big.status_code == 413
    assert target.provider.calls == 0


# --- Failures: fixed codes, nothing signed, content-free logs -----------------------


@pytest.mark.parametrize(
    ("error", "status", "code"),
    [
        (ProviderUnavailableError("down"), 503, "speech_unavailable"),
        (ProviderTimeoutError("slow"), 504, "speech_timeout"),
        (UnsupportedAudioError("bad"), 422, "invalid_audio"),
    ],
)
def test_a_transcription_failure_returns_a_fixed_code_and_no_state(
    capsys: pytest.CaptureFixture[str], error: Exception, status: int, code: str
) -> None:
    target = voice_app(SpyProvider(transcribe_error=error))
    state = started(target.h)
    capsys.readouterr()

    response = target.turn(state)

    assert response.status_code == status
    assert response.json() == {"detail": code}
    assert target.h.persona.calls == []
    failed = [
        line for line in log_lines(capsys) if line["event"] == "voice_turn_failed"
    ]
    assert failed == [
        {
            "severity": "ERROR",
            "message": "voice_turn_failed",
            "event": "voice_turn_failed",
            "error_class": type(error).__name__,
            "error_code": code,
        }
    ]


@pytest.mark.parametrize(
    "provider",
    [
        SpyProvider(synthesize_error=ProviderUnavailableError("down")),
        SpyProvider(synthesize_error=ProviderTimeoutError("slow")),
        SpyProvider(synthesize_chunks=0),
    ],
)
def test_an_unspoken_reply_still_comes_back_as_text(
    capsys: pytest.CaptureFixture[str], provider: SpyProvider
) -> None:
    target = voice_app(provider)
    state = started(target.h)
    capsys.readouterr()

    response = target.turn(state)

    assert response.status_code == 200
    body = response.json()
    assert body["audio"] is None
    assert body["reply"] == target.h.persona.reply_text
    assert body["state"]
    events = [line["event"] for line in log_lines(capsys)]
    assert "voice_reply_unspoken" in events and "voice_turn" in events


def test_silence_is_nothing_heard_and_never_reaches_the_persona() -> None:
    target = voice_app(SpyProvider(transcript="   "))

    response = target.turn(started(target.h))

    assert response.status_code == 422
    assert response.json() == {"detail": "nothing_heard"}
    assert target.h.persona.calls == []
    assert target.provider.spoken == []


def test_a_persona_failure_never_synthesizes_and_returns_no_state() -> None:
    target = voice_app()
    target.h.persona.failure = PersonaFailure.TIMEOUT

    response = target.turn(started(target.h))

    assert response.status_code == 503
    assert response.json() == {"detail": "persona_unavailable"}
    assert target.provider.spoken == []


# --- Deadline and concurrency -------------------------------------------------------


def test_the_turn_deadline_fires_before_the_client_and_the_gateway() -> None:
    client_timeout_s, gateway_timeout_s = 28.0, 30.0
    assert voice.VOICE_TURN_DEADLINE_S < client_timeout_s < gateway_timeout_s


def test_a_turn_past_the_deadline_is_a_timeout_with_no_state(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    target = voice_app()
    state = started(target.h)

    async def slow_reply(**_: object) -> PersonaReply:
        await asyncio.sleep(10)
        return PersonaReply(text=target.h.persona.reply_text)

    monkeypatch.setattr(voice, "VOICE_TURN_DEADLINE_S", 0.05)
    monkeypatch.setattr(target.h.persona, "reply", slow_reply)

    response = target.turn(state)

    assert response.status_code == 504
    assert response.json() == {"detail": "speech_timeout"}
    assert target.provider.spoken == []


def test_a_turn_past_the_concurrency_cap_is_refused_at_once(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    count = voice.MAX_CONCURRENT_VOICE_TURNS + 1
    tokens = {f"token-{n}": f"synthUid1{n:02d}" for n in range(count)}
    target = voice_app(tokens=tokens)
    for uid in tokens.values():
        target.store.access[uid] = AccessState.APPROVED
    states = [
        target.h.sessions.start(
            owner_uid=uid,
            scenario_id="routine_intake",
            crisis_opt_in=False,
            save_transcript=False,
        ).state
        for uid in tokens.values()
    ]
    gate = asyncio.Event()
    waiting: list[int] = []

    async def held_reply(**_: object) -> PersonaReply:
        waiting.append(1)
        await gate.wait()
        return PersonaReply(text=target.h.persona.reply_text)

    monkeypatch.setattr(target.h.persona, "reply", held_reply)

    async def scenario() -> tuple[httpx.Response, list[httpx.Response]]:
        transport = httpx.ASGITransport(app=target.client.app)
        async with httpx.AsyncClient(
            transport=transport, base_url="http://v"
        ) as client:
            names = list(tokens)

            async def turn(index: int) -> httpx.Response:
                body = {
                    "state": states[index],
                    "audio": base64.b64encode(SPEECH).decode(),
                }
                headers = {"Authorization": f"Bearer {names[index]}"}
                return await client.post(VOICE_TURNS_PATH, json=body, headers=headers)

            held = [asyncio.create_task(turn(index)) for index in range(count - 1)]
            async with asyncio.timeout(5):
                while len(waiting) < len(held):
                    await asyncio.sleep(0.01)
            refused = await asyncio.wait_for(turn(count - 1), timeout=5)
            gate.set()
            return refused, list(await asyncio.gather(*held))

    refused, done = asyncio.run(scenario())

    assert refused.status_code == 503
    assert refused.json() == {"detail": "speech_unavailable"}
    assert [response.status_code for response in done] == [200] * len(done)


def test_one_student_has_one_voice_turn_in_flight(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    target = voice_app()
    first_state, second_state = started(target.h), started(target.h)
    gate = asyncio.Event()
    waiting: list[int] = []

    async def held_reply(**_: object) -> PersonaReply:
        waiting.append(1)
        await gate.wait()
        return PersonaReply(text=target.h.persona.reply_text)

    monkeypatch.setattr(target.h.persona, "reply", held_reply)

    async def scenario() -> tuple[httpx.Response, httpx.Response, httpx.Response]:
        transport = httpx.ASGITransport(app=target.client.app)
        async with httpx.AsyncClient(
            transport=transport, base_url="http://v"
        ) as client:

            async def turn(state: str) -> httpx.Response:
                body = {"state": state, "audio": base64.b64encode(SPEECH).decode()}
                headers = {"Authorization": f"Bearer {TOKEN}"}
                return await client.post(VOICE_TURNS_PATH, json=body, headers=headers)

            first = asyncio.create_task(turn(first_state))
            async with asyncio.timeout(5):
                while not waiting:
                    await asyncio.sleep(0.01)
            refused = await asyncio.wait_for(turn(second_state), timeout=5)
            gate.set()
            done = await first
            after = await turn(second_state)
            return refused, done, after

    refused, done, after = asyncio.run(scenario())

    assert refused.status_code == 503
    assert refused.json() == {"detail": "speech_unavailable"}
    assert done.status_code == 200
    assert after.status_code == 200


def test_a_slow_synthesis_gives_up_and_the_reply_comes_back_as_text(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    @dataclass
    class SlowSpeech(SpyProvider):
        async def synthesize(
            self, text: str, audio_format: AudioFormat = SYNTHESIS_FORMAT
        ) -> AsyncIterator[bytes]:
            self.spoken.append(text)
            await asyncio.sleep(10)
            yield REPLY_AUDIO

    monkeypatch.setattr(voice, "VOICE_TURN_DEADLINE_S", 1.2)
    target = voice_app(SlowSpeech())

    response = target.turn(started(target.h))

    assert response.status_code == 200
    body = response.json()
    assert body["audio"] is None
    assert body["reply"] == target.h.persona.reply_text
    assert body["state"]


def test_the_deadline_never_cancels_the_conduct_record(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Security review M1: a conduct ending's record must be written even when
    # the voice deadline cancels the turn, or the session could be graded.
    records = FakeGradingRecords()
    h = harness(records=records)
    h.grader.available = True
    target = voice_app(h=h)
    state = started(target.h)
    target.h.conduct.default = THREAT
    warned = target.turn(state).json()
    original_close = records.close

    async def slow_close(session_id: str, expires_at: Any) -> bool:
        await asyncio.sleep(0.2)
        return await original_close(session_id, expires_at)

    monkeypatch.setattr(records, "close", slow_close)
    monkeypatch.setattr(voice, "VOICE_TURN_DEADLINE_S", 0.05)

    async def scenario() -> httpx.Response:
        transport = httpx.ASGITransport(app=target.client.app)
        async with httpx.AsyncClient(
            transport=transport, base_url="http://v"
        ) as client:
            body = {
                "state": warned["state"],
                "audio": base64.b64encode(SPEECH).decode(),
            }
            headers = {"Authorization": f"Bearer {TOKEN}"}
            response = await client.post(VOICE_TURNS_PATH, json=body, headers=headers)
            await asyncio.sleep(0.5)
            return response

    response = asyncio.run(scenario())

    assert response.status_code == 504
    assert len(records.records) == 1
