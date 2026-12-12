"""#36 fix round 1: prose detectors, end to end through the citation-only default.

Every rejected text names a turn, quotes inline, names an instrument or states a numerical
result, so the report fails with no feedback, numbers or receipt. Every control is ordinary
counseling feedback that must keep delivering the narrative: a false rejection tells a student
that grading failed. Synthetic handoffs and grader responses only.
"""

import asyncio
import copy
import json

import pytest

from cst_grading.contracts import accept_handoff
from tests.fakes import SyntheticGrader, SyntheticReceipt, handoff, proposal_dict
from tests.test_application import _configured

NUMERICAL_KEYS = {"categories", "overall", "scale"}


def _grade(text, *, scenario="routine_intake", section="strengths"):
    data = copy.deepcopy(proposal_dict(accept_handoff(handoff(scenario))))
    data[section][0]["text"] = text
    receipt = SyntheticReceipt()
    app = _configured(scenario=scenario, grader=SyntheticGrader(data), evidence=None, receipt=receipt)
    return asyncio.run(app.grade(handoff(scenario))), receipt


def _assert_rejected(report, receipt, reason):
    assert report["state"] == "failed"
    assert report["failure"]["reason"] == reason
    assert report["actions"] == ["new_practice"]
    assert not {"strengths", "next_steps"} & report.keys()
    assert not NUMERICAL_KEYS & report.keys()
    assert receipt.candidates == []


TURN_REFERENCES = [
    "You explored the concern in turn number 47.",
    "You explored the concern in turn no. 47.",
    "You explored the concern in turn-47.",
    "You explored the concern in the 47th turn.",
    "You explored the concern in turn seven.",
    "You explored the concern in your turn seven.",
    "You explored the concern in turns three and four.",
    "You explored the concern in turn (47).",
    "You explored the concern (T 47).",
    "You explored the concern in turn n\u00b0 47.",
    "You explored the concern in turn number: 7.",
    "You explored the concern in the turn numbered 7.",
    "You explored the concern in line 7.",
    "You explored the concern in message forty-seven.",
    "You explored the concern in turn\u2800 7.",
    "You explored the concern in turn\u3164 7.",
    "You explored the concern in t\u057drn 47.",
    "You explored the concern in tu\u0433n 47.",
    "You explored the concern in turns 3 and 4.",
    "You explored the concern in message 3.",
    "You explored the concern in response #2.",
    "You explored the concern in reply 4.",
    "You explored the concern in utterance 3.",
    "You explored the concern in statement 2.",
    "You explored the concern in exchange 5.",
    "You explored the concern at #7.",
    "You explored the concern in T7.",
    "You explored the concern in tu\u00adrn 47.",
    "You explored the concern in τurn 4.",
    "You explored the concern in turn ٤٧.",
]


@pytest.mark.parametrize("section", ["strengths", "next_steps"])
@pytest.mark.parametrize("text", TURN_REFERENCES)
def test_prose_turn_references_fail_the_evidence_check(text, section):
    report, receipt = _grade(text, section=section)
    _assert_rejected(report, receipt, "evidence_check")


INLINE_QUOTATIONS = [
    "You said ‘Invented wording’.",
    "You said ‚Invented wording‛.",
    "You said ‵Invented wording‵.",
    "You said ‶Invented wording‶.",
    "You said ״Invented wording״.",
    "You said ׳Invented wording׳.",
    "You said ❝Invented wording❞.",
    "You said ＂Invented wording＂.",
    "You said’Invented wording’.",
    "You said «Invented wording».",
    "You said \u02eeInvented wording\u02ee.",
    "You said \u02bbInvented wording\u02bb.",
    "You said \u02bdInvented wording\u02bd.",
    "You said \u02b9Invented wording\u02b9.",
    "You said \ua78cInvented wording\ua78c.",
    "You said \u3003Invented wording\u3003.",
    "You said \u276eInvented wording\u276f.",
    "You said \u2e42Invented wording\u201c.",
    "You said \U0001f676Invented wording\U0001f677.",
    "You said <<Invented wording>>.",
]


@pytest.mark.parametrize("text", INLINE_QUOTATIONS)
def test_inline_quotations_fail_the_evidence_check(text):
    report, receipt = _grade(text)
    _assert_rejected(report, receipt, "evidence_check")


INSTRUMENT_NAMES = [
    "Your M I T I result was strong.",
    "Your MI TI result was strong.",
    "Your C.T.S-R result was strong.",
    "Your CCS-R result was strong.",
    "Your ЕNACT result was strong.",
    "Your S·I·R·I result was strong.",
    "Your F.I.S. result was strong.",
    "Your OSCE-style result was strong.",
    "Your miti4 result was strong.",
    "Your \u1d0d\u026a\u1d1b\u026a result was strong.",
    "Your m\u0131t\u0131 result was strong.",
    "Your EQ\u03c5IP result was strong.",
    "Your \u0585SCE result was strong.",
    "Your Treatment-Integrity result was strong.",
    "Your TreatmentIntegrity result was strong.",
    "The MITIs show progress.",
    "Your MITIv4 result was strong.",
    "yourMITI result was strong.",
    "Help the client ENACT one small change.",
    "Your enact score was strong.",
]

# Every term scripts/ci/check_anchor_spec.py bans in anchors stays banned in prose.
ANCHOR_BANNED_TERMS = [
    "MITI", "ENACT", "EQUIP", "CTRS", "CTS-R", "CCS-R", "FIS", "SIRI", "OSCE", "EPAS", "BSED",
    "Treatment Integrity", "Counselor Competencies Scale", "Cognitive Therapy Scale",
    "Suicide Intervention Response",
]


@pytest.mark.parametrize("term", ANCHOR_BANNED_TERMS)
def test_every_anchor_banned_instrument_term_fails_grading_in_prose(term):
    report, receipt = _grade(f"Your {term} work was strong.", scenario="resistant_client")
    _assert_rejected(report, receipt, "grading")


@pytest.mark.parametrize("text", ["You reflected 80% of the time.", "You reflected 80 percent of the time."])
def test_percentages_fail_grading_in_prose(text):
    report, receipt = _grade(text)
    _assert_rejected(report, receipt, "grading")


@pytest.mark.parametrize("text", INSTRUMENT_NAMES)
def test_instrument_names_fail_grading(text):
    report, receipt = _grade(text, scenario="resistant_client")
    _assert_rejected(report, receipt, "grading")


NUMERICAL_RESULTS = [
    "You scored a 4 on empathy.",
    "You were rated 4 on empathy.",
    "You were graded at 3.5 on empathy.",
    "Your average came out at 3.6.",
    "Your average was ３.６.",
    "You earned four out of five on empathy.",
    "You earned 4 of 5 on empathy.",
    "You earned 3.5⁄5 on empathy.",
    "You performed at level four.",
    "You performed at the Developing level.",
    "Your reflections were rated as Advanced.",
    "Your Consistent-level work showed.",
    "Your empathy was a 4.",
    "You earned a 4 on reflections.",
    "Empathy: 4.",
    "You earned 3.5 points for empathy.",
    "I would rate you a 4 on empathy.",
    "You performed at an Emerging level in empathy.",
    "You worked at Developing level on reflections.",
    "Empathy landed at level-4.",
    "Empathy was four of five.",
    "Empathy is level IV.",
    "Empathy: 4 on a five-point scale.",
    "Empathy earned four stars.",
    "Your score was 4.",
    "Your score of 4 shows growth.",
]


@pytest.mark.parametrize("text", NUMERICAL_RESULTS)
def test_numerical_results_in_narrative_prose_fail_grading(text):
    report, receipt = _grade(text)
    _assert_rejected(report, receipt, "grading")


ORDINARY_FEEDBACK = [
    "Your turn-taking was smooth.",
    "You took turns listening and reflecting.",
    "You made two good points.",
    "Two of your questions were closed.",
    "Your third question opened things up.",
    "That was a strong reflection. Two things stood out.",
    "A response one might offer is a reflection of feeling.",
    "In your next reply, try a reflection.",
    "At first, your tone was hesitant.",
    "Overall, you made two good points.",
    "You asked an average of two open questions.",
    "On average you asked two questions.",
    "Graded exposure could be a later step.",
    "You asked the client to rate their mood from 1 to 10.",
    "You maintained a consistent level of warmth.",
    "You showed a developing sense of rapport.",
    "You showed advanced skill in summarizing.",
    "You applied MI principles such as reflective listening.",
    "You equipped the client with coping skills.",
    "You enacted the plan you both agreed on.",
    "You'll want to slow down; I'd suggest you're gentler.",
    "You didn’t dismiss the client’s concern.",
    "You respected the clients' pace.",
    "You reflected the client's worry about losing two jobs.",
    "Your first response to the client's frustration was calm.",
    "You explored the concern in your seventh turn.",
    "In the third client response you heard ambivalence.",
    "Try to turn one closed question into an open question.",
    "Take turns one at a time.",
    "In response, one option is a reflection.",
    "Use an importance rating to explore the client's motivation.",
    "Ask for a rating of their anxiety level.",
    "Use a readiness rating from 0 to 10.",
    "Help the client enact one small change this week.",
    "You asked 4 open questions.",
    "You used 3 reflections and 2 summaries.",
    "You made 2 points about sleep.",
    "You got two points across clearly.",
    "The session was a one on one conversation.",
    "It was a 4-minute pause before you spoke.",
    "The client was one of five siblings.",
    "On a deeper level I noticed your warmth.",
    "You engaged at a consistent level throughout.",
    "Structure: you set two clear goals.",
    "Your score on this practice is not shown here.",
]


@pytest.mark.parametrize("text", ORDINARY_FEEDBACK)
def test_ordinary_counseling_feedback_still_delivers_the_narrative(text):
    report, receipt = _grade(text, scenario="resistant_client")
    assert report["state"] == "narrative_only"
    assert report["strengths"][0]["text"] == text
    assert receipt.candidates == []


def _cited(quote, text="You have real skill here, and I hear it."):
    raw = json.loads(handoff())
    student = next(t for t in raw["turns"] if t["speaker"] == "student")
    student["text"] = text
    body = json.dumps(raw).encode()
    data = proposal_dict(accept_handoff(body))
    data["strengths"][0]["evidence"][0]["quote"] = quote
    receipt = SyntheticReceipt()
    app = _configured(grader=SyntheticGrader(data), evidence=None, receipt=receipt)
    return asyncio.run(app.grade(body)), receipt


@pytest.mark.parametrize("quote", ["kill", "skil", "ill here", "real ski", "I", "e", ","])
def test_cited_excerpts_cut_mid_word_or_without_a_word_fail_the_evidence_check(quote):
    report, receipt = _cited(quote)
    _assert_rejected(report, receipt, "evidence_check")


@pytest.mark.parametrize("quote", ["skill", "real skill here,", "You have", "I hear it."])
def test_cited_excerpts_on_word_edges_are_accepted(quote):
    report, receipt = _cited(quote)
    assert report["state"] == "narrative_only"
    assert report["strengths"][0]["evidence"][0]["quote"] == quote


CRISIS_TEXT = "I'm feeling non-suicidal, I don\u2019t want to hurt myself, and it wasn't easy."


@pytest.mark.parametrize("quote", ["suicidal", "t want to hurt myself", "wasn", "m feeling non", "non"])
def test_excerpts_cut_at_an_apostrophe_or_hyphen_change_meaning_and_fail(quote):
    report, receipt = _cited(quote, CRISIS_TEXT)
    _assert_rejected(report, receipt, "evidence_check")


@pytest.mark.parametrize(
    "quote", ["non-suicidal", "I don\u2019t want to hurt myself", "it wasn't easy.", "I'm feeling"]
)
def test_whole_words_with_apostrophes_and_hyphens_are_citable(quote):
    report, receipt = _cited(quote, CRISIS_TEXT)
    assert report["state"] == "narrative_only"
    assert report["strengths"][0]["evidence"][0]["quote"] == quote
