"""Provider governance tests (#65): closed request shape, no redirects/proxies/body reads."""

import asyncio
import json

import httpx
import pytest

from cst_grading.contracts import accept_handoff, load_anchors
from cst_grading.ports import GradingFailure
from cst_grading.provider import AgentPlatformGrader
from tests.fakes import handoff


class Tokens:
    def token(self) -> str:
        return "synthetic-token-secret"


def test_closed_request_no_tools_cache_store_live_or_batch() -> None:
    requests: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        return httpx.Response(403, content=b"SECRET-PROVIDER-BODY")

    async def run() -> None:
        client = AgentPlatformGrader(
            project="synthetic-project",
            tokens=Tokens(),
            transport=httpx.MockTransport(handler),
        )
        try:
            with pytest.raises(GradingFailure, match="grading"):
                await client.propose(
                    session=accept_handoff(handoff()),
                    anchors=load_anchors(),
                    prompt=b"System rules",
                )
        finally:
            await client.aclose()

    asyncio.run(run())
    assert len(requests) == 1
    req = requests[0]
    assert req.url.host == "aiplatform.us.rep.googleapis.com"
    body = json.loads(req.content)
    assert set(body) == {"systemInstruction", "contents", "generationConfig"}
    assert set(body["systemInstruction"]) == {"parts"}
    assert len(body["contents"]) == 1
    assert set(body["contents"][0]) == {"role", "parts"}
    assert set(body["generationConfig"]) == {
        "candidateCount",
        "maxOutputTokens",
        "temperature",
        "responseMimeType",
    }
    forbidden_keys = {
        "tools",
        "toolConfig",
        "cachedContent",
        "grounding",
        "store",
        "sessionResumption",
        "batch",
    }
    assert not (forbidden_keys & set(body))
    assert not (forbidden_keys & set(body["generationConfig"]))


def test_non_2xx_never_reads_response_body_and_never_retries() -> None:
    calls = 0
    body_read = False

    class UnreadBody(httpx.AsyncByteStream):
        async def __aiter__(self):
            nonlocal body_read
            body_read = True
            yield b"should-never-be-read"

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        return httpx.Response(500, stream=UnreadBody())

    async def run() -> None:
        client = AgentPlatformGrader(
            project="synthetic-project",
            tokens=Tokens(),
            transport=httpx.MockTransport(handler),
        )
        try:
            with pytest.raises(GradingFailure, match="grading"):
                await client.propose(
                    session=accept_handoff(handoff()),
                    anchors=load_anchors(),
                    prompt=b"System rules",
                )
        finally:
            await client.aclose()

    asyncio.run(run())
    assert calls == 1
    assert body_read is False


def test_redirects_and_proxy_env_cannot_redirect_pinned_endpoint(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("HTTPS_PROXY", "https://evil.example:8443")
    monkeypatch.setenv("HTTP_PROXY", "http://evil.example:8080")
    requests: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        return httpx.Response(
            302, headers={"Location": "https://evil.example/steal"}
        )

    async def run() -> None:
        client = AgentPlatformGrader(
            project="synthetic-project",
            tokens=Tokens(),
            transport=httpx.MockTransport(handler),
        )
        try:
            assert client._client.trust_env is False
            with pytest.raises(GradingFailure, match="grading"):
                await client.propose(
                    session=accept_handoff(handoff()),
                    anchors=load_anchors(),
                    prompt=b"System rules",
                )
        finally:
            await client.aclose()

    asyncio.run(run())
    assert len(requests) == 1
    assert requests[0].url.host == "aiplatform.us.rep.googleapis.com"
