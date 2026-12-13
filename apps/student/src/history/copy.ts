import { reportCopy } from '../report/copy';

// Every word on the score history screen (#41). "settled" words come from the prototype's history
// screen (captures 25 and 26) or are shared with the report. "proposed" words cover states the
// prototype doesn't draw, and wait for the owner's approval.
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
  // settled: capture 25 ("3.75 / 5", with one decimal from overall.display, D-3)
  outOfFive: (score: string | number) => `${score} / 5`,
  // proposed: spoken form of a score, matching the report
  outOfFiveSpoken: (score: string | number) => `${score} out of 5`,
  // settled: the report's scenario name pattern (W3); proposed: its use here (D-4)
  scenario: reportCopy.W3,
  // settled: report W16 and W15, shown before the numbers (REP-4, D-4)
  safety: { met: reportCopy.W16, not_demonstrated: reportCopy.W15 },
  // settled: capture 25 (SDD v1.0 wording, D-39)
  kept: 'Only overall and category scores are kept.',
  // settled: report W63; the Issue asks for this action
  newPractice: reportCopy.W63,
  // settled: capture 26
  empty: {
    eyebrow: "When you're just starting",
    title: 'Your score history will appear here',
    body: 'Complete a practice session to begin seeing your progress.',
    action: 'Browse scenarios',
  },
  // proposed: the prototype draws no loading or error state
  loading: 'Loading your scores…',
  error: {
    title: "We couldn't load your score history.",
    body: 'Please try again. If it keeps happening, check your internet connection.',
    action: 'Try again',
    busy: 'Loading your scores…',
  },
  // proposed: read out once the rows appear
  ready: (count: number) => (count === 1 ? 'One practice session.' : `${count} practice sessions.`),
} as const;

// The spoken name of a session row's toggle: what the row says, in reading order, with the safety
// result before the numbers (REP-4).
export function sessionName(
  number: number,
  scenario: string | undefined,
  safety: string | undefined,
  overall: string,
): string {
  return [historyCopy.session(number), scenario, safety, `${historyCopy.overall} ${historyCopy.outOfFiveSpoken(overall)}`]
    .filter(Boolean)
    .join(', ');
}
