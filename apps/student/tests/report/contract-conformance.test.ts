import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { readReport, type ReportReading } from '../../src/report/readReport';

// FR-12: the app's reader over the contract's own shared suite (report/), the one that
// scripts/ci/check_report_contract.py checks. Every report fixture in fixtures/v1 and v2 is accepted,
// and every invalid case in validation-cases/v1 and v2 is refused, except the ones listed in
// `exemptions` below, each with the reason the app rightly can't judge it. A case is applied to its
// base fixture the way the checker applies it: from its own version folder unless it names
// `base_folder`.

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Doc = { [key: string]: Json };
type Operation = { op: 'add' | 'remove' | 'replace'; path: string; value?: Json };
type Case = { case: string; base: string; base_folder?: string; patch: Operation[]; rejects_because: string };

const reportRoot = resolve(__dirname, '..', '..', '..', '..', 'report');
const versions = ['v1', 'v2'];
const dev = { allowSynthetic: true };
const load = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8')) as T;
const jsonFiles = (dir: string) => readdirSync(dir).filter((name) => name.endsWith('.json')).sort();
const outcome = (reading: ReportReading) => (reading.kind === 'refused' ? `refused (${reading.reason})` : 'accepted');

// Cases the app's reader doesn't judge, each with its reason. History cases check `cst.history`, a
// document this reader never reads (#41 owns it). Report cases here name a rule that needs the anchor
// spec, which the app doesn't carry, or a reader version this app isn't.
const exemptions: Record<string, string> = {
  'v1/changed-disclaimer.json': "The disclaimer's exact words are the anchor spec's; the app shows the report's own field as it arrives.",
  'v1/claims-approval.json': "The rubric's approval status is the anchor spec's; the app can't tell a real approval from a claimed one.",
  'v1/unknown-field.json': 'A reader ignores field names it does not know, as a newer minor may add optional ones (contract §9).',
  'v1/version-major-mismatch.json': 'It targets a 1.x-only reader. This app reads 2.x too (v2 §9), and the case is a valid 2.0.0 report.',
  'v1/history-missing-safety.json': 'History document (cst.history), read by #41, not by the report screen.',
  'v1/history-narrative.json': 'History document (cst.history), read by #41, not by the report screen.',
  'v1/history-out-of-order.json': 'History document (cst.history), read by #41, not by the report screen.',
  'v1/history-safety-outside-crisis.json': 'History document (cst.history), read by #41, not by the report screen.',
  'v1/history-version-mismatch.json': 'History document (cst.history), read by #41, not by the report screen.',
  'v1/impossible-completion-time.json': 'History document (cst.history), read by #41, not by the report screen.',
  'v2/history-not-determined.json': 'History document (cst.history), read by #41, not by the report screen.',
};

const fixtures = versions.flatMap((version) =>
  jsonFiles(join(reportRoot, 'fixtures', version)).map((name) => [`${version}/${name}`, load<Doc>(join(reportRoot, 'fixtures', version, name))] as const),
);

const cases = versions.flatMap((version) =>
  jsonFiles(join(reportRoot, 'validation-cases', version, 'invalid')).map((name) => {
    const found = load<Case>(join(reportRoot, 'validation-cases', version, 'invalid', name));
    const base = load<Doc>(join(reportRoot, 'fixtures', found.base_folder ?? version, found.base));
    return { id: `${version}/${name}`, description: found.case, document: applyPatch(base, found.patch) };
  }),
);

describe('the contract fixtures', () => {
  const reports = fixtures.filter(([, document]) => document.contract === 'cst.report');

  it('include a report for every state in both versions, and only history is left out', () => {
    expect(reports.length).toBeGreaterThanOrEqual(24);
    expect(fixtures.filter(([, document]) => document.contract !== 'cst.report').map(([id]) => id)).toEqual(['v1/history.json']);
  });

  it.each(reports)('accepts %s', (_id, document) => {
    expect(outcome(readReport(document, dev))).toBe('accepted');
  });
});

describe('the contract invalid cases', () => {
  const judged = cases.filter(({ id }) => !Object.hasOwn(exemptions, id));

  it.each(judged.map(({ id, description, document }) => [id, description, document] as const))(
    'refuses %s: %s',
    (_id, _description, document) => {
      expect(outcome(readReport(document, dev))).toMatch(/^refused/);
    },
  );

  it('lists only exemptions that are real cases', () => {
    const ids = cases.map(({ id }) => id);
    expect(Object.keys(exemptions).filter((id) => !ids.includes(id))).toEqual([]);
  });

  // An exemption stays honest: a history case really is a history document, and a report case really
  // passes the reader. If the reader starts refusing one, it leaves this list.
  it.each(cases.filter(({ id }) => Object.hasOwn(exemptions, id)).map(({ id, document }) => [id, exemptions[id], document] as const))(
    'exempts %s: %s',
    (_id, _reason, document) => {
      if (document.contract === 'cst.history') expect(outcome(readReport(document, dev))).toBe('refused (unknown_contract)');
      else expect(outcome(readReport(document, dev))).toBe('accepted');
    },
  );
});

// JSON Patch (RFC 6902) add, remove and replace: the subset the cases use, as the checker applies it.
function applyPatch(document: Doc, operations: readonly Operation[]): Doc {
  const result = JSON.parse(JSON.stringify(document)) as Doc;
  for (const { op, path, value } of operations) {
    const parts = path.slice(1).split('/').map((part) => part.replace(/~1/g, '/').replace(/~0/g, '~'));
    const last = parts.pop() ?? '';
    const target = parts.reduce<Json>((node, part) => step(node, part), result);
    if (Array.isArray(target)) {
      const index = last === '-' ? target.length : Number(last);
      if (op === 'remove') target.splice(index, 1);
      else target.splice(index, op === 'add' ? 0 : 1, structuredClone(value as Json));
    } else if (target !== null && typeof target === 'object') {
      if (op === 'remove') delete target[last];
      else target[last] = structuredClone(value as Json);
    } else {
      throw new Error(`patch path ${path} does not reach a container`);
    }
  }
  return result;
}

function step(node: Json, part: string): Json {
  if (Array.isArray(node)) return node[Number(part)];
  if (node !== null && typeof node === 'object') return node[part];
  throw new Error(`patch path part ${part} does not reach a container`);
}
