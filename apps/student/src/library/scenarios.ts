import { isAccessRefused, isDeletionPending, isUnauthorized } from '../auth/errors';
import { AccessUnavailable, type Session } from '../auth/session';

// The vetted scenarios the session service can release (#27). The app never shows any other id.
export const scenarioIds = ['routine_intake', 'resistant_client', 'crisis_risk'] as const;
export type ScenarioId = (typeof scenarioIds)[number];

// One released scenario from GET /v1/scenarios. Read-only: the app never creates or edits one.
export type LibraryScenario = {
  id: ScenarioId;
  title: string;
  clientName: string;
  summary: string;
  learningObjective: string;
  sessionFormat: string;
  timeLimitMinutes: number;
  feedbackTiming: string;
  contentNotice: string;
  crisis: boolean;
  requiresOptIn: boolean;
  // The sentence the student agrees to before an opt-in scenario starts; null when none is needed.
  optInStatement: string | null;
};

// What one read of the library came to. `left` means the sign-in or access screens took over
// (an expired sign-in, an account being deleted, or access no longer approved), so the library
// shows nothing new and the student is moved on by the session.
export type LibraryLoad =
  | { kind: 'loaded'; scenarios: LibraryScenario[] }
  | { kind: 'failed' }
  | { kind: 'left' };

type Fields = Record<string, unknown>;

const isRecord = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const own = (record: Fields, key: string) => Object.prototype.hasOwnProperty.call(record, key);

function text(record: Fields, key: string): string | undefined {
  const value = own(record, key) ? record[key] : undefined;
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

function flag(record: Fields, key: string): boolean | undefined {
  const value = own(record, key) ? record[key] : undefined;
  return typeof value === 'boolean' ? value : undefined;
}

function minutes(record: Fields, key: string): number | undefined {
  const value = own(record, key) ? record[key] : undefined;
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : undefined;
}

// The statement must be there exactly when the scenario needs an opt-in, so #29 always has one to show.
function optInStatement(record: Fields, requiresOptIn: boolean): string | null | undefined {
  if (!own(record, 'opt_in_statement')) return undefined;
  if (!requiresOptIn) return record.opt_in_statement === null ? null : undefined;
  return text(record, 'opt_in_statement');
}

function parseScenario(item: unknown): LibraryScenario | undefined {
  if (!isRecord(item)) return undefined;
  const id = scenarioIds.find((known) => own(item, 'id') && known === item.id);
  const title = text(item, 'title');
  const clientName = text(item, 'client_name');
  const summary = text(item, 'summary');
  const learningObjective = text(item, 'learning_objective');
  const sessionFormat = text(item, 'session_format');
  const timeLimitMinutes = minutes(item, 'time_limit_minutes');
  const feedbackTiming = text(item, 'feedback_timing');
  const contentNotice = text(item, 'content_notice');
  const crisis = flag(item, 'crisis');
  const requiresOptIn = flag(item, 'requires_opt_in');
  const statement = requiresOptIn === undefined ? undefined : optInStatement(item, requiresOptIn);
  if (
    id === undefined ||
    title === undefined ||
    clientName === undefined ||
    summary === undefined ||
    learningObjective === undefined ||
    sessionFormat === undefined ||
    timeLimitMinutes === undefined ||
    feedbackTiming === undefined ||
    contentNotice === undefined ||
    crisis === undefined ||
    requiresOptIn === undefined ||
    statement === undefined
  )
    return undefined;
  return {
    id,
    title,
    clientName,
    summary,
    learningObjective,
    sessionFormat,
    timeLimitMinutes,
    feedbackTiming,
    contentNotice,
    crisis,
    requiresOptIn,
    optInStatement: statement,
  };
}

const isKnownId = (id: string): id is ScenarioId => (scenarioIds as readonly string[]).includes(id);

// A scenario released after this build of the app: its id is text this build doesn't know.
const isNewerScenario = (item: unknown) =>
  isRecord(item) && own(item, 'id') && typeof item.id === 'string' && !isKnownId(item.id);

// The library in `body`, read strictly: every known item well formed and no id twice. One bad
// item rejects the whole list, so the screen never shows part of a broken answer. A scenario this
// build doesn't know is left out instead, so a newly released one never breaks an older app.
export function parseScenarioLibrary(body: unknown): LibraryScenario[] | undefined {
  if (!isRecord(body) || !own(body, 'scenarios') || !Array.isArray(body.scenarios)) return undefined;
  const scenarios: LibraryScenario[] = [];
  for (const item of body.scenarios) {
    if (isNewerScenario(item)) continue;
    const scenario = parseScenario(item);
    if (!scenario || scenarios.some((seen) => seen.id === scenario.id)) return undefined;
    scenarios.push(scenario);
  }
  return scenarios;
}

type LibrarySession = Pick<Session, 'protectedRequest' | 'state'>;

const stillApproved = (session: LibrarySession) =>
  session.state.status === 'authenticated' && session.state.access === 'approved';

// A failure the session has already acted on: it signed the student out or left the student screens.
const handedOff = (error: unknown, session: LibrarySession) =>
  error instanceof AccessUnavailable ||
  isUnauthorized(error) ||
  isDeletionPending(error) ||
  isAccessRefused(error) ||
  !stillApproved(session);

// Reads the released scenarios. Never throws: a network, server or format problem is `failed`.
export async function loadScenarios(session: LibrarySession): Promise<LibraryLoad> {
  let body: unknown;
  try {
    body = await session.protectedRequest('/v1/scenarios');
  } catch (error) {
    return handedOff(error, session) ? { kind: 'left' } : { kind: 'failed' };
  }
  const scenarios = parseScenarioLibrary(body);
  return scenarios ? { kind: 'loaded', scenarios } : { kind: 'failed' };
}
