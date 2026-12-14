import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { renderRouter, screen } from 'expo-router/testing-library';
import { reportCopy } from '../../src/report/copy';
import { previewDocuments } from '../../src/report/preview';
import { resetSession, signInForTest } from '../support/auth';
import { MARKER_PREFIX, MARKERS } from '../support/auditMarkers';

jest.mock('../../src/auth/runtime', () => ({ session: jest.requireActual('../support/auth').testSession }));
jest.mock('@react-native-google-signin/google-signin', () => jest.requireActual('../support/auth').googleSignInMock);

// FR-7 (REP-1, DAT-1): the report screen keeps nothing. tests/data-audit-guards.test.ts already bans
// storage and telemetry across the app; this pins the report's own files to a short import list, so a
// store, logger or network call added to them fails here first.

const appRoot = resolve(__dirname, '..', '..');
const reportDir = join(appRoot, 'src', 'report');
const routeFile = join(appRoot, 'src', 'app', '(student)', 'library', 'report.tsx');
const reportFiles = [...readdirSync(reportDir).map((name) => join(reportDir, name)), routeFile];
const code = (path: string) =>
  readFileSync(path, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/([^:'"`])\/\/.*$/gm, '$1');

const ALLOWED_PACKAGES = ['react', 'react-native', 'expo-router', 'react-native-svg', 'react-native-safe-area-context'];
// The one report file that hands the report to the device, when the student asks (#42; REP-1 and
// DAT-1's export exception). It shares the PDF and then deletes the app's copy
// (tests/report/export-native.test.ts). The web build prints from a frame and needs no package.
const EXPORT_PACKAGES: Record<string, readonly string[]> = {
  'src/report/exportReport.ts': ['expo-file-system', 'expo-print', 'expo-sharing'],
};
const FORBIDDEN = [
  /\bconsole\b/,
  /\bfetch\s*\(/,
  /XMLHttpRequest|WebSocket|sendBeacon/,
  /localStorage|sessionStorage|indexedDB|AsyncStorage|SecureStore|FileSystem|caches\s*[.[]/,
  // A service path such as '/v1/sessions'; the fixtures' folder name (fixtures/v1/) is not one.
  /setStartRequest|['"`]\/v1\//,
];

describe('the report display persists, logs and sends nothing (FR-7)', () => {
  it.each(reportFiles.map((path) => [path.slice(appRoot.length + 1).split('\\').join('/'), path]))('%s imports only display packages', (name, path) => {
    const source = code(path);
    const imported = [...source.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*)(['"`])([^'"`]+)\1/g)].map(([, , from]) => from);
    const allowed = [...ALLOWED_PACKAGES, ...(EXPORT_PACKAGES[name] ?? [])];
    expect(imported.filter((from) => !from.startsWith('.') && !allowed.includes(from))).toEqual([]);
    expect(FORBIDDEN.filter((pattern) => pattern.test(source)).map(String)).toEqual([]);
  });

  it('writes nothing from the report to the console while it is shown', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
      jest.spyOn(console, level).mockImplementation(() => undefined),
    );
    const document = previewDocuments['scored-standard'] as { strengths: { text: string }[] };
    const original = document.strengths[0].text;
    document.strengths[0].text = MARKERS.reply;
    try {
      await resetSession();
      await signInForTest('approved');
      await renderRouter('./src/app', { initialUrl: '/library/report?preview=scored-standard' });
      expect(screen.getByText(MARKERS.reply)).toBeVisible();
      const logged = JSON.stringify(spies.flatMap((spy) => spy.mock.calls));
      expect(logged.includes(MARKER_PREFIX)).toBe(false);
    } finally {
      document.strengths[0].text = original;
      spies.forEach((spy) => spy.mockRestore());
    }
  });
});

describe('the copy module (FR-9)', () => {
  const grouped: Record<string, string[]> = {
    criticalFailures: ['W20', 'W21', 'W22', 'W23'],
    abstentionReasons: ['W34', 'W35', 'W36', 'W37'],
    limitations: ['W47', 'W48', 'W49', 'W50', 'W51', 'W52'],
  };
  const source = readFileSync(join(reportDir, 'copy.ts'), 'utf8');

  it('holds every W-number from ui.md §2 and "Deliverable 2" except W11 (the ring is never named on its own)', () => {
    const keys = Object.keys(reportCopy);
    const covered = new Set([...keys, ...Object.entries(grouped).flatMap(([key, ids]) => (keys.includes(key) ? ids : []))]);
    const expected = Array.from({ length: 88 }, (_, index) => `W${index + 1}`).filter((id) => id !== 'W11');
    expect(expected.filter((id) => !covered.has(id))).toEqual([]);
    expect(covered.has('W11')).toBe(false);
    Object.values(grouped).flat().forEach((id) => expect(source).toContain(`// ${id}`));
  });

  it('marks every string with its source', () => {
    const entries = source.split('\n').filter((line) => /^ {2}[A-Za-z0-9]+:/.test(line));
    const lines = source.split('\n');
    const unmarked = entries.filter((entry) => {
      const above = lines[lines.indexOf(entry) - 1] ?? '';
      return !/\/\/ (settled|approved)|^\s*\/\//.test(above);
    });
    expect(unmarked).toEqual([]);
  });

  it('has no key the screen never uses', () => {
    const screens = reportFiles.filter((path) => !path.endsWith('copy.ts')).map(code).join('\n');
    const unused = Object.keys(reportCopy).filter((key) => !new RegExp(`copy\\.${key}\\b`).test(screens));
    expect(unused).toEqual([]);
  });
});
