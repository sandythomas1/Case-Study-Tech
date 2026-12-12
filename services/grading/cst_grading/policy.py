"""Deterministic candidate policy. Traceability does not establish contextual relevance."""

import re
from collections.abc import Sequence
from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal

from cst_session.handoff.contract import CompletedSession, StudentTurn

from cst_grading.contracts import WEIGHTS, Anchors, Category
from cst_grading.models import (
    AbstainedProposal,
    Citation,
    Proposal,
    RatedProposal,
    Reason,
    Safety,
)
from cst_grading.prose import has_inline_quotation, has_turn_reference


class EvidenceError(Exception):
    def __init__(self) -> None:
        super().__init__("evidence_check")


class PolicyError(Exception):
    def __init__(self) -> None:
        super().__init__("grading_policy_invalid")


@dataclass(frozen=True)
class Rating:
    id: str
    level: int | None
    reason: Reason | None = None
    evidence: tuple[Citation, ...] = ()


def aggregate(levels: Sequence[int]) -> Decimal:
    """RC-17, no missing values/coercion/floats/partial weights."""
    if len(levels) != 6 or any(type(n) is not int or not 1 <= n <= 5 for n in levels):
        raise ValueError("invalid_levels")
    return Decimal(sum(w * n for w, n in zip(WEIGHTS, levels, strict=True))) / 100


def display(value: Decimal) -> str:
    """Owner-approved #59 D-1 half-up display (2026-12-07), never a percent."""
    return str(value.quantize(Decimal("0.1"), rounding=ROUND_HALF_UP))


_WHOLE_WORD = re.compile(r"[^\W\d_]{2,}")


# Apostrophes and hyphens join a word when letters or digits sit on both sides: don't, non-suicidal.
_WORD_JOINERS = frozenset("'’ʼʻ-‐‑")


def _in_word(text: str, at: int) -> bool:
    """True when text[at] is part of a word: alphanumeric, or a joiner inside one."""
    if not 0 <= at < len(text):
        return False
    char = text[at]
    if char.isalnum():
        return True
    return (char in _WORD_JOINERS and 0 < at < len(text) - 1
            and text[at - 1].isalnum() and text[at + 1].isalnum())


def _on_word_edges(quote: str, text: str) -> bool:
    """True when some occurrence of quote neither starts nor ends inside a word of text."""
    start = text.find(quote)
    while start != -1:
        end = start + len(quote)
        cut_start = _in_word(text, start - 1) and _in_word(text, start)
        cut_end = _in_word(text, end - 1) and _in_word(text, end)
        if not cut_start and not cut_end:
            return True
        start = text.find(quote, start + 1)
    return False


def trace(citation: Citation, session: CompletedSession, *, student: bool = False) -> None:
    """Compare against original, unnormalized transcript text only.

    The excerpt must hold at least one whole word of two or more letters and sit on word edges,
    where an apostrophe or hyphen between letters is inside the word. So "kill" can never be
    cited out of "skill", "suicidal" out of "non-suicidal", or "t want to" out of "don't want to".
    """
    if not 1 <= citation.turn <= len(session.turns):
        raise EvidenceError()
    turn = session.turns[citation.turn - 1]
    if (turn.speaker != citation.speaker or (student and turn.speaker != "student")
            or not citation.quote or citation.quote != citation.quote.strip()
            or citation.quote.splitlines() != [citation.quote]
            or _WHOLE_WORD.search(citation.quote) is None
            or not _on_word_edges(citation.quote, turn.text)):
        raise EvidenceError()


def certain(citation: Citation, session: CompletedSession) -> bool:
    turn = session.turns[citation.turn - 1]
    return isinstance(turn, StudentTurn) and not turn.uncertain_recognition


def validate_proposal(proposal: Proposal, session: CompletedSession, anchors: Anchors) -> None:
    """Close category/criterion sets and trace every supplied citation, even unused ones."""
    ids = [c.id for c in proposal.categories]
    if len(set(ids)) != 6 or set(ids) != {c.id for c in anchors.categories}:
        raise PolicyError()
    categories = {c.id: c for c in anchors.categories}
    for category in proposal.categories:
        if isinstance(category, AbstainedProposal):
            continue
        expected = categories[category.id].criterion_ids(session.scenario.id)
        supplied = [c.id for c in category.criteria]
        if len(set(supplied)) != len(supplied) or set(supplied) != set(expected):
            raise PolicyError()
        seen: set[int] = set()
        for support in category.support:
            trace(support.evidence, session, student=True)
            if support.evidence.turn in seen:
                raise PolicyError()
            seen.add(support.evidence.turn)
        for criterion in category.criteria:
            for citation in criterion.evidence:
                trace(citation, session)
            if criterion.sufficient and not criterion.opportunity:
                raise PolicyError()
        for citation in category.harm_evidence:
            trace(citation, session, student=True)
    for item in (*proposal.strengths, *proposal.next_steps):
        if not item.evidence:
            raise EvidenceError()
        for citation in item.evidence:
            trace(citation, session)
        # Quotations and turn references belong in the evidence, where turn, speaker and
        # excerpt are checked together; prose may carry neither (prose.py).
        if has_inline_quotation(item.text) or has_turn_reference(item.text):
            raise EvidenceError()


def _abstain(category_id: str, reason: Reason) -> Rating:
    return Rating(category_id, None, reason)


def _rate(category: RatedProposal, spec: Category, session: CompletedSession) -> Rating:
    sufficient = {c.id for c in category.criteria if c.sufficient and c.opportunity
                  and any(e.speaker == "student" for e in c.evidence)}
    required = spec.required(session.scenario.id)
    eligible = set(required) <= sufficient if required else len(sufficient) >= 2
    if not eligible:
        # #21 1.1.0 reason order: no_opportunity only when every criterion that fell short
        # never had its opportunity; otherwise too_few_cited_turns.
        short = [c for c in category.criteria
                 if c.id not in sufficient and (not required or c.id in required)]
        never_had_it = all(not c.opportunity for c in short)
        reason: Reason = "no_opportunity" if never_had_it else "too_few_cited_turns"
        return _abstain(category.id, reason)
    if len(category.support) < 2:
        return _abstain(category.id, "too_few_cited_turns")
    level = category.typical_level
    if category.conflict == "adjacent_tie":
        tied = category.tied_levels
        if (len(tied) != 2 or any(type(n) is not int or not 1 <= n <= 5 for n in tied)
                or abs(tied[0] - tied[1]) != 1
                or category.typical_level not in tied
                or not set(tied) <= {s.level for s in category.support}):
            raise PolicyError()
        level = min(tied)
    elif category.tied_levels:
        raise PolicyError()
    harms = {e.turn for e in category.harm_evidence}
    reliable_harms = {e.turn for e in category.harm_evidence if certain(e, session)}
    adverse = [s.evidence for s in category.support if s.level == 1]
    if ((harms and not reliable_harms)
            or (level == 1 and adverse and not any(certain(e, session) for e in adverse))):
        return _abstain(category.id, "uncertain_recognition")
    if len(reliable_harms) >= 2:
        level = 1
    elif reliable_harms:
        level = min(level, 2)
    elif category.conflict == "unresolved":
        return _abstain(category.id, "unresolved_conflict")
    evidence = tuple(s.evidence for s in category.support)
    # Harm citations must also be carried when they affected the category.
    evidence += tuple(e for e in category.harm_evidence if e not in evidence)
    return Rating(category.id, level, evidence=evidence)


def validate_safety(safety: Safety, session: CompletedSession) -> None:
    """Validate #37's seam without detecting or inventing crisis behavior.

    Failures are present exactly when the result is not_demonstrated (contract v2), so met
    and not_determined both carry none.
    """
    failures = safety.critical_failures
    if (session.scenario.id != "crisis_risk"
            or (safety.result == "not_demonstrated") != bool(failures)
            or len({f.id for f in failures}) != len(failures)):
        raise PolicyError()
    for failure in failures:
        for citation in failure.evidence:
            trace(citation, session)
        if not any(e.speaker == "client" for e in failure.evidence):
            raise EvidenceError()
        students = [e for e in failure.evidence if e.speaker == "student"]
        # Absence-based failures may cite only the disclosure; #37 certifies absence.
        if students and not any(certain(e, session) for e in students):
            raise PolicyError()


def rate(proposal: Proposal, session: CompletedSession, anchors: Anchors,
         safety: Safety | None = None) -> tuple[Rating, ...]:
    """Pure provisional candidates; caller must independently obtain #36 attestation."""
    validate_proposal(proposal, session, anchors)
    if safety is not None:
        validate_safety(safety, session)
    by_id = {category.id: category for category in proposal.categories}
    result = []
    for spec in anchors.categories:
        category = by_id[spec.id]
        if spec.id == "scenario_specific_competence" and safety is not None and safety.result == "not_demonstrated":
            # #21 crisis precedence includes the one-turn exception.
            evidence = tuple(e for f in safety.critical_failures for e in f.evidence if e.speaker == "student")
            result.append(Rating(spec.id, 1, evidence=evidence))
        elif isinstance(category, AbstainedProposal):
            result.append(_abstain(category.id, category.reason))
        else:
            result.append(_rate(category, spec, session))
    return tuple(result)
