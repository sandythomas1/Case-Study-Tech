import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { caption, showTranscript } from './support/pr-demo';

// #69 PR demo: one captioned test per acceptance criterion, transcript mode (pr-demo skill §2,
// non-UI change). Every step runs the real command with an argument array (no shell), from the repo
// root, asserts on it, and shows its actual output. Nothing calls a network service: zizmor runs
// --offline, and the web PDF check runs the mocked 69-web-pdf spec (synthetic account and fixture).
//
// AC1 needs a locally built release AAB from the workflow's unsign path and a signed APK as the
// negative control (RELEASE_AAB / SIGNED_APK override the defaults). AC2 needs zizmor (ZIZMOR).
const REPO = process.env.REPO ?? join(__dirname, '..', '..', '..', '..');
const HARNESS = join(__dirname, '..');
const EVIDENCE = join(REPO, 'specs', '69-release-parity', 'evidence');
const AAB = process.env.RELEASE_AAB ?? 'C:/c/a/t/android/app/build/outputs/bundle/release/app-release.aab';
const APK = process.env.SIGNED_APK ?? 'C:/c/a/t/android/app/build/outputs/apk/release/app-release.apk';
const ZIZMOR =
  process.env.ZIZMOR ?? 'C:/Users/sandy/AppData/Local/Temp/claude/s/575625974209/scratchpad/zizmor-venv/Scripts/zizmor.exe';
const WORKFLOW = '.github/workflows/release-builds.yml';

interface Run {
  code: number;
  stdout: string;
  stderr: string;
}

/** Runs a program with an argument array (never a shell) and resolves with its exit code and output. */
function exec(file: string, args: string[], cwd = REPO, env: NodeJS.ProcessEnv = process.env, timeout = 120_000): Promise<Run> {
  return new Promise((resolve, reject) => {
    execFile(file, args, { cwd, env, timeout, maxBuffer: 16 * 1024 * 1024, windowsHide: true }, (error, stdout, stderr) => {
      const code = error ? (typeof error.code === 'number' ? error.code : NaN) : 0;
      if (Number.isNaN(code)) return reject(error);
      resolve({ code, stdout: tidy(stdout), stderr: tidy(stderr) });
    });
  });
}

const tidy = (text: string) => text.replace(/\x1b\[[0-9;]*m/g, '').replace(/\r\n/g, '\n').trim();
const both = (run: Run) => [run.stdout, run.stderr].filter(Boolean).join('\n');
const lastLines = (text: string, n: number) => text.split('\n').slice(-n).join('\n');

// AC3: re-run the mocked web PDF spec once, before recording starts, on its own port and output
// folder so it can't clash with this run's server or wipe this run's videos.
let webPdf: Run;
test.beforeAll(async () => {
  test.setTimeout(240_000);
  const output = mkdtempSync(join(tmpdir(), 'qa69-webpdf-'));
  const env = { ...process.env, REPO, SHOTS_DIR: EVIDENCE, WEB_PORT: process.env.NESTED_WEB_PORT ?? '8161', FORCE_COLOR: '0' };
  delete env.PR_DEMO;
  const cli = require.resolve('@playwright/test/cli');
  webPdf = await exec(process.execPath, [cli, 'test', 'e2e/69-web-pdf.spec.ts', '--reporter=list', `--output=${output}`], HARNESS, env, 200_000);
  rmSync(output, { recursive: true, force: true });
});

test('AC1 · release builds come out unsigned, and a signed build is refused', async ({ page }) => {
  const script = 'scripts/ci/release_build_checks.py';
  const unsigned = await exec('python', ['-I', script, 'assert-unsigned', AAB]);
  expect(unsigned.code).toBe(0);
  expect(unsigned.stdout).toContain('carries no signature');

  const signed = await exec('python', ['-I', script, 'assert-unsigned', APK]);
  expect(signed.code).toBe(1);
  expect(both(signed)).toContain('APK Signing Block (v2+)');

  const unit = await exec('python', ['-m', 'unittest', 'discover', '-s', 'scripts/ci/tests', '-p', 'test_release_build_checks.py']);
  expect(unit.code).toBe(0);
  expect(unit.stderr).toMatch(/Ran 26 tests in [\d.]+s\n\nOK$/);

  await showTranscript(page, 'Release build checks (real local Android build, no signing key)', [
    { label: `$ python -I ${script} assert-unsigned ${AAB}`, body: `${both(unsigned)}\n[exit ${unsigned.code}]`, note: 'AC1 · the release AAB from the unsign path carries no signature' },
    { label: `$ python -I ${script} assert-unsigned ${APK}`, body: `${both(signed)}\n[exit ${signed.code}]`, note: 'AC1 · negative control: a signed build is refused' },
    { label: '$ python -m unittest discover -s scripts/ci/tests -p test_release_build_checks.py', body: `${lastLines(unit.stderr, 3)}\n[exit ${unit.code}]`, note: 'AC1 · the checker unit tests pass' },
  ], 2200);
});

test('AC2 · the release workflow passes zizmor with the strictest settings', async ({ page }) => {
  const args = ['--offline', '--no-config', '--no-ignores', '--strict-collection', '--persona=pedantic', '--collect=all', '--color=never', WORKFLOW];
  const audit = await exec(ZIZMOR, args);
  expect(audit.code).toBe(0);
  expect(audit.stdout).toContain('No findings');

  await showTranscript(page, 'Workflow safety audit (offline)', [
    { label: `$ zizmor ${args.join(' ')}`, body: `${both(audit)}\n[exit ${audit.code}]`, note: 'AC2 · pedantic persona, no config, no ignores: no findings' },
  ], 3000);
});

test('AC3 · web PDF export: print flow, fonts, page breaks, content, nothing stored', async ({ page }) => {
  expect(webPdf.code).toBe(0);
  expect(webPdf.stdout).toMatch(/1 passed/);

  const results = JSON.parse(readFileSync(join(EVIDENCE, 'web-pdf-results.json'), 'utf8'));
  const storage = JSON.parse(readFileSync(join(EVIDENCE, 'web-storage-after-export.json'), 'utf8'));
  expect(results.printed).toBe(1); // P1
  expect(results.requestsDuringExport).toBe(0); // P5
  expect(results.downloads).toEqual([]); // P5
  for (const format of ['Letter', 'A4']) {
    const pdf = results.results[format];
    expect(pdf.header).toBe('%PDF-');
    expect(Object.keys(pdf.fonts)).toHaveLength(1); // P2: one font, no fallback
    expect(pdf.pages).toBeGreaterThan(0);
    expect(new Set(pdf.sectionBreakInside)).toEqual(new Set(['avoid'])); // P3
  }
  for (const area of ['local', 'session', 'idb', 'caches']) expect(storage[area]).toEqual([]); // P5

  const summary = ['Letter', 'A4']
    .map((f) => {
      const r = results.results[f];
      return `${f}: ${r.pages} pages, ${r.bytes} bytes, fonts ${JSON.stringify(r.fonts)}, section break-inside ${r.sectionBreakInside.join('/')}`;
    })
    .join('\n');
  await showTranscript(page, 'Web report export → print → PDF (mocked services, synthetic fixture)', [
    { label: '$ playwright test e2e/69-web-pdf.spec.ts', body: lastLines(webPdf.stdout, 4), note: 'AC3 · P1–P5 asserted in the spec (six categories, boundary text, no extra content)' },
    { label: 'evidence/web-pdf-results.json', body: `print() calls: ${results.printed}   requests during export: ${results.requestsDuringExport}   downloads: ${results.downloads.length}\n${summary}`, note: 'AC3 · P1 print flow · P2 fonts · P3 page breaks' },
    { label: 'evidence/web-storage-after-export.json', body: JSON.stringify(storage), note: 'AC3 · P5 nothing written by the app' },
  ], 2200);

  const png = readFileSync(join(EVIDENCE, 'web-report-letter-1.png')).toString('base64');
  await page.setContent(
    '<!doctype html><body style="margin:0;background:#30363d;display:flex;justify-content:center;align-items:flex-start;height:100vh">' +
      `<img alt="" src="data:image/png;base64,${png}" style="height:640px;margin-top:8px;box-shadow:0 2px 12px #000"></body>`,
  );
  await caption(page, 'AC3 · web-report-letter.pdf, page 1 (Letter)', 2500);
});
