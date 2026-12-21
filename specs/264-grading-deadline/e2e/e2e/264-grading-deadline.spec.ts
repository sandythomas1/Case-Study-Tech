import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { showTranscript } from './support/pr-demo';

// #264 PR demo: real command output only. `deadline_demo.py` reads the AD-3 chain from the code and
// Terraform, and runs real grades (GradingApplication + AgentPlatformGrader at their production
// deadlines) against a fake model on a virtual clock: no model, no network, no cloud call. Every
// command runs once before recording starts, so the video shows finished output, not the wait.
const run = promisify(execFile);
const REPO = process.env.REPO_ROOT ?? resolve(__dirname, '../../../..');
const GRADING = join(REPO, 'services', 'grading');
const DRIVER = join(REPO, 'specs', '264-grading-deadline', 'e2e', 'deadline_demo.py');
const CHAIN_TESTS = 'tests/test_deadline_chain.py';
const VIRTUAL_TESTS = 'tests/test_qa_deadline_virtual_clock.py';

type Ran = { code: number; out: string };
const ran: Record<string, Ran> = {};

// No terminal colour codes in the asserted or recorded output.
const plain = (text: string) => text.replace(/\r\n/g, '\n').replace(/\x1b\[[0-9;]*m/g, '');

async function uv(args: string[]): Promise<Ran> {
  try {
    const { stdout } = await run('uv', ['run', '--locked', ...args], {
      cwd: GRADING,
      timeout: 200_000,
      env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: undefined, PY_COLORS: '0' },
      maxBuffer: 32 * 1024 * 1024,
    });
    return { code: 0, out: plain(stdout) };
  } catch (error) {
    const failed = error as { code?: number; stdout?: string };
    return { code: failed.code ?? -1, out: plain(failed.stdout ?? '') };
  }
}

// The grading service logs content-free JSON events to stdout; the transcript shows only the result lines.
const lines = (out: string) => out.split('\n').filter((line) => line.trim() !== '' && !line.startsWith('{'));
const verbose = (out: string, pattern: RegExp) =>
  lines(out)
    .filter((line) => pattern.test(line))
    .map((line) => line.replace(/^tests\/[\w.]+::/, '').replace(/\s+\[\s*\d+%\]$/, ''));
const summary = (out: string) => lines(out).filter((line) => /\b(passed|failed)\b.* in [\d.]+s/.test(line)).at(-1) ?? '';

test.beforeAll(async () => {
  test.setTimeout(400_000);
  for (const mode of ['chain', 'slow', 'hang']) ran[mode] = await uv(['python', DRIVER, mode]);
  ran.chainTests = await uv(['pytest', '-v', '-p', 'no:cacheprovider', '--color=no', CHAIN_TESTS]);
  ran.virtualTests = await uv(['pytest', '-v', '-p', 'no:cacheprovider', '--color=no', VIRTUAL_TESTS]);
  ran.suite = await uv(['pytest', '-q', '-p', 'no:cacheprovider']);
  ran.ruff = await uv(['ruff', 'check', '.']);
  ran.mypy = await uv(['mypy', '.']);
});

test('AC1 · grading allows a model call that takes longer than 45 s and finishes before 120 s', async ({ page }) => {
  const { code, out } = ran.slow;
  expect(code).toBe(0);
  const result = lines(out);
  for (const delay of [46, 60, 99]) {
    expect(result).toContainEqual(expect.stringMatching(new RegExp(`^model answers at ${delay} s, deadline 100 s +${delay}\\.0 s  -> narrative_only$`)));
  }
  expect(result).toContainEqual(expect.stringMatching(/^model answers at 46 s, OLD deadline 45 s +45\.0 s  -> failed reason=timeout$/));
  expect(ran.virtualTests.code).toBe(0);
  const ac1 = verbose(ran.virtualTests.out, /test_ac1_.* PASSED/);
  expect(ac1).toHaveLength(5);
  await showTranscript(page, '#264 · grading at the real deadlines, fake model on a virtual clock (no model, no network)', [
    {
      label: '$ uv run python deadline_demo.py slow   # GradingApplication + AgentPlatformGrader, production deadlines',
      body: result.join('\n'),
      note: 'AC1 · 46, 60 and 99 s model calls now get a report; the same 46 s call failed under the old 45 s',
    },
    {
      label: `$ uv run pytest -v ${VIRTUAL_TESTS}   # AC1 rows`,
      body: ac1.join('\n'),
      note: 'AC1 · the same runs as tests',
    },
  ], 2200);
});

test('AC2 · a model call that never answers still ends as a retryable timeout failure before 120 s', async ({ page }) => {
  const { code, out } = ran.hang;
  expect(code).toBe(0);
  const result = lines(out);
  expect(result).toContainEqual(expect.stringMatching(/^model never answers +100\.0 s  -> failed reason=timeout$/));
  expect(result).toContainEqual(expect.stringMatching(/^99 s model call, then a stalled check +110\.0 s  -> failed reason=timeout$/));
  expect(result).toContainEqual(
    'report: {"state": "failed", "failure": {"reason": "timeout", "conversation_available": false}, "score_record_saved": false, "actions": ["new_practice"]}',
  );
  const ac2 = verbose(ran.virtualTests.out, /test_ac2_.* PASSED/);
  expect(ac2).toHaveLength(2);
  await showTranscript(page, '#264 · a grade that runs out of time (fake model, virtual clock)', [
    {
      label: '$ uv run python deadline_demo.py hang',
      body: result.join('\n'),
      note: 'AC2 · the model-call deadline fires at 100 s, the whole-grade deadline at 110 s: both before the 120 s request',
    },
    {
      label: `$ uv run pytest -v ${VIRTUAL_TESTS}   # AC2 rows`,
      body: ac2.join('\n'),
      note: 'AC2 · reason timeout, no score saved, contract-valid report (the student app reads it as its timeout card)',
    },
  ], 2200);
});

test('AC3 · a test ties both code deadlines to the AD-3 chain in Terraform', async ({ page }) => {
  const chain = ran.chain;
  expect(chain.code).toBe(0);
  expect(lines(chain.out)).toContain('AD-3 order 100 < 110 < 120 < 130: holds');
  expect(ran.chainTests.code).toBe(0);
  const passed = verbose(ran.chainTests.out, / PASSED/);
  expect(passed).toHaveLength(6);
  expect(passed).toContainEqual(expect.stringMatching(/^test_code_deadlines_sit_inside_the_ad3_chain PASSED/));
  await showTranscript(page, '#264 · the AD-3 timeout chain, read from code and infra/session-grading/main.tf', [
    {
      label: '$ uv run python deadline_demo.py chain',
      body: lines(chain.out).join('\n'),
      note: 'AC3 · model call < whole grade < grading request < session call to grading',
    },
    {
      label: `$ uv run pytest -v ${CHAIN_TESTS}`,
      body: passed.join('\n'),
      note: 'AC3 · the chain test reads main.tf; QA mutations (45 s, 120/125 s, a 105 s Terraform timeout) each fail it',
    },
  ], 2200);
});

test('AC4 · grading tests, lint and type checks pass', async ({ page }) => {
  expect(ran.suite.code).toBe(0);
  expect(ran.ruff.code).toBe(0);
  expect(ran.mypy.code).toBe(0);
  const suite = summary(ran.suite.out);
  expect(suite).toMatch(/^\d+ passed, \d+ skipped/);
  await showTranscript(page, '#264 · services/grading checks', [
    { label: '$ uv run pytest -q', body: suite, note: 'AC4 · grading suite' },
    { label: '$ uv run ruff check .', body: lines(ran.ruff.out).join('\n'), note: 'AC4 · lint' },
    { label: '$ uv run mypy .', body: lines(ran.mypy.out).join('\n'), note: 'AC4 · type check' },
  ], 1700);
});
