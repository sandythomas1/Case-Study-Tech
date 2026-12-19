"""Real Firestore adapter integration. Never connects to a live project."""

import os
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from google.auth.credentials import AnonymousCredentials
from google.cloud import firestore

from cst_accounts.store import FirestoreAccounts

pytestmark = pytest.mark.skipif(
    not os.getenv("FIRESTORE_EMULATOR_HOST"), reason="Firestore emulator required"
)


def stored_record(scenario_id, completed_at=None):
    """A synthetic score record as #40's grading writer stores it."""
    return {
        "scenario_id": scenario_id,
        "completed_at": completed_at or firestore.SERVER_TIMESTAMP,
        "overall": {"value": 4.0, "display": "4.0"},
        "categories": [{"id": f"category_{n}", "level": 4} for n in "abcdef"],
        "provenance": None,
    }


@pytest.fixture
def store():
    assert os.environ["FIRESTORE_EMULATOR_HOST"] in {"127.0.0.1:8085", "localhost:8085"}
    client = firestore.Client(
        project="demo-casestudy-tech", credentials=AnonymousCredentials()
    )
    yield FirestoreAccounts(client)
    client.close()


def test_request_is_idempotent_and_keeps_original_deadline(store):
    # A fresh uid, so a rerun against a long-lived emulator finds no old marker.
    uid = f"delete-test-{uuid4().hex}"
    now = datetime.now(UTC)
    first = store.request_deletion(uid, now)
    second = store.request_deletion(uid, now + timedelta(days=1))
    assert second.requested_at == first.requested_at
    assert second.deadline == now + timedelta(days=30)
    assert store.pending(uid)


def test_erasing_scores_does_not_touch_another_student(store):
    for uid in ["delete-test-a", "delete-test-b"]:
        store.client.collection("students").document(uid).collection("scores").document(
            "one"
        ).set(stored_record("routine_intake"))
    store.erase_student_data("delete-test-a")
    assert store.scores("delete-test-a") == []
    assert [record["record_id"] for record in store.scores("delete-test-b")] == ["one"]


def test_completed_denial_marker_survives_token_lifetime_then_is_purged(store):
    now = datetime.now(UTC)
    store.request_deletion("delete-test-completed", now)
    store.complete_deletion("delete-test-completed", now)
    assert store.pending("delete-test-completed")
    assert all(
        item.uid != "delete-test-completed"
        for item in store.due_deletions(now + timedelta(hours=1))
    )
    assert store.pending("delete-test-completed")
    store.due_deletions(now + timedelta(hours=3))
    assert not store.pending("delete-test-completed")


def test_a_marker_that_is_not_completed_is_never_purged(store):
    # A marker with a purge time but no finished erasure must keep refusing the account (#104).
    now = datetime.now(UTC)
    uid = f"delete-test-{uuid4().hex}"
    store.request_deletion(uid, now)
    marker = store.client.collection("account_deletions").document(uid)
    marker.update({"purge_after": now - timedelta(hours=1)})
    store.due_deletions(now)
    assert store.pending(uid)


def test_retry_moves_failed_request_out_of_current_page_without_changing_deadline(
    store,
):
    now = datetime.now(UTC)
    original = store.request_deletion("retry-test", now)
    store.retry_deletion("retry-test", now)
    assert all(item.uid != "retry-test" for item in store.due_deletions(now))
    retried = [
        item
        for item in store.due_deletions(now + timedelta(hours=1))
        if item.uid == "retry-test"
    ]
    assert len(retried) == 1
    assert retried[0].deadline == original.deadline


def test_http_authorization_with_real_firestore_store_blocks_cross_owner_access(store):
    from unittest.mock import Mock, patch

    from fastapi.testclient import TestClient

    from cst_accounts.api import create_app
    from cst_accounts.firebase import FirebaseIdentity

    for uid, scenario in [("http-a", "routine_intake"), ("http-b", "resistant_client")]:
        store.client.collection("students").document(uid).collection("scores").document(
            "one"
        ).set(stored_record(scenario))
        # Synthetic pre-approved test accounts (POLICY ACC-9).
        store.client.collection("access").document(uid).set({"state": "approved"})
    provider = FirebaseIdentity(Mock(), "test-project-key", "https://example.invalid")
    with (
        patch(
            "cst_accounts.firebase.auth.verify_id_token",
            return_value={
                "uid": "http-a",
                "firebase": {"sign_in_provider": "google.com"},
            },
        ),
        TestClient(create_app(provider, store)) as client,
    ):
        headers = {"Authorization": "Bearer verified-by-sdk-boundary"}
        result = client.get("/v1/scores", headers=headers)
        assert result.status_code == 200
        [entry] = result.json()["entries"]
        assert entry["record_id"] == "one"
        assert entry["scenario_id"] == "routine_intake"
        assert (
            client.get("/v1/scores?student_id=http-b", headers=headers).status_code
            == 400
        )
        assert (
            client.get("/v1/students/http-b/scores", headers=headers).status_code == 404
        )


# Owner approval gate (#72) against the real Firestore adapter.


def synthetic_profile(prefix):
    from uuid import uuid4

    from cst_accounts.domain import Profile

    uid = f"{prefix}-{uuid4().hex[:12]}"
    return Profile(
        uid=uid, display_name="Synthetic Student", email=f"{uid}@test.invalid"
    )


def test_a_first_access_request_creates_one_pending_record(store):
    from cst_accounts.domain import AccessState

    profile = synthetic_profile("access-first")
    now = datetime.now(UTC)
    assert store.access_state(profile.uid) is AccessState.MISSING

    assert store.request_access(profile, now) is AccessState.PENDING

    record = store.client.collection("access").document(profile.uid).get().to_dict()
    assert record == {
        "display_name": "Synthetic Student",
        "email": f"{profile.uid}@test.invalid",
        "state": "pending",
        "requested_at": record["requested_at"],
        "decided_at": None,
        "version": 1,
    }
    assert abs(record["requested_at"] - now) < timedelta(seconds=1)
    assert store.access_state(profile.uid) is AccessState.PENDING


def test_a_repeated_access_request_keeps_the_original_record(store):
    from cst_accounts.domain import AccessState

    profile = synthetic_profile("access-repeat")
    first = datetime.now(UTC)
    store.request_access(profile, first)
    assert (
        store.request_access(profile, first + timedelta(days=1)) is AccessState.PENDING
    )
    record = store.client.collection("access").document(profile.uid).get().to_dict()
    assert abs(record["requested_at"] - first) < timedelta(seconds=1)
    assert record["version"] == 1


def test_concurrent_access_requests_leave_exactly_one_record(store):
    from concurrent.futures import ThreadPoolExecutor

    from cst_accounts.domain import AccessState

    # A fresh uid every run, so the race really happens on a long-lived emulator.
    profile = synthetic_profile(f"access-race-{uuid4().hex}")
    now = datetime.now(UTC)
    with ThreadPoolExecutor(max_workers=8) as pool:
        results = list(
            pool.map(lambda _: store.request_access(profile, now), range(16))
        )
    assert set(results) == {AccessState.PENDING}
    matching = [
        doc.id
        for doc in store.client.collection("access").stream()
        if doc.id == profile.uid
    ]
    assert matching == [profile.uid]
    record = store.client.collection("access").document(profile.uid).get().to_dict()
    assert record["version"] == 1


def test_a_denied_account_request_is_rejected_and_changes_nothing(store):
    from cst_accounts.domain import AccessDenied, AccessState

    profile = synthetic_profile("access-denied")
    ref = store.client.collection("access").document(profile.uid)
    ref.set({"state": "denied", "version": 3})

    with pytest.raises(AccessDenied):
        store.request_access(profile, datetime.now(UTC))

    assert ref.get().to_dict() == {"state": "denied", "version": 3}
    assert store.access_state(profile.uid) is AccessState.DENIED


@pytest.mark.parametrize(
    "record",
    [{}, {"state": "APPROVED"}, {"state": "revoked"}, {"state": None}, {"state": 1}],
)
def test_a_malformed_access_record_fails_closed(store, record):
    from cst_accounts.domain import Unavailable

    profile = synthetic_profile("access-malformed")
    store.client.collection("access").document(profile.uid).set(record)
    with pytest.raises(Unavailable):
        store.access_state(profile.uid)
    with pytest.raises(Unavailable):
        store.request_access(profile, datetime.now(UTC))


def test_deletion_cleanup_removes_the_access_record_with_the_scores(store):
    from cst_accounts.domain import AccessState

    gone, kept = synthetic_profile("erase-gone"), synthetic_profile("erase-kept")
    for profile in (gone, kept):
        store.request_access(profile, datetime.now(UTC))
        store.client.collection("students").document(profile.uid).collection(
            "scores"
        ).document("one").set(stored_record("routine_intake"))

    store.erase_student_data(gone.uid)

    assert not store.client.collection("access").document(gone.uid).get().exists
    assert store.scores(gone.uid) == []
    assert store.access_state(gone.uid) is AccessState.MISSING
    assert store.access_state(kept.uid) is AccessState.PENDING
    assert len(store.scores(kept.uid)) == 1


def test_the_http_guard_with_the_real_store_follows_the_access_record(store):
    from unittest.mock import Mock, patch

    from fastapi.testclient import TestClient

    from cst_accounts.api import create_app
    from cst_accounts.firebase import FirebaseIdentity

    profile = synthetic_profile("http-gate")
    store.client.collection("students").document(profile.uid).collection(
        "scores"
    ).document("one").set(stored_record("routine_intake"))
    provider = FirebaseIdentity(Mock(), "test-project-key", "https://example.invalid")
    claims = {
        "uid": profile.uid,
        "firebase": {"sign_in_provider": "google.com"},
        "name": profile.display_name,
        "email": profile.email,
        "email_verified": True,
    }
    headers = {"Authorization": "Bearer verified-by-sdk-boundary"}
    with (
        patch("cst_accounts.firebase.auth.verify_id_token", return_value=claims),
        TestClient(create_app(provider, store)) as client,
    ):
        assert client.get("/v1/scores", headers=headers).status_code == 403
        assert client.post("/v1/access/request", headers=headers).json() == {
            "state": "pending"
        }
        assert client.get("/v1/scores", headers=headers).status_code == 403
        ref = store.client.collection("access").document(profile.uid)
        ref.update({"state": "approved", "decided_at": datetime.now(UTC), "version": 2})
        assert client.get("/v1/scores", headers=headers).status_code == 200
        ref.update({"state": "denied", "version": 3})
        assert client.get("/v1/scores", headers=headers).status_code == 403
        assert client.get("/v1/access", headers=headers).json() == {"state": "denied"}


def test_a_deletion_marker_blocks_the_create_inside_the_transaction(store):
    # DAT-3: the API's eligibility check ran first; the marker landed after it.
    from cst_accounts.domain import DeletionPending

    profile = synthetic_profile("access-deleting")
    store.request_deletion(profile.uid, datetime.now(UTC))
    with pytest.raises(DeletionPending):
        store.request_access(profile, datetime.now(UTC))
    assert not store.client.collection("access").document(profile.uid).get().exists


# #73: admin decisions and the queue against the real transaction and query.


def emulator_client():
    assert os.environ["FIRESTORE_EMULATOR_HOST"] in {"127.0.0.1:8085", "localhost:8085"}
    return firestore.Client(
        project="demo-casestudy-tech", credentials=AnonymousCredentials()
    )


def seed_access(client, state, requested_at, *, version=1, uid=None):
    """A synthetic access record as #72 creates it, in a given state (synthetic data only)."""
    uid = uid or f"admin-{uuid4().hex}"
    client.collection("access").document(uid).set(
        {
            "display_name": "Synthetic Student",
            "email": f"{uid}@test.invalid",
            "state": state,
            "requested_at": requested_at,
            "decided_at": None,
            "version": version,
        }
    )
    return uid


def access_doc(store, uid):
    return store.client.collection("access").document(uid).get()


ADMIN = "admin-owner"


def test_a_valid_decision_updates_state_time_version_and_log_only(store):
    from cst_accounts.domain import AccessState, Decision

    uid = seed_access(store.client, "pending", datetime.now(UTC) - timedelta(hours=1))
    before = access_doc(store, uid).to_dict()
    now = datetime.now(UTC)

    result = store.decide_access(uid, Decision.APPROVE, 1, ADMIN, now)

    assert (result.state, result.version) == (AccessState.APPROVED, 2)
    after = access_doc(store, uid).to_dict()
    assert after["state"] == "approved"
    assert after["version"] == 2
    assert abs(after["decided_at"] - now) < timedelta(milliseconds=1)
    # The name, email and request time are never rewritten (TM-5).
    for unchanged in ("display_name", "email", "requested_at"):
        assert after[unchanged] == before[unchanged]
    [entry] = after["decisions"]
    assert set(entry) == {"action", "at", "by"}
    assert (entry["action"], entry["by"]) == ("approve", ADMIN)
    assert store.access_state(uid) is AccessState.APPROVED


def test_an_invalid_transition_through_the_transaction_changes_nothing(store):
    from cst_accounts.domain import Decision, InvalidTransition

    uid = seed_access(store.client, "pending", datetime.now(UTC))
    before = access_doc(store, uid)

    with pytest.raises(InvalidTransition):
        store.decide_access(uid, Decision.REVOKE, 1, ADMIN, datetime.now(UTC))

    after = access_doc(store, uid)
    assert after.to_dict() == before.to_dict()
    assert after.update_time == before.update_time


def test_a_stale_version_is_a_conflict_and_the_record_is_unchanged(store):
    from cst_accounts.domain import Decision, VersionConflict

    uid = seed_access(store.client, "pending", datetime.now(UTC), version=3)
    before = access_doc(store, uid)

    for stale in (1, 2, 4):
        with pytest.raises(VersionConflict):
            store.decide_access(uid, Decision.APPROVE, stale, ADMIN, datetime.now(UTC))

    after = access_doc(store, uid)
    assert after.to_dict() == before.to_dict()
    assert after.update_time == before.update_time


def test_concurrent_decisions_with_one_version_let_exactly_one_win(store):
    from concurrent.futures import ThreadPoolExecutor

    from cst_accounts.domain import Decision, Unavailable, VersionConflict

    uid = seed_access(store.client, "pending", datetime.now(UTC))
    decisions = [Decision.APPROVE, Decision.DENY] * 4

    def attempt(decision):
        try:
            return store.decide_access(uid, decision, 1, ADMIN, datetime.now(UTC))
        except (VersionConflict, Unavailable) as error:
            return type(error).__name__

    with ThreadPoolExecutor(max_workers=8) as pool:
        results = list(pool.map(attempt, decisions))

    winners = [result for result in results if not isinstance(result, str)]
    assert len(winners) == 1
    assert {result for result in results if isinstance(result, str)} <= {
        "VersionConflict",
        "Unavailable",
    }
    stored = access_doc(store, uid).to_dict()
    assert stored["version"] == 2
    assert len(stored["decisions"]) == 1
    assert stored["state"] == winners[0].state.value


def test_the_decision_log_keeps_the_twenty_newest_entries(store):
    from cst_accounts.domain import Decision

    uid = seed_access(store.client, "pending", datetime.now(UTC))
    start = datetime.now(UTC)
    store.decide_access(uid, Decision.APPROVE, 1, ADMIN, start)
    # 24 more: revoke, re-approve, revoke, ... (25 decisions in all).
    for n in range(2, 26):
        action = Decision.REVOKE if n % 2 == 0 else Decision.APPROVE
        store.decide_access(uid, action, n, ADMIN, start + timedelta(seconds=n))

    stored = access_doc(store, uid).to_dict()
    assert stored["version"] == 26
    entries = stored["decisions"]
    assert len(entries) == 20
    assert all(set(entry) == {"action", "at", "by"} for entry in entries)
    assert all(entry["by"] == ADMIN for entry in entries)
    # Oldest trimmed: the entries are decisions 6..25, oldest first.
    assert [entry["at"] for entry in entries] == [
        start + timedelta(seconds=n) for n in range(6, 26)
    ]
    assert entries[-1]["action"] == "approve"
    assert store.access_state(uid).value == "approved"


def test_a_decision_after_erasure_is_not_found_and_recreates_nothing(store):
    from cst_accounts.domain import Decision, RequestNotFound

    uid = seed_access(store.client, "approved", datetime.now(UTC), version=2)
    store.erase_student_data(uid)

    with pytest.raises(RequestNotFound):
        store.decide_access(uid, Decision.REVOKE, 2, ADMIN, datetime.now(UTC))

    assert not access_doc(store, uid).exists


def test_a_decision_on_an_account_being_deleted_is_refused_with_no_change(store):
    from cst_accounts.domain import Decision, DeletionPending

    uid = seed_access(store.client, "pending", datetime.now(UTC))
    store.request_deletion(uid, datetime.now(UTC))
    before = access_doc(store, uid)

    with pytest.raises(DeletionPending):
        store.decide_access(uid, Decision.APPROVE, 1, ADMIN, datetime.now(UTC))

    after = access_doc(store, uid)
    assert after.to_dict() == before.to_dict()
    assert after.update_time == before.update_time


@pytest.mark.parametrize(
    "record",
    [
        {"state": "approved"},  # a hand-made legacy record
        {"state": "pending", "requested_at": "2026-12-01", "version": 1},
        {"state": "pending", "version": "1"},
    ],
)
def test_a_decision_on_a_malformed_record_fails_closed(store, record):
    from cst_accounts.domain import Decision, Unavailable

    uid = f"admin-malformed-{uuid4().hex}"
    ref = store.client.collection("access").document(uid)
    ref.set(record)
    with pytest.raises(Unavailable):
        store.decide_access(uid, Decision.APPROVE, 1, ADMIN, datetime.now(UTC))
    assert ref.get().to_dict() == record


def test_erasure_removes_the_record_together_with_its_decisions(store):
    from cst_accounts.domain import AccessState, Decision

    uid = seed_access(store.client, "pending", datetime.now(UTC))
    store.decide_access(uid, Decision.APPROVE, 1, ADMIN, datetime.now(UTC))
    store.decide_access(uid, Decision.REVOKE, 2, ADMIN, datetime.now(UTC))
    assert len(access_doc(store, uid).to_dict()["decisions"]) == 2

    store.erase_student_data(uid)

    assert not access_doc(store, uid).exists
    assert store.access_state(uid) is AccessState.MISSING


def test_a_revoke_keeps_the_students_scores(store):
    from cst_accounts.domain import AccessState, Decision

    uid = seed_access(store.client, "approved", datetime.now(UTC), version=2)
    store.client.collection("students").document(uid).collection("scores").document(
        "one"
    ).set(stored_record("routine_intake"))

    store.decide_access(uid, Decision.REVOKE, 2, ADMIN, datetime.now(UTC))

    assert store.access_state(uid) is AccessState.DENIED
    assert [record["record_id"] for record in store.scores(uid)] == ["one"]


def all_pages(store, state, limit):
    from cst_accounts.domain import AccessState

    filter_state = None if state == "all" else AccessState(state)
    pages, after = [], None
    while True:
        page = store.list_access_requests(filter_state, limit, after)
        assert len(page.records) <= limit
        pages.append(page)
        if page.next is None:
            return pages
        after = page.next


@pytest.fixture(scope="module")
def seeded_queue():
    """60 synthetic records across the three states, one shared time per state for a tie."""
    client = emulator_client()
    base = datetime.now(UTC) - timedelta(days=1)
    run = uuid4().hex[:8]
    seeded = {}
    for n in range(60):
        state = ("pending", "approved", "denied")[n % 3]
        # Records 0, 3 and 6 share one time (pending ties); so do 1 and 4 (approved).
        if n in {0, 3, 6}:
            at = base
        elif n in {1, 4}:
            at = base - timedelta(seconds=1)
        else:
            at = base - timedelta(minutes=n)
        uid = seed_access(client, state, at, uid=f"queue-{run}-{n:02d}")
        seeded[uid] = (state, at)
    yield seeded
    client.close()


@pytest.mark.parametrize("state", ["pending", "approved", "denied", "all"])
def test_paging_is_newest_first_tied_by_uid_with_no_gap_or_duplicate(
    store, seeded_queue, state
):
    pages = all_pages(store, state, limit=7)
    listed = [record for page in pages for record in page.records]
    keys = [(record.requested_at, record.uid) for record in listed]

    # The whole queue, including other tests' records, is in strict newest-first order.
    assert keys == sorted(keys, reverse=True)
    assert len(set(keys)) == len(keys)
    if state != "all":
        assert {record.state.value for record in listed} == {state}
    mine = [record.uid for record in listed if record.uid in seeded_queue]
    expected = sorted(
        (uid for uid, (s, _) in seeded_queue.items() if state in {"all", s}),
        key=lambda uid: (seeded_queue[uid][1], uid),
        reverse=True,
    )
    assert mine == expected
    # Each tie (records 0, 3, 6 and records 1, 4) is broken by UID, descending.
    for tie in ({0, 3, 6}, {1, 4}):
        tied = [uid for uid in mine if int(uid[-2:]) in tie]
        assert tied == sorted(tied, reverse=True)
        if state == "all":
            assert len(tied) == len(tie)


def test_history_reads_newest_first_and_skips_a_malformed_record(store):
    from pydantic import ValidationError

    from cst_accounts.domain import HistoryEntry, history_document

    uid = f"history-{uuid4().hex}"
    scores = store.client.collection("students").document(uid).collection("scores")
    now = datetime.now(UTC)
    scores.document("older").set(stored_record("routine_intake", now - timedelta(days=2)))
    scores.document("newer").set(stored_record("resistant_client", now - timedelta(days=1)))
    scores.document("broken").set({"scenario_id": "routine_intake", "completed_at": now,
                                   "overall": 3.5})
    records = store.scores(uid)
    assert [record["record_id"] for record in records] == ["broken", "newer", "older"]
    entries = []
    for record in records:
        try:
            entries.append(HistoryEntry.model_validate(record))
        except ValidationError:
            continue
    shown = history_document(entries)["entries"]
    assert isinstance(shown, list)
    assert [entry["record_id"] for entry in shown] == ["newer", "older"]
