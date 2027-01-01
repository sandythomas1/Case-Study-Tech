// The rules that decide which parts of a report with written feedback are shown and in which words.
// The report screen (ReportBody.tsx) and the exported PDF (exportDocument.ts) both read them, so the
// export always shows what the screen shows (#42, REP-1: "the export matches the displayed report").
import type { ReportEvidence } from '../components/report/types';
import type { NarrativeReport } from './contract';
import { reportCopy as copy } from './copy';
import { reportDecisions } from './decisions';

// Each category row's letter badge, in report order.
export const categoryLetters = 'ABCDEFGHIJ';

// Whether each rated category shows its level (contract §3, D-2): only when the report has an
// overall, so no level stands in for a score the report doesn't give.
export function showsLevels(report: NarrativeReport): boolean {
  return report.state === 'scored' || (report.state === 'safety_not_demonstrated' && report.overall !== undefined);
}

// Whether the safety block is drawn. A crisis report always carries its result; decision 4 settles
// how narrative_only shows it.
export function showsSafety(report: NarrativeReport): boolean {
  if (!report.safety) return false;
  return report.state !== 'narrative_only' || reportDecisions.narrativeOnlySafety === 'full';
}

// The skill profile's radar is drawn only when every level shows, so it never draws a guessed or
// zero level.
export function drawsRadar(levels: boolean, categories: readonly { outcome: string }[]): boolean {
  return levels && categories.every((category) => category.outcome === 'rated');
}

// "Met" in a scored report rests on rated evidence; elsewhere it only means no critical failure was
// found, so it says no more than that (policy review).
export function metSentence(report: NarrativeReport): string {
  return report.state === 'scored' || !reportDecisions.specificMetSentenceOnlyWhenScored ? copy.W18 : copy.W18Unscored;
}

// A citation counts every message of the conversation; the session screen counts each side's on their
// own, and the report uses those labels (Issue 216). The server only ever adds messages to a
// conversation in pairs, the student's and then the client's reply, so both messages of pair n are
// that speaker's nth.
const turnInSession = (citedTurn: number) => Math.ceil(citedTurn / 2);

// One quote with who said it and the turn label it had in the session (W40).
export function evidenceLine({ speaker, turn, quote }: ReportEvidence, clientName: string): string {
  return speaker === 'student'
    ? copy.W40.student(turnInSession(turn), quote)
    : copy.W40.client(clientName, turnInSession(turn), quote);
}

// What the report says was kept in score history (W53, W54).
export function savedSentence(report: NarrativeReport): string {
  if (!report.score_record_saved) return copy.W54;
  return report.scenario.id === 'crisis_risk' ? copy.W53.crisis : copy.W53.routine;
}

// The headline of the safety block for each result.
export function safetyTitle(result: NonNullable<NarrativeReport['safety']>['result']): string {
  switch (result) {
    case 'met':
      return copy.W16;
    case 'not_demonstrated':
      return copy.W15;
    case 'not_determined':
      return copy.W85;
  }
}
