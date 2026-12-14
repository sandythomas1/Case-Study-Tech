"""#40: the score record's allowed fields, its server-set time and the live writer's wiring.

The Firestore transaction itself (create-only, deletion-aware) runs against the emulator in
test_score_store_emulator.py.
"""

import asyncio
import dataclasses
import json
import re
from pathlib import Path

import pytest
from cst_session.handoff.validation import HandoffRejected
from google.cloud import firestore

from cst_grading.caller import CallerPolicy
from cst_grading.contracts import accept_handoff, load_anchors
from cst_grading.main import LiveSettings, production_grading
from cst_grading.ports import GradingFailure, ScoreCandidate
from cst_grading.score_store import ALLOWED_FIELDS, FirestoreScoreReceipt, score_record
from tests.fakes import (
    SyntheticCrisis,
    SyntheticReceipt,
    handoff,
    synthetic_safety,
)
from tests.test_application import _configured

CATEGORY_IDS = [category.id for category in load_anchors().categories]


def _candidate(scenario: str = "routine_intake", safety: str | None = None) -> ScoreCandidate:
    """The candidate the grading application hands the writer for a real synthetic grade."""
    receipt = SyntheticReceipt()
    extra = {"crisis": SyntheticCrisis(synthetic_safety(safety))} if safety else {}
    report = asyncio.run(_configured(scenario=scenario, receipt=receipt, **extra).grade(handoff(scenario)))
    assert report["score_record_saved"] is True, report["state"]
    [candidate] = receipt.candidates
    return candidate


def _stored(record: dict) -> dict:
    """The record as plain JSON, with the server-time sentinel named."""
    return json.loads(json.dumps(record, default=lambda value: "<server time>"))


def test_a_standard_record_holds_only_the_allowed_fields_and_no_safety_result() -> None:
    record = score_record(_candidate())
    assert set(record) <= ALLOWED_FIELDS
    assert set(record) == ALLOWED_FIELDS - {"safety_result", "sample"}
    assert record["scenario_id"] == "routine_intake"
    assert record["overall"] == {"value": 4.0, "display": "4.0"}
    assert [c["id"] for c in record["categories"]] == CATEGORY_IDS
    assert all(set(c) == {"id", "level"} and c["level"] == 4 for c in record["categories"])
    assert record["provenance"] is None


def test_a_crisis_record_keeps_its_safety_result() -> None:
    record = score_record(_candidate("crisis_risk", "met"))
    assert set(record) == ALLOWED_FIELDS - {"sample"}
    assert record["safety_result"] == "met"


def test_a_graded_session_never_carries_the_sample_mark() -> None:
    # #224: ScoreCandidate defaults to a real record; only the owner's seed tool sets sample.
    assert "sample" not in score_record(_candidate())
    assert "sample" not in score_record(_candidate("crisis_risk", "not_demonstrated"))


def test_a_sample_record_carries_only_the_mark_beyond_a_real_one() -> None:
    real = score_record(_candidate())
    sample = score_record(dataclasses.replace(_candidate(), sample=True))
    assert sample.pop("sample") is True
    assert _stored(sample) == _stored(real)


def test_the_completion_time_is_always_the_servers() -> None:
    record = score_record(_candidate())
    assert record["completed_at"] is firestore.SERVER_TIMESTAMP


def test_a_client_supplied_completion_time_is_rejected_before_grading() -> None:
    body = json.loads(handoff())
    body["completed_at"] = "2020-01-01T00:00:00Z"
    with pytest.raises(HandoffRejected):
        accept_handoff(json.dumps(body).encode())


def test_no_conversation_or_feedback_text_reaches_the_record() -> None:
    session = accept_handoff(handoff())
    stored = json.dumps(_stored(score_record(_candidate())))
    for turn in session.turns:
        assert turn.text[:20] not in stored
    for forbidden in ("strengths", "next_steps", "evidence", "quote", "disclaimer", "limitations",
                      "grader", "model", "prompt", "transcript", "owner_uid", "session_id"):
        assert forbidden not in stored


def test_the_writer_opens_no_connection_until_the_first_score() -> None:
    made: list[int] = []

    def client() -> firestore.AsyncClient:
        made.append(1)
        raise RuntimeError("no credentials here")

    receipt = FirestoreScoreReceipt(client)
    assert made == []
    with pytest.raises(GradingFailure):
        asyncio.run(receipt.acknowledge(_candidate()))
    assert made == [1]


@pytest.mark.parametrize(
    ("field", "value"),
    [("owner_uid", "victim/../account_deletions"), ("owner_uid", ""), ("session_id", "a/b"),
     ("session_id", "6F9619FF-8B86-D011-B42D-00C04FC964FF")],
)
def test_a_path_is_never_built_from_an_unchecked_id(field: str, value: str) -> None:
    made: list[int] = []

    def client() -> firestore.AsyncClient:
        made.append(1)
        raise AssertionError("no client for a bad id")

    candidate = dataclasses.replace(_candidate(), **{field: value})  # type: ignore[arg-type]
    with pytest.raises(GradingFailure):
        asyncio.run(FirestoreScoreReceipt(client).acknowledge(candidate))
    assert made == []


def test_a_writer_failure_fails_the_grade_without_echoing_its_reason() -> None:
    def client() -> firestore.AsyncClient:
        raise RuntimeError("projects/p/databases/(default)/documents/students/secret-uid")

    report = asyncio.run(_configured(receipt=FirestoreScoreReceipt(client)).grade(handoff()))
    assert report["state"] == "failed"
    assert report["score_record_saved"] is False
    assert "secret-uid" not in json.dumps(report)


def test_production_wires_the_firestore_writer() -> None:
    settings = LiveSettings(
        project_id="synthetic-project",
        location="us",
        model="gemini-4-argon",
        caller=CallerPolicy.from_env({
            "CST_GRADING_AUDIENCE": "https://grading-abc123def4-uc.a.run.app",
            "CST_SESSION_INVOKER_ID": "112233445566778899001",
            "CST_SESSION_INVOKER": "cst-session@synthetic-project.iam.gserviceaccount.com",
        }),
    )
    live = production_grading(settings)
    assert isinstance(live.grading._receipt, FirestoreScoreReceipt)  # type: ignore[attr-defined]


# IAM can't stop a create anywhere in (default) (POLICY §10, #40), so the code is held to two paths.
PACKAGE = Path(__file__).resolve().parents[1] / "cst_grading"


def test_only_the_score_writer_and_its_wiring_use_firestore() -> None:
    users = sorted(path.name for path in PACKAGE.rglob("*.py")
                   if "google.cloud" in path.read_text(encoding="utf-8"))
    assert users == ["main.py", "score_store.py"]


def test_the_score_writer_only_creates_scores_and_reads_deletion_markers() -> None:
    source = (PACKAGE / "score_store.py").read_text(encoding="utf-8")
    calls = set(re.findall(r"\.(\w+)\(", source))
    assert not calls & {"set", "update", "delete", "stream", "list_documents", "collection_group",
                        "batch", "bulk_writer", "recursive_delete", "where", "get_all"}
    assert re.findall(r"collection\((\w+)\)", source) == ["DELETIONS", "STUDENTS", "SCORES"]
    assert re.findall(r"transaction\.(\w+)\(", source) == ["create"]
