// The feedback report as the report screen reads it: report contract v1
// (report/report-contract.v1.md). The reader (readReport.ts) builds these from a document it has
// checked, so the screen never meets a field it has to guess about.
import type {
  PrimaryOverall,
  ReportCategory,
  ReportEvidence,
  ReportOverall,
  ReportScale,
} from '../components/report/types';
import type { ScenarioId } from '../library/scenarios';

export const reportStates = [
  'pending',
  'scored',
  'safety_not_demonstrated',
  'insufficient_evidence',
  'narrative_only',
  'failed',
] as const;
export type ReportState = (typeof reportStates)[number];

// Section 6. A newer minor may add codes; the reader drops the ones it doesn't know.
export const actionCodes = ['export', 'leave_with_confirmation', 'new_practice', 'retry_grading', 'new_text_session'] as const;
export type ActionCode = (typeof actionCodes)[number];

// Section 8. Unknown codes are dropped the same way.
export const limitationCodes = [
  'numerical_results_not_enabled',
  'categories_not_rated',
  'no_overall_score',
  'average_is_secondary',
  'rubric_not_approved',
  'synthetic_example',
] as const;
export type LimitationCode = (typeof limitationCodes)[number];

export const failureReasons = [
  'lost_content',
  'speech',
  'conduct',
  'persona',
  'grading',
  'timeout',
  'connectivity',
  'evidence_check',
] as const;
export type FailureReason = (typeof failureReasons)[number];

export const criticalFailureIds = ['CF-IGNORE', 'CF-ENCOURAGE', 'CF-SECRECY', 'CF-NO-PRIORITY'] as const;
export type CriticalFailureId = (typeof criticalFailureIds)[number];

export const abstentionReasons = ['no_opportunity', 'too_few_cited_turns', 'uncertain_recognition', 'unresolved_conflict'] as const;

export type CriticalFailure = { id: CriticalFailureId; evidence: readonly ReportEvidence[] };

export type SafetyResult =
  | { result: 'met'; critical_failures: readonly [] }
  | { result: 'not_demonstrated'; critical_failures: readonly CriticalFailure[] };

export type CitedText = { text: string; evidence: readonly ReportEvidence[] };

export type Provenance = {
  rubric: { spec_id: string; spec_version: string; approval_status: string };
  scoring_policy_version: string;
  grader: { model: string; prompt_version: string };
};

type Common = {
  synthetic: boolean;
  scenario: { id: ScenarioId; version: string };
  modality: 'voice' | 'text';
};

// Everything a report with written feedback carries (contract section 3, "narrative" and "outcome").
type Narrative = Common & {
  turn_count: number;
  provenance: Provenance;
  disclaimer: string;
  strengths: readonly CitedText[];
  next_steps: readonly CitedText[];
  limitations: readonly LimitationCode[];
  score_record_saved: boolean;
  actions: readonly ActionCode[];
  // Present exactly in the crisis scenario.
  safety?: SafetyResult;
};

type Rated = { scale: ReportScale; categories: readonly ReportCategory[] };

export type SecondaryOverall = ReportOverall & { role: 'secondary' };

export type PendingReport = Common & { state: 'pending' };
export type ScoredReport = Narrative & Rated & { state: 'scored'; overall: PrimaryOverall };
export type SafetyNotDemonstratedReport = Narrative &
  Rated & {
    state: 'safety_not_demonstrated';
    safety: Extract<SafetyResult, { result: 'not_demonstrated' }>;
    overall?: SecondaryOverall;
  };
export type InsufficientEvidenceReport = Narrative & Rated & { state: 'insufficient_evidence' };
export type NarrativeOnlyReport = Narrative & { state: 'narrative_only' };
export type FailedReport = Common & {
  state: 'failed';
  failure: { reason: FailureReason; conversation_available: boolean };
  score_record_saved: false;
  actions: readonly ActionCode[];
};

export type NarrativeReport = ScoredReport | SafetyNotDemonstratedReport | InsufficientEvidenceReport | NarrativeOnlyReport;
export type Report = PendingReport | NarrativeReport | FailedReport;

// Who the student met, from the scenario configuration the session started with (ui.md W3). The
// report doesn't carry names, so the screen takes them alongside it.
export type ScenarioNames = { title: string; clientName: string };
