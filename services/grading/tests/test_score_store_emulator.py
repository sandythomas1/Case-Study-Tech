"""#40 against the Firestore emulator: the real transaction. Never connects to a live project."""

import asyncio
import os
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from uuid import uuid4

import pytest
from google.api_core.exceptions import AlreadyExists
from google.auth.credentials import AnonymousCredentials
from google.cloud import firestore

from cst_grading.ports import GradingFailure, ScoreCandidate
from cst_grading.score_store import (
    ALLOWED_FIELDS,
    DeletionPending,
    FirestoreScoreReceipt,
)

pytestmark = pytest.mark.skipif(
    not os.getenv("FIRESTORE_EMULATOR_HOST"), reason="Firestore emulator required"
)

PROJECT = "demo-casestudy-tech"
LEVELS = (("a", 4), ("b", 4), ("c", 3), ("d", 4), ("e", 3), ("f", 3))


def _candidate(uid: str, safety: str | None = None) -> ScoreCandidate:
    return ScoreCandidate(session_id=str(uuid4()), owner_uid=uid,
                          scenario_id="crisis_risk" if safety else "routine_intake",
                          categories=LEVELS, value=Decimal("3.6"), display="3.6",
                          safety_result=safety)  # type: ignore[arg-type]


def _client() -> firestore.AsyncClient:
    assert os.environ["FIRESTORE_EMULATOR_HOST"] in {"127.0.0.1:8085", "localhost:8085"}
    return firestore.AsyncClient(project=PROJECT, credentials=AnonymousCredentials())


def _read(uid: str, record_id: str) -> dict | None:
    client = firestore.Client(project=PROJECT, credentials=AnonymousCredentials())
    snapshot = client.collection("students").document(uid).collection("scores").document(record_id).get()
    client.close()
    return snapshot.to_dict() if snapshot.exists else None


def _uid() -> str:
    # A fresh alphanumeric uid, so a rerun against a long-lived emulator finds nothing old.
    return f"scoretest{uuid4().hex}"


def test_one_completed_session_writes_exactly_one_record_with_server_time() -> None:
    uid = _uid()
    candidate = _candidate(uid)
    before = datetime.now(UTC) - timedelta(seconds=5)
    receipt = asyncio.run(FirestoreScoreReceipt(_client).acknowledge(candidate))
    assert receipt.record_id == candidate.session_id
    stored = _read(uid, candidate.session_id)
    assert stored is not None
    assert set(stored) == ALLOWED_FIELDS - {"safety_result", "sample"}
    assert stored["overall"] == {"value": 3.6, "display": "3.6"}
    assert stored["categories"] == [{"id": i, "level": level} for i, level in LEVELS]
    assert stored["provenance"] is None
    assert isinstance(stored["completed_at"], datetime)
    assert before <= stored["completed_at"] <= datetime.now(UTC) + timedelta(seconds=5)


def test_a_crisis_record_keeps_its_safety_result() -> None:
    uid = _uid()
    candidate = _candidate(uid, "not_demonstrated")
    asyncio.run(FirestoreScoreReceipt(_client).acknowledge(candidate))
    stored = _read(uid, candidate.session_id)
    assert stored is not None and stored["safety_result"] == "not_demonstrated"


def test_the_same_session_is_never_written_twice() -> None:
    uid = _uid()
    candidate = _candidate(uid)

    async def twice() -> GradingFailure:
        # One writer, one event loop, so the second refusal can only come from Firestore.
        writer = FirestoreScoreReceipt(_client)
        await writer.acknowledge(candidate)
        with pytest.raises(GradingFailure) as refused:
            await writer.acknowledge(candidate)
        return refused.value

    refused = asyncio.run(twice())
    assert isinstance(refused.__cause__, AlreadyExists)
    assert _read(uid, candidate.session_id) is not None


def test_no_score_is_written_once_the_account_deletion_has_begun() -> None:
    uid = _uid()
    client = firestore.Client(project=PROJECT, credentials=AnonymousCredentials())
    client.collection("account_deletions").document(uid).set({"state": "pending"})
    client.close()
    candidate = _candidate(uid)
    with pytest.raises(DeletionPending):
        asyncio.run(FirestoreScoreReceipt(_client).acknowledge(candidate))
    assert _read(uid, candidate.session_id) is None


def test_another_students_deletion_does_not_block_this_one() -> None:
    uid, other = _uid(), _uid()
    client = firestore.Client(project=PROJECT, credentials=AnonymousCredentials())
    client.collection("account_deletions").document(other).set({"state": "pending"})
    client.close()
    candidate = _candidate(uid)
    asyncio.run(FirestoreScoreReceipt(_client).acknowledge(candidate))
    assert _read(uid, candidate.session_id) is not None
    assert _read(other, candidate.session_id) is None
