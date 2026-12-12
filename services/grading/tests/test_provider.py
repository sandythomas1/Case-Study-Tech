"""Provider adapter tests: pinned endpoint, response parsing, streaming, timeouts."""

import asyncio
import json

import httpx
import pytest

from cst_grading.contracts import ROOT, accept_handoff, load_anchors
from cst_grading.ports import GradingFailure
from cst_grading.provider import (
    MAX_RESPONSE_BYTES,
    AgentPlatformGrader,
    build_request,
    endpoint_url,
    model_copy,
    response_proposal,
)
from tests.fakes import handoff, proposal_dict


class Tokens:
    def token(self) -> str:
        return "synthetic-token"


def test_pinned_endpoint_rejects_changes() -> None:
    assert endpoint_url(
        project="synthetic-project", location="us", model="gemini-4-argon"
    ) == (
        "https://aiplatform.us.rep.googleapis.com/v1/projects/synthetic-project"
        "/locations/us/publishers/google/models/gemini-4-argon:generateContent"
    )
    for changes in (
        {"location": "global"},
        {"location": "us-central1"},
        {"model": "gemini-4-argon-cyber"},
        {"model": "gemini-3.8-flash"},
        {"project": "x/../evil"},
        {"project": "ab"},
    ):
        args = dict(project="synthetic-project", location="us", model="gemini-4-argon") | changes
        with pytest.raises(ValueError):
            endpoint_url(**args)


def test_model_copy_strips_tags_and_hidden_cf_but_keeps_joiners() -> None:
    tag_chars = "".join(chr(0xE0020 + i) for i in range(5))
    text = f"Hello\u200b{tag_chars}\u200cworld\u200d\u200e!"
    assert model_copy(text) == "Hello\u200cworld\u200d!"


def test_successful_response_parses_single_stop_candidate() -> None:
    session = accept_handoff(handoff())
    anchors = load_anchors()
    proposal_json = json.dumps(proposal_dict(session, anchors))
    envelope = json.dumps(
        {
            "candidates": [
                {
                    "content": {"role": "model", "parts": [{"text": proposal_json}]},
                    "finishReason": "STOP",
                    "index": 0,
                }
            ]
        }
    ).encode("utf-8")

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, content=envelope)

    async def run():
        client = AgentPlatformGrader(
            project="synthetic-project",
            tokens=Tokens(),
            transport=httpx.MockTransport(handler),
        )
        try:
            return await client.propose(
                session=session,
                anchors=anchors,
                prompt=b"System rules",
            )
        finally:
            await client.aclose()

    parsed = asyncio.run(run())
    assert len(parsed.categories) == 6


def _envelope(part: dict[str, object], *extra_parts: dict[str, object]) -> bytes:
    """A generateContent response with the top-level keys the live endpoint returns (#213)."""
    return json.dumps(
        {
            "candidates": [
                {
                    "content": {"role": "model", "parts": [part, *extra_parts]},
                    "finishReason": "STOP",
                }
            ],
            "usageMetadata": {"promptTokenCount": 1, "totalTokenCount": 2},
            "modelVersion": "synthetic-model",
            "createTime": "2026-12-12T22:50:31.000000Z",
            "responseId": "synthetic-response",
        }
    ).encode("utf-8")


def test_live_shaped_response_with_thought_signature_parses() -> None:
    """The live model adds an opaque thoughtSignature beside the text; it is ignored (#213)."""
    session = accept_handoff(handoff())
    proposal_json = json.dumps(proposal_dict(session, load_anchors()))
    parsed = response_proposal(
        _envelope({"text": proposal_json, "thoughtSignature": "c3ludGhldGljLXNpZ25hdHVyZQ=="})
    )
    assert len(parsed.categories) == 6
    assert "thoughtSignature" not in parsed.model_dump_json()
    assert "c3ludGhldGljLXNpZ25hdHVyZQ" not in parsed.model_dump_json()


@pytest.mark.parametrize(
    "parts",
    [
        ({"text": "{}", "thoughtSignature": 7},),
        ({"text": "{}", "thoughtSignature": None},),
        ({"text": "{}", "thoughtSignature": {"nested": "x"}},),
        ({"thoughtSignature": "c2ln"},),
        ({"text": "{}", "thoughtSignature": "c2ln", "thought": True},),
        ({"text": "{}", "thought": True},),
        ({"text": "{}", "thoughtSignature": "c2ln"}, {"text": "{}"}),
        ({"thought": True, "text": "thinking"}, {"text": "{}", "thoughtSignature": "c2ln"}),
    ],
)
def test_only_a_string_thought_signature_is_tolerated(parts: tuple[dict[str, object], ...]) -> None:
    """Every other key, type or part count still fails closed (#213)."""
    with pytest.raises(ValueError, match="invalid_response"):
        response_proposal(_envelope(*parts))


@pytest.mark.parametrize(
    "payload",
    [
        b"not json",
        b"\xff\xfe",
        b'{"candidates":[]}',
        b'{"promptFeedback":{"blockReason":"SAFETY"},"candidates":[{"content":{"role":"model","parts":[{"text":"{}"}]},"finishReason":"STOP"}]}',
        b'{"promptFeedback":null,"candidates":[{"content":{"role":"model","parts":[{"text":"{}"}]},"finishReason":"STOP"}]}',
        b'{"candidates":[{"content":{"role":"model","parts":[{"text":"{}"}]},"finishReason":"MAX_TOKENS"}]}',
        b'{"candidates":[{"content":{"role":"model","parts":[{"functionCall":{"name":"x"}}]},"finishReason":"STOP"}]}',
        b'{"candidates":[{"content":{"role":"model","parts":[{"text":"{}"}]},"finishReason":"STOP","groundingMetadata":{}}]}',
        b'{"candidates":[{"content":{"role":"model","parts":[{"text":"{}"}]},"finishReason":"STOP"},{"content":{"role":"model","parts":[{"text":"{}"}]},"finishReason":"STOP"}]}',
        b'{"candidates":[{"content":{"role":"model","parts":[{"text":"{\\"a\\":1,\\"a\\":2}"}]},"finishReason":"STOP"}]}',
    ],
)
def test_response_proposal_rejects_malformed_blocked_truncated_or_tool_calls(
    payload: bytes,
) -> None:
    with pytest.raises(ValueError):
        response_proposal(payload)


def test_oversized_response_stream_and_timeout_fail_closed() -> None:
    session = accept_handoff(handoff())
    anchors = load_anchors()

    class OversizedStream(httpx.AsyncByteStream):
        async def __aiter__(self):
            yield b"a" * (MAX_RESPONSE_BYTES + 1)

    def oversized_handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, stream=OversizedStream())

    def timeout_handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("timed out", request=request)

    async def call(handler) -> None:
        client = AgentPlatformGrader(
            project="synthetic-project",
            tokens=Tokens(),
            transport=httpx.MockTransport(handler),
        )
        try:
            await client.propose(session=session, anchors=anchors, prompt=b"System rules")
        finally:
            await client.aclose()

    with pytest.raises(GradingFailure, match="grading"):
        asyncio.run(call(oversized_handler))

    with pytest.raises(GradingFailure, match="timeout"):
        asyncio.run(call(timeout_handler))


def test_token_source_failure_fails_closed() -> None:
    class BrokenTokens:
        def token(self) -> str:
            raise RuntimeError("adc token error")

    async def run() -> None:
        client = AgentPlatformGrader(
            project="synthetic-project",
            tokens=BrokenTokens(),
            transport=httpx.MockTransport(lambda req: httpx.Response(200)),
        )
        try:
            await client.propose(
                session=accept_handoff(handoff()),
                anchors=load_anchors(),
                prompt=b"System rules",
            )
        finally:
            await client.aclose()

    with pytest.raises(GradingFailure, match="grading"):
        asyncio.run(run())


def test_build_request_separates_system_from_transcript_and_omits_identity() -> None:
    session = accept_handoff(
        (ROOT / "handoff/fixtures/v1/accepted/routine-intake-text.json").read_bytes()
    )
    req = build_request(session, load_anchors(), b"Prompt")
    dumped = json.dumps(req.model_dump(mode="json"))
    assert "synthStudent0001" not in dumped
    assert "00000000-0000-4000-8000-000000000101" not in dumped
    assert "save_transcript" not in dumped
