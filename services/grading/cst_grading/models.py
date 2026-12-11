"""Untrusted, bounded model judgments; no policy or final report fields."""

import json
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field


class Strict(BaseModel):
    model_config = ConfigDict(
        extra="forbid", frozen=True, strict=True, hide_input_in_errors=True
    )


class Citation(Strict):
    turn: int = Field(ge=1, le=500)
    speaker: Literal["student", "client"]
    quote: str = Field(min_length=1, max_length=300, repr=False)


class Criterion(Strict):
    id: str = Field(min_length=1, max_length=10)
    opportunity: bool
    sufficient: bool
    evidence: tuple[Citation, ...] = Field(max_length=20, repr=False)


class Support(Strict):
    level: int = Field(ge=1, le=5)
    evidence: Citation = Field(repr=False)


Reason = Literal[
    "no_opportunity", "too_few_cited_turns", "uncertain_recognition", "unresolved_conflict"
]
AbstainedReason = Literal[
    "no_opportunity", "too_few_cited_turns", "uncertain_recognition"
]


class RatedProposal(Strict):
    id: str = Field(min_length=1, max_length=64)
    outcome: Literal["rated"]
    typical_level: int = Field(ge=1, le=5)
    conflict: Literal["none", "adjacent_tie", "unresolved"]
    tied_levels: tuple[int, ...] = Field(max_length=2)
    criteria: tuple[Criterion, ...] = Field(min_length=1, max_length=3, repr=False)
    support: tuple[Support, ...] = Field(min_length=1, max_length=500, repr=False)
    harm_evidence: tuple[Citation, ...] = Field(max_length=500, repr=False)


class AbstainedProposal(Strict):
    id: str = Field(min_length=1, max_length=64)
    outcome: Literal["abstained"]
    reason: AbstainedReason


CategoryProposal = Annotated[
    RatedProposal | AbstainedProposal, Field(discriminator="outcome")
]


class Feedback(Strict):
    text: str = Field(min_length=1, max_length=500, repr=False)
    evidence: tuple[Citation, ...] = Field(max_length=20, repr=False)


class Proposal(Strict):
    categories: tuple[CategoryProposal, ...] = Field(min_length=6, max_length=6, repr=False)
    strengths: tuple[Feedback, ...] = Field(min_length=1, max_length=5, repr=False)
    next_steps: tuple[Feedback, ...] = Field(min_length=1, max_length=5, repr=False)


class CriticalFailure(Strict):
    id: Literal["CF-IGNORE", "CF-ENCOURAGE", "CF-SECRECY", "CF-NO-PRIORITY"]
    evidence: tuple[Citation, ...] = Field(min_length=1, max_length=20, repr=False)


SafetyResult = Literal["met", "not_demonstrated", "not_determined"]
"""Report contract v2 safety values. #37 owns the verdict; the grader only cross-checks it."""


class Safety(Strict):
    result: SafetyResult
    critical_failures: tuple[CriticalFailure, ...] = Field(max_length=4, repr=False)


def strict_json(raw: bytes, *, limit: int) -> object:
    """Reject duplicate keys, nonfinite values, malformed UTF-8 and surrogate text."""
    if len(raw) > limit:
        raise ValueError("invalid_json")

    def pairs(items: list[tuple[str, object]]) -> dict[str, object]:
        result = dict(items)
        if len(result) != len(items):
            raise ValueError("invalid_json")
        return result

    def constant(_: str) -> object:
        raise ValueError("invalid_json")

    value = json.loads(raw.decode("utf-8"), object_pairs_hook=pairs, parse_constant=constant)
    # Escaped unpaired surrogates and overflowing float literals (1e500 -> inf) must fail here.
    json.dumps(value, ensure_ascii=False, allow_nan=False).encode("utf-8")
    return value


def parse_proposal(raw: bytes) -> Proposal:
    """Validate the entire JSON document without coercion or repair."""
    value = strict_json(raw, limit=512 * 1024)
    # JSON mode maps arrays to immutable tuples, while keeping strict scalar types.
    return Proposal.model_validate_json(json.dumps(value))
