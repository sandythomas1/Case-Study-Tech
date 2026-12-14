"""#224 against the Firestore emulator: seed and remove through the real #40 store. Never a live project."""

import asyncio
import io
import os
from decimal import Decimal
from uuid import uuid4

import pytest
from google.auth.credentials import AnonymousCredentials
from google.cloud import firestore

from cst_grading.ports import ScoreCandidate
from cst_grading.score_store import FirestoreScoreReceipt
from tools.sample_scores import EMULATOR_PROJECT, SAMPLES, main

pytestmark = pytest.mark.skipif(
    not os.getenv("FIRESTORE_EMULATOR_HOST"), reason="Firestore emulator required"
)

LEVELS = (("a", 4), ("b", 4), ("c", 3), ("d", 4), ("e", 3), ("f", 3))


def _sync(project: str = EMULATOR_PROJECT) -> firestore.Client:
    assert os.environ["FIRESTORE_EMULATOR_HOST"] in {"127.0.0.1:8085", "localhost:8085"}
    return firestore.Client(project=project, credentials=AnonymousCredentials())


def _async(project: str = EMULATOR_PROJECT) -> firestore.AsyncClient:
    return firestore.AsyncClient(project=project, credentials=AnonymousCredentials())


def _student(state: str | None = "approved") -> str:
    uid = f"sampletest{uuid4().hex}"
    if state is not None:
        _sync().collection("access").document(uid).set(
            {"state": state, "display_name": "Synthetic Student", "email": "synthetic@example.test"})
    return uid


def _run(action: str, uid: str) -> tuple[int, str]:
    out = io.StringIO()
    code = main([action, "--project", EMULATOR_PROJECT, "--student", uid],
                sync_client=_sync, async_client=_async, out=out)
    return code, out.getvalue()


def _scores_ref(uid: str) -> firestore.CollectionReference:
    return _sync().collection("students").document(uid).collection("scores")


def _scores(uid: str) -> list[dict]:
    docs = _scores_ref(uid).stream()
    return [{**(doc.to_dict() or {}), "record_id": doc.id} for doc in docs]


def _real_record(uid: str) -> str:
    candidate = ScoreCandidate(session_id=str(uuid4()), owner_uid=uid, scenario_id="routine_intake",
                               categories=LEVELS, value=Decimal("3.6"), display="3.6", safety_result=None)
    return asyncio.run(FirestoreScoreReceipt(_async).acknowledge(candidate)).record_id


def test_seed_writes_marked_samples_for_the_approved_student_only() -> None:
    demo, other = _student(), _student()
    code, out = _run("seed", demo)
    assert code == 0, out
    assert out == f"Seeded {len(SAMPLES)} sample scores, each labeled as sample data.\n"
    assert demo not in out
    stored = _scores(demo)
    assert len(stored) == len(SAMPLES)
    assert all(record["sample"] is True for record in stored)
    assert {record["scenario_id"] for record in stored} == {"routine_intake", "resistant_client"}
    assert len({record["completed_at"] for record in stored}) == len(SAMPLES)
    assert _scores(other) == []


def test_seed_refuses_a_student_who_is_not_approved_and_writes_nothing() -> None:
    for uid in (_student("pending"), _student("denied"), _student(None)):
        code, out = _run("seed", uid)
        assert code == 2
        assert "not approved" in out
        assert _scores(uid) == []


def test_seed_twice_is_refused_so_samples_never_pile_up() -> None:
    demo = _student()
    assert _run("seed", demo)[0] == 0
    code, out = _run("seed", demo)
    assert code == 2 and "already has sample scores" in out
    assert len(_scores(demo)) == len(SAMPLES)


def test_remove_deletes_only_samples_and_never_a_real_record() -> None:
    demo = _student()
    real = _real_record(demo)
    assert _run("seed", demo)[0] == 0
    code, out = _run("remove", demo)
    assert (code, out) == (0, f"Removed {len(SAMPLES)} sample scores. Real score records are untouched.\n")
    remaining = _scores(demo)
    assert [record["record_id"] for record in remaining] == [real]
    assert "sample" not in remaining[0]


def test_after_remove_the_demo_student_has_no_scores_so_history_is_empty() -> None:
    demo = _student()
    assert _run("seed", demo)[0] == 0
    assert _run("remove", demo)[0] == 0
    assert _scores(demo) == []
    assert _run("remove", demo) == (0, "Removed 0 sample scores. Real score records are untouched.\n")


def test_no_sample_is_written_once_the_students_deletion_has_begun() -> None:
    demo = _student()
    _sync().collection("account_deletions").document(demo).set({"requested_at": firestore.SERVER_TIMESTAMP})
    code, out = _run("seed", demo)
    assert code == 1
    assert "deletion has begun" in out and demo not in out
    assert _scores(demo) == []


@pytest.mark.parametrize("mark", [False, 1, "true"])
def test_remove_leaves_a_record_whose_mark_is_not_exactly_true(mark: object) -> None:
    demo = _student()
    odd = _scores_ref(demo).document(str(uuid4()))
    odd.set({"scenario_id": "routine_intake", "sample": mark})
    assert _run("remove", demo) == (0, "Removed 0 sample scores. Real score records are untouched.\n")
    assert [record["record_id"] for record in _scores(demo)] == [odd.id]


def test_the_uid_can_be_typed_at_a_hidden_prompt_instead_of_the_command_line() -> None:
    demo = _student()
    asked: list[str] = []

    def ask(prompt: str) -> str:
        asked.append(prompt)
        return f"  {demo}  "

    out = io.StringIO()
    code = main(["seed", "--project", EMULATOR_PROJECT], sync_client=_sync, async_client=_async, out=out, ask=ask)
    assert code == 0, out.getvalue()
    assert asked == ["Demo student uid (hidden): "]
    assert len(_scores(demo)) == len(SAMPLES)
