"""Closed #65 generateContent adapter; bounded, no tools, retries or failed-body reads."""

import asyncio
import json
import re
import unicodedata
from typing import Literal

import httpx
from cst_session.gcp_auth import TokenSource
from cst_session.handoff.contract import CompletedSession
from pydantic import Field

from cst_grading.calibration import GENERATION_CONFIG, MODEL
from cst_grading.contracts import Anchors
from cst_grading.models import Proposal, Strict, parse_proposal, strict_json
from cst_grading.ports import GradingFailure
from cst_grading.privacy import configure_logging

MAX_RESPONSE_BYTES = 512 * 1024
# The model call's share of the AD-3 timeout chain (#264): a full 10-minute transcript took longer
# than the old 45 s. It must stay below application.GRADE_DEADLINE_S, which stays below the
# grading service's Cloud Run timeout in infra/session-grading/main.tf (test_deadline_chain.py).
DEADLINE_S = 100


def endpoint_url(*, project: str, location: str, model: str) -> str:
    """Only the exact owner-approved pin and multi-region host are permitted."""
    if (location != 'us' or model != MODEL
            or re.fullmatch(r'[a-z][a-z0-9-]{4,28}[a-z0-9]', project, re.ASCII) is None):
        raise ValueError('grading_endpoint_invalid')
    return (f'https://aiplatform.us.rep.googleapis.com/v1/projects/{project}/locations/us'
            f'/publishers/google/models/{MODEL}:generateContent')


class Part(Strict):
    text: str = Field(repr=False)


class Content(Strict):
    role: Literal['user'] = 'user'
    parts: tuple[Part, ...] = Field(min_length=1, max_length=1, repr=False)


class System(Strict):
    parts: tuple[Part, ...] = Field(min_length=1, max_length=1, repr=False)


class Generation(Strict):
    candidateCount: Literal[1] = 1
    maxOutputTokens: Literal[16000] = 16000
    responseMimeType: Literal['application/json'] = 'application/json'
    temperature: Literal[0] = 0


class Request(Strict):
    systemInstruction: System = Field(repr=False)
    contents: tuple[Content, ...] = Field(min_length=1, max_length=1, repr=False)
    generationConfig: Generation = Generation()


def model_copy(text: str) -> str:
    """Strip hidden formatting only in the model copy; original text stays authoritative."""
    return ''.join(c for c in text if not (0xE0000 <= ord(c) <= 0xE007F)
                   and (unicodedata.category(c) != 'Cf' or c in {'\u200c', '\u200d'}))


def build_request(session: CompletedSession, anchors: Anchors, prompt: bytes) -> Request:
    """Keep policy/system separate from numbered transcript data; omit routing identity."""
    instruction = (prompt.decode('utf-8') + '\nIMMUTABLE_ANCHORS:\n' + anchors.raw.decode('utf-8')
                   + '\nOUTPUT_SCHEMA:\n' + json.dumps(Proposal.model_json_schema()))
    transcript = json.dumps({'scenario': session.scenario.model_dump(),
                             'turns': [{'index': t.index, 'speaker': t.speaker, 'text': t.text,
                                        **({'uncertain_recognition': t.uncertain_recognition}
                                           if t.speaker == 'student' else {})}
                                       for t in session.turns]}, ensure_ascii=False)
    return Request(systemInstruction=System(parts=(Part(text=model_copy(instruction)),)),
                   contents=(Content(parts=(Part(text=model_copy(transcript)),)),))


# The live model returns an opaque thoughtSignature string beside the text part (#213). It is
# checked to be a string and otherwise ignored: never parsed, logged, returned or sent back.
_IGNORED_PART_KEYS = frozenset({'thoughtSignature'})


def response_proposal(raw: bytes) -> Proposal:
    """Only one STOP candidate with one plain text JSON part is accepted."""
    payload = strict_json(raw, limit=MAX_RESPONSE_BYTES)
    if not isinstance(payload, dict):
        raise ValueError('invalid_response')
    if 'promptFeedback' in payload:
        pf = payload['promptFeedback']
        if not isinstance(pf, dict) or pf.get('blockReason'):
            raise ValueError('invalid_response')
    candidates = payload.get('candidates')
    if not isinstance(candidates, list) or len(candidates) != 1:
        raise ValueError('invalid_response')
    candidate = candidates[0]
    if not isinstance(candidate, dict) or candidate.get('finishReason') != 'STOP':
        raise ValueError('invalid_response')
    if set(candidate) - {'content', 'finishReason', 'safetyRatings', 'index', 'avgLogprobs'}:
        raise ValueError('invalid_response')
    content = candidate.get('content')
    if (not isinstance(content, dict) or set(content) - {'role', 'parts'}
            or ('role' in content and content['role'] != 'model')):
        raise ValueError('invalid_response')
    parts = content.get('parts')
    if (not isinstance(parts, list) or len(parts) != 1 or not isinstance(parts[0], dict)
            or set(parts[0]) - _IGNORED_PART_KEYS != {'text'}
            or not isinstance(parts[0]['text'], str)
            or not isinstance(parts[0].get('thoughtSignature', ''), str)):
        raise ValueError('invalid_response')
    return parse_proposal(parts[0]['text'].encode('utf-8'))


class AgentPlatformGrader:
    def __init__(self, *, project: str, tokens: TokenSource, location: str = 'us',
                 model: str = MODEL, transport: httpx.AsyncBaseTransport | None = None,
                 deadline_s: float = DEADLINE_S) -> None:
        self._url = endpoint_url(project=project, location=location, model=model)
        configure_logging()
        if not 0 < deadline_s <= DEADLINE_S:
            raise ValueError('grading_deadline_invalid')
        self._tokens = tokens
        self._deadline = deadline_s
        self._client = httpx.AsyncClient(transport=transport, trust_env=False,
                                        follow_redirects=False, verify=True,
                                        timeout=httpx.Timeout(deadline_s))

    def __repr__(self) -> str:
        return 'AgentPlatformGrader()'

    async def propose(self, *, session: CompletedSession, anchors: Anchors,
                      prompt: bytes) -> Proposal:
        failure = 'grading'
        try:
            async with asyncio.timeout(self._deadline):
                request = build_request(session, anchors, prompt)
                # Keep fingerprint and effective request generation parameters identical.
                if request.generationConfig.model_dump() != json.loads(GENERATION_CONFIG):
                    raise ValueError('generation_config_mismatch')
                token = await asyncio.to_thread(self._tokens.token)
                raw = await self._post(token, request)
                return response_proposal(raw)
        except (TimeoutError, httpx.TimeoutException):
            failure = 'timeout'
        except Exception:  # noqa: BLE001 -- discard all provider/schema diagnostics
            pass
        raise GradingFailure(failure)

    async def _post(self, token: str, request: Request) -> bytes:
        async with self._client.stream('POST', self._url, json=request.model_dump(mode='json'),
                                       headers={'Authorization': f'Bearer {token}'}) as response:
            if not 200 <= response.status_code < 300:
                raise ValueError('provider_status')
            chunks: list[bytes] = []
            size = 0
            async for chunk in response.aiter_bytes():
                size += len(chunk)
                if size > MAX_RESPONSE_BYTES:
                    raise ValueError('provider_response_limit')
                chunks.append(chunk)
            return b''.join(chunks)

    async def aclose(self) -> None:
        await self._client.aclose()
