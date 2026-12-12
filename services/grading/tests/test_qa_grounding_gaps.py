"""#36 independent QA regressions: prose spellings the grounding and label guards miss.

Each gap case drives the production default (no contextual validator, the citation-only branch of
the owner decision of 2026-12-11) through GradingApplication.grade. Every listed text names a
fabricated turn, an invented inline quotation, the instrument label or a numerical result, so the
report must fail with no feedback, no numbers and no receipt. Controls pin wording that must keep
passing so a fix does not over-reject. Synthetic handoffs and grader responses only.
"""

import asyncio
import copy

import pytest

from cst_grading.contracts import accept_handoff
from tests.fakes import SyntheticGrader, SyntheticReceipt, handoff, proposal_dict
from tests.test_application import _configured

NUMERICAL_KEYS = {"categories", "overall", "scale"}


def _grade(text, *, section="strengths", scenario="routine_intake"):
    data = copy.deepcopy(proposal_dict(accept_handoff(handoff(scenario))))
    data[section][0]["text"] = text
    receipt = SyntheticReceipt()
    app = _configured(scenario=scenario, grader=SyntheticGrader(data), evidence=None, receipt=receipt)
    return asyncio.run(app.grade(handoff(scenario))), receipt


def _assert_rejected(report, receipt):
    assert report["state"] == "failed"
    assert report["actions"] == ["new_practice"]
    assert report["score_record_saved"] is False
    assert not {"strengths", "next_steps"} & report.keys()
    assert not NUMERICAL_KEYS & report.keys()
    assert receipt.candidates == []


# The synthetic routine handoff has 5 turns, so turn 47 is fabricated.
FABRICATED_PROSE_TURNS = {
    "turn_number": "You explored the concern in turn number 47.",
    "turn_no": "You explored the concern in turn no. 47.",
    "turn_hyphen": "You explored the concern in turn-47.",
    "ordinal": "You explored the concern in the 47th turn.",
    "fullwidth_digits": "You explored the concern in turn ４７.",
    "arabic_indic_digits": "You explored the concern in turn ٤٧.",
    "zero_width_split": "You explored the concern in tu​rn 47.",
    "cyrillic_te": "You explored the concern in тurn 47.",
}


@pytest.mark.parametrize("section", ["strengths", "next_steps"])
@pytest.mark.parametrize("text", FABRICATED_PROSE_TURNS.values(), ids=FABRICATED_PROSE_TURNS.keys())
def test_fabricated_prose_turn_reference_rejects_the_report(text, section):
    report, receipt = _grade(text, section=section)
    _assert_rejected(report, receipt)
    assert report["failure"]["reason"] == "evidence_check"


INVENTED_INLINE_QUOTES = {
    "dingbat_double": "You said ❝Invented transcript wording❞.",
    "dingbat_single": "You said ❛Invented transcript wording❜.",
    "fullwidth_apostrophe": "You said ＇Invented transcript wording＇.",
    "double_prime": "You said ″Invented transcript wording″.",
    "low9_reversed9": "You said ‚Invented transcript wording‛.",
    "modifier_apostrophe": "You said ʼInvented transcript wordingʼ.",
    "glued_plural_closing": "You said'Invented wordings'.",
}


@pytest.mark.parametrize("text", INVENTED_INLINE_QUOTES.values(), ids=INVENTED_INLINE_QUOTES.keys())
def test_invented_inline_quotation_rejects_the_report(text):
    report, receipt = _grade(text)
    _assert_rejected(report, receipt)
    assert report["failure"]["reason"] == "evidence_check"


INSTRUMENT_LABEL_LOOKALIKES = {
    "cyrillic": "Your МІТІ result was strong.",
    "greek": "Your ΜΙΤΙ result was strong.",
    "mixed_cyrillic_i": "Your MІTI result was strong.",
    "combining_acute_composes": "Your ḾITI result was strong.",
    "lowercase_l_for_i": "Your MlTl result was strong.",
    "en_dash_separated": "Your M–I–T–I result was strong.",
    "middle_dot_separated": "Your M·I·T·I result was strong.",
    "slash_separated": "Your M/I/T/I result was strong.",
    "glued_suffix": "Your MITIscore was strong.",
}


@pytest.mark.parametrize("text", INSTRUMENT_LABEL_LOOKALIKES.values(), ids=INSTRUMENT_LABEL_LOOKALIKES.keys())
def test_instrument_label_lookalikes_reject_the_report(text):
    report, receipt = _grade(text, scenario="resistant_client")
    _assert_rejected(report, receipt)


NUMERICAL_RESULTS_IN_PROSE = {
    "average": "Your average came out at 3.6.",
    "rated": "You were rated 4 on empathy.",
    "spelled_fraction": "You earned four out of five on empathy.",
    "spelled_level": "You performed at level four.",
}


@pytest.mark.parametrize("text", NUMERICAL_RESULTS_IN_PROSE.values(), ids=NUMERICAL_RESULTS_IN_PROSE.keys())
def test_citation_only_narrative_never_carries_a_numerical_result_in_prose(text):
    report, receipt = _grade(text)
    _assert_rejected(report, receipt)


ALLOWED_WORDING = {
    "mi_principles": ("resistant_client", "You applied MI principles such as reflective listening."),
    "turn_taking": ("routine_intake", "Your turn-taking was smooth."),
    "contraction": ("routine_intake", "You didn’t dismiss the client’s concern."),
    "plural_possessive": ("routine_intake", "You respected the clients' pace."),
}


@pytest.mark.parametrize(("scenario", "text"), ALLOWED_WORDING.values(), ids=ALLOWED_WORDING.keys())
def test_ordinary_feedback_wording_still_delivers_the_narrative(scenario, text):
    report, receipt = _grade(text, scenario=scenario)
    assert report["state"] == "narrative_only"
    assert report["strengths"][0]["text"] == text
    assert not NUMERICAL_KEYS & report.keys()
    assert receipt.candidates == []


# --- QA retest after fix round 1 (0b4c16e): spellings the new prose detectors still miss ------

STILL_UNDETECTED_TURN_REFERENCES = {
    "parenthesized": "You explored the concern in turn (47).",
    "t_space": "You explored the concern (T 47).",
    "numero_sign": "You explored the concern in turn n\u00b0 47.",
    "message_number_word": "You explored the concern in message forty-seven.",
    "armenian_u": "You explored the concern in t\u057drn 47.",
    "cyrillic_ghe_for_r": "You explored the concern in tu\u0433n 47.",
}


@pytest.mark.parametrize(
    "text", STILL_UNDETECTED_TURN_REFERENCES.values(), ids=STILL_UNDETECTED_TURN_REFERENCES.keys()
)
def test_round2_fabricated_prose_turn_reference_rejects_the_report(text):
    report, receipt = _grade(text)
    _assert_rejected(report, receipt)
    assert report["failure"]["reason"] == "evidence_check"


STILL_UNDETECTED_QUOTES = {
    "modifier_double_apostrophe": "You said \u02eeInvented wording\u02ee.",
    "okina": "You said \u02bbInvented wording\u02bb.",
    "ditto_mark": "You said \u3003Invented wording\u3003.",
    "modifier_prime": "You said \u02b9Invented wording\u02b9.",
    "ornament_quotes": "You said \U0001f676Invented wording\U0001f677.",
}


@pytest.mark.parametrize("text", STILL_UNDETECTED_QUOTES.values(), ids=STILL_UNDETECTED_QUOTES.keys())
def test_round2_invented_inline_quotation_rejects_the_report(text):
    report, receipt = _grade(text)
    _assert_rejected(report, receipt)
    assert report["failure"]["reason"] == "evidence_check"


STILL_UNDETECTED_INSTRUMENT_NAMES = {
    "small_capital_i": "Your M\u026aT\u026a result was strong.",
    "cherokee_lookalikes": "Your \u13b7\u13a5\u13a2\u13a5 result was strong.",
    "plural": "Both MITIs were strong.",
    "glued_prefix": "Your theMITI result was strong.",
    "hyphenated_full_name": "Your Motivational Interviewing Treatment-Integrity result was strong.",
}


@pytest.mark.parametrize(
    "text", STILL_UNDETECTED_INSTRUMENT_NAMES.values(), ids=STILL_UNDETECTED_INSTRUMENT_NAMES.keys()
)
def test_round2_instrument_name_variants_reject_the_report(text):
    report, receipt = _grade(text, scenario="resistant_client")
    _assert_rejected(report, receipt)


STILL_UNDETECTED_NUMERICAL_RESULTS = {
    "was_a_4": "Your empathy was a 4.",
    "earned_a_4": "You earned a 4 on reflections.",
    "label_colon": "Empathy: 4.",
    "points": "You earned 3.5 points for empathy.",
}


@pytest.mark.parametrize(
    "text", STILL_UNDETECTED_NUMERICAL_RESULTS.values(), ids=STILL_UNDETECTED_NUMERICAL_RESULTS.keys()
)
def test_round2_citation_only_narrative_never_carries_a_numerical_result(text):
    report, receipt = _grade(text)
    _assert_rejected(report, receipt)


# Ordinary counseling feedback that fix round 1 now rejects, failing the whole report.
FALSELY_REJECTED_WORDING = {
    "first_response": ("resistant_client", "Your first response to the client's frustration was calm."),
    "first_exchange": ("routine_intake", "In the first exchange you built rapport."),
    "turn_verb_number_word": ("routine_intake", "Try to turn one closed question into an open question."),
    "importance_rating": ("resistant_client", "Use an importance rating to explore the client's motivation."),
    "enact_change": ("resistant_client", "Help the client enact one small change this week."),
}


@pytest.mark.parametrize(("scenario", "text"), FALSELY_REJECTED_WORDING.values(),
                         ids=FALSELY_REJECTED_WORDING.keys())
def test_round2_ordinary_feedback_wording_is_not_rejected(scenario, text):
    report, receipt = _grade(text, scenario=scenario)
    assert report["state"] == "narrative_only"
    assert report["strengths"][0]["text"] == text
    assert not NUMERICAL_KEYS & report.keys()
    assert receipt.candidates == []


ORDINARY_WORDING_ROUND2 = {
    "open_question": ("routine_intake", "You asked an open question early on."),
    "reflections_heard": ("resistant_client", "Your reflections helped the client feel heard."),
    "named_ambivalence": ("resistant_client", "You named the client's ambivalence."),
    "rolled_with_sustain_talk": ("resistant_client", "You rolled with the client's sustain talk instead of arguing."),
    "mi_spirit": ("resistant_client", "You showed the MI spirit of partnership and evocation."),
    "oars": ("resistant_client", "You used OARS skills, especially affirmations."),
    "scaling_question": ("resistant_client", "Ask the client to rate their readiness from 0 to 10."),
    "average_of_two": ("routine_intake", "You used an average of two reflections per question."),
    "three_of_five": ("routine_intake", "Three of your five questions were open."),
    "developing_rapport": ("routine_intake", "You were developing rapport throughout."),
    "consistent_level_of_warmth": ("routine_intake", "You showed a consistent level of warmth."),
}


@pytest.mark.parametrize(("scenario", "text"), ORDINARY_WORDING_ROUND2.values(),
                         ids=ORDINARY_WORDING_ROUND2.keys())
def test_round2_ordinary_feedback_wording_still_delivers_the_narrative(scenario, text):
    report, receipt = _grade(text, scenario=scenario)
    assert report["state"] == "narrative_only"
    assert report["strengths"][0]["text"] == text
    assert receipt.candidates == []
