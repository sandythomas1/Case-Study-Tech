"""The httpx transport for the Google speech adapter (#20, T6, T9, T11).

Every request goes to ``httpx.MockTransport``. Nothing reaches Google, and no
real token is used.
"""

import asyncio
import json
import logging
from collections.abc import AsyncIterator
from typing import Any

import httpx
import pytest

from cst_session.gcp_auth import TokenUnavailable
from cst_session.speech import (
    SYNTHESIS_FORMAT,
    ProviderTimeoutError,
    ProviderUnavailableError,
)
from cst_session.speech.adapters import google_transport
from cst_session.speech.adapters.google import (
    GoogleSpeechProvider,
    GoogleSpeechSettings,
    recognize_url,
    synthesize_url,
)
from cst_session.speech.adapters.google_transport import (
    MAX_RESPONSE_BYTES,
    HttpxGoogleTransport,
)
from tests.google_fakes import PROJECT, recognize_body, synthesize_body, wav
from tests.synthetic_audio import sine_tone, stream, tone_chunks

TOKEN = "synthetic-access-token-5d1e"
CANARY = "CANARY-41b7-speech-content"
RECOGNIZE = recognize_url(project=PROJECT, location="us")
SYNTHESIZE = synthesize_url(location="us")
BODY = {"input": {"text": "Hello."}}


class FixedToken:
    def __init__(self, value: str = TOKEN) -> None:
        self.value = value
        self.calls = 0

    def token(self) -> str:
        self.calls += 1
        return self.value


class NoToken:
    def token(self) -> str:
        raise TokenUnavailable()


class Recorder:
    def __init__(self, respond: Any) -> None:
        self.respond = respond
        self.requests: list[httpx.Request] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        response: httpx.Response = self.respond(request)
        return response


class UnreadableStream(httpx.AsyncByteStream):
    """A body that fails the test if anything reads it."""

    async def __aiter__(self) -> AsyncIterator[bytes]:
        raise AssertionError("a failed call's body was read")
        yield b""  # pragma: no cover


def transport(
    recorder: Recorder, tokens: Any = None, **kwargs: Any
) -> HttpxGoogleTransport:
    return HttpxGoogleTransport(
        tokens or FixedToken(),
        transport=httpx.MockTransport(recorder),
        **kwargs,
    )


def post(
    target: HttpxGoogleTransport, url: str = SYNTHESIZE
) -> tuple[int, bytes | None]:
    return asyncio.run(target.post_json(url, BODY))


def test_a_post_sends_json_with_the_token_only_in_the_header() -> None:
    recorder = Recorder(lambda _: httpx.Response(200, content=b'{"ok": true}'))

    status, raw = post(transport(recorder))

    assert (status, raw) == (200, b'{"ok": true}')
    (request,) = recorder.requests
    assert str(request.url) == SYNTHESIZE
    assert request.method == "POST"
    assert request.headers["Authorization"] == f"Bearer {TOKEN}"
    assert request.headers["Content-Type"] == "application/json"
    assert json.loads(request.content) == BODY
    assert TOKEN not in str(request.url)
    assert "x-goog-user-project" not in request.headers


def test_a_quota_project_is_sent_only_when_set() -> None:
    recorder = Recorder(lambda _: httpx.Response(200, content=b"{}"))

    post(transport(recorder, quota_project=PROJECT))

    assert recorder.requests[0].headers["x-goog-user-project"] == PROJECT


@pytest.mark.parametrize("status", [301, 302, 400, 401, 403, 429, 500, 503])
def test_a_failed_status_is_returned_without_reading_the_body(status: int) -> None:
    recorder = Recorder(
        lambda _: httpx.Response(
            status,
            headers={"Location": "https://example.com/x"},
            stream=UnreadableStream(),
        )
    )

    assert post(transport(recorder)) == (status, None)
    assert len(recorder.requests) == 1  # a redirect is never followed


def test_a_body_over_the_cap_is_refused() -> None:
    recorder = Recorder(
        lambda _: httpx.Response(200, content=bytes(MAX_RESPONSE_BYTES + 1))
    )

    with pytest.raises(ProviderUnavailableError) as caught:
        post(transport(recorder))
    assert str(caught.value) == "speech provider returned too much data"


def test_a_body_at_the_cap_is_accepted() -> None:
    recorder = Recorder(
        lambda _: httpx.Response(200, content=bytes(MAX_RESPONSE_BYTES))
    )

    status, raw = post(transport(recorder))

    assert status == 200 and raw is not None and len(raw) == MAX_RESPONSE_BYTES


@pytest.mark.parametrize(
    "failure", [httpx.ReadTimeout, httpx.ConnectTimeout, httpx.WriteTimeout]
)
def test_a_network_timeout_is_a_timeout_from_none(failure: type[Exception]) -> None:
    def hang(request: httpx.Request) -> httpx.Response:
        raise failure(CANARY, request=request)  # type: ignore[call-arg]

    with pytest.raises(ProviderTimeoutError) as caught:
        post(transport(Recorder(hang)))
    assert str(caught.value) == "speech provider timed out"
    assert caught.value.__cause__ is None and caught.value.__suppress_context__


@pytest.mark.parametrize(
    "failure", [httpx.ConnectError, httpx.RemoteProtocolError, httpx.ReadError]
)
def test_a_network_error_is_unavailable_from_none(failure: type[Exception]) -> None:
    def refuse(request: httpx.Request) -> httpx.Response:
        raise failure(CANARY, request=request)  # type: ignore[call-arg]

    with pytest.raises(ProviderUnavailableError) as caught:
        post(transport(Recorder(refuse)))
    assert str(caught.value) == "speech provider is unavailable"
    assert CANARY not in repr(caught.value)
    assert caught.value.__cause__ is None and caught.value.__suppress_context__


def test_no_token_is_unavailable_without_a_request() -> None:
    recorder = Recorder(lambda _: httpx.Response(200, content=b"{}"))

    with pytest.raises(ProviderUnavailableError) as caught:
        post(transport(recorder, tokens=NoToken()))
    assert str(caught.value) == "speech provider is unavailable"
    assert caught.value.__cause__ is None and caught.value.__suppress_context__
    assert recorder.requests == []


@pytest.mark.parametrize(
    "url",
    [
        "https://speech.googleapis.com/v2/projects/p/locations/global/recognizers/_:recognize",
        "https://texttospeech.googleapis.com/v1/text:synthesize",
        "http://us-speech.googleapis.com/v2/x",
        "https://us-speech.googleapis.com.example.com/v2/x",
        "https://us-speech.googleapis.com@example.com/v2/x",
        "https://example.com/v1/text:synthesize",
    ],
)
def test_only_the_pinned_us_hosts_can_be_called(url: str) -> None:
    recorder = Recorder(lambda _: httpx.Response(200, content=b"{}"))
    tokens = FixedToken()

    with pytest.raises(ValueError):
        post(transport(recorder, tokens=tokens), url)
    assert recorder.requests == [] and tokens.calls == 0


def test_both_pinned_urls_are_allowed() -> None:
    recorder = Recorder(lambda _: httpx.Response(200, content=b"{}"))
    target = transport(recorder)

    post(target, RECOGNIZE)
    post(target, SYNTHESIZE)

    assert [str(request.url) for request in recorder.requests] == [
        RECOGNIZE,
        SYNTHESIZE,
    ]


def test_the_default_client_verifies_tls_and_ignores_the_environment(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    seen: dict[str, Any] = {}
    real_client = httpx.AsyncClient

    def capture(**kwargs: Any) -> httpx.AsyncClient:
        seen.update(kwargs)
        return real_client(**kwargs)

    monkeypatch.setattr(google_transport.httpx, "AsyncClient", capture)
    HttpxGoogleTransport(FixedToken())

    assert seen["verify"] is True
    assert seen["trust_env"] is False
    assert seen["follow_redirects"] is False
    assert "proxy" not in seen and "mounts" not in seen


def test_the_transport_repr_holds_no_token() -> None:
    target = transport(Recorder(lambda _: httpx.Response(200)))
    assert TOKEN not in repr(target)
    assert repr(target) == "HttpxGoogleTransport()"


def test_no_log_record_or_output_carries_the_token_or_content(
    caplog: pytest.LogCaptureFixture, capsys: pytest.CaptureFixture[str]
) -> None:
    """T6: a full round trip at DEBUG leaves no token, transcript or reply text."""
    caplog.set_level(logging.DEBUG)

    def respond(request: httpx.Request) -> httpx.Response:
        if str(request.url) == RECOGNIZE:
            return httpx.Response(200, content=recognize_body(CANARY))
        return httpx.Response(
            200, content=synthesize_body(wav(sine_tone(100, SYNTHESIS_FORMAT)))
        )

    provider = GoogleSpeechProvider(
        GoogleSpeechSettings(project=PROJECT), transport(Recorder(respond))
    )

    async def round_trip() -> None:
        async for _ in provider.transcribe(stream(tone_chunks())):
            pass
        async for _ in provider.synthesize(f"Tell me more about {CANARY}."):
            pass

    asyncio.run(round_trip())

    records = [record.getMessage() for record in caplog.records]
    for text in (*records, caplog.text, *capsys.readouterr()):
        assert TOKEN not in text
        assert CANARY not in text
