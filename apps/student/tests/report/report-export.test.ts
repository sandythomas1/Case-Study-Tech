import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

// FR-1, AC6, contract §10: the report fixtures ship only in a build made with
// EXPO_PUBLIC_REPORT_PREVIEW=1 (src/report/build.ts). A real web export without the flag must hold no
// fixture; the same export with the flag is the positive control, proving the search would find it.
// Mirrors tests/bench/bench-export.test.ts.

jest.mock('../../src/auth/runtime', () => ({ session: {} }));

const appRoot = resolve(__dirname, '../..');
// A synthetic quote from v1 scored-standard.json, one from the v2-only not_determined fixtures, and a
// preview name. Not the fixture grader's name: the reader itself knows it, to refuse a fixture
// grader's report marked as real (contract §2, §10).
const fixtureSignatures = [
  'It sounds like the new job has been weighing on you.',
  'Some nights I think it would be easier not to wake up.',
  'safety-not-demonstrated-no-average',
];
const outputs: string[] = [];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

// Exports the web app and returns the signatures its files contain.
function exportWeb(flag: string | undefined): string[] {
  const output = mkdtempSync(join(tmpdir(), 'cst-report-export-'));
  outputs.push(output);
  const env: NodeJS.ProcessEnv = { ...process.env, EXPO_NO_DOTENV: '1', EXPO_NO_TELEMETRY: '1', CI: '1' };
  delete env.EXPO_PUBLIC_REPORT_PREVIEW;
  if (flag !== undefined) env.EXPO_PUBLIC_REPORT_PREVIEW = flag;
  execFileSync(process.execPath, ['node_modules/expo/bin/cli', 'export', '--platform', 'web', '--clear', '--output-dir', output], {
    cwd: appRoot,
    env,
    stdio: 'ignore',
  });
  const text = files(output).map((path) => readFileSync(path, 'utf8')).join('\n');
  return fixtureSignatures.filter((signature) => text.includes(signature));
}

afterAll(() => {
  for (const output of outputs) rmSync(output, { recursive: true, force: true });
});

describe('report preview build flag', () => {
  it('leaves every report fixture out of a web export without the flag', () => {
    expect(exportWeb(undefined)).toEqual([]);
  }, 300_000);

  it('leaves them out when the flag is anything but 1', () => {
    expect(exportWeb('0')).toEqual([]);
  }, 300_000);

  it('includes the fixtures when the flag is 1 (positive control)', () => {
    expect(exportWeb('1')).toEqual(fixtureSignatures);
  }, 300_000);
});
