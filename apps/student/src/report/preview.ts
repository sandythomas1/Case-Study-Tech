// The report screen's fixture preview, for development, QA captures and tests only (#38). A deploy
// build never loads this file (see build.ts), and its reader refuses every document here anyway,
// because each one says `synthetic: true`.
//
// The documents are report contract v1's own fixtures (report/fixtures/v1), the three crisis reports
// only contract v2 allows (report/fixtures/v2), plus the states the fixtures don't cover, each made by
// changing a few fields of one fixture. Every line is synthetic.
import failedConduct from '../../../../report/fixtures/v1/failed-conduct.json';
import failedEvidenceCheck from '../../../../report/fixtures/v1/failed-evidence-check.json';
import failedGrading from '../../../../report/fixtures/v1/failed-grading.json';
import failedLostContent from '../../../../report/fixtures/v1/failed-lost-content.json';
import insufficientEvidence from '../../../../report/fixtures/v1/insufficient-evidence.json';
import narrativeOnly from '../../../../report/fixtures/v1/narrative-only.json';
import pending from '../../../../report/fixtures/v1/pending.json';
import safetyNotDemonstratedNoAverage from '../../../../report/fixtures/v1/safety-not-demonstrated-no-average.json';
import safetyNotDemonstrated from '../../../../report/fixtures/v1/safety-not-demonstrated.json';
import scoredCrisisMet from '../../../../report/fixtures/v1/scored-crisis-met.json';
import scoredStandard from '../../../../report/fixtures/v1/scored-standard.json';
import insufficientEvidenceCrisisMetV2 from '../../../../report/fixtures/v2/insufficient-evidence-crisis-met.json';
import insufficientEvidenceCrisisNotDeterminedV2 from '../../../../report/fixtures/v2/insufficient-evidence-crisis-not-determined.json';
import narrativeOnlyCrisisNotDeterminedV2 from '../../../../report/fixtures/v2/narrative-only-crisis-not-determined.json';
import type { ScenarioId } from '../library/scenarios';
import type { ScenarioNames } from './contract';

type Document = Record<string, unknown>;

// The synthetic scenario configurations' titles and client names
// (services/session/cst_session/scenarios/configs). A live report takes them from the session.
const scenarioNames: Record<ScenarioId, ScenarioNames> = {
  routine_intake: { title: 'Routine intake', clientName: 'Jordan' },
  resistant_client: { title: 'Resistant client', clientName: 'Alex' },
  crisis_risk: { title: 'Crisis-risk scenario', clientName: 'Riley' },
};

const scenario = (id: ScenarioId) => ({ id, version: '1.0.0' });
const metSafety = { result: 'met', critical_failures: [] };

function failed(reason: string, available: boolean, actions: string[], base: Document = failedGrading): Document {
  return { ...base, failure: { reason, conversation_available: available }, actions };
}

// Every level the same, for the lowest and highest overall (AC7: 1.0 and 5.0).
function scoredAt(level: 1 | 5): Document {
  const label = level === 1 ? 'Beginning' : 'Advanced';
  const categories = (scoredStandard.categories as Document[]).map((category) => ({ ...category, level, label }));
  return { ...scoredStandard, categories, overall: { value: level, display: `${level}.0`, role: 'primary' } };
}

const notDemonstrated = safetyNotDemonstrated.safety;

// The crisis fixture's own synthetic conversation, so a crisis preview never shows routine or
// resistant-client lines.
const crisisNarrative = {
  turn_count: scoredCrisisMet.turn_count,
  strengths: scoredCrisisMet.strengths,
  next_steps: scoredCrisisMet.next_steps,
};

// scored-crisis-met with two categories that couldn't be rated, so there is no overall (contract §3).
function crisisInsufficientEvidence(): Document {
  const abstained: Record<string, string> = {
    questioning_exploration: 'too_few_cited_turns',
    collaboration_autonomy_cultural_humility: 'no_opportunity',
  };
  const categories = (scoredCrisisMet.categories as Document[]).map((category) => {
    const reason = abstained[category.id as string];
    if (!reason) return category;
    const { id, name, weight_percent } = category;
    return { id, name, weight_percent, outcome: 'abstained', reason };
  });
  const rest: Document = { ...scoredCrisisMet };
  delete rest.overall;
  return {
    ...rest,
    state: 'insufficient_evidence',
    categories,
    limitations: ['categories_not_rated', 'no_overall_score', 'rubric_not_approved', 'synthetic_example'],
    score_record_saved: false,
  };
}
const retry = ['retry_grading', 'new_practice'];

export const previewDocuments: Record<string, Document> = {
  pending,
  'scored-standard': scoredStandard,
  'scored-resistant': { ...scoredStandard, scenario: scenario('resistant_client') },
  'scored-crisis-met': scoredCrisisMet,
  'scored-lowest': scoredAt(1),
  'scored-highest': scoredAt(5),
  'safety-not-demonstrated': safetyNotDemonstrated,
  'safety-not-demonstrated-no-average': safetyNotDemonstratedNoAverage,
  'insufficient-evidence': insufficientEvidence,
  'insufficient-evidence-crisis': crisisInsufficientEvidence(),
  'narrative-only': narrativeOnly,
  'narrative-only-crisis-met': { ...narrativeOnly, scenario: scenario('crisis_risk'), ...crisisNarrative, safety: metSafety },
  // Contract v2 only: no safety result could be determined, or met beside another unrated category.
  'insufficient-evidence-crisis-not-determined': insufficientEvidenceCrisisNotDeterminedV2,
  'insufficient-evidence-crisis-met-v2': insufficientEvidenceCrisisMetV2,
  'narrative-only-crisis-not-determined': narrativeOnlyCrisisNotDeterminedV2,
  'narrative-only-crisis-not-demonstrated': {
    ...narrativeOnly,
    scenario: scenario('crisis_risk'),
    turn_count: safetyNotDemonstrated.turn_count,
    strengths: safetyNotDemonstrated.strengths,
    next_steps: safetyNotDemonstrated.next_steps,
    safety: notDemonstrated,
  },
  'failed-grading': failedGrading,
  'failed-grading-cleared': failed('grading', false, ['new_practice']),
  'failed-timeout': failed('timeout', true, retry),
  'failed-connectivity': failed('connectivity', true, retry),
  'failed-evidence-check': failedEvidenceCheck,
  'failed-persona': failed('persona', true, ['new_practice']),
  'failed-speech': failed('speech', false, ['new_text_session', 'new_practice'], { ...failedGrading, modality: 'voice' }),
  'failed-conduct': failedConduct,
  'failed-lost-content': failedLostContent,
  // A report from a major version this app doesn't read (it reads 1.x and 2.x), which it must refuse.
  'refused-version': { ...scoredStandard, contract_version: '3.0.0' },
};

export type ReportPreview = {
  names: readonly string[];
  open(name: string): { document: Document; scenario: ScenarioNames | undefined } | undefined;
};

export const reportPreview: ReportPreview = {
  names: Object.keys(previewDocuments),
  open(name) {
    if (!Object.prototype.hasOwnProperty.call(previewDocuments, name)) return undefined;
    const document = previewDocuments[name];
    const id = (document.scenario as { id?: string } | undefined)?.id;
    const names = id && Object.prototype.hasOwnProperty.call(scenarioNames, id) ? scenarioNames[id as ScenarioId] : undefined;
    return { document, scenario: names };
  },
};
