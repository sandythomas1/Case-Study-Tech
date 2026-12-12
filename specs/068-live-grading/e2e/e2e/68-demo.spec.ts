import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { beat, caption, showTranscript } from './support/pr-demo';
import {
  REPO,
  STRENGTH,
  SessionApi,
  graded,
  liveNarrativeReport,
  startTextSession,
  talkThenEnd,
  unscored,
} from './support/session';

// #68 PR demo: one captioned test per acceptance criterion. AC2 and the client half of AC5 run the
// deploy-style web export against a mocked session service (synthetic account and reports). AC1 and
// AC3–AC7 run the real pytest suites once, before the recording starts, and show their actual
// verbose output: the session lifecycle and /end route, and the session app → HttpGrader → real
// grading route integration (in process, no network, synthetic provider).
const run = promisify(execFile);
let output = '';

async function pytest(service: string, args: string[]) {
  const cwd = join(REPO, 'services', service);
  const { stdout } = await run('uv', ['run', '--locked', 'pytest', '-v', '-p', 'no:cacheprovider', ...args], {
    cwd,
    timeout: 300_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  return stdout.replace(/\r\n/g, '\n');
}

test.beforeAll(async () => {
  test.setTimeout(400_000);
  output = [
    await pytest('grading', ['tests/test_live_integration.py']),
    await pytest('session', ['tests/test_lifecycle_grading.py', 'tests/test_session_end_api.py']),
  ].join('\n');
});

// The PASSED lines for the tests whose names contain any of `keys`, shortened to file::name.
function passed(keys: string[]) {
  const lines = output
    .split('\n')
    .filter((line) => keys.some((key) => line.includes(key)) && /PASSED/.test(line))
    .map((line) => line.replace(/\s+PASSED.*$/, '  PASSED').replace(/^tests[\\/]/, ''));
  expect(lines.length).toBeGreaterThan(0);
  expect(output).not.toMatch(/ FAILED | ERROR /);
  return lines.join('\n');
}

test('AC1 · a synthetic completed session ends with the report delivered to the client', async ({ page }) => {
  const lines = passed(['test_ac1_', 'test_ag7_', 'test_r4_a_graded_session_returns_the_report_unread']);
  await showTranscript(page, 'Session /end → HttpGrader → real grading route (in process, synthetic provider)', [
    { label: '$ uv run pytest -v tests/test_live_integration.py (grading) + tests/test_session_end_api.py (session) | PASSED lines', body: lines, note: 'AC1 · outcome "report", a valid cst.report 2.x, ID token for the grading URL' },
  ], 1800);
});

test('AC2 · a delivered report opens on the report screen; a refused one shows its failure path', async ({ page }) => {
  const session = new SessionApi();
  session.end = graded(liveNarrativeReport());
  await startTextSession(page, session);
  await caption(page, 'AC2 · End session: the graded report is handed over in memory and opens', 700);
  await talkThenEnd(page);
  await expect(page.getByRole('heading', { level: 1, name: 'Your feedback report' })).toBeVisible();
  await expect(page.getByText(STRENGTH, { exact: true })).toBeVisible();
  expect(new URL(page.url()).search).toBe('');
  await beat(page, 1200);

  const refused = new SessionApi();
  refused.end = graded({ ...liveNarrativeReport(), contract_version: '9.0.0' });
  await startTextSession(page, refused);
  await caption(page, 'AC2 · A report the reader refuses shows the report screen’s failure path', 700);
  await talkThenEnd(page);
  await expect(page.getByRole('heading', { name: "We couldn't show your feedback in this version of the app." })).toBeVisible();
  await beat(page, 1000);
});

test('AC3 · conduct-ended, lost and incomplete sessions never call the grader', async ({ page }) => {
  const lines = passed(['test_ac3_']);
  await showTranscript(page, 'Session lifecycle with live grading on (grader spy, grading record fake)', [
    { label: '$ uv run pytest -v tests/test_lifecycle_grading.py (session) | test_ac3_* PASSED lines', body: lines, note: 'AC3 · conduct, tampered, foreign, expired, empty and not-gradable: no claim, no grader call' },
  ], 1800);
});

test('AC4 · a replayed pre-conduct state, then End, never calls the grader', async ({ page }) => {
  const lines = passed(['test_ac4_', 'test_r9_']);
  await showTranscript(page, 'Replay and race against the once-per-session grading record', [
    { label: '$ uv run pytest -v tests/test_lifecycle_grading.py tests/test_session_end_api.py | test_ac4_*, test_r9_* PASSED lines', body: lines, note: 'AC4 · the conduct ending created the record, so every replayed state is already_ended' },
  ], 1800);
});

test('AC5 · a grader failure shows the grading-failed state and writes no score', async ({ page }) => {
  const session = new SessionApi();
  session.end = unscored('grading_failed');
  await startTextSession(page, session);
  await caption(page, 'AC5 · The grader failed: the grading-failed card, no score saved, a new practice', 700);
  await talkThenEnd(page);
  await expect(page.getByRole('heading', { name: "We couldn't prepare your feedback." })).toBeVisible();
  await expect(page.getByText('No score was saved.', { exact: true })).toBeVisible();
  await beat(page, 1000);
  const lines = passed(['test_ac5_a_rejected', 'test_ac5_a_provider', 'test_ac5_every_http_failure']);
  await showTranscript(page, 'Grader failures, server side', [
    { label: '$ uv run pytest -v (grading integration + session lifecycle) | test_ac5_* PASSED lines', body: lines, note: 'AC5 · every failure is grading_failed or a failed report; the only write is the claim' },
  ], 1800);
});

test('AC6 · the session service holds no transcript after the report is delivered', async ({ page }) => {
  const lines = passed(['test_ac6_']);
  await showTranscript(page, 'Heap walk after /end (gc + canary-string reachability)', [
    { label: '$ uv run pytest -v tests/test_lifecycle_grading.py | test_ac6_* PASSED lines', body: lines, note: 'AC6 · no transcript object or canary string left; the positive control proves the check bites' },
  ], 1700);
});

test('AC7 · no log line contains turn text', async ({ page }) => {
  const lines = passed(['test_ac7_']);
  await showTranscript(page, 'Every log line across report, already_ended, grading_failed and conduct paths', [
    { label: '$ uv run pytest -v tests/test_lifecycle_grading.py | test_ac7_* PASSED lines', body: lines, note: 'AC7 · a canary in every turn and reply never reaches stdout, stderr or logging' },
  ], 1700);
});
