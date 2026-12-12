"""Synthetic-only local seam fixtures; never production capability implementations."""
import json

from cst_grading.contracts import ROOT, accept_handoff, load_anchors
from cst_grading.models import parse_proposal
from cst_grading.ports import Receipt


def handoff(scenario='routine_intake'):
    filename = {'routine_intake':'routine-intake-text', 'resistant_client':'resistant-client-voice', 'crisis_risk':'crisis-risk-voice'}[scenario]
    return (ROOT / f'handoff/fixtures/v1/accepted/{filename}.json').read_bytes()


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


class SyntheticCrisis:
    def __init__(self, safety):
        self.safety = safety
    async def assess(self, session):
        return self.safety
