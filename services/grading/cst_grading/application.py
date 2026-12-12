"""Byte-entry orchestration. No HTTP grade route, live integration or persistence."""

import asyncio
import re
import time
from pathlib import Path
from typing import Any

from cst_grading.calibration import Calibration, identity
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


class GradingApplication:
    """Only dependency injection supplies future capabilities; all gates fail closed."""

    def __init__(self, *, grader: Grader, anchors: Anchors | None = None,
                 calibration: Calibration | None = None, evidence: EvidenceValidator | None = None,
                 crisis: CrisisAssessor | None = None, receipt: ScoreReceipt | None = None,
                 deadline_s: float = 60) -> None:
        configure_logging()
        if not 0 < deadline_s <= 60:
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
                semantic = False
                if self._evidence is not None:
                    semantic = await self._evidence.validate(session=session, proposal=proposal,
                                                             anchors=self._anchors, configuration=configuration)
                    if type(semantic) is not bool:
                        raise GradingFailure()
                    if not semantic:
                        raise EvidenceError()
                numerical = semantic and self._calibration.allows(configuration, self._anchors)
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
