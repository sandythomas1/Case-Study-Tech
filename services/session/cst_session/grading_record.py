"""The Firestore adapter for the once-per-session grading record (#68 R3, owner D1, D2).

The ``GradingRecords`` port and its error live in ``grading.py``, so the
lifecycle never loads Firestore.

One document per session, ``claims/{session_id}`` in the named Firestore
database ``grading-records``, keyed by the random session id, with exactly
two fields: ``created_at`` (the server timestamp) and ``expires_at``. No UID,
no reason and no session content (POLICY DAT-2). Firestore deletes it by TTL
on ``expires_at``.

The session service creates it in two places, and only ever creates:

- ``claim``, before grading at a normal end. An existing record means the
  session was already ended, by an earlier end or by a conduct ending, so it
  is never graded (a replayed state included, owner decision 2A on #33).
- ``close``, when a turn ends the session for conduct.

Both are one atomic ``create()``: Firestore refuses it with ALREADY_EXISTS
when the document exists, so the first writer wins (R9). The library's own
retry is off, because a retried create whose first attempt landed would read
as "already ended".

What IAM allows (``infra/session-grading``): ``cst-session`` may create
documents in this database (a conditional binding) and, like every database in
the project, point-read a document whose path it knows (its project-wide
``get``). It cannot list, update or delete one, so it can never undo a claim.
``cst-grading`` may also create documents here (its project-wide ``create``);
a record it created could only stop a session being graded, never allow it.
The ``claims`` path and the two fields are enforced in this code and its
tests, not by IAM.

The blocking client is built on first use, so startup creates no cloud client,
and runs in a worker thread. Every failure raises
``GradingRecordUnavailable`` with a fixed message and no chained error.
"""

import asyncio
import threading
from collections.abc import Callable
from datetime import datetime
from typing import Any, Final

import google.auth.exceptions
from google.api_core import exceptions as api_exceptions
from google.cloud import firestore

from cst_session.grading import RECORD_RPC_TIMEOUT_S, GradingRecordUnavailable

GRADING_RECORDS_DATABASE: Final = "grading-records"
# infra/session-grading sets the TTL policy on claims.expires_at.
GRADING_RECORDS_COLLECTION: Final = "claims"


class FirestoreGradingRecords:
    """``GradingRecords`` on the named database, through ``create()`` only.

    ``client_for_database`` builds the Firestore client for ``grading-records``
    (``main.py``). It is called once, on the first write.
    """

    def __init__(self, client_for_database: Callable[[], Any]) -> None:
        self._client_for_database = client_for_database
        self._client: Any = None
        self._lock = threading.Lock()

    def __repr__(self) -> str:
        return "FirestoreGradingRecords()"

    async def claim(self, session_id: str, expires_at: datetime) -> bool:
        return await asyncio.to_thread(self._create, session_id, expires_at)

    async def close(self, session_id: str, expires_at: datetime) -> bool:
        return await asyncio.to_thread(self._create, session_id, expires_at)

    def _create(self, session_id: str, expires_at: datetime) -> bool:
        created: bool | None = None
        try:
            with self._lock:
                if self._client is None:
                    self._client = self._client_for_database()
            self._client.collection(GRADING_RECORDS_COLLECTION).document(
                session_id
            ).create(
                {"created_at": firestore.SERVER_TIMESTAMP, "expires_at": expires_at},
                retry=None,
                timeout=RECORD_RPC_TIMEOUT_S,
            )
            created = True
        except api_exceptions.AlreadyExists:
            created = False
        except (
            api_exceptions.GoogleAPIError,
            google.auth.exceptions.GoogleAuthError,
            OSError,
            ValueError,
        ):
            created = None
        # Raised outside the except block, so it chains nothing.
        if created is None:
            raise GradingRecordUnavailable()
        return created
