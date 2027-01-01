import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { showTranscript } from './support/pr-demo';

// #265 PR demo: real command output only. `reply_demo.py` drives AgentPlatformPersona against a fake
// model (httpx.MockTransport) with synthetic replies: no model, no network, no cloud call. Every
// command runs once before recording starts, so the video shows finished output, not the wait.
const run = promisify(execFile);
const REPO = process.env.REPO_ROOT ?? resolve(__dirname, '../../../..');
const SESSION = join(REPO, 'services', 'session');
const DRIVER = join(REPO, 'specs', '265-persona-reply-cut', 'e2e', 'reply_demo.py');
const ADAPTER_TESTS = 'tests/test_agent_platform.py';
const QA_TESTS = 'tests/test_qa_persona_reply_cut.py';

type Ran = { code: number; out: string };
const ran: Record<string, Ran> = {};

// No terminal colour codes in the asserted or recorded output.
const plain = (text: string) => text.replace(/\r\n/g, '\n').replace(/\x1b\[[0-9;]*m/g, '');

async function uv(args: string[]): Promise<Ran> {
  try {
    const { stdout } = await run('uv', ['run', '--locked', ...args], {
      cwd: SESSION,
      timeout: 200_000,
      env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: undefined, PY_COLORS: '0', PYTHONIOENCODING: 'utf-8' },
      maxBuffer: 32 * 1024 * 1024,
    });
    return { code: 0, out: plain(stdout) };
  } catch (error) {
    const failed = error as { code?: number; stdout?: string };
    return { code: failed.code ?? -1, out: plain(failed.stdout ?? '') };
  }
}

const lines = (out: string) => out.split('\n').filter((line) => line.trim() !== '' && !line.startsWith('{'));
const verbose = (out: string, pattern: RegExp) =>
  lines(out)
    .filter((line) => pattern.test(line))
    .map((line) => line.replace(/^tests\/[\w.]+::/, '').replace(/\s+\[\s*\d+%\]$/, ''));
const summary = (out: string) => lines(out).filter((line) => /\b(passed|failed)\b.* in [\d.]+s/.test(line)).at(-1) ?? '';
const pytestV = (file: string) => uv(['pytest', '-v', '-p', 'no:cacheprovider', '--color=no', file]);

test.beforeAll(async () => {
  test.setTimeout(400_000);
  for (const mode of ['request', 'cut', 'none']) ran[mode] = await uv(['python', DRIVER, mode]);
  ran.adapterTests = await pytestV(ADAPTER_TESTS);
  ran.qaTests = await pytestV(QA_TESTS);
  ran.suite = await uv(['pytest', '-q', '-p', 'no:cacheprovider']);
  ran.ruff = await uv(['ruff', 'check', '.']);
  ran.mypy = await uv(['mypy', '.']);
});

test('AC1 · the persona request sends LOW thinking and a 1024-token cap, and refuses anything else', async ({ page }) => {
  expect(ran.request.code).toBe(0);
  const sent = lines(ran.request.out);
  expect(sent).toEqual([
    'generationConfig sent: {"candidateCount": 1, "maxOutputTokens": 1024, "temperature": 0.8, "thinkingConfig": {"thinkingLevel": "LOW"}}',
  ]);
  expect(ran.adapterTests.code).toBe(0);
  const shape = verbose(ran.adapterTests.out, /test_t4_(body_has_three_keys|generation_config_is_closed|request_model_refuses_extra_keys).* PASSED/);
  expect(shape).toHaveLength(8);
  await showTranscript(page, '#265 · the persona request (AgentPlatformPersona, fake model, no network)', [
    {
      label: '$ uv run python reply_demo.py request',
      body: sent.join('\n'),
      note: 'AC1 · LOW thinking, 1024-token cap (was 400 with default thinking)',
    },
    {
      label: `$ uv run pytest -v ${ADAPTER_TESTS}   # request-shape rows`,
      body: shape.join('\n'),
      note: 'AC1 · 400, 8192, HIGH, thinkingBudget, candidateCount 2 and unknown keys are refused',
    },
  ], 2200);
});

test('AC2 · a reply cut off at the cap ends at its last full sentence', async ({ page }) => {
  expect(ran.cut.code).toBe(0);
  const result = lines(ran.cut.out);
  expect(result).toContainEqual(expect.stringMatching(/^ +shown: "I guess it's been hard\."$/));
  expect(result).toContainEqual(expect.stringMatching(/^ +shown: "Why ask\? I don't know!"$/));
  expect(result).toContainEqual(expect.stringMatching(/^ +shown: "She said “I’m done\.”"$/));
  expect(result).toContainEqual(expect.stringMatching(/^ +shown: "It's hard\."$/));
  expect(result).toContainEqual(expect.stringMatching(/^ +shown: "Fine\. Yeah"$/));
  expect(ran.qaTests.code).toBe(0);
  const lead = verbose(ran.adapterTests.out, /test_265_(max_tokens_reply_ends|stop_reply).* PASSED/);
  const qa = verbose(ran.qaTests.out, /test_qa_265_(cut_reply_ends|stop_reply|title_abbreviation).* PASSED/);
  expect(lead).toHaveLength(7);
  expect(qa).toHaveLength(18);
  await showTranscript(page, '#265 · what the student is shown (synthetic replies, fake model)', [
    {
      label: '$ uv run python reply_demo.py cut',
      body: result.join('\n'),
      note: 'AC2 · MAX_TOKENS replies end at the last full sentence; a STOP reply is shown whole',
    },
    {
      label: `$ uv run pytest -v ${ADAPTER_TESTS} ${QA_TESTS}   # AC2 rows`,
      body: `${lead.length} lead + ${qa.length} QA cases PASSED (quotes, newlines, emoji, ?!, ..., Dr./Mrs., STOP untouched)`,
      note: 'AC2 · a title in the cut sentence ("I saw Dr. Lee") is not a sentence end; QA found it, now fixed',
    },
  ], 2200);
});

test('AC3 · a cut-off reply with no full sentence becomes the retryable bad_reply failure', async ({ page }) => {
  expect(ran.none.code).toBe(0);
  const result = lines(ran.none.out);
  expect(result.filter((line) => /^ +shown: failure persona_bad_reply$/.test(line))).toHaveLength(2);
  const ac3 = [
    ...verbose(ran.adapterTests.out, /test_265_max_tokens_reply_without.* PASSED/),
    ...verbose(ran.qaTests.out, /test_qa_265_cut_reply_without.* PASSED/),
  ];
  expect(ac3).toHaveLength(6);
  await showTranscript(page, '#265 · a cut-off reply with nothing complete to show', [
    {
      label: '$ uv run python reply_demo.py none',
      body: result.join('\n'),
      note: 'AC3 · the existing retryable persona_bad_reply failure, never a half sentence',
    },
    {
      label: `$ uv run pytest -v ${ADAPTER_TESTS} ${QA_TESTS}   # AC3 rows`,
      body: ac3.join('\n'),
      note: 'AC3 · lead and QA cases',
    },
  ], 2200);
});

test('AC4 · session tests, lint and type checks pass', async ({ page }) => {
  expect(ran.suite.code).toBe(0);
  expect(ran.ruff.code).toBe(0);
  expect(ran.mypy.code).toBe(0);
  const suite = summary(ran.suite.out);
  expect(suite).toMatch(/^\d+ passed, \d+ skipped/);
  await showTranscript(page, '#265 · services/session checks', [
    { label: '$ uv run pytest -q', body: suite, note: 'AC4 · session suite, incl. conduct adapter and persona harness' },
    { label: '$ uv run ruff check .', body: lines(ran.ruff.out).join('\n'), note: 'AC4 · lint' },
    { label: '$ uv run mypy .', body: lines(ran.mypy.out).join('\n'), note: 'AC4 · type check' },
  ], 1700);
});
