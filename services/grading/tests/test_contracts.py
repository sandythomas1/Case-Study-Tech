"""Contract boundary tests for #21 anchors, #66 handoff fixtures and #27 scenarios."""

import json

import pytest
from cst_session.handoff.validation import HandoffRejected, RejectionReason

from cst_grading.contracts import (
    CATEGORY_IDS,
    ROOT,
    WEIGHTS,
    ConfigurationError,
    accept_handoff,
    load_anchors,
    scenario_bytes,
)


def test_fixed_immutable_weights_and_categories() -> None:
    anchors = load_anchors()
    assert tuple(c.weight for c in anchors.categories) == WEIGHTS == (20, 20, 15, 15, 10, 20)
    assert tuple(c.id for c in anchors.categories) == CATEGORY_IDS
    assert anchors.rubric().approval_status == "proposed"


def test_anchors_spec_returns_fresh_copy() -> None:
    anchors = load_anchors()
    spec = anchors.spec()
    spec["categories"][0]["weight_percent"] = 99
    assert anchors.categories[0].weight == 20


@pytest.mark.parametrize(
    "mutator",
    [
        lambda s: s["categories"][0].__setitem__("weight_percent", 25),
        lambda s: s["categories"].__setitem__(
            0, s["categories"][0] | {"id": "wrong_id"}
        ),
        lambda s: s["categories"].reverse(),
        lambda s: s["scale"]["levels"][0].__setitem__("level", 0),
    ],
)
def test_load_anchors_rejects_policy_or_schema_drift(mutator) -> None:
    spec = load_anchors().spec()
    mutator(spec)
    with pytest.raises(ConfigurationError):
        load_anchors(json.dumps(spec).encode("utf-8"))


def test_load_anchors_rejects_malformed_json_and_duplicates() -> None:
    with pytest.raises(ConfigurationError):
        load_anchors(b"{not-json")
    with pytest.raises(ConfigurationError):
        load_anchors(b'{"spec_id": "a", "spec_id": "b"}')


@pytest.mark.parametrize(
    ("filename", "scenario_id"),
    [
        ("routine-intake-text.json", "routine_intake"),
        ("resistant-client-voice.json", "resistant_client"),
        ("crisis-risk-voice.json", "crisis_risk"),
    ],
)
def test_accept_handoff_accepts_committed_accepted_fixtures(
    filename: str, scenario_id: str
) -> None:
    raw = (ROOT / "handoff/fixtures/v1/accepted" / filename).read_bytes()
    session = accept_handoff(raw)
    assert session.scenario.id == scenario_id


@pytest.mark.parametrize(
    ("filename", "reason"),
    [
        ("incomplete.json", RejectionReason.INCOMPLETE),
        ("content_lost.json", RejectionReason.CONTENT_LOST),
        ("ended_for_conduct.json", RejectionReason.ENDED_FOR_CONDUCT),
        ("version_mismatch.json", RejectionReason.VERSION_MISMATCH),
        ("malformed--crisis-flags-missing.json", RejectionReason.MALFORMED),
        ("malformed--save-choice-missing.json", RejectionReason.MALFORMED),
        ("malformed--speech-turn-in-text-session.json", RejectionReason.MALFORMED),
        ("malformed--turn-gap.json", RejectionReason.MALFORMED),
        ("malformed--unknown-field.json", RejectionReason.MALFORMED),
    ],
)
def test_accept_handoff_rejects_committed_rejected_fixtures(
    filename: str, reason: RejectionReason
) -> None:
    raw = (ROOT / "handoff/fixtures/v1/rejected" / filename).read_bytes()
    with pytest.raises(HandoffRejected) as exc:
        accept_handoff(raw)
    assert exc.value.reason == reason


def test_accept_handoff_rejects_unknown_scenario_version_and_live_status() -> None:
    base = json.loads(
        (ROOT / "handoff/fixtures/v1/accepted/routine-intake-text.json").read_text(
            encoding="utf-8"
        )
    )
    bad_ver = dict(base)
    bad_ver["scenario"] = {"id": "routine_intake", "version": "99.0.0"}
    with pytest.raises(HandoffRejected) as exc:
        accept_handoff(json.dumps(bad_ver).encode("utf-8"))
    assert exc.value.reason == RejectionReason.VERSION_MISMATCH

    for status in ("live", "failed", "unknown"):
        bad_status = dict(base)
        bad_status["status"] = status
        with pytest.raises(HandoffRejected) as exc:
            accept_handoff(json.dumps(bad_status).encode("utf-8"))
        assert exc.value.reason == RejectionReason.MALFORMED


def test_accept_handoff_rejects_surrogates_and_duplicate_keys() -> None:
    doc = json.loads(
        (ROOT / "handoff/fixtures/v1/accepted/routine-intake-text.json").read_text(
            encoding="utf-8"
        )
    )
    marker = "SURROGATE_MARKER"
    doc["turns"][0]["text"] = marker + " " + doc["turns"][0]["text"]
    with_surrogate = json.dumps(doc).replace(marker, "\\ud800" + marker)
    with pytest.raises(HandoffRejected) as exc:
        accept_handoff(with_surrogate.encode("utf-8"))
    assert exc.value.reason == RejectionReason.MALFORMED

    with pytest.raises(HandoffRejected) as exc:
        accept_handoff(b'{"contract":"cst.completed_session","contract":"cst.completed_session"}')
    assert exc.value.reason == RejectionReason.MALFORMED


def test_scenario_bytes_rejects_unknown_id() -> None:
    assert scenario_bytes("routine_intake")
    with pytest.raises(ConfigurationError):
        scenario_bytes("unknown_scenario")
