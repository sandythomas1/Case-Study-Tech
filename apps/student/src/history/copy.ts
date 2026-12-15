import { reportCopy } from '../report/copy';

// Every word on the score history screen (#41). "settled" words come from the prototype's history
// screen (captures 25 and 26) or are shared with the report. "owner" words cover what the prototype
// doesn't draw or had to change, as the owner approved them on 2026-12-13 (#41).
export const historyCopy = {
  // settled: capture 25
  eyebrow: 'Score history',
  // settled: capture 25
  title: 'Your practice over time',
  // settled: capture 25 (SDD v1.0 wording, D-39)
  intro: 'Review retained scores without transcripts, dates, or replay.',
  // settled: capture 25
  session: (number: number) => `Session ${number}`,
  // settled: capture 25
  overall: 'Overall score',
  // owner: a crisis row whose safety requirement was not demonstrated labels its number as the
  // report does, so it never reads as outranking the safety result (SCO-5, report W24)
  average: 'Numeric average',
  // settled: capture 25 ("3.75 / 5", with one decimal from overall.display, D-3)
  outOfFive: (score: string | number) => `${score} / 5`,
  // owner: spoken form of a score, matching the report
  outOfFiveSpoken: (score: string | number) => `${score} out of 5`,
  // settled: the report's scenario name pattern (W3); owner: its use here (D-4)
  scenario: reportCopy.W3,
  // owner, 2026-12-13 (Issue 224): the label on a sample entry the owner seeded for a demo, and its
  // spoken form, so nobody reads a made-up score as real grading
  sample: 'Sample · not a real session',
  sampleSpoken: 'Sample, not a real session',
  // settled: report W16 and W15, shown before the numbers (REP-4, D-4)
  safety: { met: reportCopy.W16, not_demonstrated: reportCopy.W15 },
  // settled: capture 25 (SDD v1.0 wording, D-39)
  kept: 'Only overall and category scores are kept.',
  // settled: report W63; the Issue asks for this action
  newPractice: reportCopy.W63,
  // settled: capture 26, except the body. Owner: records keep no rubric version (D-5), so the screen
  // never compares sessions and the card doesn't promise progress.
  empty: {
    eyebrow: "When you're just starting",
    title: 'Your score history will appear here',
    body: 'Complete a practice session to see your scores here.',
    action: 'Browse scenarios',
  },
  // owner: the prototype draws no loading or error state
  loading: 'Loading your scores…',
  error: {
    title: "We couldn't load your score history.",
    body: 'Please try again. If it keeps happening, check your internet connection.',
    action: 'Try again',
    busy: 'Loading your scores…',
  },
  // owner: read out once the rows appear
  ready: (count: number) => (count === 1 ? 'One practice session.' : `${count} practice sessions.`),
} as const;

// The label of a row's number: "Numeric average" when the safety requirement was not
// demonstrated (SCO-5), otherwise "Overall score".
export function scoreLabel(safetyResult: 'met' | 'not_demonstrated' | undefined): string {
  return safetyResult === 'not_demonstrated' ? historyCopy.average : historyCopy.overall;
}

// The spoken name of a session row's toggle: what the row says, in reading order, with the sample
// label and the safety result before the numbers (Issue 224, REP-4).
export function sessionName(
  number: number,
  scenario: string | undefined,
  sample: boolean,
  safety: string | undefined,
  label: string,
  overall: string,
): string {
  return [
    historyCopy.session(number),
    scenario,
    sample ? historyCopy.sampleSpoken : undefined,
    safety,
    `${label} ${historyCopy.outOfFiveSpoken(overall)}`,
  ]
    .filter(Boolean)
    .join(', ');
}
