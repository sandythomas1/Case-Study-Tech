"""The score record write (#40): one create-only Firestore document per graded session.

It holds only what report contract v1 §7 and POLICY DAT-2 allow: the scenario, the overall and six
category levels, the server-set completion time (REP-5) and, for a crisis attempt, the safety result
(REP-4). Never the transcript, quotes, narrative, limitations, grader model or prompt (DAT-1, REP-3).
A record the owner's demo seed tool writes also carries ``sample: true`` (#224); grading never sets it.

Path: ``students/{owner_uid}/scores/{session_id}``. The session id is the record id, so a create
can't run twice for one session. It is random, it is already the key of the content-free grading
record, and it matches contract §7's record id rule.

The write runs in one transaction with a read of the owner's deletion marker. A score is never
written once an account deletion has begun, so the erase can't miss one (accounts review, 2026-11-22).

IAM (owner, 2026-12-13): the grading identity holds ``datastore.entities.create`` and
``datastore.entities.get`` on the ``(default)`` database only. This module therefore never updates,
deletes or lists, and touches exactly two paths.
"""

import re
from collections.abc import Callable
from typing import Any, Final

from google.cloud import firestore

from cst_grading.ports import GradingFailure, Receipt, ScoreCandidate

# The handoff schema's patterns (cst_session handoff contract): a canonical lowercase UUID and the
# Identity Platform uid. Neither can hold a "/".
_SESSION_ID: Final = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", re.ASCII)
_OWNER_UID: Final = re.compile(r"[A-Za-z0-9]{1,128}", re.ASCII)

SCORES: Final = "scores"
STUDENTS: Final = "students"
DELETIONS: Final = "account_deletions"

ALLOWED_FIELDS: Final = frozenset(
    {"scenario_id", "completed_at", "overall", "categories", "safety_result", "provenance", "sample"}
)
"""Every field a score record may hold (contract v1 §7). Nothing else is ever written."""


def score_record(candidate: ScoreCandidate) -> dict[str, Any]:
    """The record for one candidate; the completion time is the server's, never the client's."""
    record: dict[str, Any] = {
        "scenario_id": candidate.scenario_id,
        "completed_at": firestore.SERVER_TIMESTAMP,
        "overall": {"value": float(candidate.value), "display": candidate.display},
        "categories": [{"id": category, "level": level} for category, level in candidate.categories],
        # D-5 provenance is not adopted; a record without it compares as `unknown` (contract §7).
        "provenance": None,
    }
    if candidate.safety_result is not None:
        record["safety_result"] = candidate.safety_result
    if candidate.sample:
        record["sample"] = True
    return record


class DeletionPending(GradingFailure):
    """The owner's account deletion has begun, so no score may be written."""


class FirestoreScoreReceipt:
    """The live ``ScoreReceipt``: a durable, create-only, deletion-aware write.

    The client is made on the first write, so startup opens no connection and needs no credentials.
    """

    def __init__(self, client: Callable[[], firestore.AsyncClient]) -> None:
        self._make_client = client
        self._client: firestore.AsyncClient | None = None

    def _connected(self) -> firestore.AsyncClient:
        if self._client is None:
            self._client = self._make_client()
        return self._client

    async def acknowledge(self, candidate: ScoreCandidate) -> Receipt:
        # The handoff schema already limits both ids; checked again here because this identity can
        # create anything in (default), so a path is never built from an unchecked id.
        if not (_OWNER_UID.fullmatch(candidate.owner_uid) and _SESSION_ID.fullmatch(candidate.session_id)):
            raise GradingFailure()
        try:
            client = self._connected()
            record = score_record(candidate)
            marker = client.collection(DELETIONS).document(candidate.owner_uid)
            score = (
                client.collection(STUDENTS)
                .document(candidate.owner_uid)
                .collection(SCORES)
                .document(candidate.session_id)
            )
        except Exception as error:  # noqa: BLE001 -- e.g. no credentials; fail closed, echo nothing
            raise GradingFailure() from error

        @firestore.async_transactional
        async def write(transaction: firestore.AsyncTransaction) -> None:
            if (await marker.get(transaction=transaction)).exists:
                raise DeletionPending()
            transaction.create(score, record)

        try:
            await write(client.transaction())
        except GradingFailure:
            raise
        except Exception as error:  # noqa: BLE001 -- the reason may name paths; never echo it
            raise GradingFailure() from error
        return Receipt(candidate=candidate, record_id=candidate.session_id)
