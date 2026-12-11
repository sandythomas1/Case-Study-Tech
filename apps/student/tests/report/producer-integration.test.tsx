import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { renderRouter, screen } from 'expo-router/testing-library';
import type { ScenarioNames } from '../../src/report/contract';
import { readReport } from '../../src/report/readReport';
import { resetSession, signInForTest, textsIn } from '../support/auth';

jest.mock('../../src/auth/runtime', () => ({ session: jest.requireActual('../support/auth').testSession }));
jest.mock('@react-native-google-signin/google-signin', () => jest.requireActual('../support/auth').googleSignInMock);

// FR-13, AC5, AC6: the reports the live #35 producer writes, read and drawn by this app. The harness in
// specs/38-report-screen/integration/ writes them to a folder outside the repository; this test runs
// only when REPORT_INTEGRATION_DIR points at that folder, and is skipped otherwise. Each report goes
// through the real route with a deploy build's reader (synthetic reports refused), and the screen is
// searched for any number the way report-screen.test.tsx does.

type Doc = Record<string, unknown>;
type Row = { file: string; state: string; reading: string; numbers: string };

const folder = process.env.REPORT_INTEGRATION_DIR;
const runs = folder ? readdirSync(folder).filter((name) => statSync(join(folder, name)).isDirectory()).sort() : [];
const reports = runs.flatMap((run) =>
  readdirSync(join(folder ?? '', run))
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => ({ run, file: `${run}/${name}`, document: JSON.parse(readFileSync(join(folder ?? '', run, name), 'utf8')) as Doc })),
);

// The synthetic scenario configurations' names, as the session would hand them over.
const scenarioNames: Record<string, ScenarioNames> = {
  routine_intake: { title: 'Routine intake', clientName: 'Jordan' },
  resistant_client: { title: 'Resistant client', clientName: 'Alex' },
  crisis_risk: { title: 'Crisis-risk scenario', clientName: 'Riley' },
};

// A deploy build: no synthetic report is shown. The preview seam hands the route the producer's report.
const mockBuild = { open: (_name: string): unknown => undefined };
jest.mock('../../src/report/build', () => ({
  reportPreviewEnabled: false,
  reportPreview: { names: [], open: (name: string) => mockBuild.open(name) },
}));

const rows: Row[] = [];
const allTexts = () => [screen.toJSON()].flat().flatMap(textsIn);
// Every accessible name on a rendered host element (what a screen reader could announce).
function labelsIn(node: unknown): string[] {
  if (node === null || typeof node !== 'object') return [];
  const { props, children } = node as { props?: Record<string, unknown>; children?: unknown[] };
  const own = [props?.accessibilityLabel, props?.['aria-label']].filter((label): label is string => typeof label === 'string');
  return [...own, ...(children ?? []).flatMap(labelsIn)];
}
// Any level or overall: "n / 5", "/5" or "n.n". Version numbers ("1.0.0") aren't scores.
const numberPattern = /\/\s?5|(?<![\d.])\d\.\d(?![\d.])/;

afterAll(() => {
  if (rows.length === 0) return;
  const width = Math.max(...rows.map((row) => row.file.length));
  const lines = rows.map((row) => `${row.file.padEnd(width)}  ${row.state.padEnd(42)}  ${row.reading.padEnd(9)}  ${row.numbers}`);
  process.stdout.write(`\n${'file'.padEnd(width)}  ${'state'.padEnd(42)}  ${'reading'.padEnd(9)}  numbers shown\n${lines.join('\n')}\n`);
});

(folder ? describe : describe.skip)('the live producer’s reports on the report screen', () => {
  beforeEach(async () => {
    await resetSession();
    await signInForTest('approved');
  });

  it('found reports from both runs', () => {
    expect(runs).toEqual(['production-defaults', 'test-approval']);
    expect(reports.length).toBeGreaterThan(0);
  });

  it.each(reports.map((report) => [report.file, report] as const))('%s is accepted and drawn', async (_file, { run, file, document }) => {
    const reading = readReport(document, { allowSynthetic: false });
    const scenario = (document.scenario as { id: string }).id;
    mockBuild.open = () => ({ document, scenario: scenarioNames[scenario] });
    await renderRouter('./src/app', { initialUrl: '/library/report?preview=producer' });
    const shown = allTexts().some((text) => numberPattern.test(text));
    const safety = (document.safety as { result?: string } | undefined)?.result;
    const failure = (document.failure as { reason?: string } | undefined)?.reason;
    rows.push({
      file,
      state: `${String(document.state)}${failure ? ` (${failure})` : ''}${safety ? ` / ${safety}` : ''}`,
      reading: reading.kind === 'report' ? 'accepted' : `refused (${reading.reason})`,
      numbers: shown ? 'yes' : 'no',
    });
    expect(reading.kind).toBe('report');
    // Numbers show exactly when the report carries an overall, and never under the production
    // defaults (AC6): only the injected test approval enables them.
    expect(shown).toBe('overall' in document);
    if (run === 'production-defaults') expect(shown).toBe(false);
    // Without an overall, no rated level is drawn either (FR-3, D-2): none of the report's own level
    // labels, no "rated 1–5" caption, no level in an accessible name.
    const texts = allTexts().map((text) => text.trim());
    const levelLabels = ((document.categories as { label?: string }[] | undefined) ?? []).flatMap((category) =>
      category.label ? [category.label] : [],
    );
    const names = [screen.toJSON()].flat().flatMap(labelsIn);
    if (!('overall' in document)) {
      for (const label of levelLabels) expect(texts).not.toContain(label);
      expect(texts.some((text) => /rated 1[–-]5/.test(text))).toBe(false);
      for (const name of names) expect(name).not.toMatch(/out of \d|level \d/i);
    } else if (document.state === 'scored') {
      // Positive control: the same checks do find levels and the spoken overall when they are drawn.
      for (const label of levelLabels) expect(texts).toContain(label);
      expect(names.some((name) => /out of \d/.test(name))).toBe(true);
    }
  });
});
