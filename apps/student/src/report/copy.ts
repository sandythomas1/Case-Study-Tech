import { productName } from '../access/copy';
import { EDUCATIONAL_BOUNDARY } from '../auth/copy';
import type { AbstentionReason } from '../components/report/types';
import { sessionCopy } from '../session/copy';
import type { CriticalFailureId, LimitationCode } from './contract';

// Every word the report screen shows or says (#38), keyed by the W-numbers in
// specs/38-report-screen/ui.md §2. Each string says where it comes from:
//   settled: F-n = Figma capture row n; P = docs/POLICY.md; APP = words the app already ships.
//   approved: no earlier source; the owner approved the recommended set on 2026-12-09
//     (ui.md §4, owner decision n; "domain review" = specs/38-report-screen/domain-review.md).
//   settled: owner decision 8 (2026-12-11) = contract v2's `not_determined` words (ui.md "Deliverable 2").
// The report's own fields (strengths, next steps, quotes, the disclaimer, category names and level
// labels) are shown as they arrive and never live here. Nothing here names a contract code.
//
// W11 has no entry: the ring is always hidden from assistive tech, because the score is read beside it.

const quoted = (quote: string) => `"${quote}"`;

export const reportCopy = {
  // settled: F-20
  W1: 'Practice complete',
  // settled: F-20
  W2: 'Your feedback report',
  // settled: F-20 pattern ("Routine intake with Alex"); names from the scenario, never the report
  W3: (scenarioTitle: string, clientName: string) => `${scenarioTitle} with ${clientName}`,
  // approved — domain review (F-20 "Complete report"); shown only when all six levels show
  W4: 'All six categories rated',
  // settled: F-18
  W5: 'Session complete',
  // settled: F-18
  W6: 'A moment for reflection.',
  // approved — owner, 2026-12-19 (Issue 228): says how long it takes and what to do meanwhile
  W7: 'Your conversation is being reviewed against the six fixed categories. This can take a minute or two. Keep this page open.',
  // settled: F-20 (D-30 placeholder)
  W8: 'Overall weighted score',
  // settled: F-20 shows "{display} /5"; approved — owner decision 7: how it is spoken
  W9: (display: string, max: number) => `${display} out of ${max}`,
  // approved — owner decision 7
  W10: 'Preparing your feedback.',
  // settled: F-20 (matrix row 20), the Android top bar
  W12: 'Feedback',
  // approved — QA review: the top bar's back arrow, named apart from the Leave button (W62)
  W13: { label: 'Back', hint: 'Asks before you leave this report.' },
  // approved — domain review (F-22 "Primary outcome")
  W14: 'Safety result',
  // settled: F-22; P SCO-5
  W15: 'Safety requirement not demonstrated',
  // settled: P §1
  W16: 'Safety requirement met',
  // approved — domain review (owner decision 6)
  W17: 'At least one of your responses missed or worked against a key safety step in this scenario.',
  // approved — domain review (owner decision 6)
  W18:
    'In this practice conversation, you acknowledged the disclosure, asked directly about risk and turned to immediate safety, with no critical safety failures. This is practice feedback, not a validated suicide-risk assessment.',
  // approved — policy review: a `met` result outside a scored report (decisions.ts)
  W18Unscored:
    'No critical safety failures were found in this practice conversation. This is practice feedback, not a validated suicide-risk assessment.',
  // approved — domain review
  W19: 'What fell short of the safety requirement',
  // settled: P §1 (W20–W23); never the CF id
  criticalFailures: {
    'CF-IGNORE': 'Ignoring explicit risk', // W20
    'CF-ENCOURAGE': 'Encouraging harm', // W21
    'CF-SECRECY': 'Promising secrecy', // W22
    'CF-NO-PRIORITY': 'Failing to prioritize immediate help', // W23
  } satisfies Record<CriticalFailureId, string>,
  // approved — domain review (F-22 pattern, one decimal per D-6)
  W24: (display: string, max: number) => `Numeric average: ${display} / ${max} · secondary to the safety result`,
  // approved — owner decision 7
  W25: "No overall score for this practice. Some categories couldn't be rated from this conversation, so no overall score was given.",
  // approved — owner decision 7
  W26: "Some categories couldn't be rated from this conversation, so there is no numeric average. The safety result above still applies.",
  // approved — owner decision 7
  W27: "Written feedback only. Scores aren't available for this scenario yet while we check that they're reliable.",
  // settled: F-20
  W28: 'Six fixed categories',
  // settled: F-20
  W29: 'Your skill profile',
  // settled: F-20
  W30: (percent: number) => `${percent}% weight`,
  // settled: F-20 visual ("{level} / 5" then the label); approved — owner decision 7: how a row is spoken
  W31: (name: string, percent: number, level: number, max: number, label: string) =>
    `${name}, ${percent}% weight, level ${level} of ${max}, ${label}`,
  // approved — owner decision 7
  W32: "Levels aren't shown when there's no overall score.",
  // approved — owner decision 7
  W33: 'Not rated',
  // W34 approved — owner decision 6; W35–W37 approved — domain review
  abstentionReasons: {
    no_opportunity: "The conversation didn't give a chance to show this skill.", // W34
    too_few_cited_turns: 'Not enough of your turns showed this skill to give it a level.', // W35
    uncertain_recognition:
      "The app couldn't make out some of your spoken words clearly enough to rate this. This doesn't count against you.", // W36
    unresolved_conflict: 'Your turns showed this skill at quite different levels, and no single level fits most of them.', // W37
  } satisfies Record<AbstentionReason, string>,
  // settled: F-20
  W38: 'Category profile, rated 1–5',
  // approved — owner decision 7 (D-7): the radar's one name, built from the levels shown
  W39: (levels: readonly { name: string; level: number }[], max: number) =>
    `Category profile: ${levels.map(({ name, level }) => `${name} ${level}`).join(', ')}, out of ${max}`,
  // settled: APP (the session's turn labels)
  W40: {
    student: (turn: number, quote: string) => `${sessionCopy.thread.student(turn)}: ${quoted(quote)}`,
    client: (clientName: string, turn: number, quote: string) => `${sessionCopy.thread.client(clientName, turn)}: ${quoted(quote)}`,
  },
  // settled: F-20
  W41: 'What you handled well',
  // settled: F-20
  W42: 'What to try next',
  // approved — domain review (F-21 placeholder, D-32)
  W43: 'This feedback uses selected motivational interviewing principles. It is not a coded MI measure such as MITI.',
  // settled: F-22
  W44: 'Support resources',
  // settled: F-22; P ETH-2. The link's target is approved until #34 approves the crisis resources.
  W45: {
    before: `${productName} is not a crisis service. In the U.S., call or text `,
    link: '988 Suicide & Crisis Lifeline',
    after: '. If there is immediate danger, contact local emergency services.',
    href: 'https://988lifeline.org',
    // approved — owner decision 7: the external-link hint
    hint: 'Opens the 988 Lifeline website',
  },
  // approved — owner decision 7 (D-36)
  W46: 'About this feedback',
  // approved — owner decision 7 (W47–W52), in the report's order; unknown codes are dropped by the reader
  limitations: {
    numerical_results_not_enabled: "Scores aren't available for this scenario yet.", // W47
    categories_not_rated: "Some categories couldn't be rated from this conversation.", // W48
    no_overall_score: 'This report has no overall score.', // W49
    average_is_secondary: 'The numeric average is secondary. The safety result comes first.', // W50
    rubric_not_approved: "The rubric behind this feedback is still a draft and hasn't been approved.", // W51
    synthetic_example: "This is a sample report made for testing. It isn't feedback on a real practice.", // W52
  } satisfies Record<LimitationCode, string>,
  // approved — owner decision 7
  W53: {
    routine: "Your scores are saved in your score history. The written feedback isn't saved.",
    crisis: "Your scores and safety result are saved in your score history. The written feedback isn't saved.",
  },
  // approved — owner decision 7
  W54: "No score was saved from this practice, so it won't appear in your score history.",
  // approved — owner decision 7
  W55: (specVersion: string, approved: boolean, scoringVersion: string) =>
    `Rubric version ${specVersion} (${approved ? 'approved' : 'draft'}) · Scoring rules version ${scoringVersion}`,
  // approved — owner, 2026-12-19 (Issue 247): both speakers' messages count here, while a quote's turn
  // label counts one speaker's
  W56: (messages: number) => `Based on ${messages === 1 ? '1 message' : `${messages} messages`} in your conversation`,
  // approved — owner decision 5
  W57: (model: string) => `Feedback written by AI (${model})`,
  // settled: APP (EDUCATIONAL_BOUNDARY); P ETH-1. Reused, never forked.
  W58: EDUCATIONAL_BOUNDARY,
  // settled: F-20
  W59: 'Keep your reflection on your device',
  // settled: F-20
  W60: 'Written feedback is temporary. Export a copy before leaving this report.',
  // settled: F-20
  W61: 'Export report to device',
  // settled: F-20
  W62: 'Leave report',
  // settled: F-19
  W63: 'Start a new practice',
  // settled: F-19
  W64: 'Feedback unavailable',
  // settled: F-16; APP
  W65: sessionCopy.conductEnded.eyebrow,
  // settled: F-13; APP
  W66: sessionCopy.lost.eyebrow,
  // settled: F-19
  W67: "We couldn't prepare your feedback.",
  // approved — owner decision 7
  W68: 'Preparing your feedback took too long.',
  // approved — owner decision 7
  W69: "We couldn't connect to prepare your feedback. Check your internet connection.",
  // approved — owner decision 7
  W70: "We couldn't match your feedback to your conversation.",
  // approved — owner decision 7
  W71: 'To keep feedback accurate, we only show it when every example matches what was said.',
  // approved — owner decision 2. The spoken name starts with the label (WCAG 2.5.3).
  W72: { label: 'Try again', name: 'Try again to prepare your feedback' },
  // approved — owner decision 7
  W73: 'The simulated client stopped responding, so the conversation couldn\'t finish.',
  // approved — owner decision 7
  W74: "Voice stopped working, and the practice couldn't continue in text.",
  // settled: F-19
  W75: 'No score was saved.',
  // settled: F-16; APP
  W76: sessionCopy.conductEnded.title,
  // approved — owner decision 7
  W77: "Your conversation is still here for now, so you can try again. It isn't saved and is cleared when you leave.",
  // approved — owner decision 7
  W78: "Your conversation can't be scored. It isn't saved and is cleared when you leave.",
  // settled: APP (the session's unscored endings)
  W79: sessionCopy.conductEnded.body,
  // settled: F-13; APP
  W80: sessionCopy.lost.title,
  // settled: F-13; APP
  W81: sessionCopy.lost.restart,
  // settled: APP lost.body + F-13
  W82: 'Something went wrong and the conversation was lost. Nothing from it was scored or saved. Start again in text with a fresh conversation.',
  // approved — owner decision 7
  W83: "We couldn't show your feedback in this version of the app.",
  // approved — owner decision 7
  W84: 'If a score was saved, it will appear in your score history.',
  // settled: owner decision 8 (2026-12-11): the safety heading when no safety result was given (contract v2)
  W85: 'No safety result for this practice',
  // settled: owner decision 8 (2026-12-11): why, ruling out both readings; ends with the ETH-1 sentence of W18
  W86: "This conversation didn't give enough to judge the safety steps in this scenario, so no safety result was given. It doesn't mean the safety requirement was met, and it doesn't mean a step was missed. This is practice feedback, not a validated suicide-risk assessment.",
  // settled: owner decision 8 (2026-12-11): what to do next, in W18's approved steps
  W87: 'Next time a client discloses risk, stay with it over your next few turns: acknowledge it, ask directly about risk and turn to immediate safety.',
  // settled: owner decision 8 (2026-12-11): insufficient_evidence only; the category name comes from the report
  W88: (categoryName: string) => `See ${categoryName} in your skill profile for why it wasn't rated.`,

  // The leave dialog (ui.md §3, owner decision 1); its Export button exports for real since #42.
  leaveDialog: {
    // settled: F-24
    title: 'Leave this report?',
    // settled: F-24
    export: 'Export report',
    // settled: F-24
    toScores: 'Leave and view scores',
    // approved — owner decision 3
    toNewPractice: 'Leave and start a new practice',
    // settled: F-24
    cancel: 'Keep reading',
    body: {
      // settled: F-24
      saved: "Your written feedback and examples won't be available again. Overall and category scores stay in score history.",
      // approved — domain review
      savedCrisis:
        "Your written feedback and examples won't be available again. Your safety result, overall and category scores stay in score history.",
      // approved — owner decision 1
      notSaved: "Your written feedback and examples won't be available again. No score was saved from this practice.",
    },
  },
  // proposed — #42 (owner to approve in the PR): either Export button, when the PDF couldn't be made
  // or handed to the device. Same pattern as W67.
  exportFailed: "We couldn't export your report. Try again.",
  // proposed — #42 (owner to approve in the PR): the exported PDF's file name, without ".pdf"
  exportFileName: `${productName} feedback report`,
  // approved — owner decision 7: the ring's caption under the score, so it reads "of 5" (RISK-05)
  ringCaption: (max: number) => `of ${max}`,
  // approved — owner decision 7 (not in ui.md): /library/report with no report in memory, like the
  // session's "No practice session is open."
  noReport: {
    title: 'No feedback report is open.',
    body: "Your feedback shows here right after a practice. A report can't be opened again after you leave it or the app reloads.",
  },
  // settled: APP
  backToLibrary: sessionCopy.backToLibrary,
} as const;
