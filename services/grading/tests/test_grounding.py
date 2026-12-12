"""#36 synthetic grounding and rejection before numerical authorization."""

import asyncio
import copy
import json

import pytest

from cst_grading.contracts import accept_handoff, load_anchors
from cst_grading.models import parse_proposal
from cst_grading.policy import EvidenceError, validate_proposal
from tests.fakes import SyntheticGrader, SyntheticReceipt, handoff, proposal_dict
from tests.test_application import _configured


@pytest.mark.parametrize("section", ["strengths", "next_steps"])
@pytest.mark.parametrize(
    "defect", ["missing", "turn", "speaker", "quote", "inline", "multiline", "inline_turn", "plural_turns"]
)
def test_invalid_feedback_never_reaches_semantics_calibration_or_receipt(section, defect):
    data = copy.deepcopy(proposal_dict())
    item = data[section][0]
    if defect == "missing":
        item["evidence"] = []
    elif defect == "turn":
        item["evidence"][0]["turn"] = 500
    elif defect == "speaker":
        item["evidence"][0]["speaker"] = "client"
    elif defect == "quote":
        item["evidence"][0]["quote"] = "Invented transcript wording"
    elif defect == "inline":
        item["text"] = 'You said "Invented transcript wording".'
    elif defect == "multiline":
        item["text"] = 'You said "Invented\ntranscript wording".'
    elif defect == "inline_turn":
        item["text"] = "You explored the client's concern in turn #499."
    else:
        item["text"] = "You explored the concern in turns 499 and 500."

    class Unreachable:
        async def validate(self, **kwargs):
            pytest.fail("Rejected evidence reached contextual validation")

        def allows(self, *args):
            pytest.fail("Rejected evidence reached calibration")

    receipt = SyntheticReceipt()
    app = _configured(grader=SyntheticGrader(data), evidence=Unreachable(),
                      calibration=Unreachable(), receipt=receipt)
    report = asyncio.run(app.grade(handoff()))
    assert report["state"] == "failed"
    assert report["failure"] == {"reason": "evidence_check", "conversation_available": False}
    assert report["score_record_saved"] is False
    assert not {"strengths", "next_steps", "categories", "overall", "scale"} & report.keys()
    assert receipt.candidates == []


@pytest.mark.parametrize("marks", [('"', '"'), ("'", "'"), ("“", "”"), ("‘", "’"), ("«", "»"), ("`", "`")])
@pytest.mark.parametrize("section", ["strengths", "next_steps"])
def test_quotations_are_only_allowed_in_structured_evidence(marks, section):
    session = accept_handoff(handoff())
    anchors = load_anchors()
    data = proposal_dict(session, anchors)
    item = data[section][0]
    excerpt = item["evidence"][0]["quote"][:25]
    item["text"] = f"You explored {marks[0]}{excerpt}{marks[1]}."
    with pytest.raises(EvidenceError):
        validate_proposal(parse_proposal(json.dumps(data).encode()), session, anchors)


@pytest.mark.parametrize("text", ["You didn't dismiss the client's concern.", "You didn’t dismiss the client’s concern."])
def test_contractions_are_not_inline_quotes_and_report_literals_are_unchanged(text):
    data = proposal_dict()
    data["strengths"][0]["text"] = text
    report = asyncio.run(_configured(grader=SyntheticGrader(data), evidence=None).grade(handoff()))
    assert report["state"] == "narrative_only"
    assert report["strengths"][0] == data["strengths"][0]
    session = accept_handoff(handoff())
    for section in ("strengths", "next_steps"):
        for item in report[section]:
            assert item["evidence"]
            for citation in item["evidence"]:
                turn = session.turns[citation["turn"] - 1]
                assert citation["speaker"] == turn.speaker
                assert citation["quote"] in turn.text


def test_explicit_semantic_rejection_skips_calibration_and_receipt():
    class Reject:
        async def validate(self, **kwargs):
            return False

    class UnreachableCalibration:
        def allows(self, *args):
            pytest.fail("Contextually rejected evidence reached calibration")

    receipt = SyntheticReceipt()
    report = asyncio.run(_configured(evidence=Reject(), calibration=UnreachableCalibration(),
                                     receipt=receipt).grade(handoff()))
    assert report["state"] == "failed"
    assert report["failure"]["reason"] == "evidence_check"
    assert report["score_record_saved"] is False
    assert receipt.candidates == []


@pytest.mark.parametrize("marks", [("'", "'"), ("‘", "’"), ('"', '"'), ("“", "”")])
def test_quoted_contractions_still_require_attached_evidence(marks):
    session = accept_handoff(handoff())
    anchors = load_anchors()
    data = proposal_dict(session, anchors)
    data["strengths"][0]["text"] = f"You said {marks[0]}I don't hear you{marks[1]}."
    with pytest.raises(EvidenceError):
        validate_proposal(parse_proposal(json.dumps(data).encode()), session, anchors)


@pytest.mark.parametrize("text", ["You said'Invented wording'.", 'You said "Invented wording\u201d.'])
def test_ambiguous_quotation_delimiters_do_not_pass_as_original_prose(text):
    session = accept_handoff(handoff())
    anchors = load_anchors()
    data = proposal_dict(session, anchors)
    data["strengths"][0]["text"] = text
    with pytest.raises(EvidenceError):
        validate_proposal(parse_proposal(json.dumps(data).encode()), session, anchors)


def test_structured_quotes_are_compared_without_normalizing_literals():
    raw = json.loads(handoff())
    student = next(t for t in raw["turns"] if t["speaker"] == "student")
    student["text"] = "Let's discuss café and ＡＢＣ."
    body = json.dumps(raw).encode()
    session = accept_handoff(body)
    data = proposal_dict(session)
    item = data["strengths"][0]
    item["evidence"][0]["quote"] = "ABC"
    report = asyncio.run(_configured(grader=SyntheticGrader(data), evidence=None).grade(body))
    assert report["state"] == "failed"
    assert report["failure"]["reason"] == "evidence_check"

    item["evidence"][0]["quote"] = "ＡＢＣ"
    report = asyncio.run(_configured(grader=SyntheticGrader(data), evidence=None).grade(body))
    assert report["state"] == "narrative_only"
    assert report["strengths"][0] == item


@pytest.mark.parametrize("name", ["MITI", "miti", "ＭＩＴＩ", "M\u200bI\u200cT\u2060I", "M.I.T.I.", "M. I. T. I.", "M I T I", "MITI4", "MITI_result"])
@pytest.mark.parametrize("section", ["strengths", "next_steps"])
def test_instrument_label_variants_never_reach_score_receipt(name, section):
    data = proposal_dict()
    data[section][0]["text"] = f"Your {name} result was strong."
    receipt = SyntheticReceipt()
    report = asyncio.run(_configured(grader=SyntheticGrader(data), receipt=receipt).grade(handoff()))
    assert report["state"] == "failed"
    assert report["score_record_saved"] is False
    assert receipt.candidates == []
