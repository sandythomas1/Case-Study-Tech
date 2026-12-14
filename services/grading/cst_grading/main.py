"""HTTP boundary of the grading service: health, readiness and ``POST /v1/grade`` (#68).

``create_app()`` without live wiring is the local shell: ``/health`` and
``/ready`` only. ``app_factory`` is the production entry point and refuses to
start unless the local contracts load and every provider and caller setting is
present (names in ``PROVIDER_ENV`` and ``caller``); it then exposes
``POST /v1/grade`` and ``/ready`` reports ``live_grading_enabled: true``.

``POST /v1/grade`` takes the raw #66 completed-session bytes from the session
service only (AG-7, ``caller.py``) and answers:

- 200 with the #59 report, ``failed`` reports included;
- 401 ``unauthenticated`` / 403 ``caller_not_allowed`` before the body is used
  (``Authorization`` only, never ``X-Serverless-Authorization``);
- 422 ``handoff_rejected`` for bytes #66 refuses, with nothing echoed;
- 503 ``caller_check_unavailable`` when Google's signing certificates cannot be
  obtained.

A request passes, outermost first: the no-store headers, the request limits
(no query string, a body cap at the #66 maximum, checked before reading), the
content-free error wrapper and the router. Every error body is a fixed code.
Logging goes through the content-free helper only (#63).
"""

import os
from collections.abc import Awaitable, Callable, Mapping
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Final, Literal, Protocol

from cst_session.gcp_auth import AdcTokenSource
from cst_session.handoff.validation import MAX_BODY_BYTES as HANDOFF_MAX_BYTES
from cst_session.handoff.validation import HandoffRejected
from cst_session.scenarios.catalogue import CatalogueError, load_catalogue
from fastapi import FastAPI, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.telemetry import TelemetryConfig
from google.cloud import firestore
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from cst_grading.application import GradingApplication
from cst_grading.caller import (
    CallerPolicy,
    CallerRejected,
    CallerVerifier,
    CertsUnavailable,
    GoogleCerts,
    SettingsInvalid,
)
from cst_grading.contracts import ConfigurationError, load_anchors, scenario_bytes
from cst_grading.ports import EvidenceValidator
from cst_grading.privacy import configure_logging
from cst_grading.provider import AgentPlatformGrader
from cst_grading.score_store import FirestoreScoreReceipt

from .content_free_log import ContentFreeErrors, log_error, log_event

# FastAPI's native OpenTelemetry stays off in every signal (#39, DAT-7).
NO_TELEMETRY: Final[TelemetryConfig] = {
    "tracing": False,
    "metrics": False,
    "logs": False,
    "operation_spans": False,
    "auto_configure": False,
}

GRADE_PATH: Final = "/v1/grade"
MAX_BODY_BYTES: Final = HANDOFF_MAX_BYTES
PROJECT_ENV: Final = "CST_PROJECT_ID"
LOCATION_ENV: Final = "CST_AGENT_PLATFORM_LOCATION"
MODEL_ENV: Final = "CST_GRADER_MODEL"
PROVIDER_ENV: Final = (PROJECT_ENV, LOCATION_ENV, MODEL_ENV)

_PROMPT_PATH: Final = Path(__file__).with_name("prompts").joinpath("grader.v1.txt")
_SCENARIO_IDS: Final = ("routine_intake", "resistant_client", "crisis_risk")


class Grading(Protocol):
    async def grade(self, body: bytes) -> dict[str, Any]: ...


class Caller(Protocol):
    async def verify(self, authorization: list[str]) -> None: ...


@dataclass(frozen=True, repr=False)
class LiveGrading:
    """What ``POST /v1/grade`` needs: the caller check and the grading application."""

    caller: Caller
    grading: Grading

    def __repr__(self) -> str:
        return "LiveGrading()"


@dataclass(frozen=True, repr=False)
class LiveSettings:
    project_id: str = field(repr=False)
    location: str = field(repr=False)
    model: str = field(repr=False)
    caller: CallerPolicy

    def __repr__(self) -> str:
        return "LiveSettings()"

    @classmethod
    def from_env(cls, environ: Mapping[str, str] | None = None) -> "LiveSettings":
        """Every provider and caller setting is required; a missing one stops startup."""
        env = os.environ if environ is None else environ
        bad = [name for name in PROVIDER_ENV if not env.get(name)]
        caller: CallerPolicy | None = None
        try:
            caller = CallerPolicy.from_env(env)
        except SettingsInvalid as invalid:
            bad.extend(invalid.names)
        if bad or caller is None:
            raise SettingsInvalid(bad)
        return cls(project_id=env[PROJECT_ENV], location=env[LOCATION_ENV],
                   model=env[MODEL_ENV], caller=caller)


def _check_local_contracts() -> bool:
    """Verify local immutable contracts and prompt without any network or cloud call."""
    try:
        configure_logging()
        load_anchors()
        catalogue = load_catalogue()
        if {s.id for s in catalogue.scenarios} != set(_SCENARIO_IDS):
            return False
        for scenario_id in _SCENARIO_IDS:
            scenario_bytes(scenario_id)
        prompt = _PROMPT_PATH.read_bytes()
        return bool(prompt.decode("utf-8").strip())
    except (ConfigurationError, CatalogueError, OSError, UnicodeDecodeError):
        return False


def _fixed(status: int, code: str) -> JSONResponse:
    return JSONResponse(status_code=status, content={"detail": code})


class RequestLimits:
    """Refuses a query string (400) and a body over the cap (413) before parsing.

    A copy of ``services/session/cst_session/api.py`` ``RequestLimits`` without
    per-path caps. A declared ``Content-Length`` over the cap is refused
    without reading; a chunked body is read only up to the cap. The accepted
    body is replayed to the app unchanged.
    """

    def __init__(self, app: ASGIApp, max_body_bytes: int = MAX_BODY_BYTES) -> None:
        self.app = app
        self.max_body_bytes = max_body_bytes

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        if scope.get("query_string"):
            await _send_fixed(send, 400, "invalid_request")
            return
        declared = _content_length(scope)
        if declared == "invalid":
            await _send_fixed(send, 400, "invalid_request")
            return
        if declared is not None and declared > self.max_body_bytes:
            await _send_fixed(send, 413, "request_too_large")
            return
        body = bytearray()
        while True:
            message = await receive()
            if message["type"] == "http.disconnect":
                return
            body += message.get("body", b"")
            if len(body) > self.max_body_bytes:
                await _send_fixed(send, 413, "request_too_large")
                return
            if not message.get("more_body", False):
                break
        await self.app(scope, _replay(bytes(body), receive), send)


def _content_length(scope: Scope) -> int | Literal["invalid"] | None:
    values = [value for name, value in scope.get("headers", []) if name == b"content-length"]
    if not values:
        return None
    if len(values) > 1 or not values[0].isdigit():
        return "invalid"
    return int(values[0])


def _replay(body: bytes, receive: Receive) -> Receive:
    sent = False

    async def replayed() -> Message:
        nonlocal sent
        if not sent:
            sent = True
            return {"type": "http.request", "body": body, "more_body": False}
        return await receive()

    return replayed


async def _send_fixed(send: Send, status: int, code: str) -> None:
    body = JSONResponse(content={"detail": code}).body
    await send({
        "type": "http.response.start",
        "status": status,
        "headers": [
            (b"content-type", b"application/json"),
            (b"content-length", str(len(body)).encode()),
        ],
    })
    await send({"type": "http.response.body", "body": body})


def create_app(live: LiveGrading | None = None) -> FastAPI:
    """Build the app. Without ``live`` there is no grading route (local shell)."""
    app = FastAPI(
        title="CaseStudy Tech Grading Service",
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
        telemetry=NO_TELEMETRY,
    )
    # Innermost, so its 500 still passes through the limits and no-store middleware.
    app.add_middleware(ContentFreeErrors)
    app.add_middleware(RequestLimits)

    @app.middleware("http")
    async def no_store_headers(
        request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        response = await call_next(request)
        response.headers["Cache-Control"] = "no-store"
        response.headers["X-Content-Type-Options"] = "nosniff"
        return response

    @app.exception_handler(RequestValidationError)
    async def invalid_request(request: Request, error: RequestValidationError) -> JSONResponse:
        return _fixed(400, "invalid_request")

    @app.get("/health")
    def health() -> dict[str, str]:
        return {"status": "ok"}

    @app.get("/ready", response_model=None)
    def ready() -> JSONResponse:
        ok = _check_local_contracts()
        return JSONResponse(
            {
                "status": "ready" if ok else "not_ready",
                "live_grading_enabled": ok and live is not None,
                "numerical_scoring_enabled": False,
            },
            status_code=200 if ok else 503,
        )

    if live is not None:
        _add_grade_route(app, live)
    return app


def _add_grade_route(app: FastAPI, live: LiveGrading) -> None:
    @app.post(GRADE_PATH, response_model=None)
    async def grade(request: Request) -> JSONResponse:
        try:
            # Authorization only: X-Serverless-Authorization is Cloud Run's to check
            # and may arrive with its signature removed, so it is never read (C1).
            await live.caller.verify(request.headers.getlist("authorization"))
        except CallerRejected as rejected:
            log_event("grading_caller_rejected", severity="WARNING",
                      status_code=rejected.status)
            return _fixed(rejected.status, rejected.code)
        except CertsUnavailable as unavailable:
            log_error("grading_caller_check_unavailable", unavailable,
                      code="certs_unavailable", status_code=503)
            return _fixed(503, "caller_check_unavailable")
        body = await request.body()
        try:
            report = await live.grading.grade(body)
        except HandoffRejected:
            # #66 logs the rejection reason itself; nothing from the body is echoed.
            return _fixed(422, "handoff_rejected")
        return JSONResponse(report, status_code=200)


def production_grading(settings: LiveSettings, *,
                       evidence: EvidenceValidator | None = None) -> LiveGrading:
    """Production wiring: Agent Platform grader, no crisis assessor (#37), the #40 score writer.

    ``evidence`` is the #36 seam; with none, grading stays citation-only, and a citation-only
    report has no numbers, so the score writer is never called (contract v1 §7).
    Opens no connection: the Firestore client is made on the first score write.
    """
    grader = AgentPlatformGrader(project=settings.project_id, tokens=AdcTokenSource(),
                                 location=settings.location, model=settings.model)
    receipt = FirestoreScoreReceipt(lambda: firestore.AsyncClient(project=settings.project_id))
    application = GradingApplication(grader=grader, evidence=evidence, receipt=receipt)
    return LiveGrading(caller=CallerVerifier(settings.caller, GoogleCerts()),
                       grading=application)


def app_factory() -> FastAPI:
    configure_logging()
    if not _check_local_contracts():
        raise ConfigurationError()
    settings = LiveSettings.from_env()
    app = create_app(production_grading(settings))
    log_event("grading_service_started")
    return app
