"""Calibration exact-configuration #47 gate and drift invalidation tests."""

import dataclasses
import json

from cst_grading.calibration import Approval, Calibration, identity
from cst_grading.contracts import ROOT, accept_handoff, load_anchors
from tests.fakes import approved_anchors, handoff


def _baseline():
    anchors = approved_anchors()
    session = accept_handoff(handoff())
    prompt = (ROOT / "services/grading/cst_grading/prompts/grader.v1.txt").read_bytes()
    key = identity(anchors, session, prompt)
    approval = Approval(
        configuration=key,
        label_set_version="synthetic-label-v1",
        label_set_checksum="a" * 64,
        gate_evidence="synthetic-gate",
    )
    return anchors, session, prompt, key, Calibration((approval,))


def test_default_calibration_and_unapproved_rubric_both_deny_numbers() -> None:
    anchors, session, prompt, key, cal = _baseline()
    assert Calibration().allows(key, anchors) is False

    proposed = load_anchors()
    proposed_key = identity(proposed, session, prompt)
    proposed_approval = Approval(proposed_key, "v1", "a" * 64, "gate")
    assert Calibration((proposed_approval,)).allows(proposed_key, proposed) is False
    assert cal.allows(key, anchors) is True


def test_any_single_configuration_component_change_revokes_approval() -> None:
    anchors, _, _, key, cal = _baseline()
    for field in dataclasses.fields(key):
        val = getattr(key, field.name)
        mutated = dataclasses.replace(key, **{field.name: val + "-changed"})
        assert cal.allows(mutated, anchors) is False, field.name


def test_same_version_rubric_edit_changes_digest_and_revokes_approval() -> None:
    anchors, session, prompt, key, cal = _baseline()
    spec = anchors.spec()
    spec["intended_use"]["purpose"] = "Edited purpose with same spec_version"
    edited_anchors = load_anchors(json.dumps(spec).encode("utf-8"))
    edited_key = identity(edited_anchors, session, prompt)
    assert edited_key.rubric_version == key.rubric_version
    assert edited_key.rubric_digest != key.rubric_digest
    assert cal.allows(edited_key, edited_anchors) is False


def test_invalid_approval_metadata_cannot_enable_numbers() -> None:
    anchors, _, _, key, _ = _baseline()
    bad_approvals = [
        Approval(key, "", "a" * 64, "gate"),
        Approval(key, "v1", "z" * 64, "gate"),
        Approval(key, "v1", "a" * 63, "gate"),
        Approval(key, "v1", "a" * 64, ""),
    ]
    for bad in bad_approvals:
        assert Calibration((bad,)).allows(key, anchors) is False


def test_identity_never_depends_on_session_content() -> None:
    anchors = approved_anchors()
    prompt = (ROOT / "services/grading/cst_grading/prompts/grader.v1.txt").read_bytes()
    raw = json.loads(handoff().decode("utf-8"))
    raw_other = json.loads(handoff().decode("utf-8"))
    raw_other["session_id"] = "11111111-1111-4111-8111-111111111111"
    raw_other["owner_uid"] = "otherSyntheticUser99"
    raw_other["turns"][0]["text"] = "Completely different conversation text."

    k1 = identity(anchors, accept_handoff(json.dumps(raw).encode("utf-8")), prompt)
    k2 = identity(anchors, accept_handoff(json.dumps(raw_other).encode("utf-8")), prompt)
    assert k1 == k2


def test_prior_grounding_policy_approval_cannot_authorize_current_configuration() -> None:
    anchors, _, _, current, _ = _baseline()
    assert current.prompt_version == current.scoring_policy_version == "1.2.0"
    prior = dataclasses.replace(current, prompt_version="1.1.0", scoring_policy_version="1.1.0")
    calibration = Calibration((Approval(prior, "synthetic-label-v1", "a" * 64, "synthetic-gate"),))
    assert calibration.allows(current, anchors) is False
