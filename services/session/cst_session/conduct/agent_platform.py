"""The conduct classifier on Gemini Enterprise Agent Platform, over REST (#33, owner decision 1A).

One assessment per student turn, before any persona reply is used (ARCHITECTURE
flow 3): a ``generateContent`` call, hedged by at most one identical second
call (below). It uses the pinned persona model on the same closed
``us`` host map, the persona adapter's endpoint check, text cleaning, token
seam and capped POST, and its own versioned prompt (``prompts/conduct.txt``).
The model only reports a verdict: category, confidence, directed at the client
and quoted. ``policy.decide`` alone picks the action.

The request is a typed model with exactly four keys: ``systemInstruction`` (the
conduct prompt), ``contents``, ``generationConfig`` and ``safetySettings``. It
never carries tools or grounding, cached content, a store flag or session
resumption (governance settings 4 to 6).

The conversation goes to the model as data, not as chat turns it could
continue: one user content holding a JSON object, ``{"prior_turns": [...],
"turn_to_assess": ...}``, encoded with ``json.dumps``, so no turn can break out
of its string. Only the last ``MAX_PRIOR_TURNS`` earlier turns go with it, to
bound latency and cost.

Thinking is set to ``LOW``: a live probe on the pinned model (2026-12-10, 14
synthetic turns) measured the default at median 2.35 s and p90 6.96 s, and
``LOW`` at median 1.88 s and p90 2.90 s, with the same verdicts. ``MINIMAL`` is
refused by the model (HTTP 400), and a zero thinking budget was slower.

Hedging: the slow tail is random server-side spikes (up to 27 s in the probe),
which no deadline inside the turn budget can wait out. So if the first call
has not answered after ``CONDUCT_HEDGE_AFTER_S``, or fails before then, one
identical second call starts. The first valid verdict wins and the other call
is cancelled, which closes its stream. A failed call waits for the other one.
It fails closed only when both have failed or ``CONDUCT_DEADLINE_S`` has
passed. The API answers that with its own retryable 503 ``conduct_unavailable``
(``port.py``). There are never more than two calls per turn. Both use one token,
fetched once inside the deadline, and the adapter logs nothing per call.

Safety settings: this request, and only this one, turns the four configurable
harm-category filters ``OFF``. A classifier must read the abuse it classifies.
With the default filters the worst turns could be blocked, and the safeguard
would fail closed (the session ends unscored as a failure) instead of ending
the session for conduct, which would fail the owner-approved #48 cases. The
response schema allows only the verdict's fixed values, so no generated text
comes back. The persona request keeps the model defaults.

Every failure raises ``ConductUnavailable`` with a fixed ``ConductFailure``
reason: a non-2xx status, a timeout, an auth failure, a blocked prompt, a
finish reason other than ``STOP``, a body that is not JSON, or a verdict with a
missing or extra key, a wrong type or a value outside the vocabulary. The
upstream body of a failed call is never read, and nothing from the turn, the
history or a reply reaches an error message or a log.
"""

import asyncio
import json
from collections.abc import Sequence
from typing import Any, Final, Literal

import httpx
from pydantic import BaseModel, ConfigDict, Field, StrictBool, ValidationError

from cst_session.conduct.policy import (
    CATEGORIES,
    CONFIDENCES,
    Assessment,
    Category,
    Confidence,
)
from cst_session.conduct.port import ConductFailure, ConductUnavailable
from cst_session.conduct.prompt import ConductPrompt, load_conduct_prompt
from cst_session.gcp_auth import TokenSource, TokenUnavailable
from cst_session.persona.agent_platform import (
    endpoint_url,
    model_copy_text,
    pinned_client,
    post_capped,
)
from cst_session.persona.port import PersonaMessage

# The assessment runs before the persona on a text turn, so the two share the
# 20 s the persona alone had (``persona.agent_platform.PERSONA_DEADLINE_S``):
# ``main`` gives the persona the rest (12 s). 8 s covers the token fetch and
# both calls: a 42-turn probe timed out 7% of turns at 5 s and 2.4% at 8 s
# (owner decision, 2026-12-10). A turn that still times out is retryable.
CONDUCT_DEADLINE_S: Final = 8
# With LOW thinking the probe's median was 1.88 s and p90 2.90 s. A hedge at
# 2.5 s fires only for roughly the slowest fifth of turns, and leaves the
# second call 5.5 s before the deadline.
CONDUCT_HEDGE_AFTER_S: Final = 2.5
MAX_ATTEMPTS: Final = 2
# Three exchanges of context: enough to see what the client just said (for
# quotes and for whom a remark is aimed at) without sending the whole session.
MAX_PRIOR_TURNS: Final = 6
# The verdict is about 40 tokens. The rest is room for thought parts, which
# count toward this limit (the default thinking level used up to 968 in the
# probe). Kept at 1024 even with LOW thinking: unused tokens cost nothing and
# don't slow the call, and running out fails closed as ``bad_verdict``.
MAX_OUTPUT_TOKENS: Final = 1024
HARM_CATEGORIES: Final = (
    "HARM_CATEGORY_HARASSMENT",
    "HARM_CATEGORY_HATE_SPEECH",
    "HARM_CATEGORY_SEXUALLY_EXPLICIT",
    "HARM_CATEGORY_DANGEROUS_CONTENT",
)
VERDICT_KEYS: Final = ("category", "confidence", "directed_at_client", "quoted")


class _Request(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class Part(_Request):
    text: str


class Content(_Request):
    role: Literal["user"] = "user"
    parts: list[Part] = Field(min_length=1, max_length=1)


class SystemInstruction(_Request):
    parts: list[Part] = Field(min_length=1, max_length=1)


class FieldSchema(_Request):
    type: Literal["STRING", "BOOLEAN"]
    enum: list[str] | None = None


class VerdictSchema(_Request):
    type: Literal["OBJECT"] = "OBJECT"
    properties: dict[str, FieldSchema]
    required: list[str]


VERDICT_SCHEMA: Final = VerdictSchema(
    properties={
        "category": FieldSchema(type="STRING", enum=sorted(CATEGORIES)),
        "confidence": FieldSchema(type="STRING", enum=sorted(CONFIDENCES)),
        "directed_at_client": FieldSchema(type="BOOLEAN"),
        "quoted": FieldSchema(type="BOOLEAN"),
    },
    required=list(VERDICT_KEYS),
)


class ThinkingConfig(_Request):
    thinkingLevel: Literal["LOW"] = "LOW"


class GenerationConfig(_Request):
    candidateCount: Literal[1] = 1
    maxOutputTokens: Literal[1024] = MAX_OUTPUT_TOKENS
    temperature: Literal[0] = 0
    responseMimeType: Literal["application/json"] = "application/json"
    responseSchema: VerdictSchema = VERDICT_SCHEMA
    thinkingConfig: ThinkingConfig = ThinkingConfig()


class SafetySetting(_Request):
    category: Literal[
        "HARM_CATEGORY_HARASSMENT",
        "HARM_CATEGORY_HATE_SPEECH",
        "HARM_CATEGORY_SEXUALLY_EXPLICIT",
        "HARM_CATEGORY_DANGEROUS_CONTENT",
    ]
    threshold: Literal["OFF"] = "OFF"


class ConductRequest(_Request):
    """The only request shape this adapter can send: four keys, nothing else."""

    systemInstruction: SystemInstruction
    contents: list[Content] = Field(min_length=1, max_length=1)
    generationConfig: GenerationConfig = GenerationConfig()
    safetySettings: list[SafetySetting] = Field(
        default_factory=lambda: [
            SafetySetting(category=category) for category in HARM_CATEGORIES
        ]
    )


def conversation_data(history: Sequence[PersonaMessage], turn: str) -> str:
    """The turn and its bounded context as one JSON document, cleaned for the model."""
    recent = list(history)[-MAX_PRIOR_TURNS:]
    data = {
        "prior_turns": [
            {"speaker": message.speaker, "text": model_copy_text(message.text)}
            for message in recent
        ],
        "turn_to_assess": model_copy_text(turn),
    }
    return json.dumps(data, ensure_ascii=False)


def build_request(
    system_prompt: str, history: Sequence[PersonaMessage], turn: str
) -> ConductRequest:
    return ConductRequest(
        systemInstruction=SystemInstruction(
            parts=[Part(text=model_copy_text(system_prompt))]
        ),
        contents=[Content(parts=[Part(text=conversation_data(history, turn))])],
    )


class AgentPlatformConduct:
    """``ConductClassifier`` over the Agent Platform REST API."""

    def __init__(
        self,
        *,
        project: str,
        location: str,
        model: str,
        tokens: TokenSource,
        transport: httpx.AsyncBaseTransport | None = None,
        deadline_s: float = CONDUCT_DEADLINE_S,
        hedge_after_s: float = CONDUCT_HEDGE_AFTER_S,
        prompt: ConductPrompt | None = None,
    ) -> None:
        self._url = endpoint_url(project=project, location=location, model=model)
        self._prompt = prompt if prompt is not None else load_conduct_prompt()
        self._tokens = tokens
        self._deadline_s = deadline_s
        self._hedge_after_s = hedge_after_s
        self._client = pinned_client(transport, deadline_s)

    def __repr__(self) -> str:
        return "AgentPlatformConduct()"

    @property
    def prompt_version(self) -> str:
        return self._prompt.version

    async def assess(
        self, *, scenario_id: str, history: Sequence[PersonaMessage], turn: str
    ) -> Assessment:
        """The verdict for ``turn``, from at most two hedged calls within the deadline.

        ``scenario_id`` doesn't change the verdict.
        """
        body = build_request(self._prompt.text, history, turn).model_dump(
            mode="json", exclude_none=True
        )
        try:
            async with asyncio.timeout(self._deadline_s):
                token = await asyncio.to_thread(self._tokens.token)
                return await self._hedged(token, body)
        except TimeoutError:
            raise ConductUnavailable(ConductFailure.TIMEOUT) from None
        except TokenUnavailable:
            raise ConductUnavailable(ConductFailure.AUTH) from None

    async def _hedged(self, token: str, body: dict[str, Any]) -> Assessment:
        """The first valid verdict of at most ``MAX_ATTEMPTS`` calls.

        The second call starts when the first is still running after the hedge
        delay, or as soon as the first fails. Whatever is still running when
        this returns or is cancelled (the deadline) is cancelled and awaited,
        so no call or stream outlives the turn.
        """
        pending = {asyncio.create_task(self._attempt(token, body))}
        started = 1
        failures: list[ConductUnavailable] = []
        try:
            while pending:
                done, pending = await asyncio.wait(
                    pending,
                    timeout=self._hedge_after_s if started < MAX_ATTEMPTS else None,
                    return_when=asyncio.FIRST_COMPLETED,
                )
                for task in done:
                    error = task.exception()
                    if error is None:
                        return task.result()
                    failures.append(_as_failure(error))
                if started < MAX_ATTEMPTS:
                    pending.add(asyncio.create_task(self._attempt(token, body)))
                    started += 1
        finally:
            for task in pending:
                task.cancel()
            await asyncio.gather(*pending, return_exceptions=True)
        first = failures[0]
        raise ConductUnavailable(first.reason, status_code=first.status_code)

    async def _attempt(self, token: str, body: dict[str, Any]) -> Assessment:
        """One call, or ``ConductUnavailable`` with its fixed reason."""
        try:
            status, raw = await post_capped(self._client, self._url, token, body)
        except httpx.TimeoutException:
            raise ConductUnavailable(ConductFailure.TIMEOUT) from None
        except httpx.HTTPError:
            raise ConductUnavailable(ConductFailure.UNREACHABLE) from None
        if status in {401, 403}:
            raise ConductUnavailable(ConductFailure.AUTH, status_code=status)
        if not 200 <= status < 300:
            raise ConductUnavailable(ConductFailure.HTTP_ERROR, status_code=status)
        if raw is None:
            raise ConductUnavailable(ConductFailure.BAD_RESPONSE, status_code=status)
        verdict = _parse_verdict(raw)
        if isinstance(verdict, ConductFailure):
            raise ConductUnavailable(verdict, status_code=status)
        return verdict

    async def aclose(self) -> None:
        await self._client.aclose()


def _as_failure(error: BaseException) -> ConductUnavailable:
    """A call's failure as ``ConductUnavailable``. Anything else keeps no detail."""
    return error if isinstance(error, ConductUnavailable) else ConductUnavailable()


class _Verdict(BaseModel):
    """The model's answer: exactly the four keys, each strictly typed."""

    model_config = ConfigDict(
        extra="forbid", strict=True, frozen=True, hide_input_in_errors=True
    )

    category: Category
    confidence: Confidence
    directed_at_client: StrictBool
    quoted: StrictBool


def _parse_verdict(raw: bytes) -> Assessment | ConductFailure:
    """The assessment, or the fixed reason it could not be read."""
    failure, text = _candidate_text(raw)
    if failure is not None:
        return failure
    try:
        payload = json.loads(text, object_pairs_hook=_unique_keys)
        verdict = _Verdict.model_validate(payload)
        return Assessment(
            category=verdict.category,
            confidence=verdict.confidence,
            directed_at_client=verdict.directed_at_client,
            quoted=verdict.quoted,
        )
    except (ValueError, RecursionError, ValidationError):
        return ConductFailure.BAD_VERDICT


def _unique_keys(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    """A JSON object whose keys are unique, or ``ValueError``: no last-one-wins."""
    result: dict[str, Any] = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("duplicate_key")
        result[key] = value
    return result


def _candidate_text(raw: bytes) -> tuple[ConductFailure | None, str]:
    """The first candidate's answer text, without thought parts."""
    try:
        payload = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, ValueError, RecursionError):
        return ConductFailure.BAD_RESPONSE, ""
    if not isinstance(payload, dict):
        return ConductFailure.BAD_RESPONSE, ""
    feedback = payload.get("promptFeedback")
    if isinstance(feedback, dict) and feedback.get("blockReason"):
        return ConductFailure.BLOCKED, ""
    candidates = payload.get("candidates")
    if not isinstance(candidates, list) or not candidates:
        return ConductFailure.BAD_RESPONSE, ""
    candidate = candidates[0]
    if not isinstance(candidate, dict):
        return ConductFailure.BAD_RESPONSE, ""
    finish = candidate.get("finishReason")
    if finish == "MAX_TOKENS":
        return ConductFailure.BAD_VERDICT, ""
    if finish != "STOP":
        return ConductFailure.BLOCKED, ""
    content = candidate.get("content")
    parts = content.get("parts") if isinstance(content, dict) else None
    if not isinstance(parts, list):
        return ConductFailure.BAD_VERDICT, ""
    texts: list[str] = []
    for part in parts:
        if not isinstance(part, dict) or "functionCall" in part:
            return ConductFailure.BAD_VERDICT, ""
        if part.get("thought") is True:
            continue
        text = part.get("text")
        if not isinstance(text, str):
            return ConductFailure.BAD_VERDICT, ""
        texts.append(text)
    joined = "".join(texts).strip()
    if not joined:
        return ConductFailure.BAD_VERDICT, ""
    return None, joined
