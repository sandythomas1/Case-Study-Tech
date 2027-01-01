import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { showTranscript } from './support/pr-demo';

// #120 PR demo (PR 1 of 3): real command output only, no cloud call. terraform validate runs offline
// on modules initialised with -backend=false; the invariant tests read files; the mutation check
// weakens a temporary mirror of those files, never the working tree. Every command runs once before
// recording starts, so the video shows finished output.
const run = promisify(execFile);
const REPO = process.env.REPO_ROOT ?? resolve(__dirname, '../../../..');
const MODULES = ['accounts', 'ci-deploy', 'session-grading', 'org-policy'];
const MUTATION = join(REPO, 'specs', '120-deploy-hardening', 'e2e', 'mutation_check.py');
const PYTHON = process.env.PYTHON ?? 'python';

type Ran = { code: number; out: string };
const validate: Record<string, Ran> = {};
let invariants: Ran = { code: -1, out: '' };
let mutation: Ran = { code: -1, out: '' };

async function exec(file: string, args: string[], cwd = REPO): Promise<Ran> {
  try {
    const { stdout, stderr } = await run(file, args, { cwd, timeout: 180_000, maxBuffer: 16 * 1024 * 1024 });
    return { code: 0, out: (stdout + stderr).replace(/\r\n/g, '\n') };
  } catch (error) {
    const failed = error as { code?: number; stdout?: string; stderr?: string };
    return { code: failed.code ?? -1, out: ((failed.stdout ?? '') + (failed.stderr ?? '')).replace(/\r\n/g, '\n') };
  }
}

test.beforeAll(async () => {
  test.setTimeout(400_000);
  for (const name of MODULES) {
    validate[name] = await exec('terraform', [`-chdir=infra/${name}`, 'validate', '-no-color']);
  }
  invariants = await exec(PYTHON, [
    '-m', 'unittest', 'discover', '-s', 'scripts/ci/tests', '-p', 'test_deploy_hardening_invariants.py', '-v',
  ]);
  mutation = await exec(PYTHON, [MUTATION, '--only', 'apigateway_admin']);
});

test('R1–R6 · all four Terraform modules validate offline', async ({ page }) => {
  for (const name of MODULES) {
    expect(validate[name].code, name).toBe(0);
    expect(validate[name].out).toContain('Success! The configuration is valid.');
  }
  await showTranscript(page, '#120 · terraform validate (init -backend=false, no credentials, no plan, no apply)', [
    ...MODULES.map((name) => ({
      label: `$ terraform -chdir=infra/${name} validate   # exit ${validate[name].code}`,
      body: validate[name].out.trim(),
    })),
    { label: 'note', body: 'org-policy is the new module (project constraints, R3)', note: 'Static shape only: the owner\'s apply proves AC1, AC2, AC5 live' },
  ], 1600);
});

test('AC3 · AC4 · the deploy-hardening invariants pass', async ({ page }) => {
  expect(invariants.code).toBe(0);
  expect(invariants.out).toMatch(/Ran 21 tests/);
  expect(invariants.out).toMatch(/\nOK\s*$/);
  const lines = invariants.out
    .split('\n')
    .filter((line) => line.includes(' ... ok'))
    .map((line) => line.replace(/ \(test_deploy_hardening_invariants\.[\w.]+\)/, '').replace(/^test_/, ''));
  expect(lines.length).toBe(21);
  await showTranscript(page, '#120 · scripts/ci/tests/test_deploy_hardening_invariants.py (files only)', [
    {
      label: '$ python -m unittest discover -s scripts/ci/tests -p test_deploy_hardening_invariants.py -v',
      body: `${lines.join('\n')}\nRan 21 tests -> OK`,
      note: 'AC3 · cst-deploy holds no setIamPolicy; AC4 · every service FROM pins python:3.12-slim@sha256',
    },
  ], 2600);
});

test('R1 · a reintroduced roles/apigateway.admin is caught', async ({ page }) => {
  expect(mutation.code).toBe(0);
  expect(mutation.out).toContain('CAUGHT');
  expect(mutation.out).toContain('failed: test_no_module_grants_a_predefined_api_gateway_role');
  expect(mutation.out).toContain('sha256 unchanged');
  expect(mutation.out).toMatch(/after\s+exit=0 .*OK/);
  await showTranscript(page, '#120 · mutation check on a temporary mirror (working tree untouched)', [
    {
      label: '$ python specs/120-deploy-hardening/e2e/mutation_check.py --only apigateway_admin',
      body: mutation.out.trim(),
      note: 'R1 · binding cst-deploy to roles/apigateway.admin again turns the invariants red',
    },
  ], 2600);
});
