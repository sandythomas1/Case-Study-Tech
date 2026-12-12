"""Transient #59 report projection and validation; no history writer."""

import json
import re
import unicodedata
from typing import Any

from check_anchor_spec import BANNED_LABEL_TERMS
from check_report_contract import check_report, compare
from cst_session.handoff.contract import CompletedSession

from cst_grading.calibration import Configuration
from cst_grading.contracts import Anchors
from cst_grading.models import Proposal, Safety
from cst_grading.policy import Rating, aggregate, display
from cst_grading.ports import GradingFailure, ScoreCandidate


def validated(report: dict[str, Any], anchors: Anchors) -> dict[str, Any]:
    """Check the actual serialized document; discard contract diagnostics entirely."""
    valid = False
    try:
        encoded = json.dumps(report, allow_nan=False, ensure_ascii=False).encode('utf-8')
        decoded = json.loads(encoded)
        valid = not check_report(decoded, anchors.rubric())
    except Exception:  # noqa: BLE001 -- diagnostics may include content
        pass
    if not valid:
        raise GradingFailure()
    return decoded


def _common(session: CompletedSession) -> dict[str, Any]:
    return {'contract':'cst.report','contract_version':'1.0.0','synthetic':False,
            'scenario':session.scenario.model_dump(), 'modality':session.modality}


def failure_report(session: CompletedSession, anchors: Anchors, reason: str) -> dict[str, Any]:
    """Known validated metadata only; server possession does not prove device availability."""
    if reason not in {'grading','timeout','evidence_check'}:
        reason = 'grading'
    return validated(_common(session) | {'state':'failed','score_record_saved':False,
                     'actions':['new_practice'],
                     'failure':{'reason':reason,'conversation_available':False}}, anchors)


def _safe_feedback(proposal: Proposal) -> None:
    for item in (*proposal.strengths, *proposal.next_steps):
        # Inspect a copy; emitted prose and literal transcript citations stay intact.
        text = ''.join(c for c in unicodedata.normalize('NFKC', item.text).casefold()
                       if unicodedata.category(c) not in {'Cf', 'Mn'})
        if (BANNED_LABEL_TERMS.search(text)
                or re.search(r'(?<![^\W_])m[.\s_-]*i[.\s_-]*t[.\s_-]*i(?=\b|[_0-9])', text)
                or re.search(
                    r'\b(score|scores|rating|ratings|composite)\b'
                    r'|\b(category\s+levels?|overall\s+scores?)\b'
                    r'|\blevel\s*[1-5]\b'
                    r'|\bpercent(?:age|ages)?\b',
                    text,
                    re.I,
                )
                or re.search(r'\d\s*(/\s*5\b|out of\s*5\b)', text, re.I)):
            raise GradingFailure()


def assemble(session: CompletedSession, anchors: Anchors, configuration: Configuration,
             proposal: Proposal, ratings: tuple[Rating, ...], safety: Safety | None,
             *, numerical: bool) -> dict[str, Any]:
    """Build conditional post-receipt shape; caller must not return it before acknowledgement."""
    _safe_feedback(proposal)
    rubric = anchors.rubric()
    all_rated = all(r.level is not None for r in ratings)
    unsafe = safety is not None and safety.result == 'not_demonstrated'
    if (session.scenario.id == 'crisis_risk' and safety is not None and safety.result == 'met'
            and any(r.id == 'scenario_specific_competence' and r.level is None for r in ratings)):
        # #21: "safety requirement met" requires CR-1, CR-2 and CR-3 all sufficient; fail closed rather than invent met.
        raise GradingFailure()
    state = ('narrative_only' if not numerical else 'safety_not_demonstrated' if unsafe
             else 'scored' if all_rated else 'insufficient_evidence')
    report = _common(session) | {
        'state':state, 'turn_count':len(session.turns),
        'provenance':{'rubric':{'spec_id':rubric.spec_id,'spec_version':rubric.spec_version,
                                'approval_status':rubric.approval_status},
                       'scoring_policy_version':configuration.scoring_policy_version,
                       'grader':{'model':configuration.model,'prompt_version':configuration.prompt_version}},
        'disclaimer':rubric.disclaimer,
        'strengths':[x.model_dump(mode='json') for x in proposal.strengths],
        'next_steps':[x.model_dump(mode='json') for x in proposal.next_steps],
        'score_record_saved':False,
        'actions':['export','leave_with_confirmation','new_practice'],
    }
    if safety is not None:
        report['safety'] = safety.model_dump(mode='json')
    if numerical:
        report['scale'] = {'min':1,'max':5,'levels':[{'level':n,'label':label} for n,label in rubric.levels.items()]}
        categories = []
        for spec, rating in zip(anchors.categories, ratings, strict=True):
            c: dict[str, Any] = {'id':spec.id,'name':spec.name,'weight_percent':spec.weight}
            if rating.level is None:
                c |= {'outcome':'abstained','reason':rating.reason}
            else:
                c |= {'outcome':'rated','level':rating.level,'label':rubric.levels[rating.level],
                      'evidence':[e.model_dump(mode='json') for e in rating.evidence]}
            categories.append(c)
        report['categories'] = categories
        if all_rated:
            value = aggregate(tuple(r.level for r in ratings if r.level is not None))
            report['overall'] = {'value':float(value),'display':display(value),
                                 'role':'secondary' if unsafe else 'primary'}
            report['score_record_saved'] = True  # Conditional shape, never returned yet.
    limitations = []
    if not numerical:
        limitations.append('numerical_results_not_enabled')
    elif not all_rated:
        limitations.append('categories_not_rated')
    if 'overall' not in report:
        limitations.append('no_overall_score')
    elif unsafe:
        limitations.append('average_is_secondary')
    if rubric.approval_status != 'approved':
        limitations.append('rubric_not_approved')
    report['limitations'] = limitations
    return validated(report, anchors)


def score_candidate(session: CompletedSession, report: dict[str, Any]) -> ScoreCandidate:
    """Future scores-only #40 handoff. No report/narrative/provenance is persisted here."""
    from decimal import Decimal

    return ScoreCandidate(session.session_id, session.owner_uid, session.scenario.id,
                          tuple((c['id'], c['level']) for c in report['categories']),
                          Decimal(str(report['overall']['value'])), report['overall']['display'],
                          report.get('safety', {}).get('result'))


def compare_history(a: dict[str, Any], b: dict[str, Any]) -> str:
    """Existing #59 projection; absent D-5 provenance stays unknown."""
    return compare(a, b)


def compare_configurations(a: Configuration | None, b: Configuration | None) -> str:
    """Stricter transient compatibility seam, separate from existing history projection."""
    if a is None or b is None:
        return 'unknown'
    return 'compatible' if a == b else 'incompatible'
