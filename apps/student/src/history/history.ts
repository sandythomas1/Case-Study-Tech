import { handedOff, type ProtectedSession } from '../auth/handedOff';
import { scenarioIds, type ScenarioId } from '../library/scenarios';
import { reportPreviewEnabled } from '../report/build';

// The student's score history from GET /v1/scores: the `cst.history` document of report contract
// v1 §7, built by the accounts service from the #40 score records. It holds scores only, never
// feedback, quotes or the conversation (REP-3, DAT-1), and only the signed-in student's records.

// The six rubric categories in their fixed order (rubric/anchor-spec.v1.json). A history entry
// carries ids and levels only, so the names come from here.
export const historyCategories = [
  { id: 'empathic_engagement', name: 'Empathic engagement' },
  { id: 'active_listening_responding', name: 'Active listening and responding' },
  { id: 'questioning_exploration', name: 'Purposeful questioning and exploration' },
  { id: 'collaboration_autonomy_cultural_humility', name: 'Collaboration, autonomy and cultural humility' },
  { id: 'structure_professionalism', name: 'Session structure and professionalism' },
  { id: 'scenario_specific_competence', name: 'Scenario-specific competence' },
] as const;

export type SafetyResult = 'met' | 'not_demonstrated';

// One completed, scored practice. `completedAt` is used only to keep the order and is never shown
// (REP-5). `overall` is the grader's one-decimal text, such as "3.6", and is the only form shown
// (SCO-9). `sample` marks a sample record the owner seeded for a demo (Issue 224); the screen labels it.
export type HistoryEntry = {
  recordId: string;
  scenarioId: ScenarioId;
  completedAt: string;
  overall: string;
  levels: readonly number[];
  safetyResult?: SafetyResult;
  sample?: true;
};

export type HistoryLoad =
  | { kind: 'loaded'; entries: HistoryEntry[] }
  | { kind: 'failed' }
  | { kind: 'left' };

type Fields = Record<string, unknown>;

const isRecord = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const own = (record: Fields, key: string) => Object.prototype.hasOwnProperty.call(record, key);
const field = (record: Fields, key: string) => (own(record, key) ? record[key] : undefined);

const RECORD_ID = /^[a-z0-9-]{1,64}$/;
const UTC_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const DISPLAY = /^[1-5]\.\d$/;
const HISTORY_MAJOR = /^1\.\d+\.\d+$/;
// Contract §9: a reader accepts any 1.x.y and ignores fields it doesn't know from a newer minor. So
// unknown fields are dropped, never rejected: the entry below copies only what the screen shows, and
// nothing else can reach it.

function levelsOf(value: unknown): number[] | undefined {
  if (!Array.isArray(value) || value.length !== historyCategories.length) return undefined;
  const levels: number[] = [];
  for (const [index, item] of value.entries()) {
    if (!isRecord(item)) return undefined;
    const level = field(item, 'level');
    if (field(item, 'id') !== historyCategories[index].id) return undefined;
    if (typeof level !== 'number' || !Number.isInteger(level) || level < 1 || level > 5) return undefined;
    levels.push(level);
  }
  return levels;
}

function parseEntry(item: unknown): HistoryEntry | undefined {
  if (!isRecord(item)) return undefined;
  const recordId = field(item, 'record_id');
  const scenarioId = scenarioIds.find((known) => known === field(item, 'scenario_id'));
  const completedAt = field(item, 'completed_at');
  const overall = field(item, 'overall');
  const display = isRecord(overall) && typeof field(overall, 'value') === 'number' ? field(overall, 'display') : undefined;
  const levels = levelsOf(field(item, 'categories'));
  const safety = field(item, 'safety_result');
  if (
    typeof recordId !== 'string' || !RECORD_ID.test(recordId) ||
    scenarioId === undefined ||
    typeof completedAt !== 'string' || !UTC_TIME.test(completedAt) ||
    typeof display !== 'string' || !DISPLAY.test(display) ||
    levels === undefined
  )
    return undefined;
  // REP-4: a crisis entry always carries its safety result, and no other entry has one.
  const crisis = scenarioId === 'crisis_risk';
  if (crisis !== own(item, 'safety_result')) return undefined;
  if (crisis && safety !== 'met' && safety !== 'not_demonstrated') return undefined;
  // Issue 224 (history 1.1.0): a sample entry says `sample: true`. Any other value is a version this app
  // doesn't understand, so the whole answer is refused rather than show a sample as real.
  const sample = own(item, 'sample');
  if (sample && field(item, 'sample') !== true) return undefined;
  return {
    recordId,
    scenarioId,
    completedAt,
    overall: display,
    levels,
    ...(crisis ? { safetyResult: safety as SafetyResult } : {}),
    ...(sample ? { sample: true as const } : {}),
  };
}

// The history in `body`, read strictly: one malformed entry rejects the whole answer, so the screen
// never shows part of a broken one or guesses a score. The accounts service already leaves out a
// record it can't read, so a bad entry here means a version this app doesn't understand.
// A synthetic history is a fixture: only a development or QA build may show one, as with a report
// (contract §2). The accounts service always sends `synthetic: false`.
export function parseHistory(body: unknown, allowSynthetic = reportPreviewEnabled): HistoryEntry[] | undefined {
  if (!isRecord(body) || field(body, 'contract') !== 'cst.history') return undefined;
  const synthetic = field(body, 'synthetic');
  if (typeof synthetic !== 'boolean' || (synthetic && !allowSynthetic)) return undefined;
  const version = field(body, 'contract_version');
  const entries = field(body, 'entries');
  if (typeof version !== 'string' || !HISTORY_MAJOR.test(version) || !Array.isArray(entries)) return undefined;
  const parsed: HistoryEntry[] = [];
  for (const item of entries) {
    const entry = parseEntry(item);
    if (!entry || parsed.some((seen) => seen.recordId === entry.recordId)) return undefined;
    parsed.push(entry);
  }
  // Newest first (REP-5), whatever order arrived. The times are fixed-width UTC, so text order is time order.
  return parsed.sort((a, b) => (a.completedAt < b.completedAt ? 1 : a.completedAt > b.completedAt ? -1 : 0));
}

// Reads the signed-in student's history. Never throws: a network, server or format problem is
// `failed`, and `left` means the sign-in or access screens took over.
export async function loadHistory(session: ProtectedSession): Promise<HistoryLoad> {
  let body: unknown;
  try {
    body = await session.protectedRequest('/v1/scores');
  } catch (error) {
    return handedOff(error, session) ? { kind: 'left' } : { kind: 'failed' };
  }
  const entries = parseHistory(body);
  return entries ? { kind: 'loaded', entries } : { kind: 'failed' };
}
