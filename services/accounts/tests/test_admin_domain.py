"""Admin access decisions (#73): the pure domain rules (R3, TM-6, TM-9, DAT-7)."""

import re
from datetime import UTC, datetime

import pytest

from cst_accounts.domain import (
    UID_PATTERN,
    AccessRecord,
    AccessState,
    Decision,
    InvalidTransition,
    Unavailable,
    next_state,
)

# The only four allowed (state, action) pairs. A revoked account is stored as `denied` (R3).
ALLOWED = {
    (AccessState.PENDING, Decision.APPROVE): AccessState.APPROVED,
    (AccessState.DENIED, Decision.APPROVE): AccessState.APPROVED,
    (AccessState.PENDING, Decision.DENY): AccessState.DENIED,
    (AccessState.APPROVED, Decision.REVOKE): AccessState.DENIED,
}
ALL_PAIRS = [(state, decision) for state in AccessState for decision in Decision]


def test_the_table_covers_all_twelve_pairs():
    assert len(ALL_PAIRS) == 12
    assert len([pair for pair in ALL_PAIRS if pair not in ALLOWED]) == 8


@pytest.mark.parametrize(("state", "decision"), list(ALLOWED))
def test_each_allowed_transition_gives_its_new_state(state, decision):
    assert next_state(state, decision) is ALLOWED[(state, decision)]


@pytest.mark.parametrize(
    ("state", "decision"), [pair for pair in ALL_PAIRS if pair not in ALLOWED]
)
def test_every_other_transition_is_rejected(state, decision):
    with pytest.raises(InvalidTransition):
        next_state(state, decision)


def test_decision_values_are_the_wire_actions():
    assert [decision.value for decision in Decision] == ["approve", "deny", "revoke"]


NOW = datetime(2026, 12, 18, 10, 0, tzinfo=UTC)


def record(**changes):
    data = {
        "display_name": "Synthetic Student",
        "email": "student@example.test",
        "state": "pending",
        "requested_at": NOW,
        "decided_at": None,
        "version": 1,
    }
    data.update(changes)
    return data


def test_an_access_record_repr_hides_the_name_and_email():
    text = repr(AccessRecord.from_stored("uid-1", record()))
    assert "Synthetic" not in text
    assert "example.test" not in text
    assert "@" not in text
    assert "uid-1" in text


def test_a_stored_record_is_read_field_by_field():
    parsed = AccessRecord.from_stored(
        "uid-1", record(decisions=[{"action": "approve"}], extra="ignored")
    )
    assert parsed == AccessRecord(
        uid="uid-1",
        display_name="Synthetic Student",
        email="student@example.test",
        state=AccessState.PENDING,
        requested_at=NOW,
        decided_at=None,
        version=1,
    )


@pytest.mark.parametrize(
    "changes",
    [
        {"state": "APPROVED"},
        {"state": "missing"},
        {"state": None},
        {"requested_at": None},
        {"requested_at": "2026-12-18T10:00:00Z"},
        {"requested_at": datetime(2026, 12, 18, 10, 0)},  # naive
        {"decided_at": "yesterday"},
        {"version": 0},
        {"version": -1},
        {"version": True},
        {"version": 1.0},
        {"version": "1"},
        {"version": None},
        {"display_name": None},
        {"email": 7},
    ],
)
def test_a_malformed_stored_record_fails_closed(changes):
    with pytest.raises(Unavailable):
        AccessRecord.from_stored("uid-1", record(**changes))


@pytest.mark.parametrize("missing", ["state", "requested_at", "version", "email"])
def test_a_stored_record_missing_a_field_fails_closed(missing):
    data = record()
    del data[missing]
    with pytest.raises(Unavailable):
        AccessRecord.from_stored("uid-1", data)


def test_a_legacy_hand_made_record_is_malformed():
    with pytest.raises(Unavailable):
        AccessRecord.from_stored("uid-1", {"state": "approved"})


@pytest.mark.parametrize(
    "uid",
    [
        "a",
        "Z9",
        "student-a",
        "abc_DEF-123",
        "x" * 128,
    ],
)
def test_the_uid_pattern_accepts_firebase_shaped_uids(uid):
    assert re.fullmatch(UID_PATTERN, uid)


@pytest.mark.parametrize(
    "uid",
    [
        "",
        "-leading-dash",
        "_leading",
        "x" * 129,
        "a/b",
        ".",
        "..",
        "__x__",
        "a.b",
        "a b",
        "a\n",
        "a\x00",
        "é",
        "*",
    ],
)
def test_the_uid_pattern_rejects_paths_and_odd_shapes(uid):
    assert re.fullmatch(UID_PATTERN, uid) is None
