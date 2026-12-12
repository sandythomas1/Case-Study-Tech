"""The port end hands a validated completed session to (FR-6, T7, #68).

The session service never grades. End gives the port exactly the
``CompletedSession`` that ``validate_handoff`` returned, and only that. The
port returns the grader's ``cst.report`` document, which the service passes to
the app without reading it, or raises ``GradingUnavailable``.

The ``GradingRecords`` port is the once-per-session grading record (R3): its
Firestore adapter is ``grading_record.py``.

Two grader adapters: ``HttpGrader`` (``grading_client.py``) calls the private
grading service once live grading is configured, and ``UnavailableGrader``
keeps the interim behaviour until then (R10): every ending is unscored with
the reason ``grading_unavailable``.
"""

from collections.abc import Mapping
from datetime import datetime
from enum import StrEnum
from typing import Final, Protocol

from cst_session.handoff.contract import CompletedSession

# How long a grading record outlives the latest moment its session could still end.
RECORD_RETENTION_MS: Final = 60 * 60_000
# Each grading-record write's own RPC deadline. The lifecycle's bound on the
# await sits a little above it, so the RPC gives up first and a timed-out write
# is not left to land unseen.
RECORD_RPC_TIMEOUT_S: Final = 3.5


class GradingFailure(StrEnum):
    """Why a grading call failed. For logs only; the client never sees it."""

    UNAVAILABLE = "grading_unavailable"
    TIMEOUT = "grading_timeout"
    UNREACHABLE = "grading_unreachable"
    AUTH = "grading_auth"
    HTTP_ERROR = "grading_http_error"
    BAD_RESPONSE = "grading_bad_response"
    TOO_LARGE = "grading_too_large"
    BUSY = "grading_busy"


class GradingUnavailable(Exception):
    """The grader gave no usable report. The message is always the fixed code.

    ``failure`` and ``status_code`` are for the content-free log only.
    """

    def __init__(
        self,
        failure: GradingFailure = GradingFailure.UNAVAILABLE,
        *,
        status_code: int | None = None,
    ) -> None:
        self.failure = failure
        self.status_code = status_code
        super().__init__("grading_unavailable")


class GraderPort(Protocol):
    def has_capacity(self) -> bool:
        """Whether a grading call could start now. Checked before the claim."""
        ...

    async def grade(self, session: CompletedSession) -> Mapping[str, object]:
        """The grader's report for ``session``, or raise ``GradingUnavailable``."""
        ...


class UnavailableGrader:
    """The grader port while live grading is not configured (R10)."""

    def has_capacity(self) -> bool:
        return True

    async def grade(self, session: CompletedSession) -> Mapping[str, object]:
        raise GradingUnavailable()


class GradingRecordUnavailable(Exception):
    """The grading record could not be written or checked. The message is fixed."""

    def __init__(self) -> None:
        super().__init__("grading_record_unavailable")


class GradingRecords(Protocol):
    """The once-per-session grading record: create only, first writer wins (R3, R9)."""

    async def claim(self, session_id: str, expires_at: datetime) -> bool:
        """Create the record before grading. ``False`` when it already exists.

        Raises ``GradingRecordUnavailable``.
        """
        ...

    async def close(self, session_id: str, expires_at: datetime) -> bool:
        """Create the record for a conduct ending. ``False`` when it already exists.

        Raises ``GradingRecordUnavailable``.
        """
        ...
