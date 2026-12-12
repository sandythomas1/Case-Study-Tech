import type { ScenarioId } from '../library/scenarios';
import type { ScenarioNames } from './contract';

// What the session screen hands to the report screen when a session ends graded (#68, R5, REP-1):
// the report exactly as the session service sent it, for the report screen's reader to judge, or
// word that grading failed on the way, with no report at all (R7). A failed grading keeps only the
// scenario, so a crisis attempt's card still shows the support resources.
export type ReportHandoff = Readonly<
  | { kind: 'report'; document: unknown; scenario?: ScenarioNames }
  | { kind: 'grading-failed'; scenarioId: ScenarioId }
>;

// Held in app memory only, never in the route's parameters, the URL, storage or a log, and read
// once: the report screen reads it as it opens and clears it once it is on screen, so a render React
// throws away can't lose it. Signing out, an account or access change and putting the session page
// away drop it too, so nobody else ever opens it.
let held: ReportHandoff | undefined;

export function handReport(handoff: ReportHandoff) {
  held = Object.freeze({ ...handoff });
}

// The handed report, if any. Reading it changes nothing; the report screen clears it once shown.
export function handedReport(): ReportHandoff | undefined {
  return held;
}

export function clearReport() {
  held = undefined;
}
