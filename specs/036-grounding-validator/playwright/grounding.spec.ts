import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';

import { expect, test } from '@playwright/test';
import { caption, showTranscript } from './pr-demo';

const exec = promisify(execFile);
const root = path.resolve(__dirname, '../../..');
const grading = path.join(root, 'services/grading');

async function grade(caseName: 'fabricated' | 'linked' | 'labels' | 'decision') {
  const pythonPath = [grading, path.join(root, 'services/session'), path.join(root, 'scripts/ci')];
  const { stdout } = await exec('uv', ['run', '--locked', 'python', path.join(__dirname, 'grade_synthetic.py'), caseName], {
    cwd: grading,
    env: { ...process.env, PYTHONPATH: pythonPath.join(path.delimiter) },
  });
  return JSON.parse(stdout);
}

const pretty = (value: unknown) => JSON.stringify(value, null, 2);

test('AC1 · A fabricated turn rejects the report', async ({ page }) => {
  const { report, receipt_calls } = await grade('fabricated');
  expect(report.state).toBe('failed');
  expect(report.failure.reason).toBe('evidence_check');
  expect(report.score_record_saved).toBe(false);
  expect(report.actions).toEqual(['new_practice']);
  expect(report).not.toHaveProperty('overall');
  expect(report).not.toHaveProperty('strengths');
  expect(receipt_calls).toBe(0);

  await caption(page, 'AC1 · A fabricated turn rejects the report', 600);
  await showTranscript(page, 'Grading service · Synthetic completed session', [{
    label: 'Result after citing turn 499',
    body: pretty({ state: report.state, score_record_saved: report.score_record_saved, failure: report.failure, actions: report.actions, receipt_calls }),
  }], 2900);
});

test('AC2 · Every example links to the completed transcript', async ({ page }) => {
  const { report, turns } = await grade('linked');
  expect(report.state).toBe('scored');
  const examples = [...report.strengths, ...report.next_steps];

  for (const { evidence } of examples) {
    expect(evidence.length).toBeGreaterThan(0);
    for (const citation of evidence) {
      const original = turns[citation.turn - 1];
      expect(original.index).toBe(citation.turn);
      expect(original.speaker).toBe(citation.speaker);
      expect(original.text).toContain(citation.quote);
    }
  }

  await caption(page, 'AC2 · Every example links to the completed transcript', 600);
  await showTranscript(page, 'Grading service · Synthetic completed session', [{
    label: 'Strength and next step returned by the grader',
    body: examples.map(({ text, evidence }) => [
      text,
      ...evidence.map(({ turn, speaker, quote }) => `  Turn ${turn} (${speaker})  "${quote}"`),
    ].join('\n')).join('\n\n'),
  }], 3200);
});

test('AC3 · Resistant-client scores use developmental labels', async ({ page }) => {
  const { report, rejected, receipt_calls } = await grade('labels');
  expect(report.scenario.id).toBe('resistant_client');
  expect(report.state).toBe('scored');
  const labels = report.categories.map(({ label }: { label: string }) => label);
  expect(labels).toHaveLength(6);
  expect(JSON.stringify([report.overall, report.scale, report.categories])).not.toMatch(/MITI/i);
  expect(rejected.state).toBe('failed');
  expect(rejected).not.toHaveProperty('overall');
  expect(receipt_calls).toBe(1);

  await caption(page, 'AC3 · Resistant-client scores use developmental labels', 600);
  await showTranscript(page, 'Grading service · Synthetic resistant-client session', [
    { label: 'Accepted developmental scale', body: report.scale.levels.map(({ level, label }) => `${level}  ${label}`).join('\n') },
    {
      label: 'Result after requesting an instrument score label',
      body: pretty({ state: rejected.state, failure: rejected.failure, score_record_saved: rejected.score_record_saved }),
    },
  ], 1900);
});

test('Owner decision · Without a contextual verdict: narrative only, never numbers', async ({ page }) => {
  const { no_verdict_traceable: narrative, no_verdict_fabricated: fabricated, affirmed_traceable: affirmed } =
    await grade('decision');
  const numerical = ['categories', 'overall', 'scale'];

  expect(narrative.report.state).toBe('narrative_only');
  expect(narrative.report.limitations).toContain('numerical_results_not_enabled');
  expect(narrative.report.strengths.length).toBeGreaterThan(0);
  for (const key of numerical) expect(narrative.report).not.toHaveProperty(key);
  expect(narrative.receipt_calls).toBe(0);

  expect(fabricated.report.state).toBe('failed');
  expect(fabricated.report.failure.reason).toBe('evidence_check');
  expect(fabricated.report.actions).toEqual(['new_practice']);
  expect(fabricated.report).not.toHaveProperty('strengths');
  for (const key of numerical) expect(fabricated.report).not.toHaveProperty(key);
  expect(fabricated.receipt_calls).toBe(0);

  expect(affirmed.report.state).toBe('scored');
  for (const key of numerical) expect(affirmed.report).toHaveProperty(key);
  expect(affirmed.receipt_calls).toBe(1);

  type Graded = { report: { state: string; failure?: { reason: string }; actions: string[] }; receipt_calls: number };
  // One line per field so the whole comparison, receipt line included, stays above the caption bar.
  const summary = ({ report, receipt_calls }: Graded) => ({
    state: report.state,
    numbers: numerical.filter((key) => key in report).join(', ') || 'none',
    ...(report.failure ? { failure: report.failure.reason, actions: report.actions.join(', ') } : {}),
    receipt_calls,
  });
  await caption(page, 'Owner decision · No contextual verdict: narrative only, never numbers', 600);
  await showTranscript(page, 'Grading service · Citation-only (owner decision 2026-12-11)', [
    { label: 'No verdict, every citation traceable', body: pretty(summary(narrative)) },
    { label: 'No verdict, one fabricated quote', body: pretty(summary(fabricated)) },
    { label: 'Affirmative verdict, same citations', body: pretty(summary(affirmed)) },
  ], 1500);
});
