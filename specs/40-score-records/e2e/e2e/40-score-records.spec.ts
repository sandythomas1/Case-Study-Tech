import { execFile } from 'node:child_process';
import { delimiter, resolve } from 'node:path';
import { promisify } from 'node:util';
import { expect, test } from '@playwright/test';
import { caption, showTranscript } from './support/pr-demo';

// #40 · score records. Every transcript below is the real output of the command named above it.
const run = promisify(execFile);
const ROOT = resolve(__dirname, '../../../..');
const EMULATOR = process.env.FIRESTORE_EMULATOR_HOST ?? '';

async function cmd(file: string, args: string[], cwd = ROOT, env: Record<string, string> = {}, stdoutOnly = false): Promise<string> {
  const { stdout, stderr } = await run(file, args, {
    cwd, env: { ...process.env, FIRESTORE_EMULATOR_HOST: EMULATOR, NO_COLOR: '1', ...env }, shell: false, maxBuffer: 8 << 20, windowsHide: true,
  });
  // eslint-disable-next-line no-control-regex
  return `${stdout}${stdoutOnly ? '' : stderr}`.replace(/\u001b\[[0-9;]*m/g, '').trim();
}
// pytest's summary line, without its ==== bars.
const lastLine = (text: string) => (text.split(/\r?\n/).filter(Boolean).pop() ?? '').replace(/^=+ | =+$/g, '');
const PASSED = /^\d+ passed(?!.*(failed|error))/;
const uvPytest = (service: string, ...args: string[]) =>
  cmd('uv', ['run', '--project', `services/${service}`, '--python', '3.12', 'python', '-m', 'pytest', '-q', '-p', 'no:cacheprovider', ...args]);

// The commands run before any page opens, so the recording shows results, not waiting.
const out: Record<string, string> = {};
test.beforeAll(async () => {
  expect(EMULATOR, 'run under firebase emulators:exec').toMatch(/:8085$/);
  const pythonPath = ['services/grading', 'services/session', 'scripts/ci'].map((p) => resolve(ROOT, p)).join(delimiter);
  out.written = await cmd('uv', ['run', '--project', '.', '--python', '3.12', 'python', resolve(__dirname, 'support/write_one.py')],
    resolve(ROOT, 'services/grading'), { PYTHONPATH: pythonPath }, true);
  out.schema = await uvPytest('grading', 'services/grading/tests/test_score_store.py', 'services/grading/tests/test_score_store_emulator.py');
  out.noRecord = await uvPytest('grading', 'services/grading/tests/test_application.py', '-v',
    '-k', 'rejected or fabricated or not_determined or disagreement or missing_semantic');
  out.failure = await uvPytest('grading', 'services/grading/tests/test_score_store.py', '-v', '-k', 'writer_failure or client_supplied');
  out.rules = await cmd('node', ['--test', '--test-concurrency=1', '--test-name-pattern=#40', 'rules.test.mjs'], resolve(ROOT, 'infra'));
  out.history = await uvPytest('accounts', 'services/accounts/tests/test_history.py', 'services/accounts/tests/test_accounts.py',
    '-k', 'history or newest or malformed or owner_is_derived or projection');
});

test('AC1 · one completed session saves exactly one record with only the allowed fields', async ({ page }) => {
  await caption(page, 'AC1 · one completed session saves exactly one record, allowed fields only');
  const result = JSON.parse(out.written);
  expect(result.records_for_this_student).toBe(1);
  expect(result.same_session_again).toBe('refused: AlreadyExists');
  expect(Object.keys(result.record).sort()).toEqual(['categories', 'completed_at', 'overall', 'provenance', 'safety_result', 'scenario_id']);
  expect(lastLine(out.schema)).toMatch(PASSED);
  await showTranscript(page, '#40 · the grading service saves a synthetic crisis score (Firestore emulator)', [
    { label: '$ python write_one.py   (FirestoreScoreReceipt → students/<uid>/scores/<session id>)', body: out.written, note: 'One record; the same session again is refused; no text fields' },
    { label: '$ pytest tests/test_score_store.py tests/test_score_store_emulator.py', body: lastLine(out.schema), note: 'Allowed fields, server time, crisis safety result, deletion marker, create-only' },
  ]);
});

test('AC2 · failed, lost and conduct-ended attempts save no record', async ({ page }) => {
  await caption(page, 'AC2 · failed, lost and conduct-ended attempts save no record');
  expect(out.noRecord).not.toMatch(/FAILED|ERROR/);
  expect(lastLine(out.noRecord)).toMatch(PASSED);
  expect(lastLine(out.failure)).toMatch(PASSED);
  const lines = out.noRecord.split(/\r?\n/).filter((l) => / PASSED/.test(l))
    .map((l) => l.replace(/^services\/grading\/tests\//, '').replace(/ PASSED.*/, '  ✓'));
  await showTranscript(page, '#40 · no record without a validated, numbered report', [
    { label: '$ pytest test_application.py  (the score writer is never called)', body: [...lines, lastLine(out.noRecord)].join('\n'), note: 'content_lost, ended_for_conduct, incomplete, malformed, failed grading, narrative only' },
    { label: '$ pytest test_score_store.py -k "writer_failure or client_supplied"', body: lastLine(out.failure), note: 'A failed write fails the report; a client-supplied time is rejected' },
  ]);
});

test('AC3 · security rules block cross-student reads, and history shows only the owner\'s records', async ({ page }) => {
  await caption(page, 'AC3 · rules block cross-student reads; history shows only the owner\'s records');
  expect(out.rules).toMatch(/ℹ fail 0/);
  expect(lastLine(out.history)).toMatch(PASSED);
  const ruleLines = out.rules.split(/\r?\n/).filter((l) => /^✔ #40|^ℹ (pass|fail)/.test(l)).map((l) => l.replace(/ \([\d.]+ms\)$/, ''));
  await showTranscript(page, '#40 · Firestore rules and the history read', [
    { label: '$ node --test rules.test.mjs  (#40 cases, emulator)', body: ruleLines.join('\n'), note: 'Owner reads own record; another student, a collection-group query and every client write fail' },
    { label: '$ pytest accounts tests  (GET /v1/scores → cst.history)', body: lastLine(out.history), note: 'Newest first; a malformed record is skipped and only counted' },
  ]);
});
