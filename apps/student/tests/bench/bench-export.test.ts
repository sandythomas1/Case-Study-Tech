import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { BENCH_MARKER } from '../../src/bench/BenchScreen';

// T12: the speech bench ships only in a build made with EXPO_PUBLIC_SPEECH_BENCH=1. A real web export
// without the flag must hold no bench code; the same export with the flag is the positive control,
// proving the search would find it.

jest.mock('react-native-audio-api', () => ({ AudioContext: jest.fn() }));
jest.mock('../../src/auth/runtime', () => ({ session: {} }));

const appRoot = resolve(__dirname, '../..');
const benchSignatures = [BENCH_MARKER, '/v1/sessions/speech-bench/turns', '/v1/sessions/speech-bench/clips'];
const outputs: string[] = [];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

// Exports the web app and returns the signatures its files contain.
function exportWeb(flag: string | undefined): string[] {
  const output = mkdtempSync(join(tmpdir(), 'cst-bench-export-'));
  outputs.push(output);
  const env: NodeJS.ProcessEnv = { ...process.env, EXPO_NO_DOTENV: '1', EXPO_NO_TELEMETRY: '1', CI: '1' };
  delete env.EXPO_PUBLIC_SPEECH_BENCH;
  if (flag !== undefined) env.EXPO_PUBLIC_SPEECH_BENCH = flag;
  execFileSync(process.execPath, ['node_modules/expo/bin/cli', 'export', '--platform', 'web', '--clear', '--output-dir', output], {
    cwd: appRoot,
    env,
    stdio: 'ignore',
  });
  const text = files(output).map((path) => readFileSync(path, 'utf8')).join('\n');
  return benchSignatures.filter((signature) => text.includes(signature));
}

afterAll(() => {
  for (const output of outputs) rmSync(output, { recursive: true, force: true });
});

describe('speech bench build flag (T12)', () => {
  it('leaves every bench signature out of a web export without the flag', () => {
    expect(exportWeb(undefined)).toEqual([]);
  }, 300_000);

  it('leaves it out when the flag is anything but 1', () => {
    expect(exportWeb('0')).toEqual([]);
  }, 300_000);

  it('includes the bench when the flag is 1 (positive control)', () => {
    expect(exportWeb('1')).toEqual(benchSignatures);
  }, 300_000);
});
