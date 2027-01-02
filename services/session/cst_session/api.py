"""HTTP boundary for the session service (FR-1 to FR-8).

Every route except ``/health`` depends on the ``approved`` guard, copied from
the accounts service (``tests/test_identity_copy.py`` keeps the copies equal).
The owner always comes from the verified token: no request carries a UID.

A request passes, outermost first: the no-store headers, CORS, the request
limits (no query string, a 1 MiB body cap, 2 MiB on the speech bench turn
path), the content-free error wrapper and then the router. Every error body is a fixed code, so nothing a student wrote
and nothing from the persona call is echoed (T3).
"""

import json
from collections.abc import Awaitable, Callable, Mapping
from typing import Annotated, Final, Literal, Self

from fastapi import Depends, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from fastapi.telemetry import TelemetryConfig
from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StrictBool,
    StrictStr,
    model_validator,
)
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from .conduct import ConductUnavailable
from .content_free_log import ContentFreeErrors
from .identity.domain import (
    AccessNotApproved,
    AccessReader,
    AccessState,
    DeletionPending,
    Rejected,
    Student,
    TokenVerifier,
    Unavailable,
)
from .lifecycle import (
    ConductEnded,
    EndedBy,
    EndReason,
    InvalidTurn,
    Reported,
    Sessions,
    StartRefused,
)
from .persona.port import PersonaUnavailable
from .scenarios import Scenario
from .state import MAX_STATE_CHARS, StateRejected

MAX_BODY_BYTES: Final = 1024 * 1024
# Per-path caps that differ from MAX_BODY_BYTES, set in code only (#20, T5).
# The bench turn carries up to 20 s of base64 audio. With the bench off the
# path does not exist, so its larger cap only reaches a 404. A voice turn
# (#219) carries the same 20 s of audio; with no speech provider configured
# its path does not exist either.
PATH_BODY_CAPS: Final[Mapping[str, int]] = {
    "/v1/sessions/speech-bench/turns": 2 * 1024 * 1024,
    "/v1/sessions/voice-turns": 2 * 1024 * 1024,
}
REFUSED_ORIGINS: Final = frozenset({"*", "null"})
_START_REFUSED_STATUS: Final = {"scenario_unavailable": 404, "opt_in_required": 403}

# FastAPI's native OpenTelemetry is on by default, and its logs record
# validation failures and exception messages, which can carry turn text. Off
# in every signal, and never configured automatically (owner decision
# 2026-12-03, #39; tests/test_native_telemetry_off.py).
NO_TELEMETRY: Final[TelemetryConfig] = {
    "tracing": False,
    "metrics": False,
    "logs": False,
    "operation_spans": False,
    "auto_configure": False,
}


class _Body(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, hide_input_in_errors=True)


class StartRequest(_Body):
    # Configuration only. Which scenario is released is checked on the server.
    scenario_id: str = Field(pattern=r"^[a-z_]{1,64}$")
    crisis_opt_in: StrictBool
    save_transcript: StrictBool
    modality: Literal["text"]


class TurnRequest(_Body):
    state: StrictStr = Field(min_length=1, max_length=MAX_STATE_CHARS)
    # Checked by the lifecycle, so a bad turn gets ``invalid_turn``.
    text: StrictStr


class EndRequest(_Body):
    state: StrictStr = Field(min_length=1, max_length=MAX_STATE_CHARS)


class StartResponse(BaseModel):
    session_id: str
    state: str
    time_limit_ms: int
    remaining_ms: int


class TurnResponse(BaseModel):
    """One turn's outcome (#33, POLICY SAF-1 to SAF-3).

    ``conduct`` is ``none`` or ``warning`` for a turn the session continues
    from, with the reply, the new state and the time left. ``ended`` means the
    turn ended the session for conduct: reply, state and time left are all
    null, so the attempt can neither continue nor be graded from it.
    """

    reply: str | None
    state: str | None
    remaining_ms: int | None
    conduct: Literal["none", "warning", "ended"]

    @model_validator(mode="after")
    def _continuing_turns_alone_carry_a_reply_and_state(self) -> Self:
        values = (self.reply, self.state, self.remaining_ms)
        if self.conduct == "ended":
            consistent = all(value is None for value in values)
        else:
            consistent = all(value is not None for value in values)
        if not consistent:
            raise ValueError("turn_response_mismatch")
        return self


class UnscoredEnd(BaseModel):
    """An ending with no report. ``reason`` is a fixed code."""

    outcome: Literal["unscored"]
    reason: EndReason
    ended_by: EndedBy


class ReportedEnd(BaseModel):
    """An ending with the grader's report (#68 R4).

    Documents the shape only. The route sends the report as an opaque object
    through ``JSONResponse``: the service never reads, filters or re-validates
    it, and the app's #38 reader validates it in memory.
    """

    outcome: Literal["report"]
    ended_by: EndedBy
    report: dict[str, object]


# ``POST /v1/sessions/end`` answers one of these two shapes.
EndResponse = UnscoredEnd | ReportedEnd


class LibraryScenario(BaseModel):
    """What the library and preparation screens show. No ``released`` or ``version``."""

    id: str
    title: str
    client_name: str
    summary: str
    learning_objective: str
    session_format: str
    time_limit_minutes: int
    feedback_timing: str
    content_notice: str
    crisis: bool
    requires_opt_in: bool
    opt_in_statement: str | None

    @classmethod
    def of(cls, scenario: Scenario) -> "LibraryScenario":
        return cls(
            id=scenario.id,
            title=scenario.title,
            client_name=scenario.client_name,
            summary=scenario.summary,
            learning_objective=scenario.learning_objective,
            session_format=scenario.session_format,
            time_limit_minutes=scenario.time_limit_minutes,
            feedback_timing=scenario.feedback_timing,
            content_notice=scenario.content_notice,
            crisis=scenario.crisis,
            requires_opt_in=scenario.requires_opt_in,
            opt_in_statement=scenario.opt_in_statement,
        )


class LibraryResponse(BaseModel):
    scenarios: list[LibraryScenario]


def _fixed(status: int, code: str) -> JSONResponse:
    return JSONResponse(status_code=status, content={"detail": code})


class RequestLimits:
    """Refuses a query string (400) and a body over the cap (413) before parsing (T9).

    The cap is ``path_caps[path]`` when the path is listed, else
    ``max_body_bytes``. A declared ``Content-Length`` over the cap is refused without reading. A
    chunked body is read only up to the cap. The accepted body is replayed to
    the app unchanged.
    """

    def __init__(
        self,
        app: ASGIApp,
        max_body_bytes: int = MAX_BODY_BYTES,
        path_caps: Mapping[str, int] = PATH_BODY_CAPS,
    ) -> None:
        self.app = app
        self.max_body_bytes = max_body_bytes
        self.path_caps = dict(path_caps)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        if scope.get("query_string"):
            await _send_fixed(send, 400, "invalid_request")
            return
        cap = self.path_caps.get(scope.get("path", ""), self.max_body_bytes)
        declared = _content_length(scope)
        if declared == "invalid":
            await _send_fixed(send, 400, "invalid_request")
            return
        if declared is not None and declared > cap:
            await _send_fixed(send, 413, "request_too_large")
            return
        body = bytearray()
        while True:
            message = await receive()
            if message["type"] == "http.disconnect":
                return
            body += message.get("body", b"")
            if len(body) > cap:
                await _send_fixed(send, 413, "request_too_large")
                return
            if not message.get("more_body", False):
                break
        await self.app(scope, _replay(bytes(body), receive), send)


def _content_length(scope: Scope) -> int | Literal["invalid"] | None:
    values = [
        value for name, value in scope.get("headers", []) if name == b"content-length"
    ]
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
    body = json.dumps({"detail": code}).encode()
    await send(
        {
            "type": "http.response.start",
            "status": status,
            "headers": [
                (b"content-type", b"application/json"),
                (b"content-length", str(len(body)).encode()),
            ],
        }
    )
    await send({"type": "http.response.body", "body": body})


def checked_origins(origins: tuple[str, ...]) -> tuple[str, ...]:
    """Exact origins only. A wildcard or ``null`` origin stops startup."""
    if REFUSED_ORIGINS.intersection(origins):
        raise ValueError("CST_ALLOWED_ORIGINS may not contain '*' or 'null'.")
    return origins


def create_app(
    auth: TokenVerifier,
    store: AccessReader,
    sessions: Sessions,
    origins: tuple[str, ...] = (),
) -> FastAPI:
    """Construct the app without creating credentials or connecting to cloud."""
    app = FastAPI(
        title="CaseStudy Tech Sessions",
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
        telemetry=NO_TELEMETRY,
    )
    # Added first, so it is the innermost middleware: its 500 still passes
    # through the limits, CORS and no-store middleware below.
    app.add_middleware(ContentFreeErrors)
    app.add_middleware(RequestLimits)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(checked_origins(origins)),
        allow_methods=["GET", "POST"],
        allow_headers=["Authorization", "Content-Type"],
        allow_credentials=False,
    )

    @app.middleware("http")
    async def no_cache(
        request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        response = await call_next(request)
        response.headers["Cache-Control"] = "no-store"
        response.headers["X-Content-Type-Options"] = "nosniff"
        return response

    @app.exception_handler(RequestValidationError)
    async def invalid_request(
        request: Request, error: RequestValidationError
    ) -> JSONResponse:
        # Default validation responses echo the input, which here is turn text.
        return _fixed(400, "invalid_request")

    @app.exception_handler(Rejected)
    async def rejected(request: Request, error: Rejected) -> JSONResponse:
        return JSONResponse(status_code=401, content={"detail": "Sign in again."})

    @app.exception_handler(DeletionPending)
    async def deletion_pending(
        request: Request, error: DeletionPending
    ) -> JSONResponse:
        # A stable code the client can map to its own wording. Never carries
        # provider error bodies.
        return JSONResponse(
            status_code=403, content={"detail": "account_deletion_pending"}
        )

    @app.exception_handler(AccessNotApproved)
    async def access_not_approved(
        request: Request, error: AccessNotApproved
    ) -> JSONResponse:
        # One code for missing, pending and denied accounts. The client reads
        # the exact state from GET /v1/access.
        return JSONResponse(status_code=403, content={"detail": "access_not_approved"})

    @app.exception_handler(Unavailable)
    async def unavailable(request: Request, error: Unavailable) -> JSONResponse:
        return JSONResponse(
            status_code=503, content={"detail": "Service temporarily unavailable."}
        )

    @app.exception_handler(StartRefused)
    async def start_refused(request: Request, error: StartRefused) -> JSONResponse:
        # Unknown and unreleased scenarios get the same 404.
        return _fixed(_START_REFUSED_STATUS[error.code], error.code)

    @app.exception_handler(InvalidTurn)
    async def invalid_turn(request: Request, error: InvalidTurn) -> JSONResponse:
        return _fixed(400, error.code)

    @app.exception_handler(StateRejected)
    async def state_rejected(request: Request, error: StateRejected) -> JSONResponse:
        return _fixed(409, error.code)

    @app.exception_handler(PersonaUnavailable)
    async def persona_unavailable(
        request: Request, error: PersonaUnavailable
    ) -> JSONResponse:
        # One client code. The cause is in the logs only, and no state is
        # returned, so the failed turn cannot be continued.
        return _fixed(503, "persona_unavailable")

    @app.exception_handler(ConductUnavailable)
    async def conduct_unavailable(
        request: Request, error: ConductUnavailable
    ) -> JSONResponse:
        # Fails closed (#33 R7): no persona reply is used (on a spoken turn the
        # call is stopped and its result dropped, #287), no state is returned
        # and nothing changed on the server, so the app may send the same turn
        # with the same state again (owner, 2026-12-10). The logs record ``conduct_unavailable`` and its reason.
        return _fixed(503, "conduct_unavailable")

    def eligible(student: Student) -> Student:
        if store.pending(student.uid):
            raise DeletionPending()
        return student

    def bearer(request: Request) -> str:
        # Gateway replaces Authorization. Independently verify the forwarded
        # original token; never trust decoded gateway Userinfo alone.
        header = request.headers.get(
            "X-Forwarded-Authorization", request.headers.get("Authorization", "")
        )
        parts = header.split()
        if len(parts) != 2 or parts[0].lower() != "bearer":
            raise Rejected()
        return parts[1]

    def token_owner(request: Request) -> Student:
        return auth.verify(bearer(request))

    def signed_in(request: Request) -> Student:
        return eligible(token_owner(request))

    def approved(student: Annotated[Student, Depends(signed_in)]) -> Student:
        """The guard for every protected route (POLICY ACC-4, ACC-7).

        Read on every request with no cache, so a deny or revoke applies on the
        next one. A store failure raises Unavailable (503), never an approval.
        """
        if store.access_state(student.uid) is not AccessState.APPROVED:
            raise AccessNotApproved()
        return student

    # Exposed so tests/test_session_access.py finds the guard by identity.
    app.state.approval_guard = approved

    @app.get("/health")
    async def health() -> dict[str, str]:
        return {"status": "ok"}

    # Every other route depends on `approved`. tests/test_session_access.py
    # walks the route table, so a new route that skips it fails the build.
    @app.get("/v1/scenarios", response_model=LibraryResponse)
    async def scenario_library(
        student: Annotated[Student, Depends(approved)],
    ) -> LibraryResponse:
        # Released scenarios only, from the catalogue session start checks
        # (CD-3). Read-only: no route creates or edits a scenario (AG-6).
        return LibraryResponse(
            scenarios=[
                LibraryScenario.of(scenario)
                for scenario in sessions.catalogue.library()
            ]
        )

    @app.post("/v1/sessions", response_model=StartResponse)
    async def start_session(
        body: StartRequest, student: Annotated[Student, Depends(approved)]
    ) -> StartResponse:
        started = sessions.start(
            owner_uid=student.uid,
            scenario_id=body.scenario_id,
            crisis_opt_in=body.crisis_opt_in,
            save_transcript=body.save_transcript,
        )
        return StartResponse(
            session_id=started.session_id,
            state=started.state,
            time_limit_ms=started.time_limit_ms,
            remaining_ms=started.remaining_ms,
        )

    @app.post("/v1/sessions/turns", response_model=TurnResponse)
    async def take_turn(
        body: TurnRequest, student: Annotated[Student, Depends(approved)]
    ) -> TurnResponse:
        turned = await sessions.turn(
            owner_uid=student.uid, state=body.state, text=body.text
        )
        if isinstance(turned, ConductEnded):
            return TurnResponse(
                reply=None, state=None, remaining_ms=None, conduct="ended"
            )
        return TurnResponse(
            reply=turned.reply,
            state=turned.state,
            remaining_ms=turned.remaining_ms,
            conduct=turned.conduct,
        )

    @app.post("/v1/sessions/end", response_model=None)
    async def end_session(
        body: EndRequest, student: Annotated[Student, Depends(approved)]
    ) -> JSONResponse:
        ended = await sessions.end(owner_uid=student.uid, state=body.state)
        if isinstance(ended, Reported):
            return JSONResponse(
                content={
                    "outcome": ended.outcome,
                    "ended_by": ended.ended_by,
                    "report": ended.report,
                }
            )
        unscored = UnscoredEnd(
            outcome=ended.outcome, reason=ended.reason, ended_by=ended.ended_by
        )
        return JSONResponse(content=unscored.model_dump(mode="json"))

    return app
