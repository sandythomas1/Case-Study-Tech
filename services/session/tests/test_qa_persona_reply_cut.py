"""QA edge cases for #265: a persona reply cut off at the output cap.

Every case goes through ``AgentPlatformPersona`` on ``httpx.MockTransport`` with
synthetic replies: no network, no model call.
"""

from typing import Any

import httpx
import pytest

from cst_session.persona import PersonaFailure
from cst_session.persona.agent_platform import complete_sentences
from tests.test_agent_platform import Recorder, call, candidate, failure, persona


def _reply(text: str, finish: str) -> httpx.Response:
    body: dict[str, Any] = candidate([{"text": text}], finish=finish)
    return httpx.Response(200, json=body)


def _shown(text: str, finish: str = "MAX_TOKENS") -> str:
    return call(persona(Recorder(lambda _: _reply(text, finish))))


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        # Curly closing quotes stay with their sentence.
        ("She said \u201cI\u2019m done.\u201d Then she", "She said \u201cI\u2019m done.\u201d"),
        ("I said \u2018okay.\u2019 and", "I said \u2018okay.\u2019"),
        # An abbreviation in an earlier, finished sentence does not cut it short.
        ("Dr. Patel said it was fine. But I", "Dr. Patel said it was fine."),
        # Newlines, runs of spaces and a no-break space all end a sentence.
        ("It was hard.\nAnd then my", "It was hard."),
        ("It was hard.   And   then", "It was hard."),
        ("It was hard.\u00a0And", "It was hard."),
        # A trailing emoji after the last full sentence is dropped, never half a word.
        ("It was hard. \U0001f622 and", "It was hard."),
        # Mixed and repeated end marks.
        ("Really?! I", "Really?!"),
        ("Wait... I", "Wait..."),
        ("I said (okay.) and", "I said (okay.)"),
    ],
)
def test_qa_265_cut_reply_ends_at_last_full_sentence(text: str, expected: str) -> None:
    assert _shown(text) == expected


@pytest.mark.parametrize(
    "text",
    [
        "it was just one long thing with no punctuation and",
        "It costs $3.50 and I",
        "\U0001f622",
    ],
)
def test_qa_265_cut_reply_without_a_full_sentence_is_bad_reply(text: str) -> None:
    error = failure(persona(Recorder(lambda _: _reply(text, "MAX_TOKENS"))))
    assert error.code is PersonaFailure.BAD_REPLY


@pytest.mark.parametrize(
    "text",
    [
        "Fine \U0001f622",
        "I talked to Dr. Lee",
        "it was just one long thing with no punctuation",
        "She said \u201cfine\u201d",
    ],
)
def test_qa_265_stop_reply_is_shown_whole(text: str) -> None:
    # A reply the model finished is never trimmed or failed, punctuation or not.
    assert _shown(text, finish="STOP") == text


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("It's hard. I saw Dr. Lee and he", "It's hard."),
        ("My teacher Mrs. Cole keeps", ""),
        ("Ask Mr. Ruiz. He knows", "Ask Mr. Ruiz."),
        # Only whole-word titles: "Edr." is not "Dr.", so it still ends a sentence.
        ("It was Edr. Then I", "It was Edr."),
    ],
)
def test_qa_265_title_abbreviation_is_not_a_sentence_end(text: str, expected: str) -> None:
    # Before the fix the student saw "It's hard. I saw Dr." and "My teacher Mrs.".
    assert complete_sentences(text) == expected
