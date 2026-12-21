import { readReport } from '../../src/report/readReport';
import { failureView } from '../../src/report/failure';
import { reportCopy as copy } from '../../src/report/copy';

// #264 R4 / AC2: the report the grader returns when its deadline runs out. This is the exact document
// GradingApplication produced for a model call that never answered
// (services/grading/tests/test_qa_deadline_virtual_clock.py, routine_intake handoff fixture).
const graderTimeoutReport = {
  contract: 'cst.report',
  contract_version: '2.0.0',
  synthetic: false,
  scenario: { id: 'routine_intake', version: '1.0.0' },
  modality: 'text',
  state: 'failed',
  score_record_saved: false,
  actions: ['new_practice'],
  failure: { reason: 'timeout', conversation_available: false },
};

describe('a grading timeout report (#264)', () => {
  it('is read as a failed timeout report with no score saved, in a production build', () => {
    const reading = readReport(JSON.parse(JSON.stringify(graderTimeoutReport)), { allowSynthetic: false });
    expect(reading.kind).toBe('report');
    if (reading.kind !== 'report' || reading.report.state !== 'failed') throw new Error('not a failed report');
    expect(reading.report.failure).toEqual({ reason: 'timeout', conversation_available: false });
    expect(reading.report.score_record_saved).toBe(false);
    expect(reading.report.actions).toEqual(['new_practice']);
  });

  it('draws the timeout card, not a generic or refused one', () => {
    const reading = readReport(JSON.parse(JSON.stringify(graderTimeoutReport)), { allowSynthetic: false });
    if (reading.kind !== 'report' || reading.report.state !== 'failed') throw new Error('not a failed report');
    const view = failureView(reading.report);
    expect(view.title).toBe(copy.W68);
    expect(view.actions).toEqual(['new_practice']);
  });
});
