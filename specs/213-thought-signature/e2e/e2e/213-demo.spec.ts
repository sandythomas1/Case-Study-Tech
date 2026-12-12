import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { showTranscript } from './support/pr-demo';

// #213 PR demo: real command output only. AC1 runs the provider and G9 helper tests; AC2 runs the G9
// live check, which grades the repository's synthetic fixtures through the real model with the
// operator's login and prints report states. Both commands run once before recording starts, so the
// video shows their finished output, not the wait. AC3 needs the promoted image (dry run, #186).
const run = promisify(execFile);
const REPO = process.env.REPO_ROOT ?? resolve(__dirname, '../../../..');
const GRADING = join(REPO, 'services', 'grading');
const PROJECT = 'casestudy-tech-dev-2e03d0';
let tests = '';
let g9 = '';

async function uv(args: string[]) {
  const { stdout } = await run('uv', ['run', '--locked', ...args], {
    cwd: GRADING,
    timeout: 280_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  return stdout.replace(/\r\n/g, '\n');
}

test.beforeAll(async () => {
  test.setTimeout(400_000);
  tests = await uv(['pytest', '-v', '-p', 'no:cacheprovider', 'tests/test_provider.py', 'tests/test_live_check.py']);
  g9 = await uv(['python', 'tools/live_check.py', '--project', PROJECT]);
});

test('AC1 · the live response shape parses; every other shape still fails closed', async ({ page }) => {
  expect(tests).not.toMatch(/ FAILED | ERROR /);
  const lines = tests
    .split('\n')
    .filter((line) => /PASSED/.test(line) && /thought_signature|live_check/.test(line))
    .map((line) => line.replace(/\s+PASSED.*$/, '  PASSED').replace(/^tests[\\/]/, ''));
  expect(lines.some((line) => line.includes('test_live_shaped_response_with_thought_signature_parses'))).toBe(true);
  const summary = tests.split('\n').filter((line) => /\d+ passed/.test(line)).join('\n');
  await showTranscript(page, '#213 · provider response check (services/grading)', [
    {
      label: '$ uv run pytest -v tests/test_provider.py tests/test_live_check.py | #213 PASSED lines',
      body: `${lines.join('\n')}\n${summary}`,
      note: 'AC1 · text + string thoughtSignature parses; other keys, types and part counts are rejected',
    },
  ], 2000);
});

test('AC2 · G9 grades both MVP scenarios into a written report through the real model', async ({ page }) => {
  const lines = g9.split('\n').filter((line) => /^(PASS|FAIL) |^G9 /.test(line));
  expect(lines).toEqual([
    'PASS  routine_intake: narrative_only',
    'PASS  resistant_client: narrative_only',
    'G9 passed.',
  ]);
  await showTranscript(page, '#213 · G9 live check (real model, synthetic fixtures)', [
    {
      label: `$ uv run python tools/live_check.py --project ${PROJECT} | verdict lines`,
      body: lines.join('\n'),
      note: 'AC2 · narrative_only for both scenarios (on dev\'s code the same check prints FAIL ... failed)',
    },
  ], 2400);
});
