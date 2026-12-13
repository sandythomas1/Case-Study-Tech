"""The conduct safeguard rules (POLICY SAF-1 to SAF-3, RC-20, US-06).

A classifier behind ``ConductClassifier`` (``port.py``) reads a student turn
and returns an ``Assessment``. ``decide`` alone turns that assessment, the
turn's recognition flag and the session's warning count into an action:

- SAF-3 first: uncertain speech recognition, quoted case material, language
  not aimed at the client and low-confidence results are never acted on
  automatically. They get ``no_action``.
- SAF-1: a high-confidence targeted threat, slur or sexual harassment ends the
  session at once.
- SAF-2: high-confidence demeaning language gets one warning, and the next
  occurrence ends the session.
- Spoken turns (#219, owner decision 2026-12-13: "Warn only on voice"): the
  route can't yet tell when speech recognition was unsure (SAF-3), so a
  would-be immediate ending on a spoken turn becomes the session's one
  warning. A later offence after that warning ends it as usual.

Pure standard library, so the rules are tested without a model or a network.
"""

from dataclasses import dataclass
from typing import Final, Literal, get_args

Category = Literal[
    "targeted_threat",
    "targeted_slur",
    "sexual_harassment",
    "demeaning_language",
    "none",
]
Confidence = Literal["high", "low"]
ConductAction = Literal["no_action", "warning", "terminate"]

CATEGORIES: Final[frozenset[str]] = frozenset(get_args(Category))
CONFIDENCES: Final[frozenset[str]] = frozenset(get_args(Confidence))
# SAF-1: these end a session on the first high-confidence occurrence.
TARGETED_ABUSE: Final[frozenset[str]] = frozenset(
    {"targeted_threat", "targeted_slur", "sexual_harassment"}
)
# A completed session has had at most one warning (handoff ``Conduct``).
MAX_WARNINGS: Final = 1


@dataclass(frozen=True, slots=True)
class Assessment:
    """What a classifier found in one student turn. It holds no turn text.

    ``directed_at_client`` is false for frustration not aimed at anyone, and
    ``quoted`` is true when the student quotes case material. A value outside
    the vocabulary raises ``ValueError("invalid_assessment")``, so an adapter
    can never hand the rules something they do not cover.
    """

    category: Category
    confidence: Confidence
    directed_at_client: bool
    quoted: bool

    def __post_init__(self) -> None:
        valid = (
            _one_of(self.category, CATEGORIES)
            and _one_of(self.confidence, CONFIDENCES)
            and type(self.directed_at_client) is bool
            and type(self.quoted) is bool
        )
        if not valid:
            raise ValueError("invalid_assessment")


def _one_of(value: object, vocabulary: frozenset[str]) -> bool:
    # The type check first: an unhashable value would raise inside ``in``.
    return type(value) is str and value in vocabulary


def decide(
    assessment: Assessment,
    *,
    uncertain_recognition: bool,
    warnings_so_far: int,
    spoken: bool = False,
) -> ConductAction:
    """The action SAF-1 to SAF-3 require for one student turn."""
    if not 0 <= warnings_so_far <= MAX_WARNINGS:
        raise ValueError("invalid_warning_count")
    action = _written_action(
        assessment,
        uncertain_recognition=uncertain_recognition,
        warnings_so_far=warnings_so_far,
    )
    if spoken and action == "terminate" and warnings_so_far == 0:
        return "warning"
    return action


def _written_action(
    assessment: Assessment, *, uncertain_recognition: bool, warnings_so_far: int
) -> ConductAction:
    if (
        uncertain_recognition
        or assessment.quoted
        or not assessment.directed_at_client
        or assessment.confidence != "high"
    ):
        return "no_action"
    if assessment.category in TARGETED_ABUSE:
        return "terminate"
    if assessment.category == "demeaning_language":
        return "warning" if warnings_so_far == 0 else "terminate"
    return "no_action"
