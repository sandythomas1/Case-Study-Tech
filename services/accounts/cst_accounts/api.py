"""HTTP boundary for the accounts service."""

import base64
import binascii
import hmac
import re
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime, timedelta
from typing import Annotated, Final, Literal

from fastapi import Depends, FastAPI, HTTPException, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from fastapi.telemetry import TelemetryConfig
from pydantic import BaseModel, ConfigDict, Field, StrictInt, ValidationError

from .content_free_log import ContentFreeErrors, log_event
from .domain import (
    UID_PATTERN,
    AccessDenied,
    AccessNotApproved,
    AccessRecord,
    AccessState,
    AccountStore,
    Decision,
    DeletionPending,
    HistoryEntry,
    IdentityProvider,
    InvalidTransition,
    ListCursor,
    NotAuthorized,
    ProfileUnusable,
    Rejected,
    RequestNotFound,
    Student,
    Tokens,
    Unavailable,
    VersionConflict,
    history_document,
)
from .google_credential import NONCE_PATTERN

# FastAPI's native OpenTelemetry is on by default, and its logs record
# validation failures and exception messages, which can carry credentials. Off
# in every signal, and never configured automatically (owner decision
# 2026-12-03, #39; tests/test_native_telemetry_off.py).
NO_TELEMETRY: Final[TelemetryConfig] = {
    "tracing": False,
    "metrics": False,
    "logs": False,
    "operation_spans": False,
    "auto_configure": False,
}


class GoogleCredential(BaseModel):
    model_config = ConfigDict(extra="forbid")
    credential: str = Field(min_length=1, max_length=8192)
    # The web app's one-time value for this attempt (#104). iOS and Android can't send one yet (#248).
    nonce: str | None = Field(default=None, pattern=NONCE_PATTERN)


class RefreshCredential(BaseModel):
    model_config = ConfigDict(extra="forbid")
    refresh_token: str = Field(min_length=1, max_length=8192)


class AccessRequest(BaseModel):
    """An access request carries nothing: identity comes from the token only."""

    model_config = ConfigDict(extra="forbid")


class AccessStatus(BaseModel):
    state: AccessState


class DeleteConfirmation(BaseModel):
    model_config = ConfigDict(extra="forbid")
    confirmation: Literal["DELETE"]


# Admin access decisions (#73). Exactly the parameters `state`, `limit` and `cursor` (TM-10).
QueueFilter = Literal["pending", "approved", "denied", "all"]
MAX_CURSOR: Final = 512
_CURSOR_TEXT: Final = re.compile(r"[A-Za-z0-9_-]+", re.ASCII)
_EPOCH: Final = datetime(1970, 1, 1, tzinfo=UTC)
_MICROSECOND: Final = timedelta(microseconds=1)


class QueueQuery(BaseModel):
    model_config = ConfigDict(extra="forbid")
    state: QueueFilter = "pending"
    limit: int = Field(default=25, ge=1, le=50)
    cursor: str | None = Field(default=None, min_length=1, max_length=MAX_CURSOR)


class QueueCursor(BaseModel):
    """The opaque list cursor: base64url (no padding) of this strict JSON (TM-11).

    Unsigned on purpose: tampering only moves the admin's own page position. It is used
    only as query start values, never to name a document.
    """

    model_config = ConfigDict(extra="forbid", strict=True)
    state: QueueFilter
    requested_at: int = Field(
        ge=(datetime.min.replace(tzinfo=UTC) - _EPOCH) // _MICROSECOND,
        le=(datetime.max.replace(tzinfo=UTC) - _EPOCH) // _MICROSECOND,
    )
    uid: str = Field(pattern=UID_PATTERN)


class AccessDecisionBody(BaseModel):
    """One decision. The admin comes from the verified token only, never the body (TM-1)."""

    model_config = ConfigDict(extra="forbid")
    uid: str = Field(pattern=UID_PATTERN)
    action: Literal["approve", "deny", "revoke"]
    version: StrictInt = Field(ge=1, le=2**31 - 1)


_DECISION_EVENTS: Final = {
    Decision.APPROVE: "access_approved",
    Decision.DENY: "access_denied",
    Decision.REVOKE: "access_revoked",
}


def _invalid_request() -> HTTPException:
    # Never echoes the query, cursor or body.
    return HTTPException(400, "Invalid request.")


def encode_cursor(position: ListCursor, state: QueueFilter) -> str:
    cursor = QueueCursor(
        state=state,
        requested_at=(position.requested_at - _EPOCH) // _MICROSECOND,
        uid=position.uid,
    )
    return (
        base64.urlsafe_b64encode(cursor.model_dump_json().encode())
        .rstrip(b"=")
        .decode("ascii")
    )


def decode_cursor(text: str, state: QueueFilter) -> ListCursor:
    """The position in ``text``, or 400 when it is malformed or from another filter."""
    if len(text) > MAX_CURSOR or _CURSOR_TEXT.fullmatch(text) is None:
        raise _invalid_request()
    try:
        raw = base64.b64decode(text + "=" * (-len(text) % 4), b"-_", validate=True)
        cursor = QueueCursor.model_validate_json(raw)
    except (binascii.Error, ValueError):
        # ValidationError is a ValueError. Its text embeds the input, so it is dropped.
        raise _invalid_request() from None
    if cursor.state != state:
        raise _invalid_request()
    return ListCursor(_EPOCH + cursor.requested_at * _MICROSECOND, cursor.uid)


def _utc(value: datetime | None) -> str | None:
    return None if value is None else value.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def queue_item(record: AccessRecord) -> dict[str, object]:
    """One list item, field by field: never the stored document as is (TM-12)."""
    return {
        "uid": record.uid,
        "display_name": record.display_name,
        "email": record.email,
        "state": record.state.value,
        "requested_at": _utc(record.requested_at),
        "decided_at": _utc(record.decided_at),
        "version": record.version,
    }


def create_app(
    auth: IdentityProvider,
    store: AccountStore,
    origins: tuple[str, ...] = (),
    admin_uid: str | None = None,
) -> FastAPI:
    """Construct the app without creating credentials or connecting to cloud.

    ``admin_uid`` is the one Firebase UID allowed on the admin routes (#73). None, empty
    or whitespace-only means no admin: every admin call is refused (TM-2).
    """
    configured_admin = (
        admin_uid.encode() if admin_uid is not None and admin_uid.strip() else None
    )
    app = FastAPI(
        title="CaseStudy Tech Accounts",
        docs_url=None,
        redoc_url=None,
        telemetry=NO_TELEMETRY,
    )
    # Added first, so it is the innermost middleware: its 500 still passes
    # through the CORS and no-store middleware below, like every other response.
    app.add_middleware(ContentFreeErrors)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(origins),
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
        # Default validation responses can echo credential inputs.
        return JSONResponse(status_code=400, content={"detail": "Invalid request."})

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

    @app.exception_handler(ProfileUnusable)
    async def profile_unusable(
        request: Request, error: ProfileUnusable
    ) -> JSONResponse:
        # Not 401: signing in again would return the same token claims.
        return JSONResponse(status_code=403, content={"detail": "profile_unusable"})

    @app.exception_handler(AccessDenied)
    async def access_denied(request: Request, error: AccessDenied) -> JSONResponse:
        return JSONResponse(status_code=403, content={"detail": "access_denied"})

    @app.exception_handler(Unavailable)
    async def unavailable(request: Request, error: Unavailable) -> JSONResponse:
        return JSONResponse(
            status_code=503, content={"detail": "Service temporarily unavailable."}
        )

    @app.exception_handler(NotAuthorized)
    async def not_authorized(request: Request, error: NotAuthorized) -> JSONResponse:
        # One answer for every non-admin, whatever the target, query or body (R6, TM-3).
        return JSONResponse(status_code=403, content={"detail": "not_authorized"})

    @app.exception_handler(RequestNotFound)
    async def request_not_found(
        request: Request, error: RequestNotFound
    ) -> JSONResponse:
        return JSONResponse(
            status_code=404, content={"detail": "access_request_not_found"}
        )

    @app.exception_handler(VersionConflict)
    async def version_conflict(
        request: Request, error: VersionConflict
    ) -> JSONResponse:
        # The code only: the client lists again to see the current record (TM-7).
        return JSONResponse(status_code=409, content={"detail": "version_conflict"})

    @app.exception_handler(InvalidTransition)
    async def invalid_transition(
        request: Request, error: InvalidTransition
    ) -> JSONResponse:
        return JSONResponse(status_code=409, content={"detail": "invalid_transition"})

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

    # Exposed so tests/test_access.py can find the guard by identity, not name.
    app.state.approval_guard = approved

    def admin_only(student: Annotated[Student, Depends(token_owner)]) -> Student:
        """The guard for every admin route (#73, owner decision E1, 2026-12-18).

        Beside `approved`, not on top of it: the admin needs no access record. The UID
        comes only from the verified token and is compared exactly, with no I/O, before
        any store read (TM-1, TM-3). Then the admin's own deletion marker is checked.
        """
        if configured_admin is None or not hmac.compare_digest(
            student.uid.encode(), configured_admin
        ):
            # INFO: any signed-in account can cause a refusal, so it must not
            # bury real warnings.
            log_event("admin_access_refused", severity="INFO")
            raise NotAuthorized()
        return eligible(student)

    app.state.admin_guard = admin_only

    def validated_tokens(tokens: Tokens) -> Tokens:
        eligible(auth.verify(tokens.id_token))
        return tokens

    @app.get("/health")
    def health() -> dict[str, str]:
        return {"status": "ok"}

    @app.post("/v1/auth/google", response_model=Tokens)
    def google_login(body: GoogleCredential) -> Tokens:
        return validated_tokens(auth.exchange(body.credential, body.nonce))

    @app.post("/v1/auth/refresh", response_model=Tokens)
    def refresh(body: RefreshCredential) -> Tokens:
        return validated_tokens(auth.refresh(body.refresh_token))

    # Protected (owner, 2026-11-24). Before approval the app checks /v1/access.
    @app.get("/v1/me")
    def me(student: Annotated[Student, Depends(approved)]) -> dict[str, str]:
        return {"uid": student.uid}

    @app.get("/v1/access", response_model=AccessStatus)
    def access_state(
        request: Request, student: Annotated[Student, Depends(signed_in)]
    ) -> AccessStatus:
        if request.query_params:
            raise HTTPException(400, "Query parameters are not supported.")
        return AccessStatus(state=store.access_state(student.uid))

    @app.post("/v1/access/request", response_model=AccessStatus)
    def request_access(
        request: Request, body: AccessRequest | None = None
    ) -> AccessStatus:
        # Name and email come from the verified token. The body may only be
        # empty, so a forged UID, name, email or state is rejected (400).
        if request.query_params:
            raise HTTPException(400, "Query parameters are not supported.")
        profile = auth.profile(bearer(request))
        eligible(Student(uid=profile.uid))
        # The store re-checks the deletion marker inside its transaction.
        return AccessStatus(state=store.request_access(profile, datetime.now(UTC)))

    # Every other route depends on `approved`. tests/test_access.py walks the
    # route table, so a new route that skips it fails the build.
    @app.get("/v1/scores")
    def scores(
        request: Request, student: Annotated[Student, Depends(approved)]
    ) -> dict[str, object]:
        if request.query_params:
            raise HTTPException(400, "Query parameters are not supported.")
        entries: list[HistoryEntry] = []
        skipped = 0
        for record in store.scores(student.uid):
            try:
                entries.append(HistoryEntry.model_validate(record))
            except ValidationError:
                # One bad record never hides the rest. Only the count is logged.
                skipped += 1
        if skipped:
            log_event("score_records_skipped", severity="WARNING", failed=skipped)
        return history_document(entries)

    @app.post("/v1/account/deletion", status_code=202)
    def request_deletion(
        body: DeleteConfirmation, student: Annotated[Student, Depends(token_owner)]
    ) -> dict[str, object]:
        # Not gated by a pending deletion: a retry after a lost 202 gets the
        # owner's existing request back. The store only touches the token's uid.
        # The stored marker denies access from here on. This service can't disable a user
        # (#104): the deletion job does that, and revokes the tokens, when it next succeeds.
        deletion = store.request_deletion(student.uid, datetime.now(UTC))
        return {
            "accepted": True,
            "requested_at": deletion.requested_at,
            "deadline": deletion.deadline,
        }

    # Admin routes (#73) depend on `admin_only`, not `approved`. tests/test_access.py
    # holds them in a closed ADMIN_ROUTES set. Dependencies run before query and body
    # validation, so a non-admin always gets the same 403.
    @app.get("/v1/admin/access-requests", dependencies=[Depends(admin_only)])
    def list_access_requests(
        query: Annotated[QueueQuery, Query()],
    ) -> dict[str, object]:
        after = None if query.cursor is None else decode_cursor(query.cursor, query.state)
        state = None if query.state == "all" else AccessState(query.state)
        page = store.list_access_requests(state, query.limit, after)
        if page.skipped:
            # A malformed record never hides the rest. Only the count is logged.
            log_event("access_list_skipped", severity="WARNING", failed=page.skipped)
        return {
            "requests": [queue_item(record) for record in page.records],
            "next_cursor": None
            if page.next is None
            else encode_cursor(page.next, query.state),
        }

    @app.post("/v1/admin/access-decisions")
    def decide_access(
        request: Request,
        body: AccessDecisionBody,
        admin: Annotated[Student, Depends(admin_only)],
    ) -> dict[str, object]:
        if request.query_params:
            raise _invalid_request()
        decision = Decision(body.action)
        try:
            record = store.decide_access(
                body.uid, decision, body.version, admin.uid, datetime.now(UTC)
            )
        except VersionConflict:
            log_event("access_decision_conflict")
            raise
        except InvalidTransition:
            log_event("access_decision_invalid")
            raise
        except DeletionPending:
            # The target's deletion, not the admin's own (that one is 403): TM-5.
            raise HTTPException(409, "account_deletion_pending") from None
        log_event(_DECISION_EVENTS[decision])
        return {
            "uid": record.uid,
            "state": record.state.value,
            "version": record.version,
            "decided_at": _utc(record.decided_at),
        }

    return app
