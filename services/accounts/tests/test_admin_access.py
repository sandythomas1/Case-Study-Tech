"""Admin access decisions (#73) through the real HTTP router (POLICY ACC-6..ACC-8, DAT-7).

The store and identity provider are the in-memory fakes from test_accounts.py. The real
Firestore transaction and query are covered in test_store_emulator.py. Synthetic data only.
"""

import base64
import json
import re
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from test_accounts import FakeAuth, FakeStore, access_meta

from cst_accounts.api import create_app

ADMIN_UID = "admin-owner"
LIST = "/v1/admin/access-requests"
DECIDE = "/v1/admin/access-decisions"
NOT_AUTHORIZED = {"detail": "not_authorized"}
INVALID = {"detail": "Invalid request."}


def headers(uid):
    return {"Authorization": f"Bearer {uid}"}


ADMIN = headers(ADMIN_UID)


class SpyStore:
    """Records every store method a request calls, then delegates to the fake."""

    def __init__(self, inner):
        self.inner = inner
        self.calls = []

    def __getattr__(self, name):
        attribute = getattr(self.inner, name)
        if not callable(attribute):
            return attribute

        def spy(*args, **kwargs):
            self.calls.append(name)
            return attribute(*args, **kwargs)

        return spy


T0 = datetime(2026, 12, 1, 9, 0, tzinfo=UTC)


def add_record(store, uid, state, requested_at, *, version=1):
    store.access[uid] = state
    store.access_meta[uid] = access_meta(uid, requested_at, version=version)


def seeded_store():
    """student-a and student-b (approved, version 2) plus pending and denied requests."""
    store = FakeStore()
    add_record(store, "student-p1", "pending", T0 + timedelta(hours=3))
    add_record(store, "student-p2", "pending", T0 + timedelta(hours=2))
    add_record(store, "student-d1", "denied", T0 + timedelta(hours=1), version=2)
    return store


@pytest.fixture
def setup():
    auth, store = FakeAuth(), seeded_store()
    spy = SpyStore(store)
    with TestClient(create_app(auth, spy, admin_uid=ADMIN_UID)) as client:
        yield client, store, spy


def decide(client, uid, action, version, caller=ADMIN, **extra):
    return client.post(
        DECIDE, headers=caller, json={"uid": uid, "action": action, "version": version, **extra}
    )


def snapshot(store, uid):
    return store.access.get(uid), json.dumps(store.access_meta.get(uid), default=str)


# AC1: only the configured admin can list or decide


def test_the_admin_can_list_and_decide(setup):
    client, store, _ = setup

    listed = client.get(LIST, headers=ADMIN)
    decided = decide(client, "student-p1", "approve", 1)

    assert listed.status_code == 200
    assert [item["uid"] for item in listed.json()["requests"]] == [
        "student-p1",
        "student-p2",
    ]
    assert decided.status_code == 200
    assert store.access["student-p1"] == "approved"


def queue_deletion(store, uid):
    store.request_deletion(uid, datetime.now(UTC))


NON_ADMIN_CALLERS = ["approved", "pending", "missing", "deletion_pending"]


def prepare_caller(store, kind):
    """The token UID for a non-admin caller of the given kind."""
    if kind == "approved":
        return "student-a"
    if kind == "pending":
        add_record(store, "student-new", "pending", T0)
        return "student-new"
    if kind == "deletion_pending":
        queue_deletion(store, "student-b")
        return "student-b"
    return "student-new"  # never requested access


def non_admin_requests(caller):
    """Every list query and decision a non-admin might try: existing, unknown and malformed
    targets, valid and stale versions, every filter, a bad limit and cursors."""
    requests: list[tuple[str, str, object]] = [
        ("GET", f"{LIST}{query}", None)
        for query in [
            "",
            "?state=pending",
            "?state=approved",
            "?state=denied",
            "?state=all",
            "?limit=0",
            "?limit=abc",
            "?cursor=not-a-cursor",
            f"?cursor={'A' * 600}",
            "?admin=true",
            "?unknown=1",
        ]
    ]
    for uid in ["student-p1", "student-a", "no-such-student", "../access/x", "a/b", ""]:
        for version in [1, 2, 99, 0, "1"]:
            requests.append(
                ("POST", DECIDE, {"uid": uid, "action": "approve", "version": version})
            )
    requests += [
        ("POST", DECIDE, {"uid": "student-p1", "action": "revoke", "version": 1}),
        ("POST", DECIDE, {}),
        ("POST", DECIDE, None),
    ]
    return [(method, path, body, headers(caller)) for method, path, body in requests]


@pytest.mark.parametrize("kind", NON_ADMIN_CALLERS)
def test_every_non_admin_gets_one_byte_identical_403_with_no_store_call(setup, kind):
    client, store, spy = setup
    caller = prepare_caller(store, kind)
    before = {uid: snapshot(store, uid) for uid in store.access}
    spy.calls.clear()

    answers = set()
    for method, path, body, caller_headers in non_admin_requests(caller):
        response = client.request(method, path, headers=caller_headers, json=body)
        answers.add((response.status_code, response.content))
        assert response.json() == NOT_AUTHORIZED, (method, path, body)

    assert answers == {(403, b'{"detail":"not_authorized"}')}
    # TM-3: the UID comparison runs before any lookup, even the deletion marker.
    assert spy.calls == []
    assert {uid: snapshot(store, uid) for uid in store.access} == before


@pytest.mark.parametrize(
    "forged",
    [
        {"admin": True},
        {"is_admin": True},
        {"role": "admin"},
        {"admin_uid": ADMIN_UID},
        {"by": ADMIN_UID},
    ],
)
def test_a_forged_admin_field_in_the_body_grants_nothing(setup, forged):
    client, store, spy = setup
    response = decide(client, "student-p1", "approve", 1, caller=headers("student-a"), **forged)
    assert response.status_code == 403
    assert response.json() == NOT_AUTHORIZED
    assert spy.calls == []
    assert store.access["student-p1"] == "pending"


@pytest.mark.parametrize(
    "forged",
    [
        {"X-Apigateway-Api-Userinfo": ADMIN_UID},
        {"X-Apigateway-Api-Userinfo": base64.urlsafe_b64encode(
            json.dumps({"sub": ADMIN_UID, "user_id": ADMIN_UID}).encode()
        ).decode()},
        {"X-Admin": "true"},
        {"X-Uid": ADMIN_UID},
    ],
)
def test_a_forged_admin_header_or_query_grants_nothing(setup, forged):
    client, store, spy = setup
    caller = {**headers("student-a"), **forged}
    for response in (
        client.get(LIST, headers=caller),
        client.get(f"{LIST}?admin=true", headers=caller),
        decide(client, "student-p1", "approve", 1, caller=caller),
        client.post(
            f"{DECIDE}?admin=true",
            headers=caller,
            json={"uid": "student-p1", "action": "approve", "version": 1},
        ),
    ):
        assert response.status_code == 403
        assert response.json() == NOT_AUTHORIZED
    assert spy.calls == []
    assert store.access["student-p1"] == "pending"


def test_an_admin_flag_on_the_callers_own_access_record_grants_nothing(setup):
    client, store, spy = setup
    store.access_meta["student-a"]["admin"] = True
    store.access_meta["student-a"]["role"] = "admin"
    assert client.get(LIST, headers=headers("student-a")).json() == NOT_AUTHORIZED
    assert decide(client, "student-p1", "approve", 1, caller=headers("student-a")).json() == (
        NOT_AUTHORIZED
    )
    assert spy.calls == []


def test_a_custom_admin_claim_or_the_owners_email_in_the_token_grants_nothing():
    # The real token verifier, with the SDK patched, as in the emulator tests.
    from unittest.mock import Mock, patch

    from cst_accounts.firebase import FirebaseIdentity

    store = SpyStore(seeded_store())
    provider = FirebaseIdentity(Mock(), "test-project-key", "https://example.invalid")
    claims = {
        "uid": "student-a",
        "admin": True,
        "role": "admin",
        "is_admin": True,
        "email": f"{ADMIN_UID}@test.invalid",
        "email_verified": True,
        "firebase": {"sign_in_provider": "google.com"},
    }
    with (
        patch("cst_accounts.firebase.auth.verify_id_token", return_value=claims),
        TestClient(create_app(provider, store, admin_uid=ADMIN_UID)) as client,
    ):
        token = {"Authorization": "Bearer verified-by-sdk-boundary"}
        assert client.get(LIST, headers=token).json() == NOT_AUTHORIZED
        assert decide(client, "student-p1", "approve", 1, caller=token).json() == (
            NOT_AUTHORIZED
        )
    assert store.calls == []


@pytest.mark.parametrize("admin_uid", [None, "", "  ", "\t\n"])
def test_with_no_admin_configured_everyone_is_refused(admin_uid):
    store = SpyStore(seeded_store())
    with TestClient(create_app(FakeAuth(), store, admin_uid=admin_uid)) as client:
        for caller in (ADMIN_UID, "student-a", "student-new"):
            assert client.get(LIST, headers=headers(caller)).json() == NOT_AUTHORIZED
            response = decide(client, "student-p1", "approve", 1, caller=headers(caller))
            assert response.status_code == 403
            assert response.json() == NOT_AUTHORIZED
        # Student routes are unaffected (TM-2).
        assert client.get("/v1/scores", headers=headers("student-a")).status_code == 200
    assert "list_access_requests" not in store.calls
    assert "decide_access" not in store.calls


class AnyTokenAuth(FakeAuth):
    """Verifies any token as its own UID, so only the admin comparison can refuse it."""

    def verify(self, token):
        from cst_accounts.domain import Student

        return Student(uid=token)


@pytest.mark.parametrize(
    "near", ["Admin-owner", "ADMIN-OWNER", "admin-owne", "admin-owner2", "admin-owner_"]
)
def test_the_uid_comparison_is_exact(near):
    store = SpyStore(seeded_store())
    with TestClient(create_app(AnyTokenAuth(), store, admin_uid=ADMIN_UID)) as client:
        assert client.get(LIST, headers=headers(near)).json() == NOT_AUTHORIZED
        assert client.get(LIST, headers=ADMIN).status_code == 200
    assert store.calls.count("list_access_requests") == 1


def test_a_missing_or_invalid_token_is_still_401(setup):
    client, _, spy = setup
    for caller in ({}, headers("forged"), {"Authorization": "Basic admin-owner"}):
        assert client.get(LIST, headers=caller).status_code == 401
        assert decide(client, "student-p1", "approve", 1, caller=caller).status_code == 401
    assert spy.calls == []


@pytest.mark.parametrize("caller", [ADMIN_UID, "student-a", "student-new"])
def test_malformed_json_is_400_for_everyone(setup, caller):
    # The body is parsed before any dependency runs. The outcome depends on no stored
    # data, so it is not an existence oracle (plan: API Contract).
    client, _, spy = setup
    response = client.post(
        DECIDE,
        headers={**headers(caller), "Content-Type": "application/json"},
        content=b'{"uid": "student-p1", ',
    )
    assert response.status_code == 400
    assert response.json() == INVALID
    assert spy.calls == []


def test_a_forged_by_from_the_admin_is_rejected_and_the_entry_names_the_caller(setup):
    client, store, _ = setup
    forged = decide(client, "student-p1", "approve", 1, by="someone-else")
    assert forged.status_code == 400
    assert store.access["student-p1"] == "pending"

    assert decide(client, "student-p1", "approve", 1).status_code == 200
    [entry] = store.access_meta["student-p1"]["decisions"]
    assert entry["by"] == ADMIN_UID
    assert entry["action"] == "approve"


def test_the_admin_needs_no_access_record_and_is_not_a_student(setup):
    # Owner decision E1: a separate admin guard. The admin has no access record, and
    # admin is not student approval (ACC-7).
    client, store, _ = setup
    assert ADMIN_UID not in store.access
    assert client.get(LIST, headers=ADMIN).status_code == 200
    response = client.get("/v1/scores", headers=ADMIN)
    assert response.status_code == 403
    assert response.json() == {"detail": "access_not_approved"}


@pytest.mark.parametrize("route", ["list", "decide"])
def test_an_admin_whose_deletion_is_pending_is_refused(setup, route):
    client, store, _ = setup
    queue_deletion(store, ADMIN_UID)
    response = (
        client.get(LIST, headers=ADMIN)
        if route == "list"
        else decide(client, "student-p1", "approve", 1)
    )
    assert response.status_code == 403
    assert response.json() == {"detail": "account_deletion_pending"}
    assert store.access["student-p1"] == "pending"


# AC2: valid transitions succeed, invalid ones are rejected


@pytest.mark.parametrize(
    ("uid", "action", "version", "new_state"),
    [
        ("student-p1", "approve", 1, "approved"),
        ("student-p1", "deny", 1, "denied"),
        ("student-a", "revoke", 2, "denied"),
        ("student-d1", "approve", 2, "approved"),  # re-approve
    ],
)
def test_each_valid_decision_succeeds(setup, uid, action, version, new_state):
    client, store, _ = setup
    before = len(store.access_meta[uid]["decisions"])

    response = decide(client, uid, action, version)

    assert response.status_code == 200
    body = response.json()
    assert set(body) == {"uid", "state", "version", "decided_at"}
    assert (body["uid"], body["state"], body["version"]) == (uid, new_state, version + 1)
    assert body["decided_at"].endswith("Z")
    assert store.access[uid] == new_state
    meta = store.access_meta[uid]
    assert meta["version"] == version + 1
    assert meta["decided_at"] is not None
    assert len(meta["decisions"]) == before + 1
    assert meta["decisions"][-1]["action"] == action
    # No name or email is echoed (TM-7).
    assert "Synthetic" not in response.text and "@" not in response.text


@pytest.mark.parametrize(
    ("uid", "action", "version"),
    [
        ("student-p1", "revoke", 1),  # revoking a pending request
        ("student-a", "approve", 2),
        ("student-a", "deny", 2),
        ("student-d1", "deny", 2),
        ("student-d1", "revoke", 2),
    ],
)
def test_each_invalid_decision_is_rejected_and_changes_nothing(setup, uid, action, version):
    client, store, _ = setup
    before = snapshot(store, uid)

    response = decide(client, uid, action, version)

    assert response.status_code == 409
    assert response.json() == {"detail": "invalid_transition"}
    assert snapshot(store, uid) == before


@pytest.mark.parametrize("uid", ["no-such-student", "student-new"])
def test_a_decision_on_a_missing_record_is_404(setup, uid):
    client, store, _ = setup
    response = decide(client, uid, "approve", 1)
    assert response.status_code == 404
    assert response.json() == {"detail": "access_request_not_found"}
    assert uid not in store.access


def test_the_decision_log_is_capped_at_the_twenty_newest(setup):
    client, store, _ = setup
    version = 1
    for n in range(25):
        action = "approve" if n % 2 == 0 else "revoke"
        assert decide(client, "student-p1", action, version).status_code == 200
        version += 1
    entries = store.access_meta["student-p1"]["decisions"]
    assert len(entries) == 20
    assert all(set(entry) == {"action", "at", "by"} for entry in entries)
    times = [entry["at"] for entry in entries]
    assert times == sorted(times)
    assert entries[-1]["action"] == "approve"  # the 25th decision is kept


@pytest.mark.parametrize(
    "body",
    [
        {"uid": "student-p1", "action": "approve"},
        {"uid": "student-p1", "action": "approve", "version": "1"},
        {"uid": "student-p1", "action": "approve", "version": 1.0},
        {"uid": "student-p1", "action": "approve", "version": True},
        {"uid": "student-p1", "action": "approve", "version": 0},
        {"uid": "student-p1", "action": "approve", "version": 2**31},
        {"uid": "student-p1", "action": "reapprove", "version": 1},
        {"uid": "student-p1", "action": "APPROVE", "version": 1},
        {"uid": "a/b", "action": "approve", "version": 1},
        {"uid": "..", "action": "approve", "version": 1},
        {"uid": "__x__", "action": "approve", "version": 1},
        {"uid": "x" * 129, "action": "approve", "version": 1},
        {"uid": "student-p1\n", "action": "approve", "version": 1},
        {"uid": "", "action": "approve", "version": 1},
        {"uid": "student-p1", "action": "approve", "version": 1, "state": "approved"},
        [],
        "approve",
    ],
)
def test_a_bad_decision_body_from_the_admin_is_400_and_echoes_nothing(setup, body):
    client, store, _ = setup
    response = client.post(DECIDE, headers=ADMIN, json=body)
    assert response.status_code == 400
    assert response.json() == INVALID
    assert store.access["student-p1"] == "pending"


def test_a_query_string_on_a_decision_is_400_for_the_admin(setup):
    client, store, _ = setup
    response = client.post(
        f"{DECIDE}?uid=student-a",
        headers=ADMIN,
        json={"uid": "student-p1", "action": "approve", "version": 1},
    )
    assert response.status_code == 400
    assert store.access["student-p1"] == "pending"


# AC3: a stale version is a conflict and changes nothing


@pytest.mark.parametrize("stale", [1, 3, 2**31 - 1])
def test_a_stale_version_is_a_409_and_the_record_is_unchanged(setup, stale):
    client, store, _ = setup
    before = snapshot(store, "student-a")  # version 2

    response = decide(client, "student-a", "revoke", stale)

    assert response.status_code == 409
    assert response.content == b'{"detail":"version_conflict"}'
    assert snapshot(store, "student-a") == before


def test_a_retry_after_a_lost_response_is_a_conflict(setup):
    client, store, _ = setup
    assert decide(client, "student-p1", "approve", 1).status_code == 200
    retry = decide(client, "student-p1", "approve", 1)
    assert retry.status_code == 409
    assert retry.json() == {"detail": "version_conflict"}
    assert len(store.access_meta["student-p1"]["decisions"]) == 1


def test_a_decision_on_an_account_being_deleted_is_409_and_changes_nothing(setup):
    client, store, _ = setup
    queue_deletion(store, "student-p1")
    before = snapshot(store, "student-p1")
    response = decide(client, "student-p1", "approve", 1)
    assert response.status_code == 409
    assert response.json() == {"detail": "account_deletion_pending"}
    assert snapshot(store, "student-p1") == before


def test_a_malformed_target_record_fails_closed(setup):
    client, store, _ = setup
    store.access["student-legacy"] = "approved"  # hand-made, no other fields
    response = decide(client, "student-legacy", "revoke", 1)
    assert response.status_code == 503
    assert store.access["student-legacy"] == "approved"


# AC4: a revoke takes effect on the next request and keeps the scores (ACC-7, ACC-8)


def test_a_revoke_blocks_the_next_protected_request_and_keeps_scores(setup):
    client, store, _ = setup
    student = headers("student-a")
    scores_before = json.dumps(store.records["student-a"])
    assert client.get("/v1/scores", headers=student).status_code == 200

    assert decide(client, "student-a", "revoke", 2).json()["state"] == "denied"

    blocked = client.get("/v1/scores", headers=student)
    assert blocked.status_code == 403
    assert blocked.json() == {"detail": "access_not_approved"}
    assert json.dumps(store.records["student-a"]) == scores_before
    again = client.post("/v1/access/request", headers=student)
    assert again.status_code == 403
    assert again.json() == {"detail": "access_denied"}
    # Re-approve restores access, and the scores are still there.
    assert decide(client, "student-a", "approve", 3).json()["state"] == "approved"
    assert client.get("/v1/scores", headers=student).json()["entries"]


# AC5: bounded pages, newest first within each state


def cursor(payload):
    raw = json.dumps(payload, separators=(",", ":")).encode()
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def paging_store():
    """Seven requests across states with distinct times, plus a pending tie."""
    store = FakeStore()
    store.access.clear()
    store.access_meta.clear()
    for uid, state, hours in [
        ("u-pend-1", "pending", 9),
        ("u-pend-2", "pending", 7),
        ("u-pend-3", "pending", 7),  # ties with u-pend-2: UID descending breaks it
        ("u-appr-1", "approved", 8),
        ("u-appr-2", "approved", 5),
        ("u-deny-1", "denied", 6),
        ("u-deny-2", "denied", 4),
        ("u-pend-4", "pending", 3),
    ]:
        add_record(store, uid, state, T0 + timedelta(hours=hours))
    return store


EXPECTED_ORDER = {
    "pending": ["u-pend-1", "u-pend-3", "u-pend-2", "u-pend-4"],
    "approved": ["u-appr-1", "u-appr-2"],
    "denied": ["u-deny-1", "u-deny-2"],
    "all": [
        "u-pend-1",
        "u-appr-1",
        "u-pend-3",
        "u-pend-2",
        "u-deny-1",
        "u-appr-2",
        "u-deny-2",
        "u-pend-4",
    ],
}


@pytest.fixture
def paging():
    store = paging_store()
    with TestClient(create_app(FakeAuth(), store, admin_uid=ADMIN_UID)) as client:
        yield client, store


@pytest.mark.parametrize("state", list(EXPECTED_ORDER))
def test_pages_are_bounded_newest_first_with_no_gap_or_duplicate(paging, state):
    client, _ = paging
    seen, url, pages = [], f"{LIST}?state={state}&limit=2", 0
    while True:
        response = client.get(url, headers=ADMIN)
        assert response.status_code == 200
        body = response.json()
        assert set(body) == {"requests", "next_cursor"}
        assert len(body["requests"]) <= 2
        seen += [item["uid"] for item in body["requests"]]
        pages += 1
        if body["next_cursor"] is None:
            break
        url = f"{LIST}?state={state}&limit=2&cursor={body['next_cursor']}"
    assert seen == EXPECTED_ORDER[state]
    # The extra row read per page means a full last page still ends with a null cursor.
    assert pages == -(-len(seen) // 2)


def test_the_default_filter_is_pending_and_the_default_page_is_25(paging):
    client, store = paging
    for n in range(30):
        add_record(store, f"bulk-{n:02d}", "pending", T0 - timedelta(minutes=n))
    body = client.get(LIST, headers=ADMIN).json()
    assert len(body["requests"]) == 25
    assert {item["state"] for item in body["requests"]} == {"pending"}
    assert body["next_cursor"] is not None


def test_a_list_item_is_projected_field_by_field(paging):
    client, store = paging
    store.access_meta["u-pend-1"]["scores"] = "private-score-marker"
    store.access_meta["u-pend-1"]["admin"] = True
    store.access_meta["u-pend-1"]["decisions"] = [
        {"action": "deny", "at": T0, "by": ADMIN_UID}
    ]
    [item, *_] = client.get(f"{LIST}?limit=1", headers=ADMIN).json()["requests"]
    assert item == {
        "uid": "u-pend-1",
        "display_name": "Synthetic u-pend-1",
        "email": "u-pend-1@test.invalid",
        "state": "pending",
        "requested_at": "2026-12-01T18:00:00Z",
        "decided_at": None,
        "version": 1,
    }


def test_a_malformed_record_is_skipped_and_only_counted(paging, capsys):
    client, store = paging
    store.access_meta["u-pend-3"]["version"] = "two"
    body = client.get(LIST, headers=ADMIN).json()
    assert [item["uid"] for item in body["requests"]] == ["u-pend-1", "u-pend-2", "u-pend-4"]
    events = [json.loads(line) for line in capsys.readouterr().out.splitlines() if line]
    assert {"severity": "WARNING", "message": "access_list_skipped",
            "event": "access_list_skipped", "failed": 1} in events


@pytest.mark.parametrize(
    "query",
    [
        "limit=0",
        "limit=51",
        "limit=-1",
        "limit=abc",
        "limit=2.5",
        "state=revoked",
        "state=PENDING",
        "state=missing",
        "unknown=1",
        "uid=u-pend-1",
        "cursor=",
        "cursor=not-base64!",
        "cursor=" + "A" * 513,
        "cursor=" + cursor({"state": "pending", "requested_at": 1, "uid": "x"}) + "%3D",
        "cursor=" + base64.urlsafe_b64encode(b"not json").decode().rstrip("="),
        "cursor=" + cursor({"state": "approved", "requested_at": 1, "uid": "u-appr-1"}),
        "cursor=" + cursor({"state": "pending", "requested_at": 1, "uid": "a/b"}),
        "cursor=" + cursor({"state": "pending", "requested_at": 1, "uid": "__x__"}),
        "cursor=" + cursor({"state": "pending", "requested_at": "1", "uid": "x"}),
        "cursor=" + cursor({"state": "pending", "requested_at": -(10**30), "uid": "x"}),
        "cursor=" + cursor({"state": "pending", "requested_at": 10**30, "uid": "x"}),
        "cursor=" + cursor({"state": "pending", "requested_at": 1, "uid": "x", "z": 1}),
        "cursor=" + cursor({"state": "pending", "requested_at": 1}),
        "cursor=" + cursor(["pending", 1, "x"]),
    ],
)
def test_a_bad_query_or_cursor_is_400_for_the_admin_and_403_otherwise(paging, query):
    client, _ = paging
    response = client.get(f"{LIST}?{query}", headers=ADMIN)
    assert response.status_code == 400
    assert response.json() == INVALID
    refused = client.get(f"{LIST}?{query}", headers=headers("student-a"))
    assert refused.status_code == 403
    assert refused.json() == NOT_AUTHORIZED


def test_a_cursor_from_another_filter_is_rejected(paging):
    client, _ = paging
    first = client.get(f"{LIST}?state=all&limit=2", headers=ADMIN).json()
    response = client.get(
        f"{LIST}?state=pending&limit=2&cursor={first['next_cursor']}", headers=ADMIN
    )
    assert response.status_code == 400


def test_a_tampered_cursor_only_moves_the_admins_own_position(paging):
    # Unsigned on purpose (plan: Cursor): a well-formed cursor is just a position.
    client, _ = paging
    at = int((T0 + timedelta(hours=7) - datetime(1970, 1, 1, tzinfo=UTC)).total_seconds())
    moved = cursor({"state": "pending", "requested_at": at * 10**6, "uid": "u-pend-3"})
    body = client.get(f"{LIST}?cursor={moved}", headers=ADMIN).json()
    assert [item["uid"] for item in body["requests"]] == ["u-pend-2", "u-pend-4"]


def test_a_store_outage_on_the_list_or_a_decision_is_503(setup):
    client, store, _ = setup
    store.access_unavailable = True
    assert client.get(LIST, headers=ADMIN).status_code == 503
    assert decide(client, "student-p1", "approve", 1).status_code == 503


# TM-13: never cached


def test_admin_responses_are_never_cached_on_any_status(setup):
    client, store, _ = setup
    responses = {
        403: client.get(LIST, headers=headers("student-a")),
        409: decide(client, "student-a", "revoke", 1),
    }
    store.access_unavailable = True
    responses[503] = client.get(LIST, headers=ADMIN)
    store.access_unavailable = False

    def crash(*args):
        raise RuntimeError("synthetic fault")

    store.decide_access = crash
    with TestClient(
        create_app(FakeAuth(), store, admin_uid=ADMIN_UID), raise_server_exceptions=False
    ) as crashing:
        responses[500] = decide(crashing, "student-p1", "approve", 1)
    responses[200] = client.get(LIST, headers=ADMIN)

    for status, response in responses.items():
        assert response.status_code == status
        assert response.headers["cache-control"] == "no-store"
        assert response.headers["x-content-type-options"] == "nosniff"


# AC6: no name or email in logs (DAT-7, TM-14)

PERSONAL = ("Synthetic", "test.invalid", "@")


def test_no_name_or_email_reaches_logs_or_error_bodies(capsys, caplog, monkeypatch):
    import logging

    caplog.set_level(logging.DEBUG)
    # The test client's own request log, not the service's (as in test_session_data_audit).
    for name in ("httpx", "httpcore"):
        caplog.set_level(logging.WARNING, logger=name)
    store = seeded_store()
    # The malformed record still carries a synthetic name and email.
    add_record(store, "student-bad", "pending", T0 + timedelta(hours=4))
    store.access_meta["student-bad"]["version"] = "not-a-version"
    checked = []  # (label, response) whose bodies must be free of personal data
    with TestClient(
        create_app(FakeAuth(), store, admin_uid=ADMIN_UID), raise_server_exceptions=False
    ) as client:
        listed = client.get(f"{LIST}?state=all", headers=ADMIN)  # success + a skip
        checked += [
            ("approve", decide(client, "student-p1", "approve", 1)),
            ("deny", decide(client, "student-p2", "deny", 1)),
            ("revoke", decide(client, "student-a", "revoke", 2)),
            ("stale", decide(client, "student-b", "revoke", 1)),
            ("invalid", decide(client, "student-p1", "deny", 2)),
            ("missing", decide(client, "no-such-student", "approve", 1)),
            ("bad_body", decide(client, "student-b", "approve", 2, email="x@test.invalid")),
            ("non_admin_list", client.get(LIST, headers=headers("student-b"))),
            ("non_admin_decide", decide(client, "student-b", "approve", 2,
                                        caller=headers("student-b"))),
            ("bad_cursor", client.get(f"{LIST}?cursor=%40test.invalid", headers=ADMIN)),
        ]
        store.access_unavailable = True
        checked += [
            ("outage_list", client.get(LIST, headers=ADMIN)),
            ("outage_decide", decide(client, "student-b", "revoke", 2)),
        ]
        store.access_unavailable = False

        def crash(uid, decision, version, admin_uid, now):
            meta = store.access_meta[uid]
            raise RuntimeError(f"echo {meta['display_name']} {meta['email']}")

        monkeypatch.setattr(store, "decide_access", crash)
        crashed = decide(client, "student-b", "revoke", 2)
        checked.append(("crash", crashed))

        def list_crash(state, limit, after):
            raise RuntimeError("echo Synthetic student-b student-b@test.invalid")

        monkeypatch.setattr(store, "list_access_requests", list_crash)
        checked.append(("list_crash", client.get(LIST, headers=ADMIN)))

    # The admin's own 200 list is the one place a name and email may appear.
    assert listed.status_code == 200
    assert "Synthetic" in listed.text
    assert crashed.status_code == 500
    captured = capsys.readouterr()
    logged = captured.out + captured.err + caplog.text
    for value in PERSONAL:
        assert value not in logged, value
        for label, response in checked:
            assert value not in response.text, (label, value)
    for label, response in checked:
        if label.startswith("non_admin"):
            assert ADMIN_UID not in response.text
    # No UID of any kind reaches the logs either.
    for uid in ("student-p1", "student-p2", "student-a", "student-b", ADMIN_UID):
        assert uid not in logged
    events = [json.loads(line) for line in captured.out.splitlines() if line]
    names = [event["event"] for event in events]
    for expected in (
        "access_list_skipped",
        "access_approved",
        "access_denied",
        "access_revoked",
        "access_decision_conflict",
        "access_decision_invalid",
        "admin_access_refused",
    ):
        assert expected in names, expected
    crashes = [event for event in events if event["event"] == "unhandled_error"]
    assert crashes and all(event["error_class"] == "RuntimeError" for event in crashes)
    # Each event carries only its name and allow-listed counts or error codes.
    allowed = {"severity", "message", "event", "failed", "status_code", "error_class",
               "error_code"}
    assert all(set(event) <= allowed for event in events)


# Admin identity from server configuration only (R1, TM-1, TM-2)


def settings(**values):
    from cst_accounts.main import Settings

    # No env file: only the values given here (and the process's CST_ variables, which
    # the explicit admin_uid below overrides).
    return Settings(
        _env_file=None,
        project_id="demo-casestudy-tech",
        identity_api_key="synthetic-key",
        request_uri="https://example.invalid",
        **values,
    )


@pytest.mark.parametrize(
    "value", ["*", "a/b", "..", "__x__", "x" * 129, "admin owner", "admin-owner\n", "-x"]
)
def test_a_malformed_admin_uid_setting_refuses_to_start(value):
    from pydantic import ValidationError

    with pytest.raises(ValidationError) as raised:
        settings(admin_uid=value)
    # The value is never echoed in the error (hide_input_in_errors).
    assert "input_value" not in str(raised.value)
    assert "admin_uid" in str(raised.value)


@pytest.mark.parametrize(("value", "stored"), [("", ""), ("   ", ""), ("admin-owner", "admin-owner")])
def test_an_empty_admin_uid_setting_means_no_admin(value, stored):
    assert settings(admin_uid=value).admin_uid == stored


def test_the_admin_uid_is_read_from_its_variable(monkeypatch):
    monkeypatch.setenv("CST_ADMIN_UID", "admin-owner")
    assert settings().admin_uid == "admin-owner"


def run_factory(monkeypatch, admin_uid):
    from cst_accounts import main

    store = seeded_store()
    configured = settings(admin_uid=admin_uid)
    monkeypatch.setattr(main, "Settings", lambda: configured)
    monkeypatch.setattr(main, "dependencies", lambda _: (FakeAuth(), store))
    return main.app_factory()


def test_the_factory_with_no_admin_starts_with_admin_off_and_warns_once(monkeypatch, capsys):
    app = run_factory(monkeypatch, "")
    events = [json.loads(line) for line in capsys.readouterr().out.splitlines() if line]
    assert events == [
        {
            "severity": "WARNING",
            "message": "admin_not_configured",
            "event": "admin_not_configured",
        }
    ]
    with TestClient(app) as client:
        assert client.get(LIST, headers=ADMIN).json() == NOT_AUTHORIZED
        assert client.get("/v1/scores", headers=headers("student-a")).status_code == 200


def test_the_factory_passes_the_configured_admin(monkeypatch, capsys):
    app = run_factory(monkeypatch, ADMIN_UID)
    assert capsys.readouterr().out == ""
    with TestClient(app) as client:
        assert client.get(LIST, headers=ADMIN).status_code == 200
        assert client.get(LIST, headers=headers("student-a")).json() == NOT_AUTHORIZED


# Infra (TM-16, TM-10, TM-2): the gateway template and Terraform. Repository files only.

REPO_ROOT = Path(__file__).resolve().parents[3]
GATEWAY_TEMPLATE = REPO_ROOT / "infra" / "gateway.yaml.template"
ACCOUNTS_TF = REPO_ROOT / "infra" / "accounts" / "main.tf"


def gateway_operations(path):
    """Each operation under ``path`` in the template, mapped to its indented lines."""
    lines = GATEWAY_TEMPLATE.read_text(encoding="utf-8").splitlines()
    start = lines.index(f"  {path}:") + 1
    operations, method = {}, ""
    for line in lines[start:]:
        if not line.startswith("    "):
            break
        if not line.startswith("     "):
            method = line.strip().removesuffix(":")
            operations[method] = ""
        else:
            operations[method] += line + "\n"
    return start, operations


@pytest.mark.parametrize(
    ("path", "method"), [(LIST, "get"), (DECIDE, "post")]
)
def test_the_gateway_routes_each_admin_path_with_the_jwt_check(path, method):
    start, operations = gateway_operations(path)
    assert list(operations) == ["options", method]
    # Only the CORS preflight is open.
    assert "security: []" in operations["options"]
    # The method keeps the global firebase security and the default accounts backend.
    assert "security" not in operations[method]
    assert "x-google-backend" not in operations[method]
    assert "log" not in operations[method].lower()
    for status in ("200", "401", "403"):
        assert f"'{status}'" in operations[method]
    # Always rendered: not inside a session or speech-bench conditional.
    lines = GATEWAY_TEMPLATE.read_text(encoding="utf-8").splitlines()
    assert not any(line.startswith("%{") for line in lines[:start])


def hcl_block(text, header):
    start = text.index(header) + len(header) - 1
    depth = 0
    for index in range(start, len(text)):
        depth += {"{": 1, "}": -1}.get(text[index], 0)
        if depth == 0:
            return text[start : index + 1]
    raise AssertionError("unbalanced braces in Terraform")


def test_the_terraform_queue_index_matches_the_store_query():
    # The emulator does not enforce indexes, so this static check is the proof (AC5).
    from cst_accounts.store import ACCESS, QUEUE_FILTER_FIELD, QUEUE_ORDER

    block = hcl_block(
        ACCOUNTS_TF.read_text(encoding="utf-8"),
        'resource "google_firestore_index" "access_queue" {',
    )
    fields = re.findall(
        r'fields\s*\{\s*field_path\s*=\s*"([^"]+)"\s*order\s*=\s*"([A-Z]+)"\s*\}', block
    )
    assert fields == [(QUEUE_FILTER_FIELD, "ASCENDING"), *QUEUE_ORDER]
    assert re.search(rf'collection\s*=\s*"{ACCESS}"', block)
    assert re.search(r'database\s*=\s*"\(default\)"', block)


def test_terraform_validates_the_admin_uid_and_sets_it_on_the_service_only():
    from cst_accounts.domain import UID_PATTERN

    text = ACCOUNTS_TF.read_text(encoding="utf-8")
    variable = hcl_block(text, 'variable "admin_uid" {')
    assert re.search(r'default\s*=\s*""', variable)
    assert f'can(regex("{UID_PATTERN}", var.admin_uid))' in variable
    service = hcl_block(text, 'resource "google_cloud_run_v2_service" "accounts" {')
    job = hcl_block(text, 'resource "google_cloud_run_v2_job" "deletion" {')
    assert re.search(
        r'name\s*=\s*"CST_ADMIN_UID"\s*value\s*=\s*var\.admin_uid', service
    )
    assert "CST_ADMIN_UID" not in job


@pytest.mark.parametrize("method", ["PUT", "PATCH", "DELETE"])
def test_the_admin_routes_take_no_other_method(setup, method):
    client, _, _ = setup
    for path in (LIST, DECIDE):
        assert client.request(method, path, headers=ADMIN).status_code == 405


# QA gap tests (#73 verification): the upper page bound, an outage in the admin guard,
# and paging across a skipped record. Synthetic data only.


def test_the_largest_page_is_fifty(paging):
    # TM-10: 50 is accepted and bounds the page; 51 is rejected (above).
    client, store = paging
    for n in range(60):
        add_record(store, f"bulk-{n:02d}", "pending", T0 - timedelta(minutes=n))
    body = client.get(f"{LIST}?limit=50", headers=ADMIN).json()
    assert len(body["requests"]) == 50
    assert body["next_cursor"] is not None
    rest = client.get(
        f"{LIST}?limit=50&cursor={body['next_cursor']}", headers=ADMIN
    ).json()
    uids = [item["uid"] for item in body["requests"] + rest["requests"]]
    assert len(uids) == len(set(uids)) == 64  # 60 bulk + the 4 seeded pending
    assert rest["next_cursor"] is None


class GuardOutageStore(FakeStore):
    """The admin's own deletion-marker read fails (TM-15)."""

    def pending(self, uid):
        from cst_accounts.domain import Unavailable

        raise Unavailable()


def test_an_outage_in_the_admin_guard_is_503_and_a_non_admin_still_gets_the_403():
    store = SpyStore(GuardOutageStore())
    with TestClient(create_app(FakeAuth(), store, admin_uid=ADMIN_UID)) as client:
        for response in (
            client.get(LIST, headers=ADMIN),
            decide(client, "student-a", "revoke", 2),
        ):
            assert response.status_code == 503
            assert response.json() == {"detail": "Service temporarily unavailable."}
            assert response.headers["cache-control"] == "no-store"
        # Fail closed: nothing past the guard ran for the admin.
        assert set(store.calls) == {"pending"}
        store.calls.clear()
        refused = client.get(LIST, headers=headers("student-a"))
        assert refused.content == b'{"detail":"not_authorized"}'
        # The non-admin answer never depends on the store, even when it is down.
        assert store.calls == []
    assert store.inner.access["student-a"] == "approved"


def test_paging_past_a_skipped_record_loses_and_repeats_no_valid_record(paging, capsys):
    # A malformed record that ends a page: the cursor resumes after the last valid one,
    # so the next page reads the bad record again (skipped again) and loses nothing.
    client, store = paging
    store.access_meta["u-pend-3"]["version"] = "two"  # the 2nd of 4 pending, by order
    seen, url = [], f"{LIST}?limit=2"
    for _ in range(10):
        body = client.get(url, headers=ADMIN).json()
        seen += [item["uid"] for item in body["requests"]]
        if body["next_cursor"] is None:
            break
        url = f"{LIST}?limit=2&cursor={body['next_cursor']}"
    assert seen == ["u-pend-1", "u-pend-2", "u-pend-4"]
    assert "Synthetic" not in capsys.readouterr().out


def test_a_page_of_only_malformed_records_with_more_behind_fails_closed(paging):
    # No valid record leaves no place to resume: 503, never a silently empty queue.
    client, store = paging
    for uid in ("u-pend-1", "u-pend-3"):
        store.access_meta[uid]["version"] = "bad"
    response = client.get(f"{LIST}?limit=2", headers=ADMIN)
    assert response.status_code == 503
    assert "Synthetic" not in response.text


# The full stack on the real Firestore transaction and query (emulator only): the HTTP
# router, the cursor codec and FirestoreAccounts together. Synthetic UIDs, year 2100,
# so these records sort ahead of every other test's records.

needs_emulator = pytest.mark.skipif(
    not __import__("os").getenv("FIRESTORE_EMULATOR_HOST"),
    reason="Firestore emulator required",
)


@pytest.fixture
def real_store():
    import os
    from uuid import uuid4

    from google.auth.credentials import AnonymousCredentials
    from google.cloud import firestore

    from cst_accounts.store import FirestoreAccounts

    assert os.environ["FIRESTORE_EMULATOR_HOST"] in {"127.0.0.1:8085", "localhost:8085"}
    client = firestore.Client(
        project="demo-casestudy-tech", credentials=AnonymousCredentials()
    )
    created: list[str] = []

    def seed(state, requested_at, *, version=1, **extra):
        uid = f"qa73-{uuid4().hex[:12]}"
        client.collection("access").document(uid).set(
            {
                "display_name": "Synthetic Student",
                "email": f"{uid}@test.invalid",
                "state": state,
                "requested_at": requested_at,
                "decided_at": None,
                "version": version,
                **extra,
            }
        )
        created.append(uid)
        return uid

    yield FirestoreAccounts(client), seed
    for uid in created:
        client.collection("access").document(uid).delete()
        for score in (
            client.collection("students").document(uid).collection("scores").stream()
        ):
            score.reference.delete()
    client.close()


@needs_emulator
def test_real_store_paging_through_the_api_across_a_skipped_record(real_store):
    store, seed = real_store
    base = datetime(2100, 1, 1, tzinfo=UTC)
    valid = [seed("pending", base + timedelta(minutes=n)) for n in (5, 3, 2, 1)]
    bad = seed("pending", base + timedelta(minutes=4), version="x")  # ends page 1
    tie = seed("pending", base + timedelta(minutes=2))  # ties valid[2]: UID breaks it
    with TestClient(create_app(FakeAuth(), store, admin_uid=ADMIN_UID)) as client:
        seen, url, pages = [], f"{LIST}?limit=2", 0
        while True:
            body = client.get(url, headers=ADMIN).json()
            assert len(body["requests"]) <= 2
            seen += [i["uid"] for i in body["requests"] if i["uid"].startswith("qa73-")]
            pages += 1
            if len(seen) >= 5 or body["next_cursor"] is None or pages > 10:
                break
            url = f"{LIST}?limit=2&cursor={body['next_cursor']}"
    tied = sorted([valid[2], tie], reverse=True)
    assert seen == [valid[0], valid[1], *tied, valid[3]]
    assert bad not in seen


@needs_emulator
def test_real_store_stale_version_and_revoke_through_the_api(real_store):
    # AC3 and AC4 on the real transaction: a stale 409 writes nothing; a revoke blocks
    # the next protected request and keeps the student's scores.
    store, seed = real_store
    uid = seed("approved", datetime(2100, 1, 1, tzinfo=UTC), version=2)
    scores = store.client.collection("students").document(uid).collection("scores")
    scores.document("kept").set(
        {
            "scenario_id": "routine_intake",
            "completed_at": datetime(2100, 1, 1, tzinfo=UTC),
            "overall": {"value": 4.0, "display": "4.0"},
            "categories": [{"id": f"category_{n}", "level": 4} for n in "abcdef"],
            "provenance": None,
        }
    )
    ref = store.client.collection("access").document(uid)
    with TestClient(create_app(AnyTokenAuth(), store, admin_uid=ADMIN_UID)) as client:
        assert client.get("/v1/scores", headers=headers(uid)).status_code == 200
        before = ref.get()
        stale = decide(client, uid, "revoke", 1)
        assert (stale.status_code, stale.json()) == (409, {"detail": "version_conflict"})
        after = ref.get()
        assert after.to_dict() == before.to_dict()
        assert after.update_time == before.update_time

        revoked = decide(client, uid, "revoke", 2)
        assert revoked.json()["state"] == "denied"
        assert revoked.json()["version"] == 3
        blocked = client.get("/v1/scores", headers=headers(uid))
        assert blocked.json() == {"detail": "access_not_approved"}
    assert [doc.id for doc in scores.stream()] == ["kept"]
    [entry] = ref.get().to_dict()["decisions"]
    assert (entry["action"], entry["by"]) == ("revoke", ADMIN_UID)

def test_the_deletion_job_starts_without_the_api_key_and_the_api_does_not(monkeypatch):
    from pydantic import ValidationError

    from cst_accounts.main import JobSettings, Settings

    for name in ("CST_IDENTITY_API_KEY", "CST_REQUEST_URI"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("CST_PROJECT_ID", "demo-casestudy-tech")
    job = JobSettings(_env_file=None)
    assert job.project_id == "demo-casestudy-tech"
    assert not hasattr(job, "identity_api_key")
    with pytest.raises(ValidationError) as raised:
        Settings(_env_file=None)
    assert "identity_api_key" in str(raised.value)
