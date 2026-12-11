"""The speech bench routes (#20 A6): order, caps, refusals and content-free logs.

Providers are in-memory spies under made-up keys and the clips are synthetic
byte patterns, so no test reaches a vendor or reads a recording. Each refusal
asserts that no provider (and, where it applies, no persona) was called (T3,
T4, T5, T13), and that no state comes back, so a failed attempt is never signed.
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

from cst_session.api import PATH_BODY_CAPS, create_app
from cst_session.bench import manifest, routes
from cst_session.bench.clips import ClipLibrary, committed_clips, sha256
from cst_session.bench.routes import (
    CLIPS_PATH,
    MAX_AUDIO_BYTES,
    TURNS_PATH,
    register_bench_routes,
)
from cst_session.bench.script import LINES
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
    SpeechProvider,
    TranscriptEvent,
    UnsupportedAudioError,
)
from cst_session.state import MAX_STATE_TURNS
from tests.api_fakes import OTHER_TOKEN, TOKEN, FakeAuth, FakeStore
from tests.conduct_fakes import THREAT
from tests.lifecycle_fakes import (
    LIMIT_MS,
    OWNER,
    Harness,
    crisis_released_catalogue,
    harness,
    started,
)
from tests.test_lifecycle_check import with_turns

TRANSCRIPT = "SYNTHETIC-TRANSCRIPT canary words"
CLIP_0 = bytes(range(256)) * 25
CLIP_1 = bytes(reversed(range(256))) * 50
REPLY_AUDIO = bytes(4_800)


@dataclass
class SpyProvider:
    """A provider that records every call and can fail either stage."""

    transcript: str = TRANSCRIPT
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


def fixture_clips() -> ClipLibrary:
    clips = {0: CLIP_0, 1: CLIP_1}
    return ClipLibrary(
        hashes={index: sha256(audio) for index, audio in clips.items()},
        read=lambda index: clips[index],
    )


@dataclass
class Bench:
    client: TestClient
    store: FakeStore
    h: Harness
    providers: dict[str, SpyProvider]

    @property
    def provider_calls(self) -> int:
        return sum(provider.calls for provider in self.providers.values())

    def post(self, path: str, body: object, token: str | None = TOKEN) -> Any:
        headers = {} if token is None else {"Authorization": f"Bearer {token}"}
        return self.client.post(path, json=body, headers=headers)

    def turn(
        self,
        state: str,
        audio: bytes = CLIP_0,
        provider: str = "alpha",
        token: str | None = TOKEN,
        **extra: Any,
    ) -> Any:
        body = {
            "state": state,
            "provider": provider,
            "audio": base64.b64encode(audio).decode(),
            **extra,
        }
        return self.post(TURNS_PATH, body, token)

    def clip(self, state: str, index: int = 0, token: str | None = TOKEN) -> Any:
        return self.post(CLIPS_PATH, {"state": state, "index": index}, token)


def bench(
    clips: ClipLibrary | None = None,
    catalogue: Catalogue | None = None,
    **spies: SpyProvider,
) -> Bench:
    h = harness(catalogue=catalogue)
    store = FakeStore()
    app = create_app(FakeAuth(), store, h.sessions)
    providers = spies or {"alpha": SpyProvider(), "beta": SpyProvider()}
    listed: dict[str, SpeechProvider] = dict(providers)
    register_bench_routes(
        app,
        h.sessions,
        listed,
        guard=app.state.approval_guard,
        clips=clips if clips is not None else fixture_clips(),
    )
    client = TestClient(app, raise_server_exceptions=False)
    return Bench(client, store, h, providers)


def assert_refused(response: Any, status: int, code: str, target: Bench) -> None:
    assert response.status_code == status
    assert response.json() == {"detail": code}
    assert target.provider_calls == 0
    assert target.h.persona.calls == []


def log_lines(capsys: pytest.CaptureFixture[str]) -> list[dict[str, Any]]:
    return [json.loads(line) for line in capsys.readouterr().out.splitlines()]


# --- The happy path ----------------------------------------------------------------


def test_a_bench_turn_returns_the_transcript_reply_audio_state_and_timings() -> None:
    target = bench()
    state = started(target.h)

    response = target.turn(state)

    assert response.status_code == 200
    body = response.json()
    assert set(body) == {
        "transcript",
        "reply",
        "state",
        "remaining_ms",
        "audio",
        "timings",
    }
    assert body["transcript"] == TRANSCRIPT
    assert body["reply"] == target.h.persona.reply_text
    assert base64.b64decode(body["audio"]) == REPLY_AUDIO * 2
    assert body["remaining_ms"] > 0
    assert set(body["timings"]) == {
        "stt_ms",
        "persona_ms",
        "tts_first_chunk_ms",
        "tts_ms",
        "total_ms",
    }
    assert all(
        isinstance(value, int) and value >= 0 for value in body["timings"].values()
    )
    # The upload went to the chosen provider only, in whole-sample chunks.
    alpha, beta = target.providers["alpha"], target.providers["beta"]
    assert b"".join(alpha.heard) == CLIP_0
    assert all(len(chunk) % 2 == 0 for chunk in alpha.heard)
    assert alpha.spoken == [target.h.persona.reply_text]
    assert beta.calls == 0
    # The persona heard the transcript as the student's turn.
    assert target.h.persona.calls[0].history[-1].text == TRANSCRIPT


def test_the_returned_state_is_signed_and_takes_the_next_turn() -> None:
    target = bench()
    first = target.turn(started(target.h)).json()

    second = target.turn(first["state"], audio=CLIP_1, provider="beta")

    assert second.status_code == 200
    assert len(target.h.persona.calls) == 2


def test_a_bench_turn_logs_numbers_and_the_provider_key_only(
    capsys: pytest.CaptureFixture[str],
) -> None:
    target = bench()
    state = started(target.h)
    capsys.readouterr()

    target.turn(state)

    out = capsys.readouterr().out
    assert TRANSCRIPT not in out and target.h.persona.reply_text not in out
    for line in LINES:
        assert line not in out
    (event,) = [
        line
        for line in map(json.loads, out.splitlines())
        if line["event"] == "speech_bench_turn"
    ]
    assert event["provider"] == "alpha"
    assert event["audio_ms"] == len(CLIP_0) // 32
    assert event["chars"] == len(target.h.persona.reply_text)
    assert {"stt_ms", "persona_ms", "tts_first_chunk_ms", "tts_ms", "total_ms"} <= set(
        event
    )


def test_a_clip_comes_back_with_its_reference_line() -> None:
    target = bench()

    response = target.clip(started(target.h), index=1)

    assert response.status_code == 200
    assert response.json() == {
        "audio": base64.b64encode(CLIP_1).decode(),
        "text": LINES[1],
    }
    assert target.provider_calls == 0


# --- T4: the guard and the signed state come before speech -----------------------


@pytest.mark.parametrize("path", [CLIPS_PATH, TURNS_PATH])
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
def test_t4_an_unauthenticated_or_unapproved_caller_never_reaches_speech(
    path: str, setup: str, status: int, code: str
) -> None:
    target = bench()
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

    if path == TURNS_PATH:
        response = target.turn(state, token=token)
    else:
        response = target.clip(state, token=token)

    assert_refused(response, status, code, target)


@pytest.mark.parametrize("path", [CLIPS_PATH, TURNS_PATH])
@pytest.mark.parametrize("problem", ["foreign", "expired", "tampered"])
def test_t4_a_foreign_expired_or_tampered_state_never_reaches_speech(
    path: str, problem: str
) -> None:
    target = bench()
    state = started(target.h)
    token = TOKEN
    if problem == "foreign":
        token = OTHER_TOKEN
    elif problem == "expired":
        target.h.clock.at(LIMIT_MS * 10)
    else:
        state = state[:-4] + ("AAAA" if not state.endswith("AAAA") else "BBBB")

    if path == TURNS_PATH:
        response = target.turn(state, token=token)
    else:
        response = target.clip(state, token=token)

    assert response.status_code == 409
    assert "state" not in response.json()
    assert target.provider_calls == 0
    assert target.h.persona.calls == []


@pytest.mark.parametrize("path", [CLIPS_PATH, TURNS_PATH])
def test_t4_a_state_at_the_turn_limit_never_reaches_speech(path: str) -> None:
    target = bench()
    full = with_turns(target.h, started(target.h), MAX_STATE_TURNS)

    response = target.turn(full) if path == TURNS_PATH else target.clip(full)

    assert response.status_code == 409
    assert "state" not in response.json()
    assert target.provider_calls == 0
    assert target.h.persona.calls == []


# --- T13: no crisis scenario on the bench ----------------------------------------


@pytest.mark.parametrize("path", [CLIPS_PATH, TURNS_PATH])
def test_t13_a_crisis_state_is_refused(path: str) -> None:
    # Released here so the bench's own refusal is what's proved (CD-6, #183).
    target = bench(catalogue=crisis_released_catalogue())
    state = started(target.h, "crisis_risk")

    response = target.turn(state) if path == TURNS_PATH else target.clip(state)

    assert_refused(response, 422, "scenario_unavailable", target)


# --- T3: only committed synthetic clips are accepted -------------------------------


def test_t3_audio_outside_the_manifest_is_refused_before_any_provider() -> None:
    target = bench()

    response = target.turn(started(target.h), audio=CLIP_0 + b"\x00\x00")

    assert_refused(response, 422, "audio_not_synthetic", target)


def test_t3_a_missing_or_altered_clip_is_not_served() -> None:
    clips = fixture_clips()
    altered = ClipLibrary(hashes=clips.hashes, read=lambda _: CLIP_0 + b"\x01\x02")
    target = bench(clips=altered)
    state = started(target.h)

    assert target.clip(state, index=0).json() == {"detail": "speech_unavailable"}
    assert target.clip(state, index=5).status_code == 503


def test_t3_the_committed_manifest_matches_the_committed_clips() -> None:
    library = committed_clips()

    assert set(manifest.CLIP_SHA256) <= set(range(len(LINES)))
    for index in manifest.CLIP_SHA256:
        assert library.clip(index) is not None, index


def test_t3_an_empty_manifest_serves_and_accepts_nothing() -> None:
    library = ClipLibrary(hashes={}, read=lambda _: CLIP_0)

    assert library.clip(0) is None
    assert library.is_synthetic(CLIP_0) is False


# --- T5: caps, raw PCM only and the provider enum -----------------------------------


@pytest.mark.parametrize(
    ("audio", "code"),
    [
        ("not base64!", "invalid_audio"),
        ("AAA", "invalid_audio"),
        (base64.b64encode(b"\x00").decode(), "invalid_audio"),
        (base64.b64encode(bytes(MAX_AUDIO_BYTES + 2)).decode(), "invalid_audio"),
        (base64.b64encode(b"RIFF" + bytes(40)).decode(), "audio_not_synthetic"),
    ],
)
def test_t5_audio_that_is_not_short_raw_pcm_is_refused(audio: str, code: str) -> None:
    target = bench()
    state = started(target.h)

    response = target.post(
        TURNS_PATH, {"state": state, "provider": "alpha", "audio": audio}
    )

    assert_refused(response, 422, code, target)


@pytest.mark.parametrize("provider", ["gamma", "", "ALPHA", "x" * 33])
def test_t5_a_provider_outside_the_bench_list_is_refused(provider: str) -> None:
    target = bench()

    response = target.turn(started(target.h), provider=provider)

    if len(provider) > 32:
        assert_refused(response, 400, "invalid_request", target)
    else:
        assert_refused(response, 422, "provider_not_enabled", target)


@pytest.mark.parametrize(
    "body",
    [
        {"provider": "alpha", "audio": ""},
        {"provider": "alpha"},
        {"provider": "alpha", "audio": "AAAA", "extra": True},
        {"provider": "alpha", "audio": 7},
    ],
)
def test_t5_a_malformed_turn_body_is_refused(body: dict[str, Any]) -> None:
    target = bench()

    response = target.post(TURNS_PATH, {"state": started(target.h), **body})

    assert_refused(response, 400, "invalid_request", target)


@pytest.mark.parametrize("index", [-1, len(LINES), "0", 1.0])
def test_t5_a_clip_index_outside_the_script_is_refused(index: object) -> None:
    target = bench()

    response = target.post(CLIPS_PATH, {"state": started(target.h), "index": index})

    assert_refused(response, 400, "invalid_request", target)


def test_t5_the_turn_path_alone_has_the_two_mebibyte_cap() -> None:
    target = bench()
    padding = "A" * (1024 * 1024 + 1024)

    other = target.post("/v1/sessions/turns", {"state": padding, "text": "hi"})
    bench_turn = target.post(
        TURNS_PATH, {"state": padding, "provider": "alpha", "audio": "AAAA"}
    )
    too_big = target.post(
        TURNS_PATH,
        {"state": "A" * (2 * 1024 * 1024), "provider": "alpha", "audio": "AAAA"},
    )

    assert other.status_code == 413
    assert bench_turn.status_code != 413
    assert too_big.status_code == 413
    assert PATH_BODY_CAPS == {TURNS_PATH: 2 * 1024 * 1024}
    assert target.provider_calls == 0


def test_t5_a_query_string_is_refused_on_the_bench_paths() -> None:
    target = bench()

    response = target.client.post(
        TURNS_PATH + "?provider=alpha",
        json={},
        headers={"Authorization": f"Bearer {TOKEN}"},
    )

    assert_refused(response, 400, "invalid_request", target)


# --- Errors: fixed codes, nothing signed, content-free logs --------------------------


@pytest.mark.parametrize(
    ("error", "status", "code"),
    [
        (
            ProviderUnavailableError("speech provider is unavailable"),
            503,
            "speech_unavailable",
        ),
        (ProviderTimeoutError("speech provider timed out"), 504, "speech_timeout"),
        (UnsupportedAudioError("audio is not supported"), 422, "invalid_audio"),
    ],
)
@pytest.mark.parametrize("stage", ["transcribe", "synthesize"])
def test_a_speech_failure_returns_a_fixed_code_and_no_state(
    capsys: pytest.CaptureFixture[str],
    error: Exception,
    status: int,
    code: str,
    stage: str,
) -> None:
    spy = (
        SpyProvider(transcribe_error=error)
        if stage == "transcribe"
        else SpyProvider(synthesize_error=error)
    )
    target = bench(alpha=spy)
    state = started(target.h)
    capsys.readouterr()

    response = target.turn(state)

    assert response.status_code == status
    assert response.json() == {"detail": code}
    assert len(target.h.persona.calls) == (1 if stage == "synthesize" else 0)
    lines = log_lines(capsys)
    failed = [line for line in lines if line["event"] == "speech_bench_failed"]
    assert failed == [
        {
            "severity": "ERROR",
            "message": "speech_bench_failed",
            "event": "speech_bench_failed",
            "provider": "alpha",
            "error_class": type(error).__name__,
            "error_code": code,
        }
    ]
    assert TRANSCRIPT not in json.dumps(lines)


def test_a_provider_that_sends_no_audio_is_unavailable() -> None:
    target = bench(alpha=SpyProvider(synthesize_chunks=0))

    response = target.turn(started(target.h))

    assert response.status_code == 503
    assert response.json() == {"detail": "speech_unavailable"}


def test_an_empty_transcript_is_an_invalid_turn_and_skips_the_persona() -> None:
    target = bench(alpha=SpyProvider(transcript="   "))

    response = target.turn(started(target.h))

    assert response.status_code == 400
    assert response.json() == {"detail": "invalid_turn"}
    assert target.h.persona.calls == []
    assert target.providers["alpha"].spoken == []


def test_a_persona_failure_never_synthesizes_and_returns_no_state() -> None:
    target = bench()
    target.h.persona.failure = PersonaFailure.TIMEOUT

    response = target.turn(started(target.h))

    assert response.status_code == 503
    assert response.json() == {"detail": "persona_unavailable"}
    assert target.providers["alpha"].spoken == []


def test_a_conduct_ending_never_synthesizes_and_returns_no_state() -> None:
    target = bench()
    target.h.conduct.default = THREAT

    response = target.turn(started(target.h))

    assert response.status_code == 409
    assert response.json() == {"detail": "conduct_ended"}
    assert target.h.persona.calls == []
    assert target.providers["alpha"].spoken == []


def test_a_failed_assessment_is_the_retryable_conduct_503_and_never_synthesizes() -> (
    None
):
    target = bench()
    target.h.conduct.failure = ConductUnavailable()

    response = target.turn(started(target.h))

    assert response.status_code == 503
    assert response.json() == {"detail": "conduct_unavailable"}
    assert target.h.persona.calls == []
    assert target.providers["alpha"].spoken == []


# --- Deadline and concurrency (AD-3, memory headroom) ------------------------------


def test_ad3_the_turn_deadline_fires_before_the_client_and_the_gateway() -> None:
    client_timeout_s, gateway_timeout_s = 25.0, 30.0
    assert routes.BENCH_TURN_DEADLINE_S < client_timeout_s < gateway_timeout_s


def test_ad3_a_turn_past_the_deadline_is_a_timeout_with_no_state(
    capsys: pytest.CaptureFixture[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    target = bench()
    state = started(target.h)

    async def slow_reply(**_: object) -> PersonaReply:
        await asyncio.sleep(10)
        return PersonaReply(text=target.h.persona.reply_text)

    monkeypatch.setattr(routes, "BENCH_TURN_DEADLINE_S", 0.05)
    monkeypatch.setattr(target.h.persona, "reply", slow_reply)
    capsys.readouterr()

    response = target.turn(state)

    assert response.status_code == 504
    assert response.json() == {"detail": "speech_timeout"}
    assert target.providers["alpha"].spoken == []
    failed = [
        line for line in log_lines(capsys) if line["event"] == "speech_bench_failed"
    ]
    assert failed == [
        {
            "severity": "ERROR",
            "message": "speech_bench_failed",
            "event": "speech_bench_failed",
            "provider": "alpha",
            "error_class": "TimeoutError",
            "error_code": "speech_timeout",
        }
    ]


def test_a_turn_past_the_concurrency_cap_is_refused_at_once(
    capsys: pytest.CaptureFixture[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    target = bench()
    states = [started(target.h) for _ in range(routes.BENCH_MAX_CONCURRENT_TURNS + 2)]
    gate = asyncio.Event()
    waiting: list[int] = []

    async def held_reply(**_: object) -> PersonaReply:
        waiting.append(1)
        await gate.wait()
        return PersonaReply(text=target.h.persona.reply_text)

    monkeypatch.setattr(target.h.persona, "reply", held_reply)

    async def scenario() -> list[httpx.Response]:
        transport = httpx.ASGITransport(app=target.client.app)
        async with httpx.AsyncClient(
            transport=transport, base_url="http://bench"
        ) as client:

            async def turn(state: str) -> httpx.Response:
                body = {
                    "state": state,
                    "provider": "alpha",
                    "audio": base64.b64encode(CLIP_0).decode(),
                }
                headers = {"Authorization": f"Bearer {TOKEN}"}
                return await client.post(TURNS_PATH, json=body, headers=headers)

            held = [asyncio.create_task(turn(state)) for state in states[:-2]]
            async with asyncio.timeout(5):
                while len(waiting) < len(held):
                    await asyncio.sleep(0.01)
            refused = await asyncio.wait_for(turn(states[-2]), timeout=5)
            gate.set()
            done = await asyncio.gather(*held)
            after = await turn(states[-1])
            return [refused, *done, after]

    capsys.readouterr()
    refused, *done, after = asyncio.run(scenario())

    assert refused.status_code == 503
    assert refused.json() == {"detail": "speech_unavailable"}
    assert [response.status_code for response in done] == [200] * len(done)
    assert after.status_code == 200
    # The refused turn never reached speech: one synthesis per accepted turn.
    assert len(target.providers["alpha"].spoken) == len(done) + 1
    busy = [line for line in log_lines(capsys) if line["event"] == "speech_bench_busy"]
    assert busy == [
        {
            "severity": "WARNING",
            "message": "speech_bench_busy",
            "event": "speech_bench_busy",
            "provider": "alpha",
        }
    ]


def test_a_refused_turn_gives_its_slot_back() -> None:
    target = bench()
    for _ in range(routes.BENCH_MAX_CONCURRENT_TURNS + 1):
        assert target.turn(started(target.h), audio=bytes(3_200)).status_code == 422

    assert target.turn(started(target.h)).status_code == 200
