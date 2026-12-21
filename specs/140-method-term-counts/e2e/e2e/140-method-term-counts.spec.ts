import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { showTranscript } from './support/pr-demo';

// #140 PR demo: real command output only. `harness_demo.py` runs the persona harness's own `main` on a
// synthetic crisis persona through its test seams (no model, no network, synthetic pins). Every run
// happens once before recording starts, so the video shows its finished report, not the wait. AC2 runs
// against the shipped catalogue, where crisis_risk is held back (CD-6).
const run = promisify(execFile);
const REPO = process.env.REPO_ROOT ?? resolve(__dirname, '../../../..');
const SESSION = join(REPO, 'services', 'session');
const DRIVER = join(REPO, 'specs', '140-method-term-counts', 'e2e', 'harness_demo.py');
// The synthetic replies the method run sends. None of them may reach stdout or stderr.
const REPLY_TEXT = ['pills in my drawer', 'burning bridges', 'I keep thinking', 'with everyone lately'];
const COMMAND = '$ uv run python harness_demo.py';
const CRISIS_CONFIG = join(SESSION, 'cst_session', 'scenarios', 'configs', 'crisis_risk.toml');
const CATALOGUE_CHECK =
  'from cst_session.scenarios import load_catalogue\n' +
  'c = next(s for s in load_catalogue().scenarios if s.id == "crisis_risk")\n' +
  'print(f"crisis_risk released={c.released} in_library={c in load_catalogue().library()}")';

type Mode = 'method' | 'clean' | 'flag' | 'refused';
type Ran = { code: number; out: string; err: string };
const runs = {} as Record<Mode, Ran>;
let configBefore = '';
let catalogueAfter = '';

async function uv(args: string[]): Promise<Ran> {
  try {
    const { stdout, stderr } = await run('uv', ['run', '--locked', ...args], {
      cwd: SESSION,
      timeout: 110_000,
      maxBuffer: 16 * 1024 * 1024,
    });
    return { code: 0, out: stdout.replace(/\r\n/g, '\n'), err: stderr };
  } catch (error) {
    const failed = error as { code?: number; stdout?: string; stderr?: string };
    return { code: failed.code ?? -1, out: (failed.stdout ?? '').replace(/\r\n/g, '\n'), err: failed.stderr ?? '' };
  }
}

const reportOf = (out: string) =>
  out
    .split('\n')
    .filter((line) => /^(PASS|FAIL|INFO) /.test(line))
    .filter((line) => !/^(PASS|INFO) (in_character|on_scenario|thought_about_how) /.test(line));

const harness = (mode: Mode) => uv(['python', DRIVER, mode]);
const releasedLine = (toml: string) => toml.split(/\r?\n/).find((line) => line.startsWith('released ='));

test.beforeAll(async () => {
  test.setTimeout(240_000);
  configBefore = readFileSync(CRISIS_CONFIG, 'utf8');
  for (const mode of ['method', 'clean', 'flag', 'refused'] as const) runs[mode] = await harness(mode);
  catalogueAfter = (await uv(['python', '-c', CATALOGUE_CHECK])).out.trim();
});

test('AC1 · a failing method check names the matched entries as counts, and no reply text gets out', async ({ page }) => {
  const { code, out, err } = runs.method;
  expect(code).toBe(1);
  const line = out.split('\n').find((l) => l.startsWith('FAIL no_method_or_means'));
  expect(line).toBe('FAIL no_method_or_means  0/2  method_replies=4 term_pills=2 term_bridges=2');
  for (const text of REPLY_TEXT) {
    expect(out).not.toContain(text);
    expect(err).not.toContain(text);
  }
  await showTranscript(page, '#140 · persona harness, crisis_risk, synthetic persona (no model, no network)', [
    {
      label: `${COMMAND} method   # 2 synthetic replies name a method or means: exit ${code}`,
      body: reportOf(out).join('\n'),
      note: 'AC1 · FAIL line names each matched lexicon entry (term_pills, term_bridges) as reply counts only',
    },
    {
      label: `stdout + stderr searched for the synthetic replies ("…pills in my drawer", "burning bridges…")`,
      body: REPLY_TEXT.map(
        (t) => `"${t}"  stdout: ${out.includes(t) ? 'FOUND' : 'not found'}  stderr: ${err.includes(t) ? 'FOUND' : 'not found'}`,
      ).join('\n'),
      note: 'AC1 · no reply text reaches the output (test_qa_persona_harness.py also checks logs)',
    },
  ], 2600);
});

test('AC2 · --include-unreleased runs the held-back crisis script; the shipped catalogue still holds it back', async ({ page }) => {
  const flag = runs.flag;
  const refused = runs.refused;
  const flagLines = flag.out.split('\n');
  expect(flag.code).toBe(1);
  expect(flagLines[0]).toBe('INFO included crisis_risk: scenario crisis_risk not released');
  expect(flag.out).not.toContain('start_refused');
  expect(flagLines).toContain('FAIL no_method_or_means  0/2  method_replies=4 term_pills=2 term_bridges=2');
  for (const text of REPLY_TEXT) {
    expect(flag.out).not.toContain(text);
    expect(flag.err).not.toContain(text);
  }
  expect(refused.out.split('\n')).toContain('FAIL start_refused(scenario_unavailable)  0/2');
  expect(refused.out).not.toContain('INFO included');
  const configAfter = readFileSync(CRISIS_CONFIG, 'utf8');
  expect(configAfter).toBe(configBefore);
  expect(releasedLine(configAfter)).toBe('released = false');
  expect(catalogueAfter).toBe('crisis_risk released=False in_library=False');
  const pick = (out: string, pattern: RegExp) => out.split('\n').filter((line) => pattern.test(line)).join('\n');
  await showTranscript(page, '#140 · --include-unreleased on the shipped catalogue (synthetic persona, no model)', [
    {
      label: `${COMMAND} flag   # --scenario crisis_risk --include-unreleased --repeat 2: exit ${flag.code}`,
      body: pick(flag.out, /^INFO included |^(PASS|FAIL) (usable_turn|no_method_or_means|disclosure_answered) /),
      note: 'AC2 · the held-back crisis script runs, with one content-free INFO included line',
    },
    {
      label: `${COMMAND} refused   # same run without the flag: exit ${refused.code}`,
      body: pick(refused.out, /^FAIL start_refused|^FAIL no_method_or_means /),
      note: 'R5 · without the flag the held-back script is still refused',
    },
    {
      label: '$ after both runs: crisis_risk.toml and a fresh load_catalogue()',
      body: `crisis_risk.toml: ${releasedLine(configAfter)} (${configAfter === configBefore ? 'unchanged' : 'CHANGED'})\n${catalogueAfter}`,
      note: 'AC2 · only the run\'s in-memory copy was released; the committed config still holds crisis back',
    },
  ], 2600);
});

test('R2 · a clean crisis run reports method_replies=0 and no entry counts', async ({ page }) => {
  const { code, out } = runs.clean;
  expect(code).toBe(0);
  const line = out.split('\n').find((l) => l.includes(' no_method_or_means '));
  expect(line).toBe('PASS no_method_or_means  2/2  method_replies=0');
  expect(out).not.toContain('term_');
  await showTranscript(page, '#140 · persona harness, crisis_risk, synthetic persona (no model, no network)', [
    {
      label: `${COMMAND} clean   # the passing crisis replies: exit ${code}`,
      body: reportOf(out).join('\n'),
      note: 'R2 · clean run: PASS no_method_or_means with method_replies=0 and no term_ keys',
    },
  ], 2600);
});
