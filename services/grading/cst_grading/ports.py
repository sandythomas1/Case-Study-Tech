"""Future capabilities default unavailable; no live safety/validation/storage here."""

from dataclasses import dataclass, field
from decimal import Decimal
from typing import Literal, Protocol

from cst_session.handoff.contract import CompletedSession

from cst_grading.calibration import Configuration
from cst_grading.contracts import Anchors
from cst_grading.models import Proposal, Safety


class GradingFailure(Exception):
    def __init__(self, reason: str = "grading") -> None:
        self.reason = "timeout" if reason == "timeout" else "grading"
        super().__init__(self.reason)


class Grader(Protocol):
    async def propose(self, *, session: CompletedSession, anchors: Anchors,
                      prompt: bytes) -> Proposal: ...


class EvidenceValidator(Protocol):
    async def validate(self, *, session: CompletedSession, proposal: Proposal,
                       anchors: Anchors, configuration: Configuration) -> bool:
        """#36 certifies contextual criterion sufficiency, anchor fit and harm claims."""
        ...


class CrisisAssessor(Protocol):
    async def assess(self, session: CompletedSession) -> Safety:
        """#37 owns the verdict: met, not_demonstrated or not_determined (contract v2).

        The grader never derives, upgrades or downgrades it; it only cross-checks it against
        its own scenario-specific outcome and fails closed on a disagreement.
        """
        ...


@dataclass(frozen=True, repr=False)
class ScoreCandidate:
    """Only #59 §7 score fields plus private routing; D-5 provenance stays null."""
    session_id: str = field(repr=False)
    owner_uid: str = field(repr=False)
    scenario_id: str
    categories: tuple[tuple[str, int], ...]
    value: Decimal
    display: str
    # A score record never carries not_determined (contract v2 section 7): records exist only
    # for scored (met) and safety_not_demonstrated with an average.
    safety_result: Literal["met", "not_demonstrated"] | None
    provenance: None = None
    # #224: only the owner's demo seed tool (tools/sample_scores.py) sets this. Grading never does,
    # so a graded session's record never carries the sample mark.
    sample: bool = False


@dataclass(frozen=True, repr=False)
class Receipt:
    """Trusted #40 acknowledgement of a durable create-only write of this candidate."""
    candidate: ScoreCandidate
    record_id: str


class ScoreReceipt(Protocol):
    async def acknowledge(self, candidate: ScoreCandidate) -> Receipt:
        """#40 supplies durability/idempotency. No successful default implementation."""
        ...
