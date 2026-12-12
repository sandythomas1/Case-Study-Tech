// What a failed report, or a report the reader refused, says and offers (ui.md §1, the failure
// table). Pure, so every row is tested without rendering. It never shows a score, a narrative or a
// failure code, and it says whether a score was saved and what happened to the conversation (REC-4).
import type { ActionCode, FailedReport, FailureReason } from './contract';
import { reportCopy as copy } from './copy';

// The actions a failure card can show, in the report's own order.
export type FailureAction = Extract<ActionCode, 'retry_grading' | 'new_text_session' | 'new_practice'>;

export type FailureView = {
  eyebrow: string;
  title: string;
  body: string[];
  actions: FailureAction[];
  // Amber like the reference's recovery cards (*-13, *-19); rose for a session conduct ended (*-16).
  tone: 'amber' | 'rose';
};

const failureActions: readonly FailureAction[] = ['retry_grading', 'new_text_session', 'new_practice'];

const titles: Record<FailureReason, string> = {
  grading: copy.W67,
  timeout: copy.W68,
  connectivity: copy.W69,
  evidence_check: copy.W70,
  persona: copy.W73,
  speech: copy.W74,
  conduct: copy.W76,
  lost_content: copy.W80,
};

export function failureView(report: Pick<FailedReport, 'failure' | 'actions'>): FailureView {
  const { reason, conversation_available: available } = report.failure;
  const actions = report.actions.filter((code): code is FailureAction => (failureActions as readonly string[]).includes(code));
  const retry = actions.includes('retry_grading');
  // "Still here, so you can try again" only when a retry is really offered (REC-3); never a false promise.
  const conversation = available ? (retry ? copy.W77 : copy.W78) : copy.W79;
  const base = { title: titles[reason], actions, tone: 'amber' as const };
  switch (reason) {
    case 'conduct':
      // W76 already says no score was generated or saved.
      return { ...base, eyebrow: copy.W65, body: [conversation], tone: 'rose' };
    case 'lost_content':
      return { ...base, eyebrow: copy.W66, body: [copy.W75, copy.W82] };
    case 'evidence_check':
      return { ...base, eyebrow: copy.W64, body: [copy.W71, copy.W75, conversation] };
    default:
      return { ...base, eyebrow: copy.W64, body: [copy.W75, conversation] };
  }
}

// The reader refused the report (FR-1): the app can't know whether a score was saved, so it claims
// neither (W84), and it offers only a new practice. It says nothing about the conversation either,
// since it can't know whether it was cleared (approved — policy review: W79 left off this card).
export const refusedView: FailureView = {
  eyebrow: copy.W64,
  title: copy.W83,
  body: [copy.W84],
  actions: ['new_practice'],
  tone: 'amber',
};

// Grading failed before any report reached the app: the session service answered grading_failed
// (a timeout, a provider error or a refused answer on the way, #68 R7). It is the card the grader's
// own failure report draws (services/grading reporting.py failure_report): grading failed, the
// conversation was cleared, no score was saved, and only a new practice is offered.
export const gradingFailedView: FailureView = failureView({
  failure: { reason: 'grading', conversation_available: false },
  actions: ['new_practice'],
});
