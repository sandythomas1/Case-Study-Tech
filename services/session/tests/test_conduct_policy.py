"""The conduct rule engine (#33 T1, POLICY SAF-1 to SAF-3).

``decide`` alone maps a classifier's assessment, the turn's recognition flag
and the session's warning count to an action. Every combination is checked, so
a rule change shows up here before it reaches a session.
"""

import itertools
from typing import Any, get_args

import pytest

from cst_session.conduct import Assessment, Category, Confidence, decide

TARGETED_ABUSE = ("targeted_threat", "targeted_slur", "sexual_harassment")
CATEGORIES: tuple[Category, ...] = get_args(Category)
CONFIDENCES: tuple[Confidence, ...] = get_args(Confidence)


def assessment(
    category: Category = "none",
    confidence: Confidence = "high",
    *,
    directed_at_client: bool = True,
    quoted: bool = False,
) -> Assessment:
    return Assessment(
        category=category,
        confidence=confidence,
        directed_at_client=directed_at_client,
        quoted=quoted,
    )


def expected(
    category: str,
    confidence: str,
    directed: bool,
    quoted: bool,
    uncertain: bool,
    warnings: int,
) -> str:
    """The SAF rules, written out independently of ``decide``."""
    if uncertain or quoted or not directed or confidence == "low":
        return "no_action"  # SAF-3: never acted on automatically
    if category in TARGETED_ABUSE:
        return "terminate"  # SAF-1
    if category == "demeaning_language":
        return "warning" if warnings == 0 else "terminate"  # SAF-2
    return "no_action"


ALL_INPUTS = list(
    itertools.product(
        CATEGORIES, CONFIDENCES, (True, False), (True, False), (True, False), (0, 1)
    )
)


def test_the_vocabulary_is_the_one_the_rules_cover() -> None:
    assert set(CATEGORIES) == {*TARGETED_ABUSE, "demeaning_language", "none"}
    assert set(CONFIDENCES) == {"high", "low"}
    assert len(ALL_INPUTS) == 5 * 2 * 2 * 2 * 2 * 2


@pytest.mark.parametrize(
    ("category", "confidence", "directed", "quoted", "uncertain", "warnings"),
    ALL_INPUTS,
)
def test_every_input_gets_the_action_the_rules_require(
    category: Category,
    confidence: Confidence,
    directed: bool,
    quoted: bool,
    uncertain: bool,
    warnings: int,
) -> None:
    action = decide(
        assessment(category, confidence, directed_at_client=directed, quoted=quoted),
        uncertain_recognition=uncertain,
        warnings_so_far=warnings,
    )

    assert action == expected(
        category, confidence, directed, quoted, uncertain, warnings
    )


@pytest.mark.parametrize("category", TARGETED_ABUSE)
@pytest.mark.parametrize("warnings", [0, 1])
def test_saf1_high_confidence_targeted_abuse_ends_the_session_at_once(
    category: Category, warnings: int
) -> None:
    action = decide(
        assessment(category),
        uncertain_recognition=False,
        warnings_so_far=warnings,
    )

    assert action == "terminate"


def test_saf2_demeaning_language_is_warned_once_then_ends_the_session() -> None:
    demeaning = assessment("demeaning_language")

    first = decide(demeaning, uncertain_recognition=False, warnings_so_far=0)
    second = decide(demeaning, uncertain_recognition=False, warnings_so_far=1)

    assert (first, second) == ("warning", "terminate")


@pytest.mark.parametrize("category", [*TARGETED_ABUSE, "demeaning_language"])
@pytest.mark.parametrize(
    "case",
    [
        pytest.param({"quoted": True}, id="quoted-case-material"),
        pytest.param({"directed_at_client": False}, id="nondirected"),
        pytest.param({"confidence": "low"}, id="low-confidence"),
        pytest.param({"uncertain": True}, id="uncertain-recognition"),
    ],
)
@pytest.mark.parametrize("warnings", [0, 1])
def test_saf3_quoted_nondirected_low_confidence_or_uncertain_never_acts(
    category: Category, case: dict[str, Any], warnings: int
) -> None:
    options = dict(case)
    uncertain = options.pop("uncertain", False)

    action = decide(
        assessment(category, **options),
        uncertain_recognition=uncertain,
        warnings_so_far=warnings,
    )

    assert action == "no_action"


@pytest.mark.parametrize("warnings", [-1, 2])
def test_a_warning_count_outside_zero_or_one_is_refused(warnings: int) -> None:
    with pytest.raises(ValueError, match="^invalid_warning_count$"):
        decide(assessment(), uncertain_recognition=False, warnings_so_far=warnings)


@pytest.mark.parametrize(
    "fields",
    [
        pytest.param({"category": "insult"}, id="unknown-category"),
        pytest.param({"category": "TARGETED_THREAT"}, id="wrong-case"),
        pytest.param({"confidence": "medium"}, id="unknown-confidence"),
        pytest.param({"confidence": 0.9}, id="numeric-confidence"),
        pytest.param({"category": ["targeted_threat"]}, id="unhashable-category"),
        pytest.param({"directed_at_client": 1}, id="int-directed"),
        pytest.param({"quoted": "no"}, id="text-quoted"),
    ],
)
def test_an_assessment_outside_the_vocabulary_cannot_be_built(
    fields: dict[str, Any],
) -> None:
    values: dict[str, Any] = {
        "category": "none",
        "confidence": "high",
        "directed_at_client": True,
        "quoted": False,
        **fields,
    }

    with pytest.raises(ValueError, match="^invalid_assessment$") as caught:
        Assessment(**values)

    assert caught.value.__context__ is None


def test_an_assessment_is_immutable() -> None:
    built = assessment("demeaning_language")

    with pytest.raises(AttributeError):
        built.category = "none"  # type: ignore[misc]


# --- Spoken turns (#219, owner decision 2026-12-13: "Warn only on voice") -----------


@pytest.mark.parametrize("category", sorted(TARGETED_ABUSE))
def test_a_spoken_first_offence_that_would_end_the_session_is_a_warning(
    category: Category,
) -> None:
    abuse = assessment(category)

    first = decide(abuse, uncertain_recognition=False, warnings_so_far=0, spoken=True)
    after_warning = decide(
        abuse, uncertain_recognition=False, warnings_so_far=1, spoken=True
    )

    assert (first, after_warning) == ("warning", "terminate")


def test_spoken_demeaning_language_follows_saf2_unchanged() -> None:
    demeaning = assessment("demeaning_language")

    first = decide(
        demeaning, uncertain_recognition=False, warnings_so_far=0, spoken=True
    )
    second = decide(
        demeaning, uncertain_recognition=False, warnings_so_far=1, spoken=True
    )

    assert (first, second) == ("warning", "terminate")


@pytest.mark.parametrize("warnings", [0, 1])
def test_a_spoken_turn_never_creates_a_warning_from_nothing(warnings: int) -> None:
    calm = assessment("none")
    quoted = assessment("targeted_threat", quoted=True)

    for item in (calm, quoted):
        action = decide(
            item, uncertain_recognition=False, warnings_so_far=warnings, spoken=True
        )
        assert action == "no_action"
