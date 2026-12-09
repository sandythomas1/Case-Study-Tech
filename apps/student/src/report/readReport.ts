// The report reader (contract section 9, FR-1). Pure: it takes whatever arrived and returns either a
// report the screen can draw as it is, or a refusal that the screen shows as "we couldn't show your
// feedback". It never repairs a document: a missing safety result, an overall with the wrong role or
// a level off the scale is refused, never guessed. Unknown optional fields from a newer 1.x minor are
// ignored, and so are action and limitation codes this version doesn't know.
import type { AbstentionReason, ReportCategory, ReportEvidence, ReportScale } from '../components/report/types';
import { scenarioIds, type ScenarioId } from '../library/scenarios';
import {
  abstentionReasons,
  actionCodes,
  criticalFailureIds,
  failureReasons,
  limitationCodes,
  reportStates,
  type ActionCode,
  type CitedText,
  type CriticalFailure,
  type LimitationCode,
  type NarrativeReport,
  type Provenance,
  type Report,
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

// The codes this version knows, in the report's order, without repeats. Others are a newer minor's.
function knownCodes<T extends string>(values: readonly T[], value: unknown): T[] {
  return [...new Set(list(value).map((code) => (typeof code === 'string' ? code : fail())))].filter((code): code is T =>
    oneOf(values, code),
  );
}

const versionPattern = /^(\d+)\.(\d+)\.(\d+)$/;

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

function category(value: unknown, range: ReportScale, turnCount: number): ReportCategory {
  const fields = record(value);
  const common = { id: text(fields.id), name: text(fields.name), weight_percent: whole(fields.weight_percent, 0, 100) };
  if (fields.outcome === 'abstained') {
    return { ...common, outcome: 'abstained', reason: choice<AbstentionReason>(abstentionReasons, fields.reason) };
  }
  if (fields.outcome !== 'rated') return fail();
  return {
    ...common,
    outcome: 'rated',
    level: whole(fields.level, range.min, range.max),
    label: text(fields.label),
    evidence: evidence(fields.evidence, turnCount),
  };
}

// `display` is the grader's rounding, shown as it is: one decimal, never a percent (SCO-9).
function overall(value: unknown, range: ReportScale) {
  const fields = record(value);
  const exact = fields.value;
  if (typeof exact !== 'number' || !Number.isFinite(exact) || exact < range.min || exact > range.max) return fail();
  const display = text(fields.display);
  if (!/^\d+\.\d$/.test(display) || Number(display) < range.min || Number(display) > range.max) return fail();
  return { value: exact, display, role: choice(['primary', 'secondary'] as const, fields.role) };
}

function safety(value: unknown, turnCount: number): SafetyResult {
  const fields = record(value);
  const failures: CriticalFailure[] = list(fields.critical_failures).map((item) => {
    const entry = record(item);
    return { id: choice(criticalFailureIds, entry.id), evidence: evidence(entry.evidence, turnCount) };
  });
  if (new Set(failures.map((entry) => entry.id)).size !== failures.length) return fail();
  if (fields.result === 'met') return failures.length === 0 ? { result: 'met', critical_failures: [] } : fail();
  if (fields.result === 'not_demonstrated') {
    return failures.length > 0 ? { result: 'not_demonstrated', critical_failures: failures } : fail();
  }
  return fail();
}

function narrative(fields: Fields, scenarioId: ScenarioId) {
  const turnCount = whole(fields.turn_count, 1, 500);
  const crisis = scenarioId === 'crisis_risk';
  // A crisis report always carries its safety result, and no other report has one (contract §3).
  if (crisis !== own(fields, 'safety')) return fail();
  return {
    turn_count: turnCount,
    provenance: provenance(fields.provenance),
    disclaimer: text(fields.disclaimer),
    strengths: cited(fields.strengths, turnCount),
    next_steps: cited(fields.next_steps, turnCount),
    limitations: knownCodes<LimitationCode>(limitationCodes, fields.limitations),
    score_record_saved: bool(fields.score_record_saved),
    actions: knownCodes<ActionCode>(actionCodes, fields.actions),
    ...(crisis ? { safety: safety(fields.safety, turnCount) } : {}),
  };
}

function rated(fields: Fields, turnCount: number) {
  const range = scale(fields.scale);
  const categories = list(fields.categories, 6, 6).map((item) => category(item, range, turnCount));
  return { scale: range, categories };
}

// A score record is kept exactly when the report has an overall (contract §3 invariants, D-3), so the
// report's "your scores are saved" line can never contradict what it shows.
function narrativeReport(fields: Fields, state: NarrativeReport['state'], common: CommonFields): NarrativeReport {
  const report = narrativeShape(fields, state, common);
  const hasOverall = 'overall' in report && report.overall !== undefined;
  return report.score_record_saved === hasOverall ? report : fail();
}

function narrativeShape(fields: Fields, state: NarrativeReport['state'], common: CommonFields): NarrativeReport {
  const base = { ...common, ...narrative(fields, common.scenario.id) };
  if (state === 'narrative_only') {
    // No numbers of any kind in this state (contract §3).
    if (own(fields, 'scale') || own(fields, 'categories') || own(fields, 'overall')) return fail();
    return { ...base, state };
  }
  const scored = rated(fields, base.turn_count);
  const allRated = scored.categories.every((entry) => entry.outcome === 'rated');
  if (state === 'insufficient_evidence') {
    // No overall, at least one abstention, and never a critical failure here (contract §3).
    if (own(fields, 'overall') || allRated || base.safety?.result === 'not_demonstrated') return fail();
    return { ...base, ...scored, state };
  }
  if (state === 'scored') {
    const total = overall(fields.overall, scored.scale);
    if (total.role !== 'primary' || !allRated || base.safety?.result === 'not_demonstrated') return fail();
    return { ...base, ...scored, state, overall: { ...total, role: 'primary' } };
  }
  // safety_not_demonstrated: the crisis scenario, a failure, and an average only when all six are rated.
  if (base.safety?.result !== 'not_demonstrated') return fail();
  const withSafety = { ...base, ...scored, state, safety: base.safety };
  if (!own(fields, 'overall')) return withSafety;
  const total = overall(fields.overall, scored.scale);
  if (total.role !== 'secondary' || !allRated) return fail();
  return { ...withSafety, overall: { ...total, role: 'secondary' } };
}

type CommonFields = { synthetic: boolean; scenario: { id: ScenarioId; version: string }; modality: 'voice' | 'text' };

function common(fields: Fields): CommonFields {
  const scenario = record(fields.scenario);
  return {
    synthetic: bool(fields.synthetic),
    scenario: { id: choice(scenarioIds, scenario.id), version: text(scenario.version) },
    modality: choice(['voice', 'text'] as const, fields.modality),
  };
}

function parse(fields: Fields, state: Report['state']): Report {
  const base = common(fields);
  if (state === 'pending') return { ...base, state };
  if (state === 'failed') {
    const failure = record(fields.failure);
    if (fields.score_record_saved !== false) return fail();
    return {
      ...base,
      state,
      failure: { reason: choice(failureReasons, failure.reason), conversation_available: bool(failure.conversation_available) },
      score_record_saved: false,
      actions: knownCodes<ActionCode>(actionCodes, fields.actions),
    };
  }
  return narrativeReport(fields, state, base);
}

export function readReport(input: unknown, { allowSynthetic }: ReadOptions): ReportReading {
  if (!isRecord(input)) return { kind: 'refused', reason: 'not_a_report' };
  if (input.contract !== 'cst.report') return { kind: 'refused', reason: 'unknown_contract' };
  const version = typeof input.contract_version === 'string' ? versionPattern.exec(input.contract_version) : null;
  if (!version || version[1] !== '1') return { kind: 'refused', reason: 'unsupported_version' };
  if (!oneOf(reportStates, input.state)) return { kind: 'refused', reason: 'unknown_state' };
  if (input.synthetic !== false && !(input.synthetic === true && allowSynthetic)) {
    return { kind: 'refused', reason: input.synthetic === true ? 'synthetic_refused' : 'malformed' };
  }
  try {
    return { kind: 'report', report: parse(input, input.state) };
  } catch (error) {
    if (error instanceof Malformed) return { kind: 'refused', reason: 'malformed' };
    throw error;
  }
}
