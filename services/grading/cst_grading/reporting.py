"""Transient #59 report projection and validation; no history writer."""

import json
import re
from decimal import Decimal
from typing import Any, Literal

from check_report_contract import check_report, compare
from cst_session.handoff.contract import CompletedSession

from cst_grading.calibration import Configuration
from cst_grading.contracts import Anchors
from cst_grading.models import Proposal, Safety
from cst_grading.policy import Rating, aggregate, display
from cst_grading.ports import GradingFailure, ScoreCandidate
from cst_grading.prose import fold, names_instrument, states_numerical_result

# Report contract v2 (report/report-contract.v2.md). One producer version for every report,
# failed included; history stays at 1.x and is not produced here.
REPORT_CONTRACT_VERSION = '2.0.0'
REPORT_MAJOR = 2
SCENARIO_CATEGORY = 'scenario_specific_competence'


def validated(report: dict[str, Any], anchors: Anchors) -> dict[str, Any]:
    """Check the actual serialized document; discard contract diagnostics entirely.

    The reader accepts only the major this grader emits, so a document at any other major fails.
    """
    valid = False
    try:
        encoded = json.dumps(report, allow_nan=False, ensure_ascii=False).encode('utf-8')
        decoded = json.loads(encoded)
        valid = not check_report(decoded, anchors.rubric(), majors=frozenset({REPORT_MAJOR}))
    except Exception:  # noqa: BLE001 -- diagnostics may include content
        pass
    if not valid:
        raise GradingFailure()
    return decoded


def _common(session: CompletedSession) -> dict[str, Any]:
    return {'contract':'cst.report','contract_version':REPORT_CONTRACT_VERSION,'synthetic':False,
            'scenario':session.scenario.model_dump(), 'modality':session.modality}


def failure_report(session: CompletedSession, anchors: Anchors, reason: str) -> dict[str, Any]:
    """Known validated metadata only; server possession does not prove device availability."""
    if reason not in {'grading','timeout','evidence_check'}:
        reason = 'grading'
    return validated(_common(session) | {'state':'failed','score_record_saved':False,
                     'actions':['new_practice'],
                     'failure':{'reason':reason,'conversation_available':False}}, anchors)


# #35 terms that name the report's own numerical parts; they are never ordinary prose.
_SCORE_TERMS = re.compile(
    r'\b(?:category\s+levels?|overall\s+scores?|composite\s+scores?)\b'
    r'|\bpercent(?:age|ages)?\b'
    r'|\d\s*(?:/\s*5\b|out of\s*5\b)'
)


def _safe_feedback(proposal: Proposal, anchors: Anchors) -> None:
    """Feedback prose never names an instrument or carries a numerical result (SCO-6, SCO-9).

    Numbers live only in the structured, gated fields, so this applies in every state,
    narrative_only included. Detectors read a folded copy; emitted prose stays intact.
    """
    labels = tuple(anchors.rubric().levels.values())
    categories = tuple(category.name for category in anchors.categories)
    for item in (*proposal.strengths, *proposal.next_steps):
        # names_instrument covers every BANNED_LABEL_TERMS name in prose (check_anchor_spec keeps
        # its own anchor check); ENACT and EQUIP are also English verbs, so prose needs context.
        # A bare "score" or "rating" ("an importance rating") is ordinary prose; with a number
        # it is a result (states_numerical_result).
        if (names_instrument(item.text)
                or states_numerical_result(item.text, labels, categories)
                or _SCORE_TERMS.search(fold(item.text))):
            raise GradingFailure()


def _cross_check(session: CompletedSession, ratings: tuple[Rating, ...], safety: Safety | None) -> None:
    """Contract v2 decision table: #37 owns the verdict; a disagreement fails closed as grading.

    not_demonstrated already forced the scenario category to level 1 (policy.rate). met needs a
    rated scenario category (CR-1..3 all sufficient), and not_determined needs it abstained. The
    grader never upgrades or downgrades the verdict. Applies in narrative_only too.
    """
    if session.scenario.id != 'crisis_risk' or safety is None or safety.result == 'not_demonstrated':
        return
    scenario_rated = any(r.id == SCENARIO_CATEGORY and r.level is not None for r in ratings)
    if scenario_rated != (safety.result == 'met'):
        raise GradingFailure()


def assemble(session: CompletedSession, anchors: Anchors, configuration: Configuration,
             proposal: Proposal, ratings: tuple[Rating, ...], safety: Safety | None,
             *, numerical: bool) -> dict[str, Any]:
    """Build conditional post-receipt shape; caller must not return it before acknowledgement."""
    _safe_feedback(proposal, anchors)
    _cross_check(session, ratings, safety)
    rubric = anchors.rubric()
    all_rated = all(r.level is not None for r in ratings)
    unsafe = safety is not None and safety.result == 'not_demonstrated'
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


def _record_safety(report: dict[str, Any]) -> Literal['met', 'not_demonstrated'] | None:
    """A score record carries met or not_demonstrated only (contract v2 section 7)."""
    if 'safety' not in report:
        return None
    result = report['safety']['result']
    if result == 'met':
        return 'met'
    if result == 'not_demonstrated':
        return 'not_demonstrated'
    raise GradingFailure()  # Defence in depth: not_determined never reaches a record.


def score_candidate(session: CompletedSession, report: dict[str, Any]) -> ScoreCandidate:
    """Future scores-only #40 handoff. No report/narrative/provenance is persisted here."""
    return ScoreCandidate(session.session_id, session.owner_uid, session.scenario.id,
                          tuple((c['id'], c['level']) for c in report['categories']),
                          Decimal(str(report['overall']['value'])), report['overall']['display'],
                          _record_safety(report))


def compare_history(a: dict[str, Any], b: dict[str, Any]) -> str:
    """Existing #59 projection; absent D-5 provenance stays unknown."""
    return compare(a, b)


def compare_configurations(a: Configuration | None, b: Configuration | None) -> str:
    """Stricter transient compatibility seam, separate from existing history projection."""
    if a is None or b is None:
        return 'unknown'
    return 'compatible' if a == b else 'incompatible'
