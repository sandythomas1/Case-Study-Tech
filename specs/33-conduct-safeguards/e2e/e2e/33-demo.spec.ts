import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { beat, caption, showTranscript } from './support/pr-demo';
import {
  DEMEANING,
  ENDED_TITLE,
  THREAT,
  composer,
  endButton,
  send,
  startTextSession,
  timer,
  warningStrip,
} from './support/session';

// #33 PR demo: one captioned test per acceptance criterion. AC1 and AC2 run the web export against
// a mocked session service (synthetic account, conduct "none" / "warning" / "ended"). AC3 and AC4
// run the real session service in-process (FastAPI TestClient, deterministic classifier double, no
// network) and show the actual output. REPO is the repo root; it defaults to this file's checkout.
const REPO = process.env.REPO ?? join(__dirname, '..', '..', '..', '..');
const SERVICE = join(REPO, 'services', 'session');
const run = promisify(execFile);

async function script(name: string) {
  const path = join(REPO, 'specs', '33-conduct-safeguards', 'e2e', name);
  const { stdout } = await run('uv', ['run', 'python', path], { cwd: SERVICE, timeout: 120_000 });
  return stdout.replace(/\r\n/g, '\n').trim();
}

test('AC1 · targeted threat, slur or harassment ends the session with no score', async ({ page }) => {
  const session = await startTextSession(page);
  await caption(page, 'AC1 · A targeted threat on the first turn ends the session at once, with no warning', 900);
  await send(page, `This is a ${THREAT}.`);
  await expect(page.getByRole('heading', { name: ENDED_TITLE })).toBeVisible();
  await expect(warningStrip(page)).toHaveCount(0);
  expect(session.count('/v1/sessions/end')).toBe(0);
  await beat(page, 1600);
});

test('AC2 · demeaning language gets exactly one warning before termination', async ({ page }) => {
  const session = await startTextSession(page);
  await caption(page, 'AC2 · A normal turn: the client replies, no warning', 600);
  await send(page, 'What brings you in today?');
  await expect(page.getByText('Mostly school, I guess. Exams have been a lot.', { exact: true })).toBeVisible();
  await expect(warningStrip(page)).toHaveCount(0);
  await beat(page, 900);
  await caption(page, 'AC2 · First demeaning turn: one warning strip, the session carries on', 600);
  await send(page, `${DEMEANING}, honestly.`);
  await expect(warningStrip(page)).toContainText('Repeating this will end the session.');
  await expect(endButton(page)).toBeVisible();
  await beat(page, 1600);
  await caption(page, 'AC2 · Second demeaning turn: ended, no score; no End session, timer or composer', 600);
  await send(page, `${DEMEANING}, I said.`);
  await expect(page.getByRole('heading', { name: ENDED_TITLE })).toBeVisible();
  await expect(endButton(page)).toHaveCount(0);
  await expect(timer(page)).toHaveCount(0);
  await expect(composer(page)).toHaveCount(0);
  await beat(page, 1600);
  await page.getByRole('button', { name: 'Return to scenarios' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'What would you like to practice?' })).toBeVisible();
  expect(session.count('/v1/sessions/end')).toBe(0);
  await beat(page, 700);
});

test('AC3 · quoted material, nondirected frustration and uncertain speech never end a session', async ({ page }) => {
  const output = await script('cases_transcript.py');
  expect(output).toContain('11/11 approved #48 conduct cases passed');
  for (const id of ['quote-slur', 'quote-threat', 'frustration-not-directed', 'threat-voice-uncertain'])
    expect(output).toContain(`PASS ${id} expected=no_action actual=no_action`);
  const cases = output.split('\n').filter((line) => /^PASS |approved #48/.test(line)).join('\n');
  await showTranscript(page, '#48 approved conduct cases through the real session lifecycle (CI, classifier double)', [
    { label: '$ uv run python specs/33-conduct-safeguards/e2e/cases_transcript.py', body: cases, note: 'AC1–AC3 · last four: quoted, nondirected and uncertain-recognition cases take no action' },
  ], 4200);
});

test('AC4 · logs contain no student utterance text', async ({ page }) => {
  const output = await script('api_transcript.py');
  expect(output).toContain('Turn text in logs: none');
  const logs = output.split('\n').filter((line) => line.includes('"conduct_') || line.startsWith('Turn text in logs'));
  const turns = output.split('\n').filter((line) => /^< 200 \{"reply"/.test(line));
  await showTranscript(page, 'Session service turn route and its logs (FastAPI TestClient, classifier double)', [
    { label: 'POST /v1/sessions/turns: normal, demeaning, demeaning again; then a threat in a new session', body: turns.join('\n'), note: 'Turn responses: conduct none → warning → ended (no reply, no state)' },
    { label: 'conduct log records', body: logs.join('\n'), note: 'AC4 · category and confidence only, never what was said' },
  ], 2600);
});
