"""Byte-entry orchestration. No HTTP grade route, live integration or persistence."""

import asyncio
import re
import time
from pathlib import Path
from typing import Any, Literal

from cst_session.handoff.contract import CompletedSession

from cst_grading.calibration import Calibration, Configuration, identity
from cst_grading.content_free_log import log_event
from cst_grading.contracts import Anchors, accept_handoff, load_anchors
from cst_grading.models import Proposal, Safety
from cst_grading.policy import EvidenceError, rate, validate_proposal, validate_safety
from cst_grading.ports import (
    CrisisAssessor,
    EvidenceValidator,
    Grader,
    GradingFailure,
    Receipt,
    ScoreReceipt,
)
from cst_grading.privacy import configure_logging
from cst_grading.reporting import assemble, failure_report, score_candidate, validated

GRADE_DEADLINE_S = 110
"""The whole grade's share of the AD-3 timeout chain (#264): above the model call's 100 s, so
validation and the score receipt still get time, and below the grading service's 120 s Cloud Run
timeout, so a slow grade fails as a retryable ``timeout`` instead of a cut connection."""

ContextualVerdict = Literal['affirmed', 'citation_only']
AFFIRMED: ContextualVerdict = 'affirmed'
"""The contextual validator confirmed each cited turn supports its claim; numbers may follow."""
CITATION_ONLY: ContextualVerdict = 'citation_only'
"""Traceability only, no contextual verdict: narrative feedback, never numbers (owner, 2026-12-11)."""


class GradingApplication:
    """Only dependency injection supplies future capabilities; all gates fail closed."""

    def __init__(self, *, grader: Grader, anchors: Anchors | None = None,
                 calibration: Calibration | None = None, evidence: EvidenceValidator | None = None,
                 crisis: CrisisAssessor | None = None, receipt: ScoreReceipt | None = None,
                 deadline_s: float = GRADE_DEADLINE_S) -> None:
        configure_logging()
        if not 0 < deadline_s <= GRADE_DEADLINE_S:
            raise ValueError('grading_deadline_invalid')
        self._grader = grader
        self._anchors = anchors if anchors is not None else load_anchors()
        self._calibration = calibration if calibration is not None else Calibration()
        self._evidence = evidence
        self._crisis = crisis
        self._receipt = receipt
        self._deadline = deadline_s
        self._prompt = Path(__file__).with_name('prompts').joinpath('grader.v1.txt').read_bytes()

    async def grade(self, body: bytes) -> dict[str, Any]:
        """Reject noncompleted #66 bytes before any provider or future storage call."""
        session = accept_handoff(body)
        started = time.monotonic()
        reason = 'grading'
        try:
            async with asyncio.timeout(self._deadline):
                configuration = identity(self._anchors, session, self._prompt)
                proposal = await self._grader.propose(session=session, anchors=self._anchors, prompt=self._prompt)
                # Revalidate injected ports too; model_construct is never a trust shortcut.
                proposal = Proposal.model_validate_json(proposal.model_dump_json())
                validate_proposal(proposal, session, self._anchors)
                safety = None
                if session.scenario.id == 'crisis_risk':
                    if self._crisis is None:
                        raise GradingFailure()
                    supplied = await self._crisis.assess(session)
                    safety = Safety.model_validate_json(supplied.model_dump_json())
                    validate_safety(safety, session)
                ratings = rate(proposal, session, self._anchors, safety)
                verdict = await self._contextual_verdict(session, proposal, configuration)
                if verdict == CITATION_ONLY:
                    # Citation-only narrative: owner decision 2026-12-11, "Allow citation-only
                    # (Recommended)", an accepted gap against implementation plan §3.5.
                    # validate_proposal above traced every quote and turn reference to the
                    # transcript, but nothing confirmed that each cited turn supports its claim.
                    # The written feedback ships as narrative_only; numbers need an affirmative
                    # contextual verdict, so calibration is never consulted on this branch.
                    numerical = False
                else:
                    numerical = self._calibration.allows(configuration, self._anchors)
                report = assemble(session, self._anchors, configuration, proposal, ratings,
                                  safety, numerical=numerical)
                if report['score_record_saved']:
                    if self._receipt is None:
                        raise GradingFailure()
                    candidate = score_candidate(session, report)
                    receipt = await self._receipt.acknowledge(candidate)
                    if (not isinstance(receipt, Receipt) or receipt.candidate != candidate
                            or re.fullmatch(r'[a-z0-9-]{1,64}', receipt.record_id, re.ASCII) is None):
                        raise GradingFailure()
                result = validated(report, self._anchors)
                log_event('grading_completed', session_id=session.session_id,
                          duration_ms=int((time.monotonic()-started)*1000))
                return result
        except EvidenceError:
            reason = 'evidence_check'
        except TimeoutError:
            reason = 'timeout'
        except GradingFailure as exc:
            reason = exc.reason
        except Exception:  # noqa: BLE001 -- discard port/model/policy exception messages
            pass
        log_event('grading_failed', severity='WARNING', session_id=session.session_id,
                  duration_ms=int((time.monotonic()-started)*1000))
        return failure_report(session, self._anchors, reason)

    async def _contextual_verdict(self, session: CompletedSession, proposal: Proposal,
                                  configuration: Configuration) -> ContextualVerdict:
        """Ask the contextual evidence validator whether each cited turn supports its claim.

        Returns CITATION_ONLY when no validator is configured, the MVP default while #47 is
        deferred. An explicit rejection raises EvidenceError, so a rejected proposal never reaches
        calibration, score acknowledgement or the student. A non-bool answer fails closed.
        """
        if self._evidence is None:
            return CITATION_ONLY
        verdict = await self._evidence.validate(session=session, proposal=proposal,
                                                anchors=self._anchors, configuration=configuration)
        if type(verdict) is not bool:
            raise GradingFailure()
        if not verdict:
            raise EvidenceError()
        return AFFIRMED
