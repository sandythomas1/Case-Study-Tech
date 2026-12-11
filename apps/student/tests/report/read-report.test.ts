import { readReport, type ReportReading } from '../../src/report/readReport';
import { previewDocuments } from '../../src/report/preview';

// FR-1, AC6: the reader accepts any 1.x.y report it can draw as it is, and refuses everything else
// rather than guess a score, a state or a safety result (contract §9).

type Doc = Record<string, unknown>;
const dev = { allowSynthetic: true };
const production = { allowSynthetic: false };
const fixture = (name: string): Doc => JSON.parse(JSON.stringify(previewDocuments[name])) as Doc;
const refusal = (reading: ReportReading) => (reading.kind === 'refused' ? reading.reason : 'accepted');

describe('readReport accepts', () => {
  it.each(Object.keys(previewDocuments).filter((name) => name !== 'refused-version'))('the %s preview document', (name) => {
    expect(refusal(readReport(fixture(name), dev))).toBe('accepted');
  });

  it('any 1.x.y version, ignoring optional fields it does not know', () => {
    const newer = { ...fixture('scored-standard'), contract_version: '1.7.12', confidence_band: 'narrow' };
    const reading = readReport(newer, dev);
    expect(reading.kind).toBe('report');
    if (reading.kind === 'report') expect(reading.report).not.toHaveProperty('confidence_band');
  });

  it('a real (not synthetic) report in a production build', () => {
    expect(refusal(readReport({ ...fixture('scored-standard'), synthetic: false }, production))).toBe('accepted');
  });

  it('drops action and limitation codes from a newer minor, and repeats', () => {
    const document = {
      ...fixture('scored-standard'),
      actions: ['export', 'share_with_instructor', 'leave_with_confirmation', 'export', 'new_practice'],
      limitations: ['rubric_not_approved', 'new_limit', 'synthetic_example'],
    };
    const reading = readReport(document, dev);
    if (reading.kind !== 'report' || reading.report.state !== 'scored') throw new Error('expected a scored report');
    expect(reading.report.actions).toEqual(['export', 'leave_with_confirmation', 'new_practice']);
    expect(reading.report.limitations).toEqual(['rubric_not_approved', 'synthetic_example']);
  });

  it('passes the overall display through as the grader rounded it, never recomputed', () => {
    const reading = readReport(fixture('scored-standard'), dev);
    if (reading.kind !== 'report' || reading.report.state !== 'scored') throw new Error('expected a scored report');
    expect(reading.report.overall).toEqual({ value: 3.55, display: '3.6', role: 'primary' });
  });
});

describe('readReport refuses', () => {
  it.each([
    ['not an object', null, 'not_a_report'],
    ['an array', [], 'not_a_report'],
    ['a history document', { ...fixture('scored-standard'), contract: 'cst.history' }, 'unknown_contract'],
    ['an unknown contract', { ...fixture('scored-standard'), contract: 'cst.reprot' }, 'unknown_contract'],
    ['another major version', fixture('refused-version'), 'unsupported_version'],
    ['major 0', { ...fixture('scored-standard'), contract_version: '0.9.0' }, 'unsupported_version'],
    ['a version that is not semver', { ...fixture('scored-standard'), contract_version: '1.0' }, 'unsupported_version'],
    ['a missing version', { ...fixture('scored-standard'), contract_version: undefined }, 'unsupported_version'],
    ['an unknown state', { ...fixture('scored-standard'), state: 'partially_scored' }, 'unknown_state'],
  ])('%s', (_case, document, reason) => {
    expect(refusal(readReport(document, dev))).toBe(reason);
  });

  it.each(Object.keys(previewDocuments).filter((name) => name !== 'refused-version'))(
    'the synthetic %s document in a production build',
    (name) => {
      expect(refusal(readReport(fixture(name), production))).toBe('synthetic_refused');
    },
  );

  it('a report whose synthetic flag is missing', () => {
    const document = fixture('scored-standard');
    delete document.synthetic;
    expect(refusal(readReport(document, dev))).toBe('malformed');
  });

  const malformed: [string, (doc: Doc) => Doc, string][] = [
    ['a crisis report without its safety result', (doc) => ({ ...doc, safety: undefined }), 'scored-crisis-met'],
    ['a routine report with a safety result', (doc) => ({ ...doc, safety: { result: 'met', critical_failures: [] } }), 'scored-standard'],
    ['a scored report whose overall is secondary', (doc) => ({ ...doc, overall: { value: 3.55, display: '3.6', role: 'secondary' } }), 'scored-standard'],
    ['a scored report with no overall', (doc) => ({ ...doc, overall: undefined }), 'scored-standard'],
    ['an overall shown as a percent', (doc) => ({ ...doc, overall: { value: 3.55, display: '71%', role: 'primary' } }), 'scored-standard'],
    ['an overall with two decimals', (doc) => ({ ...doc, overall: { value: 3.55, display: '3.55', role: 'primary' } }), 'scored-standard'],
    ['an overall above the scale', (doc) => ({ ...doc, overall: { value: 6, display: '6.0', role: 'primary' } }), 'scored-standard'],
    ['a level off the scale', (doc) => ({ ...doc, categories: patchFirst(doc, { level: 7 }) }), 'scored-standard'],
    ['a level of zero', (doc) => ({ ...doc, categories: patchFirst(doc, { level: 0 }) }), 'scored-standard'],
    ['five categories', (doc) => ({ ...doc, categories: (doc.categories as Doc[]).slice(1) }), 'scored-standard'],
    ['an unknown abstention reason', (doc) => ({ ...doc, categories: patchFirst(doc, { outcome: 'abstained', reason: 'tired' }) }), 'insufficient-evidence'],
    ['a scored report with an abstention', (doc) => ({ ...doc, categories: patchFirst(doc, { outcome: 'abstained', reason: 'no_opportunity' }) }), 'scored-standard'],
    ['an insufficient-evidence report with an overall', (doc) => ({ ...doc, overall: { value: 3, display: '3.0', role: 'primary' } }), 'insufficient-evidence'],
    ['an insufficient-evidence report where every category is rated', (doc) => ({ ...doc, categories: fixture('scored-standard').categories }), 'insufficient-evidence'],
    ['a safety failure reported as insufficient evidence', (doc) => ({ ...doc, safety: fixture('safety-not-demonstrated').safety }), 'insufficient-evidence-crisis'],
    ['a narrative-only report with categories', (doc) => ({ ...doc, categories: fixture('scored-standard').categories }), 'narrative-only'],
    ['a narrative-only report with an overall', (doc) => ({ ...doc, overall: { value: 3, display: '3.0', role: 'primary' } }), 'narrative-only'],
    ['a safety failure with a primary average', (doc) => ({ ...doc, overall: { value: 2.05, display: '2.1', role: 'primary' } }), 'safety-not-demonstrated'],
    ['a safety failure with an average and an abstention', (doc) => ({ ...doc, overall: { value: 2, display: '2.0', role: 'secondary' } }), 'safety-not-demonstrated-no-average'],
    ['a safety failure whose result is met', (doc) => ({ ...doc, safety: { result: 'met', critical_failures: [] } }), 'safety-not-demonstrated'],
    ['a met safety result with a failure', (doc) => ({ ...doc, safety: { ...(fixture('safety-not-demonstrated').safety as Doc), result: 'met' } }), 'scored-crisis-met'],
    ['an unknown critical failure', (doc) => ({ ...doc, safety: { result: 'not_demonstrated', critical_failures: [{ id: 'CF-OTHER', evidence: [] }] } }), 'safety-not-demonstrated'],
    ['a scored crisis report whose safety was not demonstrated', (doc) => ({ ...doc, safety: fixture('safety-not-demonstrated').safety }), 'scored-crisis-met'],
    ['a quote from a turn outside the transcript', (doc) => ({ ...doc, turn_count: 2 }), 'scored-standard'],
    ['an evidence line with an unknown speaker', (doc) => ({ ...doc, strengths: [{ text: 'x', evidence: [{ turn: 1, speaker: 'coach', quote: 'q' }] }] }), 'scored-standard'],
    ['no strengths', (doc) => ({ ...doc, strengths: [] }), 'scored-standard'],
    ['no disclaimer', (doc) => ({ ...doc, disclaimer: '' }), 'scored-standard'],
    ['an unknown scenario', (doc) => ({ ...doc, scenario: { id: 'group_session', version: '1.0.0' } }), 'scored-standard'],
    ['a failure with an unknown reason', (doc) => ({ ...doc, failure: { reason: 'weather', conversation_available: true } }), 'failed-grading'],
    ['a failure that says a score was saved', (doc) => ({ ...doc, score_record_saved: true }), 'failed-grading'],
    // A score record exists exactly when the report has an overall (contract §3, D-3).
    ['a scored report that says no score was saved', (doc) => ({ ...doc, score_record_saved: false }), 'scored-standard'],
    ['a safety failure with an average that says no score was saved', (doc) => ({ ...doc, score_record_saved: false }), 'safety-not-demonstrated'],
    ['a safety failure without an average that says a score was saved', (doc) => ({ ...doc, score_record_saved: true }), 'safety-not-demonstrated-no-average'],
    ['an insufficient-evidence report that says a score was saved', (doc) => ({ ...doc, score_record_saved: true }), 'insufficient-evidence'],
    ['a narrative-only report that says a score was saved', (doc) => ({ ...doc, score_record_saved: true }), 'narrative-only'],
    ['a report whose saved flag is not a boolean', (doc) => ({ ...doc, score_record_saved: 'yes' }), 'scored-standard'],
  ];

  it.each(malformed)('%s', (_case, change, base) => {
    expect(refusal(readReport(change(fixture(base)), dev))).toBe('malformed');
  });
});

function patchFirst(doc: Doc, change: Doc): Doc[] {
  const [first, ...rest] = doc.categories as Doc[];
  const next: Doc = { ...first, ...change };
  if (change.outcome === 'abstained') ['level', 'label', 'evidence'].forEach((key) => delete next[key]);
  return [next, ...rest];
}
