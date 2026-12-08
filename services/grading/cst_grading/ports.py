"""Future capabilities default unavailable; no live safety/validation/storage here."""

from dataclasses import dataclass, field
from decimal import Decimal
from typing import Protocol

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
    async def assess(self, session: CompletedSession) -> Safety: ...


@dataclass(frozen=True, repr=False)
class ScoreCandidate:
    """Only #59 §7 score fields plus private routing; D-5 provenance stays null."""
    session_id: str = field(repr=False)
    owner_uid: str = field(repr=False)
    scenario_id: str
    categories: tuple[tuple[str, int], ...]
    value: Decimal
    display: str
    safety_result: str | None
    provenance: None = None


@dataclass(frozen=True, repr=False)
class Receipt:
    """Trusted #40 acknowledgement of a durable create-only write of this candidate."""
    candidate: ScoreCandidate
    record_id: str


class ScoreReceipt(Protocol):
    async def acknowledge(self, candidate: ScoreCandidate) -> Receipt:
        """#40 supplies durability/idempotency. No successful default implementation."""
        ...
