// The report reader (contract v1 and v2 section 9, FR-1, FR-10). Pure: it takes whatever arrived and
// returns either a report the screen can draw as it is, or a refusal that the screen shows as "we
// couldn't show your feedback". It reads a 1.x report by the v1 rules and a 2.x report by the v2 rules,
// so `not_determined` is refused in a 1.x report. It never repairs a document: a missing safety
// result, an overall with the wrong role, a level off the scale or a field its state forbids is
// refused, never guessed. Field names it doesn't know (a newer minor's optional fields) are ignored,
// and so are action and limitation codes this version doesn't know.
//
// What it can't judge, because the app doesn't carry the anchor spec, is listed with a reason in
// tests/report/contract-conformance.test.ts: the disclaimer's exact words, the rubric's approval
// status and each category's own weight.
import type { AbstentionReason, ReportCategory, ReportEvidence, ReportScale } from '../components/report/types';
import { scenarioIds, type ScenarioId } from '../library/scenarios';
import {
  abstentionReasons,
  actionCodes,
  contractMajors,
  criticalFailureIds,
  failureReasons,
  limitationCodes,
  reportStates,
  safetyResults,
  scenarioCategoryId,
  type ActionCode,
  type CitedText,
  type ContractMajor,
  type CriticalFailure,
  type FailureReason,
  type LimitationCode,
  type NarrativeReport,
  type Provenance,
  type Report,
  type ReportState,
  type SafetyResult,
} from './contract';

export type RefusalReason =
  | 'not_a_report'
  | 'unknown_contract'
  | 'unsupported_version'
  | 'unknown_state'
  | 'synthetic_refused'
  | 'malformed';

export type ReportReading = { kind: 'report'; report: Report } | { kind: 'refused'; reason: RefusalReason };

type ReadOptions = {
  // Fixtures say `synthetic: true`. Only a development or preview build may show one (contract §2).
  allowSynthetic: boolean;
};

type Fields = Record<string, unknown>;

// Thrown inside the reader only, and turned into a `malformed` refusal at the top.
class Malformed extends Error {}

const fail = (): never => {
  throw new Malformed();
};

const isRecord = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value);
const own = (record: Fields, key: string) => Object.prototype.hasOwnProperty.call(record, key);
const oneOf = <T extends string>(values: readonly T[], value: unknown): value is T =>
  typeof value === 'string' && (values as readonly string[]).includes(value);

function record(value: unknown): Fields {
  return isRecord(value) ? value : fail();
}

function text(value: unknown): string {
  return typeof value === 'string' && value.trim() !== '' ? value : fail();
}

function bool(value: unknown): boolean {
  return typeof value === 'boolean' ? value : fail();
}

function whole(value: unknown, min: number, max: number): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : fail();
}

function list(value: unknown, min = 0, max = Number.POSITIVE_INFINITY): unknown[] {
  return Array.isArray(value) && value.length >= min && value.length <= max ? value : fail();
}

function choice<T extends string>(values: readonly T[], value: unknown): T {
  return oneOf(values, value) ? value : fail();
}

// Refuses a document that carries any of these fields: the contract knows them, and here they are
// forbidden (contract §3), so they are never mistaken for a newer minor's optional field.
function forbid(fields: Fields, keys: readonly string[]): void {
  if (keys.some((key) => own(fields, key))) fail();
}

// The codes this version knows, in the report's order, without repeats. Others are a newer minor's.
function knownCodes<T extends string>(values: readonly T[], value: unknown): T[] {
  return [...new Set(list(value).map((code) => (typeof code === 'string' ? code : fail())))].filter((code): code is T =>
    oneOf(values, code),
  );
}

// The actions are exactly the ones the contract gives this outcome (contract §6), so "Try again" or
// "Start a new text session" is never offered where it can't work.
function actions(value: unknown, expected: readonly ActionCode[]): ActionCode[] {
  const codes = knownCodes<ActionCode>(actionCodes, value);
  return codes.length === expected.length && expected.every((code) => codes.includes(code)) ? codes : fail();
}

const versionPattern = /^(\d+)\.(\d+)\.(\d+)$/;

// The top-level fields each state may carry (contract §3). Every other field the contract knows is
// forbidden in that state.
const commonKeys = ['contract', 'contract_version', 'synthetic', 'state', 'scenario', 'modality'];
const narrativeKeys = ['turn_count', 'provenance', 'disclaimer', 'strengths', 'next_steps', 'limitations'];
const outcomeKeys = ['score_record_saved', 'actions'];
const contractKeys = [...commonKeys, ...narrativeKeys, ...outcomeKeys, 'scale', 'categories', 'overall', 'safety', 'failure'];
const narrativeState = [...commonKeys, ...narrativeKeys, ...outcomeKeys];
const allowedKeys: Record<ReportState, readonly string[]> = {
  pending: commonKeys,
  scored: [...narrativeState, 'scale', 'categories', 'overall', 'safety'],
  safety_not_demonstrated: [...narrativeState, 'scale', 'categories', 'overall', 'safety'],
  insufficient_evidence: [...narrativeState, 'scale', 'categories', 'safety'],
  narrative_only: [...narrativeState, 'safety'],
  failed: [...commonKeys, ...outcomeKeys, 'failure'],
};

const reportActions: readonly ActionCode[] = ['export', 'leave_with_confirmation', 'new_practice'];
// REC-3: a grading-side failure may be retried while the conversation is still in memory.
const retryableReasons: readonly FailureReason[] = ['grading', 'timeout', 'connectivity', 'evidence_check'];
// REC-2 and RC-08: a lost conversation or a speech failure offers a new text session.
const newTextSessionReasons: readonly FailureReason[] = ['lost_content', 'speech'];
// The fixtures' grader (contract §4, §10): a report is synthetic exactly when it wrote it.
const syntheticGrader = 'synthetic-fixture';
const minRatingTurns = 2;

function evidence(value: unknown, turnCount: number): ReportEvidence[] {
  return list(value).map((item) => {
    const line = record(item);
    return {
      turn: whole(line.turn, 1, turnCount),
      speaker: choice(['student', 'client'] as const, line.speaker),
      quote: text(line.quote),
    };
  });
}

function cited(value: unknown, turnCount: number): CitedText[] {
  return list(value, 1, 5).map((item) => {
    const entry = record(item);
    return { text: text(entry.text), evidence: evidence(entry.evidence, turnCount) };
  });
}

function provenance(value: unknown): Provenance {
  const fields = record(value);
  const rubric = record(fields.rubric);
  const grader = record(fields.grader);
  return {
    rubric: { spec_id: text(rubric.spec_id), spec_version: text(rubric.spec_version), approval_status: text(rubric.approval_status) },
    scoring_policy_version: text(fields.scoring_policy_version),
    grader: { model: text(grader.model), prompt_version: text(grader.prompt_version) },
  };
}

function scale(value: unknown): ReportScale {
  const fields = record(value);
  const min = whole(fields.min, 0, 100);
  const max = whole(fields.max, min + 1, 100);
  const levels = list(fields.levels, 1).map((item) => {
    const level = record(item);
    return { level: whole(level.level, min, max), label: text(level.label) };
  });
  return { min, max, levels };
}

// A rating cites at least two distinct student turns (contract §4), except the scenario rating that a
// critical failure caps at level 1, however many turns it cites.
function ratingEvidence(value: unknown, turnCount: number, capped: boolean): ReportEvidence[] {
  const lines = evidence(value, turnCount);
  if (lines.some((line) => line.speaker !== 'student')) return fail();
  if (!capped && new Set(lines.map((line) => line.turn)).size < minRatingTurns) return fail();
  return lines;
}

function category(value: unknown, range: ReportScale, turnCount: number, state: ReportState): ReportCategory {
  const fields = record(value);
  const common = { id: text(fields.id), name: text(fields.name), weight_percent: whole(fields.weight_percent, 0, 100) };
  if (fields.outcome === 'abstained') {
    // An abstained category carries only its reason: never a level, a zero or evidence (contract §4).
    forbid(fields, ['level', 'label', 'evidence']);
    return { ...common, outcome: 'abstained', reason: choice<AbstentionReason>(abstentionReasons, fields.reason) };
  }
  if (fields.outcome !== 'rated') return fail();
  forbid(fields, ['reason']);
  const capped = state === 'safety_not_demonstrated' && common.id === scenarioCategoryId;
  return {
    ...common,
    outcome: 'rated',
    level: whole(fields.level, range.min, range.max),
    label: text(fields.label),
    evidence: ratingEvidence(fields.evidence, turnCount, capped),
  };
}

// The six categories, each id once, with weights that make a weighted mean: they add up to 100
// (SCO-2). Each category's own weight is the rubric's, which the app doesn't carry.
function rated(fields: Fields, turnCount: number, state: ReportState) {
  const range = scale(fields.scale);
  const categories = list(fields.categories, 6, 6).map((item) => category(item, range, turnCount, state));
  if (new Set(categories.map((entry) => entry.id)).size !== categories.length) return fail();
  if (categories.reduce((sum, entry) => sum + entry.weight_percent, 0) !== 100) return fail();
  return { scale: range, categories };
}

// `display` is the grader's rounding (half-up, D-1), shown as it is: one decimal, never a percent
// (SCO-9). A consumer never computes the overall from the report's own weights (contract §5); the
// producer validates it against the anchor spec. The reader only checks that the two carried fields
// agree: `display` is `value` to one decimal, whichever way a half rounds.
function overall(value: unknown, scored: { scale: ReportScale }) {
  const fields = record(value);
  const range = scored.scale;
  const exact = fields.value;
  if (typeof exact !== 'number' || !Number.isFinite(exact) || exact < range.min || exact > range.max) return fail();
  const display = text(fields.display);
  if (!/^\d+\.\d$/.test(display) || Number(display) < range.min || Number(display) > range.max) return fail();
  if (Math.abs(Number(display) - exact) > 0.05 + 1e-9) return fail();
  return { value: exact, display, role: choice(['primary', 'secondary'] as const, fields.role) };
}

function safety(value: unknown, turnCount: number, major: ContractMajor): SafetyResult {
  const fields = record(value);
  const result = choice(safetyResults[major], fields.result);
  const failures: CriticalFailure[] = list(fields.critical_failures).map((item) => {
    const entry = record(item);
    return { id: choice(criticalFailureIds, entry.id), evidence: evidence(entry.evidence, turnCount) };
  });
  if (new Set(failures.map((entry) => entry.id)).size !== failures.length) return fail();
  // Only not_demonstrated lists critical failures, and it lists at least one (contract v2 §4).
  if (result === 'not_demonstrated') return failures.length > 0 ? { result, critical_failures: failures } : fail();
  return failures.length === 0 ? { result, critical_failures: [] } : fail();
}

type CommonFields = { synthetic: boolean; scenario: { id: ScenarioId; version: string }; modality: 'voice' | 'text' };

function narrative(fields: Fields, base: CommonFields, major: ContractMajor) {
  const turnCount = whole(fields.turn_count, 1, 500);
  const crisis = base.scenario.id === 'crisis_risk';
  // A crisis report always carries its safety result, and no other report has one (contract §3).
  if (crisis !== own(fields, 'safety')) return fail();
  const source = provenance(fields.provenance);
  if (base.synthetic !== (source.grader.model === syntheticGrader)) return fail();
  return {
    ...base,
    turn_count: turnCount,
    provenance: source,
    disclaimer: text(fields.disclaimer),
    strengths: cited(fields.strengths, turnCount),
    next_steps: cited(fields.next_steps, turnCount),
    limitations: knownCodes<LimitationCode>(limitationCodes, fields.limitations),
    score_record_saved: bool(fields.score_record_saved),
    actions: actions(fields.actions, reportActions),
    ...(crisis ? { safety: safety(fields.safety, turnCount, major) } : {}),
  };
}

// A score record is kept exactly when the report has an overall (contract §3 invariants, D-3), so the
// report's "your scores are saved" line can never contradict what it shows.
function narrativeReport(fields: Fields, state: NarrativeReport['state'], base: CommonFields, major: ContractMajor): NarrativeReport {
  const report = narrativeShape(fields, state, base, major);
  const hasOverall = 'overall' in report && report.overall !== undefined;
  return report.score_record_saved === hasOverall ? report : fail();
}

function narrativeShape(fields: Fields, state: NarrativeReport['state'], common: CommonFields, major: ContractMajor): NarrativeReport {
  const base = narrative(fields, common, major);
  // No numbers of any kind in narrative_only, and any of the major's safety results (contract §3).
  if (state === 'narrative_only') return { ...base, state };
  const scored = rated(fields, base.turn_count, state);
  const allRated = scored.categories.every((entry) => entry.outcome === 'rated');
  const scenario = scored.categories.find((entry) => entry.id === scenarioCategoryId);
  const { safety: result } = base;
  if (state === 'insufficient_evidence') {
    // At least one abstention, and never a critical failure here (contract §3).
    if (allRated || result?.result === 'not_demonstrated') return fail();
    // 2.x: met rests on a rated scenario category, and not_determined on its abstention (v2 §3).
    if (major === '2' && result && scenario?.outcome !== (result.result === 'met' ? 'rated' : 'abstained')) return fail();
    return { ...base, ...scored, state, safety: result };
  }
  if (state === 'scored') {
    // Every category rated, and in the crisis scenario the safety requirement met.
    if (!allRated || (result && result.result !== 'met')) return fail();
    const total = overall(fields.overall, scored);
    if (total.role !== 'primary') return fail();
    return { ...base, ...scored, state, safety: result, overall: { ...total, role: 'primary' } };
  }
  // safety_not_demonstrated: the crisis scenario, a failure that caps the scenario rating at level 1,
  // and an average only when all six are rated.
  if (result?.result !== 'not_demonstrated') return fail();
  if (scenario?.outcome !== 'rated' || scenario.level !== 1) return fail();
  const withSafety = { ...base, ...scored, state, safety: result };
  if (!own(fields, 'overall')) return withSafety;
  if (!allRated) return fail();
  const total = overall(fields.overall, scored);
  if (total.role !== 'secondary') return fail();
  return { ...withSafety, overall: { ...total, role: 'secondary' } };
}

function common(fields: Fields): CommonFields {
  const scenario = record(fields.scenario);
  return {
    synthetic: bool(fields.synthetic),
    scenario: { id: choice(scenarioIds, scenario.id), version: text(scenario.version) },
    modality: choice(['voice', 'text'] as const, fields.modality),
  };
}

function failedActions(reason: FailureReason, available: boolean): ActionCode[] {
  return [
    ...(retryableReasons.includes(reason) && available ? (['retry_grading'] as const) : []),
    ...(newTextSessionReasons.includes(reason) ? (['new_text_session'] as const) : []),
    'new_practice',
  ];
}

function parse(fields: Fields, state: ReportState, major: ContractMajor): Report {
  forbid(fields, contractKeys.filter((key) => !allowedKeys[state].includes(key)));
  const base = common(fields);
  if (state === 'pending') return { ...base, state };
  if (state === 'failed') {
    const failure = record(fields.failure);
    const reason = choice(failureReasons, failure.reason);
    const available = bool(failure.conversation_available);
    // A lost conversation is never still available (REC-2), and a failure never saves a score.
    if (fields.score_record_saved !== false || (reason === 'lost_content' && available)) return fail();
    return {
      ...base,
      state,
      failure: { reason, conversation_available: available },
      score_record_saved: false,
      actions: actions(fields.actions, failedActions(reason, available)),
    };
  }
  return narrativeReport(fields, state, base, major);
}

export function readReport(input: unknown, { allowSynthetic }: ReadOptions): ReportReading {
  if (!isRecord(input)) return { kind: 'refused', reason: 'not_a_report' };
  if (input.contract !== 'cst.report') return { kind: 'refused', reason: 'unknown_contract' };
  const version = typeof input.contract_version === 'string' ? versionPattern.exec(input.contract_version) : null;
  const major = version?.[1];
  if (!oneOf(contractMajors, major)) return { kind: 'refused', reason: 'unsupported_version' };
  if (!oneOf(reportStates, input.state)) return { kind: 'refused', reason: 'unknown_state' };
  if (input.synthetic !== false && !(input.synthetic === true && allowSynthetic)) {
    return { kind: 'refused', reason: input.synthetic === true ? 'synthetic_refused' : 'malformed' };
  }
  try {
    return { kind: 'report', report: parse(input, input.state, major) };
  } catch (error) {
    if (error instanceof Malformed) return { kind: 'refused', reason: 'malformed' };
    throw error;
  }
}
