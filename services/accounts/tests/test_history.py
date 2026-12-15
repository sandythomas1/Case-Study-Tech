"""#40: GET /v1/scores returns the owner's score records as a cst.history document (contract v1 §7).

Newest first (REP-5), a crisis entry with its safety result and no other entry with one (REP-4),
only score-record fields (REP-3), and a malformed record skipped with only a count logged.
"""

import json
import logging
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from test_accounts import FakeAuth, FakeStore, score_record

from cst_accounts.api import create_app

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "scripts" / "ci"))
from check_report_contract import check_history, load_rubric  # noqa: E402

APPROVED = {"Authorization": "Bearer student-a"}


@pytest.fixture
def setup():
    store = FakeStore()
    with TestClient(create_app(FakeAuth(), store)) as client:
        yield client, store


def _history(client):
    response = client.get("/v1/scores", headers=APPROVED)
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    return response.json()


def test_history_is_a_contract_document_newest_first(setup):
    client, store = setup
    store.records["student-a"] = [
        score_record("routine_intake", "older", level=3, completed_at="2026-12-01T09:00:00Z"),
        score_record("crisis_risk", "newest", level=4, completed_at="2026-12-03T09:00:00Z",
                     safety_result="met"),
        score_record("resistant_client", "middle", level=4, completed_at="2026-12-02T09:00:00Z"),
    ]
    history = _history(client)
    assert [entry["record_id"] for entry in history["entries"]] == ["newest", "middle", "older"]
    assert history["contract"] == "cst.history"
    assert history["contract_version"] == "1.1.0"
    assert check_history(history, load_rubric()) == []


def test_a_crisis_entry_keeps_its_safety_result_and_others_have_none(setup):
    client, store = setup
    store.records["student-a"] = [
        score_record("crisis_risk", "crisis", completed_at="2026-12-02T09:00:00Z",
                     safety_result="met"),
        score_record("routine_intake", "routine", completed_at="2026-12-01T09:00:00Z"),
    ]
    crisis, routine = _history(client)["entries"]
    assert crisis["safety_result"] == "met"
    assert "safety_result" not in routine


def test_the_completion_time_is_whole_seconds_in_utc(setup):
    client, store = setup
    store.records["student-a"] = [
        score_record("routine_intake", "r", completed_at="2026-12-01T04:00:00.123456-05:00"),
    ]
    assert _history(client)["entries"][0]["completed_at"] == "2026-12-01T09:00:00Z"


def test_records_saved_in_the_same_second_never_tie(setup):
    client, store = setup
    store.records["student-a"] = [
        score_record("routine_intake", "first", completed_at="2026-12-01T09:00:00.100000Z"),
        score_record("resistant_client", "second", completed_at="2026-12-01T09:00:00.900000Z"),
        score_record("routine_intake", "third", completed_at="2026-12-01T09:00:00.500000Z"),
    ]
    history = _history(client)
    assert [e["record_id"] for e in history["entries"]] == ["second", "third", "first"]
    assert [e["completed_at"] for e in history["entries"]] == [
        "2026-12-01T09:00:00Z", "2026-12-01T08:59:59Z", "2026-12-01T08:59:58Z"]
    assert check_history(history, load_rubric()) == []


def test_stored_fields_beyond_the_record_never_reach_the_student(setup):
    client, store = setup
    record = score_record("routine_intake", "r")
    record |= {"transcript": "private-marker-1", "strengths": ["private-marker-2"],
               "owner_uid": "student-a"}
    store.records["student-a"] = [record]
    entry = _history(client)["entries"][0]
    assert set(entry) == {"record_id", "scenario_id", "completed_at", "overall", "categories",
                          "provenance"}
    assert "private-marker" not in json.dumps(entry)


@pytest.mark.parametrize(
    "damage",
    [
        lambda r: r.pop("completed_at"),
        lambda r: r.update(completed_at="2026-12-01T09:00:00"),  # no time zone
        lambda r: r.update(overall=3.5),  # the pre-#40 float shape
        lambda r: r.update(categories=[3, 4, 3, 4, 3, 4]),
        lambda r: r["categories"].pop(),
        lambda r: r["categories"][0].update(level=6),
        lambda r: r["categories"][0].update(level=3.5),
        lambda r: r.update(scenario_id="unknown_scenario"),
        lambda r: r.update(record_id="Not An Id"),
        lambda r: r.update(safety_result="met"),  # a safety result on a routine record
        lambda r: r["overall"].update(display="3.55"),
    ],
)
def test_a_malformed_record_is_skipped_and_only_counted(setup, caplog, capsys, damage):
    client, store = setup
    bad = score_record("routine_intake", "bad-record", completed_at="2026-12-02T09:00:00Z")
    damage(bad)
    good = score_record("resistant_client", "good-record", completed_at="2026-12-01T09:00:00Z")
    store.records["student-a"] = [bad, good]
    caplog.set_level(logging.DEBUG)
    history = _history(client)
    assert [entry["record_id"] for entry in history["entries"]] == ["good-record"]
    logs = capsys.readouterr()
    output = logs.out + logs.err + caplog.text
    skipped = [json.loads(line) for line in output.splitlines()
               if '"score_records_skipped"' in line]
    assert len(skipped) == 1
    assert skipped[0]["failed"] == 1
    assert "bad-record" not in output and "student-a" not in output


def test_a_crisis_record_without_its_safety_result_is_skipped(setup):
    client, store = setup
    store.records["student-a"] = [score_record("crisis_risk", "crisis")]
    assert _history(client)["entries"] == []


def test_no_records_is_an_empty_history(setup):
    client, store = setup
    store.records["student-a"] = []
    history = _history(client)
    assert history["entries"] == []
    assert check_history(history, load_rubric()) == []


# #224: sample records the owner's demo seed tool writes, marked `sample: true`.

def _sample(scenario_id, record_id, completed_at):
    return score_record(scenario_id, record_id, completed_at=completed_at) | {"sample": True}


def test_a_sample_record_is_marked_in_history_and_a_real_one_is_not(setup):
    client, store = setup
    store.records["student-a"] = [
        _sample("routine_intake", "sample-1", "2026-12-02T09:00:00Z"),
        score_record("resistant_client", "real-1", completed_at="2026-12-01T09:00:00Z"),
    ]
    history = _history(client)
    sample, real = history["entries"]
    assert sample["sample"] is True
    assert "sample" not in real
    assert history["contract_version"] == "1.1.0"
    assert check_history(history, load_rubric()) == []


def test_another_student_never_sees_the_demo_students_samples(setup):
    client, store = setup
    store.records["student-a"] = [_sample("routine_intake", "sample-1", "2026-12-02T09:00:00Z")]
    response = client.get("/v1/scores", headers={"Authorization": "Bearer student-b"})
    assert response.status_code == 200
    entries = response.json()["entries"]
    assert [entry["record_id"] for entry in entries] == ["record-b1"]
    assert all("sample" not in entry for entry in entries)


def test_after_the_samples_are_removed_the_history_is_empty(setup):
    client, store = setup
    store.records["student-a"] = [_sample("routine_intake", "sample-1", "2026-12-02T09:00:00Z")]
    assert len(_history(client)["entries"]) == 1
    store.records["student-a"] = []
    assert _history(client)["entries"] == []


@pytest.mark.parametrize("mark", [False, "true", 1, 0])
def test_a_sample_mark_that_is_not_exactly_true_skips_the_record_rather_than_guess(setup, mark):
    client, store = setup
    record = score_record("routine_intake", "odd", completed_at="2026-12-02T09:00:00Z")
    record["sample"] = mark
    store.records["student-a"] = [record]
    assert _history(client)["entries"] == []


def test_a_null_sample_mark_reads_as_a_real_record(setup):
    client, store = setup
    record = score_record("routine_intake", "real", completed_at="2026-12-02T09:00:00Z")
    record["sample"] = None
    store.records["student-a"] = [record]
    [entry] = _history(client)["entries"]
    assert "sample" not in entry
