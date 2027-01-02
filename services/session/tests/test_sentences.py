"""Where a reply may be split for speech (#288). Every line is made up."""

import pytest

from cst_session.sentences import MIN_SPOKEN_CHARS, spoken_parts

LONG_A = "I have been staying late at the library most nights."
LONG_B = "My roommate says I never want to do anything fun."
LONG_C = "Honestly, I am not sure that talking about it helps."


def test_a_reply_is_split_at_its_sentence_ends() -> None:
    assert spoken_parts(f"{LONG_A} {LONG_B} {LONG_C}") == [LONG_A, LONG_B, LONG_C]


@pytest.mark.parametrize("text", [LONG_A, "Yeah.", "no punctuation at all", "Fine 😢"])
def test_one_sentence_or_less_stays_whole(text: str) -> None:
    assert spoken_parts(text) == [text]


@pytest.mark.parametrize("text", ["", "   ", "\n"])
def test_nothing_to_say_gives_no_parts(text: str) -> None:
    assert spoken_parts(text) == []


def test_a_short_sentence_stays_with_the_next_one() -> None:
    assert spoken_parts(f"Yeah. I guess. {LONG_A} {LONG_B}") == [
        f"Yeah. I guess. {LONG_A}",
        LONG_B,
    ]


def test_a_short_last_sentence_stays_with_the_one_before() -> None:
    assert spoken_parts(f"{LONG_A} {LONG_B} I guess.") == [LONG_A, f"{LONG_B} I guess."]


@pytest.mark.parametrize(
    ("before", "after"),
    [
        (
            "The counselor I saw at my old school was called Dr.",
            "Lee and she was always very kind to me back then.",
        ),
        (
            "I keep telling everyone that I am doing fine, but...",
            "I do not really think that I am fine any more.",
        ),
        (
            "I keep telling everyone that I am doing fine, but\u2026",
            "I do not really think that I am fine any more.",
        ),
        (
            "She just looked at me and said, \u201cI thought that you...\u201d",
            "I walked out before she could finish the sentence.",
        ),
        (
            "I have to be up for my first class at eight a.m.",
            "Mondays are the worst because I never sleep on Sundays.",
        ),
        (
            "I am only taking one class that I like this year, U.S.",
            "History with a professor who actually remembers my name.",
        ),
        (
            "The person who told me to come and talk to you was J.",
            "R. Smith from the housing office, if you know them at all.",
        ),
        (
            "My mother calls every night and asks how are you?",
            "and then she never waits for me to answer her.",
        ),
    ],
)
def test_there_is_no_break_where_a_speaker_would_not_stop(
    before: str, after: str
) -> None:
    # Each side is long enough to stand alone, so only the pause rule joins them.
    assert min(len(before), len(after)) >= MIN_SPOKEN_CHARS

    assert spoken_parts(f"{before} {after}") == [f"{before} {after}"]


def test_a_number_is_never_split() -> None:
    text = "It went from a little under 7.5 hours of sleep a night down to about 3.5 hours."
    assert spoken_parts(text) == [text]


def test_closing_quotes_stay_with_their_sentence() -> None:
    first = "She looked at me and said, “You have changed so much.”"
    assert spoken_parts(f"{first} {LONG_B}") == [first, LONG_B]


@pytest.mark.parametrize(
    "text",
    [
        f"{LONG_A} {LONG_B} {LONG_C}",
        f"  {LONG_A}\n\n{LONG_B}   Okay. ",
        f"Yeah. {LONG_A} Wait... {LONG_B}! {LONG_C}? No.",
        "A. B. C. D. E.",
    ],
)
def test_the_parts_hold_the_same_words_and_never_more_characters(text: str) -> None:
    parts = spoken_parts(text)

    assert " ".join(parts).split() == text.split()
    assert sum(len(part) for part in parts) <= len(text)
    assert all(part == part.strip() and part for part in parts)
    if len(parts) > 1:
        assert all(len(part) >= MIN_SPOKEN_CHARS for part in parts)
