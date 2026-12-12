import { expect, test, type Page } from '@playwright/test';
import { execFile } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { beat, caption, showTranscript } from './support/pr-demo';
import { expectNoNumbers, h1, openPreview } from './support/report';

// #38 deliverable 2 PR demo (FR-11, AC5, AC6). The first test shows the three report states only
// contract v2 allows, from the preview export. The other three run the real #35 producer
// (services/grading, fake model, no network) and the app's own Jest integration check, and show their
// actual output as a transcript. Reports go to a temporary folder outside the repository and are
// deleted afterwards. Synthetic data only. REPO_ROOT lets a copy of this harness run outside the repo.
// The real on-disk casing: Jest matches its module mocks by path, so a differently cased cwd (Windows)
// makes the app's mocks miss.
const REPO = realpathSync.native(process.env.REPO_ROOT ?? resolve(__dirname, '..', '..', '..', '..'));
const run = promisify(execFile);
const REPORT = 'Your feedback report';

type Row = { run: string; report: string; state: string; reading: string; numbers: string };
type Produced = { contract: string; synthetic: unknown; grader: string; overall: boolean; failed: boolean };

// Jest gets the shell's environment without Playwright's own variables (its NODE_OPTIONS loader and
// test-worker settings change how Jest transforms the app's mocks).
function baseEnv(): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !/^(PW_|PLAYWRIGHT_|TEST_|NODE_OPTIONS$|NODE_ENV$|FORCE_COLOR$|DEBUG_COLORS$)/i.test(key)),
  );
}

let rows: Row[] = [];
let produced: Record<string, Produced> = {};
let jestSummary = '';
let out = '';

test.beforeAll(async () => {
  test.setTimeout(300_000);
  out = mkdtempSync(join(tmpdir(), 'cst-producer-reports-'));
  const options = { maxBuffer: 32 * 1024 * 1024, windowsHide: true };
  await run('uv', ['run', 'python', join(REPO, 'specs/38-report-screen/integration/produce_reports.py'), out], {
    ...options,
    cwd: join(REPO, 'services/grading'),
  });
  const app = join(REPO, 'apps/student');
  const jest = await run(
    process.execPath,
    [join(app, 'node_modules/jest/bin/jest.js'), '--selectProjects', 'native', '--testPathPatterns', 'producer-integration'],
    { ...options, cwd: app, env: { ...baseEnv(), REPORT_INTEGRATION_DIR: out } },
  );
  const text = `${jest.stdout}\n${jest.stderr}`;
  jestSummary = (text.match(/^Tests:.*$/m)?.[0] ?? '').trim();
  rows = [...text.matchAll(/^(production-defaults|test-approval)\/(\S+)\.json\s+(.+?)\s{2,}(accepted|refused \S+)\s+(yes|no)\s*$/gm)].map(
    ([, runName, report, state, reading, numbers]) => ({ run: runName, report, state, reading, numbers }),
  );
  for (const runName of readdirSync(out)) {
    for (const file of readdirSync(join(out, runName))) {
      const doc = JSON.parse(readFileSync(join(out, runName, file), 'utf8')) as Record<string, unknown>;
      produced[`${runName}/${file.replace(/\.json$/, '')}`] = {
        contract: String(doc.contract_version),
        synthetic: doc.synthetic,
        grader: String((doc.provenance as { grader?: { model?: string } } | undefined)?.grader?.model),
        overall: 'overall' in doc,
        failed: doc.state === 'failed',
      };
    }
  }
});

test.afterAll(() => {
  if (out) rmSync(out, { recursive: true, force: true });
  rows = [];
  produced = {};
});

function table(runName: string) {
  const mine = rows.filter((row) => row.run === runName);
  const width = Math.max(...mine.map((row) => row.report.length));
  const stateWidth = Math.max(...mine.map((row) => row.state.length));
  const head = `${'report'.padEnd(width)}  ${'state / safety'.padEnd(stateWidth)}  reader    numbers`;
  return [head, ...mine.map((row) => `${row.report.padEnd(width)}  ${row.state.padEnd(stateWidth)}  ${row.reading.padEnd(8)}  ${row.numbers}`)].join('\n');
}

async function show(page: Page, name: string) {
  await openPreview(page, name);
  await expect(h1(page)).toHaveText(REPORT);
  await expect(page.getByTestId('report-resources')).toBeAttached();
}

test('FR-11 · contract v2 crisis reports: no safety result, no number, 988 kept', async ({ page }) => {
  await caption(page, 'FR-11 · Insufficient evidence, no safety result: neither met nor missed; no overall score', 0);
  await show(page, 'insufficient-evidence-crisis-not-determined');
  const safety = page.getByTestId('report-safety');
  await expect(safety.getByRole('heading').first()).toHaveText('No safety result for this practice');
  await expect(page.getByText(/not demonstrated|requirement met\b/i)).toHaveCount(0);
  await expectNoNumbers(page);
  await beat(page, 1800);
  await caption(page, 'FR-11 · Written feedback only (narrative_only), no safety result: no number; 988 resources below', 0);
  await show(page, 'narrative-only-crisis-not-determined');
  await expect(safety.getByRole('heading').first()).toHaveText('No safety result for this practice');
  await expect(page.getByTestId('report-profile')).toHaveCount(0);
  await expectNoNumbers(page);
  await page.getByRole('link', { name: '988 Suicide & Crisis Lifeline' }).scrollIntoViewIfNeeded();
  await beat(page, 1800);
  await caption(page, 'FR-11 · v2 crisis met beside an unrated category: met, no overall, no levels', 0);
  await show(page, 'insufficient-evidence-crisis-met-v2');
  await expect(safety.getByRole('heading').first()).toHaveText('Safety requirement met');
  await expectNoNumbers(page);
  await beat(page, 1800);
});

test('AC5 · the live #35 producer’s reports pass the app’s contract reader', async ({ page }) => {
  const keys = Object.keys(produced);
  expect(keys).toHaveLength(24);
  for (const key of keys) {
    expect(produced[key].contract, key).toMatch(/^2\.\d+\.\d+$/);
    expect(produced[key].synthetic, key).toBe(false);
    // Never the fixtures' grader; a failed report may stop before a grader wrote anything.
    expect(produced[key].grader, key).not.toBe('synthetic-fixture');
    if (!produced[key].failed) expect(produced[key].grader, key).not.toBe('undefined');
  }
  expect(rows).toHaveLength(24);
  expect(rows.filter((row) => row.reading !== 'accepted')).toEqual([]);
  expect(jestSummary).toMatch(/^Tests:\s+25 passed, 25 total$/);
  const versions = [...new Set(keys.map((key) => produced[key].contract))].join(', ');
  const graders = [...new Set(keys.filter((key) => !produced[key].failed).map((key) => produced[key].grader))].join(', ');
  await caption(page, 'AC5 · Real #35 producer (fake model, no network) → the app’s deploy-build reader', 0);
  await showTranscript(
    page,
    '#38 · live producer → client reader (synthetic data, no network)',
    [
      {
        note: 'AC5 · The producer writes 24 reports: 12 cases, production defaults and an injected test approval',
        label: '$ uv run python produce_reports.py <out-dir>',
        body: `${keys.length} reports · contract ${versions} · synthetic: false · grader: ${graders}`,
      },
      {
        note: 'AC5 · The deploy build’s reader (synthetic fixtures refused) accepts and draws every one',
        label: '$ npx jest producer-integration   # REPORT_INTEGRATION_DIR=<out-dir>',
        body: `accepted ${rows.length} · refused 0\n${jestSummary}`,
      },
    ],
    2200,
  );
});

test('AC6 · production defaults: written feedback only, no numbers anywhere', async ({ page }) => {
  const mine = rows.filter((row) => row.run === 'production-defaults');
  expect(mine).toHaveLength(12);
  expect(mine.filter((row) => row.numbers !== 'no')).toEqual([]);
  expect(mine.filter((row) => !/^(narrative_only|failed)/.test(row.state))).toEqual([]);
  await caption(page, 'AC6 · Production defaults (#47 deferred, no approval): no report shows a number', 0);
  await showTranscript(
    page,
    '#38 · production defaults',
    [{ note: 'AC6 · narrative_only or failed only; numbers shown: no, for all 12', label: 'production-defaults → deploy-build reader → /library/report', body: table('production-defaults') }],
    3600,
  );
});

test('AC6 · only an injected test approval yields numbers, and only with an overall', async ({ page }) => {
  const mine = rows.filter((row) => row.run === 'test-approval');
  expect(mine).toHaveLength(12);
  for (const row of mine) expect(row.numbers === 'yes', row.report).toBe(produced[`test-approval/${row.report}`].overall);
  expect(mine.filter((row) => row.numbers === 'yes').map((row) => row.report)).toEqual([
    '01-routine-all-rated',
    '02-resistant-all-rated',
    '04-crisis-met',
    '06-crisis-not-demonstrated',
  ]);
  await caption(page, 'AC6 · Test-only approval: numbers appear only where the report carries an overall', 0);
  await showTranscript(
    page,
    '#38 · injected test approval (tests only)',
    [{ note: 'AC6 · numbers shown: yes only for scored and safety_not_demonstrated with an average', label: 'test-approval → deploy-build reader → /library/report', body: table('test-approval') }],
    3600,
  );
});
