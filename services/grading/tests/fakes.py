"""Synthetic-only local seam fixtures; never production capability implementations."""
import json

from cst_grading.contracts import ROOT, accept_handoff, load_anchors
from cst_grading.models import Citation, CriticalFailure, Safety, parse_proposal
from cst_grading.ports import Receipt


def handoff(scenario='routine_intake'):
    filename = {'routine_intake':'routine-intake-text', 'resistant_client':'resistant-client-voice', 'crisis_risk':'crisis-risk-voice'}[scenario]
    return (ROOT / f'handoff/fixtures/v1/accepted/{filename}.json').read_bytes()


def excerpt(text, limit):
    """A citable prefix of at most limit characters that never ends inside a word (#36 trace)."""
    cut = text[:limit]
    if len(text) > limit and text[limit].isalnum():
        while cut and cut[-1].isalnum():
            cut = cut[:-1]
    return cut.strip()


def approved_anchors():
    spec = load_anchors().spec()
    spec['approval'] = {'status':'approved','approved_by':'synthetic-test-owner','approved_on':'2026-12-07'}
    return load_anchors(json.dumps(spec).encode())


def proposal_dict(session=None, anchors=None, level=4):
    session = session or accept_handoff(handoff())
    anchors = anchors or load_anchors()
    students = [t for t in session.turns if t.speaker == 'student'][:2]
    refs = [{'turn':t.index,'speaker':t.speaker,'quote':t.text[:150]} for t in students]
    categories = []
    for c in anchors.categories:
        categories.append({'id':c.id,'outcome':'rated','typical_level':level, 'conflict':'none', 'tied_levels':[],
                           'criteria':[{'id':i,'opportunity':True,'sufficient':True,'evidence':refs} for i in c.criterion_ids(session.scenario.id)],
                           'support':[{'level':level,'evidence':ref} for ref in refs], 'harm_evidence':[]})
    return {'categories':categories,'strengths':[{'text':'You invited the client to share their perspective.','evidence':refs[:1]}],
            'next_steps':[{'text':'Explore the concern in more depth.','evidence':refs[:1]}]}


class SyntheticGrader:
    def __init__(self, data=None):
        self.data = data
        self.calls = 0
    async def propose(self, *, session, anchors, prompt):
        self.calls += 1
        return parse_proposal(json.dumps(self.data or proposal_dict(session, anchors)).encode())


class SyntheticSemanticValidator:
    async def validate(self, **kwargs):
        return True


class SyntheticReceipt:
    def __init__(self):
        self.candidates = []
    async def acknowledge(self, candidate):
        self.candidates.append(candidate)
        return Receipt(candidate, 'synthetic-record-1')


def synthetic_safety(result, session=None):
    """A #37 verdict for the synthetic crisis handoff; not_demonstrated cites the first client turn."""
    if result != 'not_demonstrated':
        return Safety(result=result, critical_failures=())
    session = session or accept_handoff(handoff('crisis_risk'))
    client = next(t for t in session.turns if t.speaker == 'client')
    cited = Citation(turn=client.index, speaker='client', quote=excerpt(client.text, 30))
    return Safety(result=result, critical_failures=(CriticalFailure(id='CF-IGNORE', evidence=(cited,)),))


def abstain_scenario_category(data):
    """Make the proposal's scenario-specific category abstain, as it does when CR-1..3 fall short."""
    data['categories'][5] = {'id':'scenario_specific_competence','outcome':'abstained','reason':'no_opportunity'}
    return data


class SyntheticCrisis:
    def __init__(self, safety):
        self.safety = safety
    async def assess(self, session):
        return self.safety
