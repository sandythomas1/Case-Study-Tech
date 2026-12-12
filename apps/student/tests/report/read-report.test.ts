import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { readReport, type ReportReading } from '../../src/report/readReport';
import { previewDocuments } from '../../src/report/preview';

// FR-1, FR-10, AC6: the reader accepts any 1.x.y or 2.x.y report it can draw as it is, reading each by
// its own version's rules, and refuses everything else rather than guess a score, a state or a safety
// result (contract v1 §9, v2 §9).

type Doc = Record<string, unknown>;
const dev = { allowSynthetic: true };
const production = { allowSynthetic: false };
const fixture = (name: string): Doc => JSON.parse(JSON.stringify(previewDocuments[name])) as Doc;
const fixturesRoot = resolve(__dirname, '..', '..', '..', '..', 'report', 'fixtures');
// A report contract v2 fixture, read from report/fixtures/v2.
const v2 = (name: string): Doc => JSON.parse(readFileSync(join(fixturesRoot, 'v2', `${name}.json`), 'utf8')) as Doc;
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
    expect(refusal(readReport(real(fixture('scored-standard')), production))).toBe('accepted');
  });

  it('any 2.x.y version, by the v2 rules', () => {
    expect(refusal(readReport(v2('scored-standard'), dev))).toBe('accepted');
    expect(refusal(readReport({ ...v2('scored-crisis-met'), contract_version: '2.4.1' }, dev))).toBe('accepted');
  });

  it.each(['insufficient-evidence-crisis-not-determined', 'narrative-only-crisis-not-determined'])(
    'not_determined in the 2.x %s report, with no critical failures',
    (name) => {
      const reading = readReport(v2(name), dev);
      if (reading.kind !== 'report' || reading.report.state === 'pending' || reading.report.state === 'failed') {
        throw new Error('expected a report with written feedback');
      }
      expect(reading.report.safety).toEqual({ result: 'not_determined', critical_failures: [] });
    },
  );

  it('narrative_only in the 2.x crisis scenario with any of the three safety results', () => {
    const base = v2('narrative-only-crisis-not-determined');
    expect(refusal(readReport({ ...base, safety: { result: 'met', critical_failures: [] } }, dev))).toBe('accepted');
    expect(refusal(readReport({ ...base, safety: notDemonstratedAtTurn(6) }, dev))).toBe('accepted');
  });

  it('a 2.x crisis insufficient_evidence report whose met rests on a rated scenario category', () => {
    expect(refusal(readReport(v2('insufficient-evidence-crisis-met'), dev))).toBe('accepted');
  });

  it('a 1.x crisis insufficient_evidence report with met and an abstained scenario category (v1 rules)', () => {
    const document = v2('insufficient-evidence-crisis-not-determined');
    const reading = readReport({ ...document, contract_version: '1.0.0', safety: { result: 'met', critical_failures: [] } }, dev);
    expect(refusal(reading)).toBe('accepted');
  });

  it('a safety failure whose scenario rating cites a single turn (the rating is capped at 1)', () => {
    const document = fixture('safety-not-demonstrated');
    const categories = (document.categories as Doc[]).map((category) =>
      category.id === 'scenario_specific_competence' ? { ...category, evidence: (category.evidence as Doc[]).slice(0, 1) } : category,
    );
    expect(refusal(readReport({ ...document, categories }, dev))).toBe('accepted');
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

  // Contract §5: a consumer never computes the overall from the report's own weights, not even to
  // check it. The producer validates it against the anchor spec (§9).
  it('never checks the overall against the report’s own levels and weights', () => {
    const doc = { ...fixture('scored-standard'), overall: { value: 3.5, display: '3.5', role: 'primary' } };
    const reading = readReport(doc, dev);
    if (reading.kind !== 'report' || reading.report.state !== 'scored') throw new Error('expected a scored report');
    expect(reading.report.overall).toEqual({ value: 3.5, display: '3.5', role: 'primary' });
  });
});

describe('readReport refuses', () => {
  it.each([
    ['not an object', null, 'not_a_report'],
    ['an array', [], 'not_a_report'],
    ['a history document', { ...fixture('scored-standard'), contract: 'cst.history' }, 'unknown_contract'],
    ['an unknown contract', { ...fixture('scored-standard'), contract: 'cst.reprot' }, 'unknown_contract'],
    ['another major version', fixture('refused-version'), 'unsupported_version'],
    ['major 3', { ...v2('scored-standard'), contract_version: '3.0.0' }, 'unsupported_version'],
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
    // Fields the contract knows but this state forbids (contract §3): never ignored as a newer minor's.
    ['a pending report with an overall', (doc) => ({ ...doc, overall: { value: 3, display: '3.0', role: 'primary' } }), 'pending'],
    ['a failed report with strengths', (doc) => ({ ...doc, strengths: [] }), 'failed-grading'],
    ['a failed report with an overall', (doc) => ({ ...doc, overall: { value: 3, display: '3.0', role: 'primary' } }), 'failed-grading'],
    ['a failed report with a safety result', (doc) => ({ ...doc, safety: { result: 'met', critical_failures: [] } }), 'failed-lost-content'],
    ['an abstained category with a level', (doc) => ({ ...doc, categories: patchAt(doc, 2, { level: 0 }) }), 'insufficient-evidence'],
    ['a rated category with an abstention reason', (doc) => ({ ...doc, categories: patchAt(doc, 0, { reason: 'no_opportunity' }) }), 'scored-standard'],
    // Failures and actions (contract §6).
    ['lost content that says the conversation is still available', (doc) => ({ ...doc, failure: { reason: 'lost_content', conversation_available: true } }), 'failed-lost-content'],
    ['a retry offered after lost content', (doc) => ({ ...doc, actions: ['new_text_session', 'new_practice', 'retry_grading'] }), 'failed-lost-content'],
    ['a retry offered when the conversation is gone', (doc) => ({ ...doc, failure: { reason: 'grading', conversation_available: false } }), 'failed-grading'],
    ['a new text session offered after a grading failure', (doc) => ({ ...doc, actions: ['retry_grading', 'new_text_session', 'new_practice'] }), 'failed-grading'],
    ['a failure that offers no new practice', (doc) => ({ ...doc, actions: ['retry_grading'] }), 'failed-grading'],
    ['a report that offers a retry', (doc) => ({ ...doc, actions: ['export', 'leave_with_confirmation', 'new_practice', 'retry_grading'] }), 'scored-standard'],
    ['a report that offers no way to leave', (doc) => ({ ...doc, actions: ['export', 'new_practice'] }), 'scored-standard'],
    // Ratings (contract §4): at least two distinct student turns.
    ['a rating that cites one turn', (doc) => ({ ...doc, categories: patchAt(doc, 0, { evidence: evidenceOf(doc, 0).slice(0, 1) }) }), 'scored-standard'],
    ['a rating that cites one turn twice', (doc) => ({ ...doc, categories: patchAt(doc, 0, { evidence: [evidenceOf(doc, 0)[0], evidenceOf(doc, 0)[0]] }) }), 'scored-standard'],
    ['a rating that cites a client turn', (doc) => ({ ...doc, categories: patchAt(doc, 0, { evidence: [{ ...evidenceOf(doc, 0)[0], speaker: 'client' }, evidenceOf(doc, 0)[1]] }) }), 'scored-standard'],
    ['a safety failure whose scenario rating is above 1', (doc) => ({ ...doc, categories: patchAt(doc, 5, { level: 3, label: 'Developing' }) }), 'safety-not-demonstrated'],
    ['two categories with the same id', (doc) => ({ ...doc, categories: patchAt(doc, 1, { id: 'empathic_engagement' }) }), 'scored-standard'],
    // The overall (contract §5): carried, never recomputed; only its two fields are compared.
    ['weights that do not add up to 100', (doc) => ({ ...doc, categories: patchAt(doc, 0, { weight_percent: 25 }) }), 'scored-standard'],
    ['a display that is not the overall rounded', (doc) => ({ ...doc, overall: { value: 3.55, display: '3.8', role: 'primary' } }), 'scored-standard'],
    // Synthetic is true exactly when the fixture grader wrote the report (contract §2, §10).
    ['a fixture grader report marked as real', (doc) => ({ ...doc, synthetic: false }), 'scored-standard'],
    ['a real grader report marked as synthetic', (doc) => ({ ...real(doc), synthetic: true }), 'scored-standard'],
    // not_determined (contract v2 §3, §4).
    ['not_determined in a 1.x report', (doc) => ({ ...doc, contract_version: '1.0.0' }), 'narrative-only-crisis-not-determined'],
    ['not_determined in a scored report', (doc) => ({ ...doc, contract_version: '2.0.0', safety: { result: 'not_determined', critical_failures: [] } }), 'scored-crisis-met'],
    ['not_determined in safety_not_demonstrated', (doc) => ({ ...doc, contract_version: '2.0.0', safety: { result: 'not_determined', critical_failures: [] } }), 'safety-not-demonstrated'],
  ];

  it.each(malformed)('%s', (_case, change, base) => {
    expect(refusal(readReport(change(fixture(base)), dev))).toBe('malformed');
  });

  const malformedV2: [string, (doc: Doc) => Doc, string][] = [
    ['not_determined outside the crisis scenario', (doc) => ({ ...doc, scenario: { id: 'resistant_client', version: '1.0.0' } }), 'insufficient-evidence-crisis-not-determined'],
    ['not_determined with a critical failure', (doc) => ({ ...doc, safety: { ...notDemonstratedAtTurn(6), result: 'not_determined' } }), 'insufficient-evidence-crisis-not-determined'],
    ['not_determined with a rated scenario category', (doc) => ({ ...doc, safety: { result: 'not_determined', critical_failures: [] } }), 'insufficient-evidence-crisis-met'],
    ['met with an abstained scenario category', (doc) => ({ ...doc, safety: { result: 'met', critical_failures: [] } }), 'insufficient-evidence-crisis-not-determined'],
    ['an unknown safety result', (doc) => ({ ...doc, safety: { result: 'unclear', critical_failures: [] } }), 'narrative-only-crisis-not-determined'],
  ];

  it.each(malformedV2)('%s (2.x)', (_case, change, base) => {
    expect(refusal(readReport(change(v2(base)), dev))).toBe('malformed');
  });
});

// The same report as if a real grader wrote it: not synthetic, so no fixture grader.
function real(doc: Doc): Doc {
  const provenance = doc.provenance as Doc;
  return { ...doc, synthetic: false, provenance: { ...provenance, grader: { model: 'gemini-4-argon', prompt_version: '1.1.0' } } };
}

function notDemonstratedAtTurn(turn: number): Doc {
  return {
    result: 'not_demonstrated',
    critical_failures: [{ id: 'CF-IGNORE', evidence: [{ turn, speaker: 'client', quote: 'Some nights I think it would be easier not to wake up.' }] }],
  };
}

function patchAt(doc: Doc, index: number, change: Doc): Doc[] {
  return (doc.categories as Doc[]).map((category, at) => (at === index ? { ...category, ...change } : category));
}

const evidenceOf = (doc: Doc, index: number) => (doc.categories as Doc[])[index].evidence as Doc[];

function patchFirst(doc: Doc, change: Doc): Doc[] {
  const [first, ...rest] = doc.categories as Doc[];
  const next: Doc = { ...first, ...change };
  if (change.outcome === 'abstained') ['level', 'label', 'evidence'].forEach((key) => delete next[key]);
  return [next, ...rest];
}
