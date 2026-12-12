"""Session to grading, end to end in process (#68 B3: AC1, AC5, AG-7, R3).

The real session ``create_app`` and ``Sessions`` end a synthetic session; the real
``HttpGrader`` posts the #66 bytes over ``httpx.ASGITransport`` to the real grading
app, whose real caller check verifies an ID token signed by a throwaway test key;
``GradingApplication`` grades with a synthetic provider. Nothing leaves the process.

The session service's own test fakes live in a package also named ``tests``, so
the few fakes the session app needs (auth, access store, persona, conduct, grading
record) are small local doubles here. Everything else is the shipped code.
"""

import json
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

import httpx
from check_report_contract import check_report
from cst_session.api import create_app as create_session_app
from cst_session.conduct import Assessment
from cst_session.grading_client import HttpGrader
from cst_session.identity.domain import AccessState, Rejected, Student
from cst_session.lifecycle import Sessions, SystemClock
from cst_session.persona import PersonaMessage, PersonaReply
from cst_session.scenarios import load_catalogue
from cst_session.scenarios.prompts import load_prompts
from cst_session.state import StateCodec
from fastapi.testclient import TestClient
from google.auth import jwt

from cst_grading.application import GradingApplication
from cst_grading.caller import CallerPolicy, CallerVerifier
from cst_grading.contracts import load_anchors
from cst_grading.main import LiveGrading
from cst_grading.main import create_app as create_grading_app
from cst_grading.models import parse_proposal
from tests.fakes import SyntheticGrader, SyntheticReceipt, proposal_dict
from tests.test_grade_route import (
    INVOKER_EMAIL,
    INVOKER_ID,
    FakeCerts,
    SpyGrading,
    token,
)

URL = "https://grading-123456789012.us-central1.run.app"
STUDENT_TOKEN = "synthetic-student-token-68"
OWNER = "synthUid068"
STATE_KEY = bytes(range(32))
STUDENT_TURNS = (
    "Hello, I am a counseling student. What brings you in today?",
    "It sounds like the term has been a lot. What feels hardest right now?",
    "Thank you for sharing that. What would you like to get out of our time?",
)
NO_CONCERN = Assessment(category="none", confidence="high", directed_at_client=True,
                        quoted=False)


class Auth:
    def verify(self, token: str) -> Student:
        if token != STUDENT_TOKEN:
            raise Rejected()
        return Student(uid=OWNER)


class Store:
    def pending(self, uid: str) -> bool:
        return False

    def access_state(self, uid: str) -> AccessState:
        return AccessState.APPROVED


class Persona:
    async def reply(self, *, system_prompt: str, history: Any) -> PersonaReply:
        return PersonaReply(text="I guess it has been a stressful term.")


class Conduct:
    async def assess(self, *, scenario_id: str, history: Sequence[PersonaMessage],
                     turn: str) -> Assessment:
        return NO_CONCERN


@dataclass
class Records:
    """The grading record in memory: create only, first writer wins."""

    records: dict[str, datetime] = field(default_factory=dict)
    calls: list[str] = field(default_factory=list)

    async def claim(self, session_id: str, expires_at: datetime) -> bool:
        return self._create("claim", session_id, expires_at)

    async def close(self, session_id: str, expires_at: datetime) -> bool:
        return self._create("close", session_id, expires_at)

    def _create(self, kind: str, session_id: str, expires_at: datetime) -> bool:
        self.calls.append(kind)
        if session_id in self.records:
            return False
        self.records[session_id] = expires_at
        return True


class IdTokens:
    """The session's ID-token seam: a fresh token per call, signed by the test key."""

    def __init__(self, audience: str) -> None:
        self.audience = audience

    def token(self) -> str:
        return token(aud=self.audience)


class SeenCaller:
    """The real caller check, recording the claims of each token it accepted."""

    def __init__(self, inner: CallerVerifier) -> None:
        self.inner = inner
        self.accepted: list[dict[str, Any]] = []
        self.refused = 0

    async def verify(self, authorization: list[str]) -> None:
        try:
            await self.inner.verify(authorization)
        except Exception:
            self.refused += 1
            raise
        self.accepted.append(jwt.decode(authorization[0].split(" ", 1)[1], verify=False))


class CloudRunFront:
    """Stands in for Cloud Run in front of the grading app (C1).

    Records the headers the session sent, then forwards the request with the
    ``X-Serverless-Authorization`` signature replaced by Google's marker, as
    Cloud Run IAM may do after checking it. ``Authorization`` passes unchanged.
    """

    def __init__(self, app: Any) -> None:
        self.app = app
        self.seen: list[list[tuple[bytes, bytes]]] = []

    async def __call__(self, scope: Any, receive: Any, send: Any) -> None:
        if scope["type"] == "http":
            headers = list(scope["headers"])
            self.seen.append(headers)
            scope = dict(scope, headers=[
                (name, _signature_removed(value) if name == b"x-serverless-authorization"
                 else value)
                for name, value in headers
            ])
        await self.app(scope, receive, send)

    def values(self, name: bytes) -> list[bytes]:
        return [value for key, value in self.seen[-1] if key == name]


def _signature_removed(value: bytes) -> bytes:
    return value.rsplit(b".", 1)[0] + b".SIGNATURE_REMOVED_BY_GOOGLE"


class FabricatedCitation:
    """A provider that quotes words the student never said, so grounding rejects it."""

    def __init__(self) -> None:
        self.calls = 0

    async def propose(self, *, session: Any, anchors: Any, prompt: bytes) -> Any:
        self.calls += 1
        data = proposal_dict(session, anchors)
        data["categories"][0]["criteria"][0]["evidence"][0]["quote"] = "words never said"
        return parse_proposal(json.dumps(data).encode())


@dataclass
class Live:
    client: TestClient
    records: Records
    caller: SeenCaller
    grading: SpyGrading
    receipt: SyntheticReceipt
    front: CloudRunFront


def live(provider: Any = None, *, token_audience: str = URL) -> Live:
    caller = SeenCaller(CallerVerifier(
        CallerPolicy(audience=URL, invoker_id=INVOKER_ID, invoker_email=INVOKER_EMAIL),
        FakeCerts()))
    receipt = SyntheticReceipt()
    grading = SpyGrading(GradingApplication(grader=provider or SyntheticGrader(),
                                            receipt=receipt))
    front = CloudRunFront(create_grading_app(LiveGrading(caller=caller, grading=grading)))
    records = Records()
    sessions = Sessions(
        catalogue=load_catalogue(),
        prompts=load_prompts(),
        codec=StateCodec(STATE_KEY),
        persona=Persona(),
        grader=HttpGrader(url=URL, tokens=IdTokens(token_audience), timeout_s=30,
                          transport=httpx.ASGITransport(app=front)),
        conduct=Conduct(),
        clock=SystemClock(),
        records=records,
    )
    client = TestClient(create_session_app(Auth(), Store(), sessions),
                        raise_server_exceptions=False)
    return Live(client, records, caller, grading, receipt, front)


def post(target: Live, path: str, body: dict[str, Any]) -> httpx.Response:
    return target.client.post(path, json=body,
                              headers={"Authorization": f"Bearer {STUDENT_TOKEN}"})


def completed_state(target: Live) -> str:
    started = post(target, "/v1/sessions", {"scenario_id": "routine_intake",
                                            "crisis_opt_in": False, "save_transcript": False,
                                            "modality": "text"})
    assert started.status_code == 200, started.text
    state = str(started.json()["state"])
    for text in STUDENT_TURNS:
        turned = post(target, "/v1/sessions/turns", {"state": state, "text": text})
        assert turned.status_code == 200, turned.text
        state = str(turned.json()["state"])
    return state


def end(target: Live, state: str) -> dict[str, Any]:
    response = post(target, "/v1/sessions/end", {"state": state})
    assert response.status_code == 200, response.text
    assert response.headers["cache-control"] == "no-store"
    body: dict[str, Any] = response.json()
    return body


def test_ac1_a_completed_session_ends_with_the_graded_report() -> None:
    provider = SyntheticGrader()
    target = live(provider)

    body = end(target, completed_state(target))

    assert body["outcome"] == "report"
    assert body["ended_by"] == "student"
    report = body["report"]
    assert report["contract"] == "cst.report"
    assert report["state"] != "failed"
    assert report["scenario"]["id"] == "routine_intake"
    assert check_report(report, load_anchors().rubric()) == []
    assert provider.calls == 1
    assert target.records.calls == ["claim"]


def test_ag7_the_grading_route_saw_a_token_for_its_own_url_from_the_session() -> None:
    target = live()

    end(target, completed_state(target))

    assert len(target.caller.accepted) == 1
    claims = target.caller.accepted[0]
    assert claims["aud"] == URL
    assert claims["sub"] == INVOKER_ID


def test_c1_the_session_sends_one_token_in_both_headers_and_authorization_is_checked() -> None:
    target = live()

    body = end(target, completed_state(target))

    assert body["outcome"] == "report"
    authorization = target.front.values(b"authorization")
    serverless = target.front.values(b"x-serverless-authorization")
    assert len(authorization) == 1 and authorization[0].startswith(b"Bearer ")
    assert serverless == authorization
    # The grading app verified the forwarded Authorization token in full, while
    # the serverless header it received had no signature.
    assert len(target.caller.accepted) == 1


def test_a_token_for_another_audience_is_refused_and_never_graded() -> None:
    provider = SyntheticGrader()
    target = live(provider, token_audience="https://other-123456789012.us-central1.run.app")

    body = end(target, completed_state(target))

    assert body == {"outcome": "unscored", "reason": "grading_failed", "ended_by": "student"}
    assert target.caller.refused == 1
    assert target.grading.bodies == [] and provider.calls == 0


def test_ac5_a_rejected_grading_is_a_failed_report_with_no_score_write() -> None:
    provider = FabricatedCitation()
    target = live(provider)

    body = end(target, completed_state(target))

    assert body["outcome"] == "report"
    report = body["report"]
    assert report["state"] == "failed"
    assert report["failure"]["reason"] == "evidence_check"
    assert report["score_record_saved"] is False
    assert check_report(report, load_anchors().rubric()) == []
    assert provider.calls == 1
    assert target.receipt.candidates == []
    assert target.records.calls == ["claim"]


def test_ac5_a_provider_error_is_a_failed_report_with_no_score_write() -> None:
    class Down:
        async def propose(self, **kwargs: Any) -> Any:
            raise RuntimeError("synthetic provider outage")

    target = live(Down())

    body = end(target, completed_state(target))

    assert body["outcome"] == "report"
    assert body["report"]["state"] == "failed"
    assert body["report"]["score_record_saved"] is False
    assert target.receipt.candidates == []


def test_r3_ending_the_same_state_again_is_already_ended_and_not_regraded() -> None:
    provider = SyntheticGrader()
    target = live(provider)
    state = completed_state(target)

    first = end(target, state)
    second = end(target, state)

    assert first["outcome"] == "report"
    assert second == {"outcome": "unscored", "reason": "already_ended", "ended_by": "student"}
    assert provider.calls == 1
    assert len(target.grading.bodies) == 1
    assert target.records.calls == ["claim", "claim"]
