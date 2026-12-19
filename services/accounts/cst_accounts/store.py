"""Owner-scoped Firestore reads, access records and durable deletion requests."""

import re
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import replace
from datetime import datetime, timedelta

from google.api_core.exceptions import AlreadyExists, GoogleAPICallError
from google.cloud import firestore
from google.cloud.firestore_v1.base_query import FieldFilter

from .domain import (
    MAX_DECISION_ENTRIES,
    UID_PATTERN,
    AccessDenied,
    AccessPage,
    AccessRecord,
    AccessState,
    Decision,
    DeletionPending,
    DeletionRequest,
    ListCursor,
    Profile,
    RequestNotFound,
    Unavailable,
    VersionConflict,
    next_state,
)

# Server-only collection (infra/firestore.rules denies every client read and
# write). One document per account, keyed by the verified UID.
ACCESS = "access"
_STORED_STATES = {AccessState.PENDING, AccessState.APPROVED, AccessState.DENIED}
# The admin queue query (#73): `state ==` (left out for "all"), then these orders. The
# composite index `google_firestore_index.access_queue` in infra/accounts/main.tf must
# match: state ASCENDING, then these fields (tests/test_admin_access.py checks it).
QUEUE_FILTER_FIELD = "state"
QUEUE_ORDER = (("requested_at", "DESCENDING"), ("__name__", "DESCENDING"))
_DECISION_KEYS = frozenset({"action", "at", "by"})


def _stored_state(data: dict[str, object] | None) -> AccessState:
    """The state of an existing access record. Anything malformed fails closed."""
    state = (data or {}).get("state")
    if isinstance(state, str) and state in _STORED_STATES:
        return AccessState(state)
    # Never guess: an unreadable record is an outage, not an approval.
    raise Unavailable()


def _listed_record(uid: str, data: dict[str, object]) -> AccessRecord:
    """A queue record, or Unavailable when it, or its id, is malformed."""
    if re.fullmatch(UID_PATTERN, uid) is None:
        # Not decidable (TM-9), and no cursor could resume after it.
        raise Unavailable()
    return AccessRecord.from_stored(uid, data)


def _decision_entries(stored: object) -> list[dict[str, object]]:
    """The stored decision log, or Unavailable when it is malformed (TM-8)."""
    if stored is None:
        return []
    if not isinstance(stored, list) or not all(
        isinstance(entry, dict) and set(entry) == _DECISION_KEYS for entry in stored
    ):
        raise Unavailable()
    return list(stored)


@contextmanager
def storage_operation() -> Iterator[None]:
    try:
        yield
    except (GoogleAPICallError, OSError):
        raise Unavailable() from None
    except ValueError as error:
        # A transaction that exhausts its retries under contention is wrapped
        # in ValueError by the client library. It is an outage, not a 500.
        if isinstance(error.__cause__, GoogleAPICallError):
            raise Unavailable() from None
        raise


class FirestoreAccounts:
    def __init__(self, client: firestore.Client) -> None:
        self.client = client

    def pending(self, uid: str) -> bool:
        with storage_operation():
            return (
                self.client.collection("account_deletions").document(uid).get().exists
            )

    def access_state(self, uid: str) -> AccessState:
        """Read on every protected request: there is no approval cache (ACC-7)."""
        with storage_operation():
            snapshot = self.client.collection(ACCESS).document(uid).get()
        if not snapshot.exists:
            return AccessState.MISSING
        return _stored_state(snapshot.to_dict())

    def request_access(self, profile: Profile, now: datetime) -> AccessState:
        """Create the account's one access request, or return its current state.

        The create shares a transaction with a read of the deletion marker, so a
        deletion confirmed in parallel can't be outlived by a new record (DAT-3).
        The transaction never reads the access record itself: racing requests
        would each lock the missing document and deadlock. Instead the create
        fails for every racer but one, and they report what the winner wrote.
        A denied account creates nothing.
        """
        state = self.access_state(profile.uid)
        if state is AccessState.MISSING:
            state = self._create_request(profile, now)
        if state is AccessState.DENIED:
            raise AccessDenied()
        return state

    def _create_request(self, profile: Profile, now: datetime) -> AccessState:
        ref = self.client.collection(ACCESS).document(profile.uid)
        marker = self.client.collection("account_deletions").document(profile.uid)

        @firestore.transactional
        def create_once(transaction: firestore.Transaction) -> AccessState:
            if marker.get(transaction=transaction).exists:
                raise DeletionPending()
            # Exactly the fields POLICY DAT-2 allows; nothing from the request.
            transaction.create(
                ref,
                {
                    "display_name": profile.display_name,
                    "email": profile.email,
                    "state": AccessState.PENDING.value,
                    "requested_at": now,
                    "decided_at": None,
                    "version": 1,
                },
            )
            return AccessState.PENDING

        with storage_operation():
            try:
                return create_once(self.client.transaction())
            except AlreadyExists:
                pass  # A racing request created the record first.
            except ValueError as error:
                # Retries ran out under contention. Read what the winner wrote.
                if not isinstance(error.__cause__, GoogleAPICallError):
                    raise
        state = self.access_state(profile.uid)
        if state is AccessState.MISSING:
            raise Unavailable()  # Nothing was written: an outage, never a guess.
        return state

    def list_access_requests(
        self, state: AccessState | None, limit: int, after: ListCursor | None
    ) -> AccessPage:
        """One page of the admin queue (#73, TM-10): newest request first, ties by UID.

        Reads ``limit + 1`` documents; the extra one only says another page exists. A
        malformed record is skipped and counted, never guessed at (TM-12).
        """
        query = self.client.collection(ACCESS).order_by(
            QUEUE_ORDER[0][0], direction=QUEUE_ORDER[0][1]
        )
        query = query.order_by(QUEUE_ORDER[1][0], direction=QUEUE_ORDER[1][1])
        if state is not None:
            query = query.where(
                filter=FieldFilter(QUEUE_FILTER_FIELD, "==", state.value)
            )
        if after is not None:
            # Values only: the cursor never names a document to read (TM-11).
            query = query.start_after(
                {"requested_at": after.requested_at, "__name__": after.uid}
            )
        with storage_operation():
            documents = list(query.limit(limit + 1).stream())
        window = documents[:limit]
        records: list[AccessRecord] = []
        for document in window:
            try:
                records.append(_listed_record(document.id, document.to_dict() or {}))
            except Unavailable:
                continue
        following = None
        if len(documents) > limit:
            if not records:
                # A full page with nothing readable leaves no place to resume: fail
                # closed rather than hide the rest of the queue.
                raise Unavailable()
            last = records[-1]
            following = ListCursor(requested_at=last.requested_at, uid=last.uid)
        return AccessPage(tuple(records), following, skipped=len(window) - len(records))

    def decide_access(
        self, uid: str, decision: Decision, version: int, admin_uid: str, now: datetime
    ) -> AccessRecord:
        """Apply one decision in one transaction that never creates a record (TM-5).

        The access record and the deletion marker are read together, so an erasure or a
        deletion request that lands in parallel wins: ``update`` fails on a missing
        document instead of writing the name and email back (DAT-3).
        """
        ref = self.client.collection(ACCESS).document(uid)
        marker = self.client.collection("account_deletions").document(uid)

        @firestore.transactional
        def decide_once(transaction: firestore.Transaction) -> AccessRecord:
            snapshot = ref.get(transaction=transaction)
            deleting = marker.get(transaction=transaction).exists
            if not snapshot.exists:
                raise RequestNotFound()
            data = snapshot.to_dict() or {}
            record = AccessRecord.from_stored(uid, data)
            entries = _decision_entries(data.get("decisions"))
            if deleting:
                raise DeletionPending()
            # Before the transition: a stale client's view of the state is stale too.
            if version != record.version:
                raise VersionConflict()
            state = next_state(record.state, decision)
            # `by` is the verified caller and `at` the server clock (TM-8).
            entries.append({"action": decision.value, "at": now, "by": admin_uid})
            # Never the name, email or requested_at (TM-5).
            transaction.update(
                ref,
                {
                    "state": state.value,
                    "decided_at": now,
                    "version": record.version + 1,
                    "decisions": entries[-MAX_DECISION_ENTRIES:],
                },
            )
            return replace(
                record, state=state, decided_at=now, version=record.version + 1
            )

        with storage_operation():
            return decide_once(self.client.transaction())

    def scores(self, uid: str) -> list[dict[str, object]]:
        with storage_operation():
            # There is deliberately no caller-supplied owner or collection path.
            # Newest first, so the cap keeps the most recent records (REP-5).
            newest = (
                self.client.collection("students")
                .document(uid)
                .collection("scores")
                .order_by("completed_at", direction=firestore.Query.DESCENDING)
                .limit(100)
            )
            return [{**(doc.to_dict() or {}), "record_id": doc.id} for doc in newest.stream()]

    def request_deletion(self, uid: str, now: datetime) -> DeletionRequest:
        ref = self.client.collection("account_deletions").document(uid)

        @firestore.transactional
        def create_once(transaction: firestore.Transaction) -> DeletionRequest:
            existing = ref.get(transaction=transaction)
            if existing.exists:
                data = existing.to_dict() or {}
                if not isinstance(data.get("requested_at"), datetime):
                    raise Unavailable()
                return DeletionRequest(uid, data["requested_at"])
            transaction.create(
                ref,
                {
                    "requested_at": now,
                    "deadline": now + timedelta(days=30),
                    "state": "pending",
                    "next_attempt_at": now,
                },
            )
            return DeletionRequest(uid, now)

        with storage_operation():
            return create_once(self.client.transaction())

    def due_deletions(self, now: datetime) -> list[DeletionRequest]:
        with storage_operation():
            # Purge completed denial markers only after all old ID tokens expire.
            expired = (
                self.client.collection("account_deletions")
                .where(filter=FieldFilter("purge_after", "<=", now))
                .limit(100)
                .stream()
            )
            for doc in expired:
                # Never lift the denial of an account that has not been erased (#104).
                if (doc.to_dict() or {}).get("state") == "completed":
                    doc.reference.delete()
            pending = (
                self.client.collection("account_deletions")
                .where(filter=FieldFilter("next_attempt_at", "<=", now))
                .order_by("next_attempt_at")
                .limit(100)
                .stream()
            )
            return [
                DeletionRequest(doc.id, (doc.to_dict() or {})["requested_at"])
                for doc in pending
            ]

    def erase_student_data(self, uid: str) -> None:
        """Delete everything the server keeps for one owner (POLICY DAT-3).

        That is the scores, the student document and the access record, which
        holds the name and email. A new per-owner collection must be added here.
        """
        with storage_operation():
            scores = (
                self.client.collection("students").document(uid).collection("scores")
            )
            while docs := list(scores.limit(400).stream()):
                batch = self.client.batch()
                for doc in docs:
                    batch.delete(doc.reference)
                batch.commit()
            self.client.collection("students").document(uid).delete()
            self.client.collection(ACCESS).document(uid).delete()

    def complete_deletion(self, uid: str, now: datetime) -> None:
        with storage_operation():
            self.client.collection("account_deletions").document(uid).update(
                {
                    "state": "completed",
                    "purge_after": now + timedelta(hours=2),
                    "next_attempt_at": firestore.DELETE_FIELD,
                }
            )

    def retry_deletion(self, uid: str, now: datetime) -> None:
        with storage_operation():
            self.client.collection("account_deletions").document(uid).update(
                {"next_attempt_at": now + timedelta(hours=1)}
            )
