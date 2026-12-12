"""The port a turn calls to assess the student's conduct (#33, ARCHITECTURE flow 3).

The domain sees only this protocol. The production adapter is a model call on
Agent Platform with the pinned persona model and its own versioned conduct
prompt (``conduct/agent_platform.py``, owner decision 1A, 2026-12-10). Tests
use a deterministic double in ``tests/conduct_fakes.py``.

An adapter raises ``ConductUnavailable`` for every way the assessment can
fail. Its message is one fixed code, so nothing from the turn, the history or
an upstream reply reaches an error or a log. An adapter may name the cause
with a ``ConductFailure`` reason, a fixed code that only the logs show. The
lifecycle fails closed on any failure: the turn is not accepted, never reaches
the persona and signs no state. The API answers with its own 503
``conduct_unavailable``, not the persona's: nothing changed on the server, so
the app may resend the same turn with the same state (owner, 2026-12-10).

The lifecycle sets no deadline on ``assess``, so an adapter must enforce its own
timeout and raise ``ConductUnavailable`` when it fires, like the persona
adapter's deadline (AD-3).
"""

from collections.abc import Sequence
from enum import StrEnum
from typing import Final, Protocol

from cst_session.conduct.policy import Assessment
from cst_session.persona.port import PersonaMessage


class ConductFailure(StrEnum):
    """Why an assessment failed, for logs only. The client sees one code."""

    TIMEOUT = "conduct_timeout"
    UNREACHABLE = "conduct_unreachable"
    HTTP_ERROR = "conduct_http_error"
    AUTH = "conduct_auth"
    BAD_RESPONSE = "conduct_bad_response"
    BLOCKED = "conduct_blocked"
    BAD_VERDICT = "conduct_bad_verdict"


class ConductUnavailable(Exception):
    """The turn could not be assessed. The message is the fixed ``code``.

    ``reason`` is the fixed cause when the adapter knows it, and
    ``status_code`` the upstream HTTP status when there was one. Both are for
    logs only.
    """

    code: Final = "conduct_unavailable"

    def __init__(
        self, reason: ConductFailure | None = None, *, status_code: int | None = None
    ) -> None:
        self.reason = ConductFailure(reason) if reason is not None else None
        self.status_code = status_code
        super().__init__(self.code)


class ConductClassifier(Protocol):
    async def assess(
        self, *, scenario_id: str, history: Sequence[PersonaMessage], turn: str
    ) -> Assessment:
        """Assess ``turn``, or raise ``ConductUnavailable``.

        ``scenario_id`` is the verified scenario. ``history`` holds the turns
        before this one, oldest first, and ``turn`` is the student's new text.
        """
        ...
