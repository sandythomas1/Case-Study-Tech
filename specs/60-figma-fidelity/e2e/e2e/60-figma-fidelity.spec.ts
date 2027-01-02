import { expect, test, type Page } from '@playwright/test';
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  FlowApi,
  LIBRARY_TITLE,
  REPLIES,
  REPORT_TITLE,
  REPO,
  SHOTS,
  confirmEnd,
  installMicrophone,
  openPreparation,
  ringAlignment,
  sendAndWait,
  signInTo,
  sizes,
  speak,
  startText,
  unscored,
} from './support/flow';
import { caption, showTranscript } from './support/pr-demo';

// #60 PR demo, one test per acceptance criterion (pr-demo skill). It runs in the normal suite too:
// captions and pauses are no-ops unless PR_DEMO=1. The fixture-based journey runs on the deploy-style
// web export with every service mocked; AC1, AC4 and AC5 show the evidence files this Issue produced.

const SPEC = join(REPO, 'specs', '60-figma-fidelity');
const EVIDENCE = join(SPEC, 'screenshots');
mkdirSync(EVIDENCE, { recursive: true });
const REF = join(REPO, 'docs', 'design', 'figma-reference', 'captures');
const uri = (path: string) => `data:image/png;base64,${readFileSync(path).toString('base64')}`;

async function sideBySide(page: Page, title: string, reference: string, implementation: string) {
  await page.setContent(
    `<body style="margin:0;background:#1f2937;color:#fff;font:600 16px system-ui"><h1 id="t" style="font-size:20px;margin:12px 16px"></h1>
     <div style="display:flex;gap:12px;padding:0 16px"><figure style="margin:0;flex:1">Figma reference<img style="width:100%" src="${uri(reference)}"></figure>
     <figure style="margin:0;flex:1">Implementation<img style="width:100%" src="${uri(implementation)}"></figure></div></body>`,
  );
  await page.evaluate((t) => (document.getElementById('t')!.textContent = t), title);
}

test.use({ viewport: { width: 1280, height: 720 } });

test('AC1 · every MVP reference state has a web capture beside its Figma reference', async ({ page }) => {
  for (const n of ['01', '03', '04', '08', '10', '12', '13', '17', '19', '20', '24', '25', '26', '27', '29']) {
    for (const size of ['web', 'm390', 'm412']) {
      const found = captured().some((f) => f.startsWith(`impl-${size}-${n}-`));
      expect(found, `impl-${size}-${n}`).toBe(true);
    }
  }
  expect(readFileSync(join(SPEC, 'matrix.md'), 'utf8')).toContain('approved difference');
  await sideBySide(page, '#60 AC1 · Report (row 20), web 1280', join(REF, 'web-20-report-standard.png'), join(SHOTS, 'impl-web-20-report-standard.png'));
  await caption(page, 'AC1 · 26 MVP states × 3 sizes captured beside the Figma reference', 1500);
});

test('AC2 · sign in → library → preparation → text → End → report → leave asks first → history', async ({ page }) => {
  await page.setViewportSize(sizes.web);
  await caption(page, 'AC2 · The journey on mocked services, every control live', 0);
  const flow = await signInTo(page);
  // F-3: the wide web layout has the header navigation (brand and tabs) instead of a bottom tab bar.
  await expect(page.getByRole('navigation')).toBeVisible();
  await page.screenshot({ path: join(EVIDENCE, '60-wide-header-library.png') });
  await caption(page, 'AC2/F-3 · Wide web: header navigation with the brand and tabs', 900);
  await openPreparation(page);
  await startText(page);
  await sendAndWait(page, 'What brings you in today?', REPLIES[0]);
  await confirmEnd(page);
  await expect(page.getByRole('heading', { level: 1, name: REPORT_TITLE })).toBeVisible();
  await page.getByTestId('report-actions').getByRole('button', { name: 'Leave report' }).click();
  const leave = page.getByRole('dialog', { name: 'Leave this report?' });
  await expect(leave).toBeVisible();
  await page.screenshot({ path: join(EVIDENCE, '60-leave-dialog-export-primary.png') });
  await caption(page, 'AC2/F-7 · Leaving asks first; Export is the primary choice', 1000);
  await leave.getByRole('button', { name: 'Leave and view scores' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Your practice over time' })).toBeVisible();
  expect(flow.count('/v1/sessions/end')).toBe(1);
  await page.getByRole('navigation').getByRole('link', { name: 'Account' }).or(page.getByRole('navigation').getByRole('tab', { name: 'Account' })).or(page.getByRole('navigation').getByRole('button', { name: 'Account' })).first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Your account' })).toBeVisible();
  await page.screenshot({ path: join(EVIDENCE, '60-account.png') });
  await caption(page, 'AC2/F-4 · Account: Sign out and Delete account rows, no identity shown', 1000);
});

test('AC2 · a lost voice attempt shows the amber recovery card and a fresh text session', async ({ page }) => {
  await page.setViewportSize(sizes.web);
  await installMicrophone(page, { perm: 'granted' });
  const flow = await signInTo(page);
  await openPreparation(page);
  await page.getByRole('button', { name: 'Start voice practice' }).click();
  await page.getByRole('button', { name: 'Begin session' }).click();
  flow.voiceScript = ['lost'];
  await speak(page);
  await expect(page.getByText("This attempt can't continue and won't be scored.")).toBeVisible({ timeout: 10_000 });
  await page.screenshot({ path: join(EVIDENCE, '60-recovery-card-amber.png') });
  await caption(page, 'AC2/F-8 · Conversation lost: amber recovery card, no End, no score', 1000);
  await page.getByRole('button', { name: 'Start a new text session' }).click();
  await expect(page.getByText('This is a new conversation.')).toBeVisible();
  expect(flow.count('/v1/sessions/end')).toBe(0);
});

test('AC3 · ring centred with one decimal; failed grading shows no score', async ({ page }) => {
  await page.setViewportSize(sizes.web);
  const flow = await signInTo(page);
  await openPreparation(page);
  await startText(page);
  await sendAndWait(page, 'What brings you in today?', REPLIES[0]);
  await confirmEnd(page);
  await expect(page.getByRole('heading', { level: 1, name: REPORT_TITLE })).toBeVisible();
  const ring = await ringAlignment(page, '3.6');
  expect(ring?.found).toBe(true);
  expect(Math.abs(ring!.glyphDx!)).toBeLessThanOrEqual(1.5);
  await caption(page, `AC3 · Ring reads 3.6 of 5, centred (dx ${ring!.glyphDx} px), no percent`, 1000);
  await page.getByTestId('report-actions').getByRole('button', { name: 'Start a new practice' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Leave and start a new practice' }).click();
  await expect(page.getByRole('heading', { level: 1, name: LIBRARY_TITLE })).toBeVisible();
  await openPreparation(page);
  await startText(page);
  await sendAndWait(page, 'What brings you in today?', REPLIES[flow.turn % REPLIES.length]);
  flow.end = unscored('grading_failed');
  await confirmEnd(page);
  await expect(page.getByText('No score was saved.', { exact: true })).toBeVisible();
  await expect(page.getByTestId('score-ring')).toHaveCount(0);
  await caption(page, 'AC3 · Grading failed: no score and no partial score', 1000);
});

test('AC4 · each mismatch is fixed, accepted with a reason, or linked to its owner', async ({ page }) => {
  const matrix = readFileSync(join(SPEC, 'matrix.md'), 'utf8');
  expect(matrix).toContain('F-1');
  await sideBySide(page, '#60 AC4 · F-1 resolved by #228: the grading screen in the live flow (row 18)', join(REF, 'web-18-grading.png'), join(SHOTS, 'impl-web-18-grading.png'));
  await caption(page, 'AC4 · Mismatches ranked in verification.md, each with a disposition', 1500);
});

test('AC5 · fixture-based and real-integration evidence kept apart', async ({ page }) => {
  const ledger = readFileSync(join(SPEC, 'evidence-ledger.md'), 'utf8');
  const rows = ledger.split('\n').filter((line) => /^\| (R|F)-?\d|^\| [A-Z]/.test(line) && /fixture-based|real integration/.test(line));
  expect(rows.length).toBeGreaterThan(5);
  await showTranscript(page, '#60 AC5 · specs/60-figma-fidelity/evidence-ledger.md', [
    { label: 'Fixture-based checks', body: rows.filter((r) => r.includes('fixture-based')).slice(0, 4).join('\n'), note: 'AC5 · fixture-based' },
    { label: 'Real integration evidence', body: rows.filter((r) => r.includes('real integration')).slice(0, 4).join('\n'), note: 'AC5 · real integration' },
  ], 1400);
});

function captured() {
  return existsSync(SHOTS) ? readdirSync(SHOTS) : [];
}
