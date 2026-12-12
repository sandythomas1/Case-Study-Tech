"""POST /v1/grade: AG-7 caller check, request limits, fixed codes and content-free logs (#68).

Every token here is signed by a throwaway RSA key generated per test run; nothing
is real. The grader is the synthetic one from ``tests.fakes``.
"""

import asyncio
import json
import time
from datetime import UTC, datetime
from typing import Any

import pytest
from check_report_contract import check_report
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.x509.oid import NameOID
from fastapi.testclient import TestClient
from google.auth import crypt, jwt

from cst_grading.application import GradingApplication
from cst_grading.caller import CallerPolicy, CallerVerifier, CertsUnavailable
from cst_grading.contracts import ROOT, load_anchors
from cst_grading.main import GRADE_PATH, MAX_BODY_BYTES, LiveGrading, create_app
from tests.fakes import SyntheticGrader, handoff

AUDIENCE = "https://grading-abc123def4-uc.a.run.app"
INVOKER_ID = "112233445566778899001"
INVOKER_EMAIL = "cst-session@synthetic-project.iam.gserviceaccount.com"
KEY_ID = "synthetic-kid-1"
CANARY = "CANARY-SENSITIVE-TRANSCRIPT-TURN"


def _key_pair() -> tuple[bytes, str]:
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "synthetic-test")])
    cert = (
        x509.CertificateBuilder()
        .subject_name(name)
        .issuer_name(name)
        .public_key(key.public_key())
        .serial_number(1)
        .not_valid_before(datetime(2026, 1, 1, tzinfo=UTC))
        .not_valid_after(datetime(2036, 1, 1, tzinfo=UTC))
        .sign(key, hashes.SHA256())
    )
    private = key.private_bytes(serialization.Encoding.PEM,
                                serialization.PrivateFormat.PKCS8,
                                serialization.NoEncryption())
    return private, cert.public_bytes(serialization.Encoding.PEM).decode()


TRUSTED_KEY, TRUSTED_CERT = _key_pair()
OTHER_KEY, _ = _key_pair()


def token(*, key: bytes = TRUSTED_KEY, kid: str = KEY_ID, drop: tuple[str, ...] = (),
          **claims: Any) -> str:
    now = int(time.time())
    payload: dict[str, Any] = {
        "iss": "https://accounts.google.com",
        "aud": AUDIENCE,
        "sub": INVOKER_ID,
        "email": INVOKER_EMAIL,
        "email_verified": True,
        "iat": now,
        "exp": now + 3600,
    } | claims
    for name in drop:
        payload.pop(name)
    return jwt.encode(crypt.RSASigner.from_string(key, key_id=kid), payload).decode()


class FakeCerts:
    def __init__(self, *, fail: bool = False) -> None:
        self.fail = fail
        self.calls: list[bool] = []

    async def certs(self, *, refresh: bool = False) -> dict[str, str]:
        self.calls.append(refresh)
        if self.fail:
            raise CertsUnavailable()
        return {KEY_ID: TRUSTED_CERT}


class SpyGrading:
    def __init__(self, inner: GradingApplication) -> None:
        self.inner = inner
        self.bodies: list[bytes] = []

    async def grade(self, body: bytes) -> dict[str, Any]:
        self.bodies.append(body)
        return await self.inner.grade(body)


POLICY = CallerPolicy(audience=AUDIENCE, invoker_id=INVOKER_ID, invoker_email=INVOKER_EMAIL)


def build(certs: FakeCerts | None = None) -> tuple[TestClient, SyntheticGrader, SpyGrading]:
    grader = SyntheticGrader()
    spy = SpyGrading(GradingApplication(grader=grader))
    live = LiveGrading(caller=CallerVerifier(POLICY, certs or FakeCerts()), grading=spy)
    return TestClient(create_app(live), raise_server_exceptions=False), grader, spy


def bearer(value: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {value}", "Content-Type": "application/json"}


def test_session_caller_gets_the_report_for_its_exact_bytes() -> None:
    client, grader, spy = build()
    body = handoff()
    response = client.post(GRADE_PATH, content=body, headers=bearer(token()))
    assert response.status_code == 200
    report = response.json()
    assert report["contract"] == "cst.report"
    assert report["contract_version"].startswith("2.")
    assert check_report(report, load_anchors().rubric()) == []
    assert spy.bodies == [body]
    assert grader.calls == 1
    assert response.headers["cache-control"] == "no-store"


def test_verified_email_alone_is_accepted() -> None:
    client, grader, _ = build()
    response = client.post(GRADE_PATH, content=handoff(),
                           headers=bearer(token(sub="999999999999999999999")))
    assert response.status_code == 200
    assert grader.calls == 1


def test_grader_failure_is_a_200_failed_report() -> None:
    class Failing:
        async def propose(self, **kwargs: Any) -> Any:
            raise RuntimeError(CANARY)

    live = LiveGrading(caller=CallerVerifier(POLICY, FakeCerts()),
                       grading=GradingApplication(grader=Failing()))
    client = TestClient(create_app(live))
    response = client.post(GRADE_PATH, content=handoff(), headers=bearer(token()))
    assert response.status_code == 200
    assert response.json()["state"] == "failed"
    assert CANARY not in response.text


@pytest.mark.parametrize(
    ("headers", "status", "code"),
    [
        ({}, 401, "unauthenticated"),
        ({"Authorization": "Basic abc"}, 401, "unauthenticated"),
        ({"Authorization": "Bearer not-a-jwt"}, 401, "unauthenticated"),
        (bearer(token(aud="https://other-abc123def4-uc.a.run.app")), 401, "unauthenticated"),
        (bearer(token(aud=[AUDIENCE])), 401, "unauthenticated"),
        (bearer(token(iss="https://evil.example.com")), 401, "unauthenticated"),
        (bearer(token(exp=int(time.time()) - 600, iat=int(time.time()) - 4200)),
         401, "unauthenticated"),
        (bearer(token(drop=("exp",))), 401, "unauthenticated"),
        (bearer(token(key=OTHER_KEY)), 401, "unauthenticated"),
        (bearer(token(kid="unknown-kid")), 401, "unauthenticated"),
        (bearer(token(sub="1", email="other@synthetic-project.iam.gserviceaccount.com")),
         403, "caller_not_allowed"),
        (bearer(token(sub="1", drop=("email", "email_verified"))), 403, "caller_not_allowed"),
        (bearer(token(sub="1", email_verified=False)), 403, "caller_not_allowed"),
        (bearer(token(sub="1", email_verified="true")), 403, "caller_not_allowed"),
    ],
    ids=["missing", "basic", "malformed", "wrong_aud", "aud_list", "wrong_iss", "expired",
         "no_exp", "other_key", "unknown_kid", "wrong_email", "wrong_sub_no_email",
         "unverified_email", "email_verified_string"],
)
def test_refused_callers_never_reach_the_grader(
    headers: dict[str, str], status: int, code: str
) -> None:
    client, grader, spy = build()
    response = client.post(GRADE_PATH, content=handoff(), headers=headers)
    assert response.status_code == status
    assert response.json() == {"detail": code}
    assert spy.bodies == [] and grader.calls == 0


def test_unsigned_and_hmac_tokens_are_refused() -> None:
    def forged(alg: str) -> str:
        def part(value: dict[str, Any]) -> str:
            import base64
            raw = json.dumps(value).encode()
            return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()

        now = int(time.time())
        claims = {"iss": "https://accounts.google.com", "aud": AUDIENCE, "sub": INVOKER_ID,
                  "iat": now, "exp": now + 3600}
        return f"{part({'alg': alg, 'kid': KEY_ID})}.{part(claims)}.c2ln"

    client, grader, _ = build()
    for alg in ("none", "HS256", "ES256"):
        response = client.post(GRADE_PATH, content=handoff(), headers=bearer(forged(alg)))
        assert response.status_code == 401
    assert grader.calls == 0


def test_two_authorization_headers_are_refused() -> None:
    client, grader, _ = build()
    good = f"Bearer {token()}"
    response = client.post(GRADE_PATH, content=handoff(),
                           headers=[("authorization", good), ("authorization", good)])
    assert response.status_code == 401
    assert grader.calls == 0


def _signature_removed(value: str) -> str:
    """The token as Cloud Run may forward it after checking it (C1)."""
    return value.rsplit(".", 1)[0] + ".SIGNATURE_REMOVED_BY_GOOGLE"


def test_both_headers_with_the_same_valid_token_are_accepted() -> None:
    client, grader, _ = build()
    value = token()
    for serverless in (value, _signature_removed(value)):
        response = client.post(GRADE_PATH, content=handoff(), headers={
            "Authorization": f"Bearer {value}",
            "X-Serverless-Authorization": f"Bearer {serverless}",
        })
        assert response.status_code == 200
    assert grader.calls == 2


@pytest.mark.parametrize(
    "authorization",
    [
        None,
        f"Bearer {_signature_removed(token())}",
        "Bearer " + token().rsplit(".", 1)[0] + ".",
        "Bearer " + token().rsplit(".", 1)[0],
        f"Bearer {token(key=OTHER_KEY)}",
        f"Bearer {token(aud='https://other-123456789012.us-central1.run.app')}",
    ],
    ids=["xsa_alone", "signature_removed", "signature_empty", "signature_missing",
         "replaced_other_key", "replaced_other_audience"],
)
def test_a_valid_serverless_header_never_stands_in_for_authorization(
    authorization: str | None,
) -> None:
    client, grader, spy = build()
    headers = {"X-Serverless-Authorization": f"Bearer {token()}"}
    if authorization is not None:
        headers["Authorization"] = authorization
    response = client.post(GRADE_PATH, content=handoff(), headers=headers)
    assert response.status_code == 401
    assert response.json() == {"detail": "unauthenticated"}
    assert spy.bodies == [] and grader.calls == 0


def test_signature_removed_marker_is_refused_before_certificates_are_read() -> None:
    certs = FakeCerts()
    client, _, _ = build(certs)
    response = client.post(GRADE_PATH, content=handoff(),
                           headers=bearer(_signature_removed(token())))
    assert response.status_code == 401
    assert certs.calls == []


def test_unknown_key_id_asks_for_fresh_certificates_once() -> None:
    certs = FakeCerts()
    client, _, _ = build(certs)
    client.post(GRADE_PATH, content=handoff(), headers=bearer(token(kid="rotated")))
    assert certs.calls == [False, True]


def test_unavailable_certificates_give_a_fixed_503() -> None:
    client, grader, _ = build(FakeCerts(fail=True))
    response = client.post(GRADE_PATH, content=handoff(), headers=bearer(token()))
    assert response.status_code == 503
    assert response.json() == {"detail": "caller_check_unavailable"}
    assert grader.calls == 0


def test_bad_handoff_is_a_fixed_422_with_no_echo(capsys: pytest.CaptureFixture[str]) -> None:
    client, grader, _ = build()
    body = json.loads(handoff())
    body["turns"][0]["text"] = CANARY
    body[CANARY] = CANARY
    response = client.post(GRADE_PATH, content=json.dumps(body).encode(), headers=bearer(token()))
    assert response.status_code == 422
    assert response.json() == {"detail": "handoff_rejected"}
    assert response.headers["cache-control"] == "no-store"
    assert grader.calls == 0
    captured = capsys.readouterr()
    assert CANARY not in captured.out + captured.err


@pytest.mark.parametrize("name", ["content_lost", "ended_for_conduct", "incomplete"])
def test_noncompleted_handoffs_are_rejected_before_the_grader(name: str) -> None:
    client, grader, _ = build()
    body = (ROOT / f"handoff/fixtures/v1/rejected/{name}.json").read_bytes()
    response = client.post(GRADE_PATH, content=body, headers=bearer(token()))
    assert response.status_code == 422
    assert response.json() == {"detail": "handoff_rejected"}
    assert grader.calls == 0


def test_query_string_is_refused() -> None:
    client, grader, _ = build()
    response = client.post(GRADE_PATH + "?debug=1", content=handoff(), headers=bearer(token()))
    assert response.status_code == 400
    assert response.json() == {"detail": "invalid_request"}
    assert grader.calls == 0


def test_declared_oversized_body_is_refused_before_reading() -> None:
    client, grader, spy = build()
    app = client.app
    sent: list[dict[str, Any]] = []

    async def receive() -> dict[str, Any]:
        raise AssertionError("body was read")

    async def send(message: dict[str, Any]) -> None:
        sent.append(message)

    scope = {
        "type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": "POST",
        "scheme": "https", "path": GRADE_PATH, "raw_path": GRADE_PATH.encode(),
        "query_string": b"", "root_path": "", "client": ("127.0.0.1", 1),
        "server": ("testserver", 443),
        "headers": [(b"content-length", str(MAX_BODY_BYTES + 1).encode()),
                    (b"authorization", f"Bearer {token()}".encode())],
    }
    asyncio.run(app(scope, receive, send))  # type: ignore[arg-type]
    assert sent[0]["status"] == 413
    body = b"".join(m.get("body", b"") for m in sent if m["type"] == "http.response.body")
    assert json.loads(body) == {"detail": "request_too_large"}
    assert spy.bodies == [] and grader.calls == 0


def test_streamed_oversized_body_is_refused_at_the_cap() -> None:
    client, grader, _ = build()

    def chunks() -> Any:
        block = b"x" * (1024 * 1024)
        for _ in range(MAX_BODY_BYTES // len(block) + 2):
            yield block

    response = client.post(GRADE_PATH, content=chunks(), headers=bearer(token()))
    assert response.status_code == 413
    assert response.json() == {"detail": "request_too_large"}
    assert grader.calls == 0


def test_ready_reports_live_grading_when_wired() -> None:
    client, _, _ = build()
    ready = client.get("/ready")
    assert ready.status_code == 200
    assert ready.json() == {"status": "ready", "live_grading_enabled": True,
                            "numerical_scoring_enabled": False}


def test_logs_are_content_free(capsys: pytest.CaptureFixture[str],
                               caplog: pytest.LogCaptureFixture) -> None:
    client, _, _ = build()
    secret_token = token()
    body = json.loads(handoff())
    student_text = next(t["text"] for t in body["turns"] if t["speaker"] == "student")
    client.post(GRADE_PATH, content=handoff(), headers=bearer(secret_token))
    client.post(GRADE_PATH, content=handoff(), headers=bearer(token(sub="1", email="x")))
    body["turns"][0]["text"] = CANARY
    client.post(GRADE_PATH, content=json.dumps(body).encode(), headers=bearer(secret_token))
    captured = capsys.readouterr()
    logged = captured.out + captured.err + caplog.text
    for secret in (secret_token, secret_token.split(".")[1], CANARY, student_text,
                   INVOKER_EMAIL, INVOKER_ID, AUDIENCE):
        assert secret not in logged
    events = [json.loads(line)["event"] for line in captured.out.splitlines() if line]
    assert "grading_caller_rejected" in events
    assert "grading_completed" in events
