import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { ALLOWED_SESSION_CONTENT_STORES, MARKERS, leaks } from './support/auditMarkers';

// Static guards for the session-data audit (#39, T3, T8, R4, A3). They fail the build if a
// crash-reporting, analytics or telemetry SDK, a storage API, a service worker or a console call
// is added to the app, or if a session route gains a query string. tests/session-data-audit.test.tsx
// and tests/web/session-data-audit.test.tsx are the runtime half.
//
// Every list here is a list of names, so it is a limit, not proof: an SDK or a store reached under a
// name the list doesn't know passes. Review of each dependency change and the runtime journeys
// cover that.

const appRoot = resolve(__dirname, '..');
const src = join(appRoot, 'src');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : /\.(ts|tsx|js|jsx|mjs|cjs)$/.test(name) ? [path] : [];
  });
}

const posix = (path: string) => relative(src, path).split(sep).join('/');
// Source without line or block comments, so a comment that names an API is not a use of it.
const code = (path: string) =>
  readFileSync(path, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/([^:'"`])\/\/.*$/gm, '$1');
const sources = () => files(src).map((path) => [posix(path), code(path)] as const);

// Crash reporting, analytics, telemetry and session replay, by package name. A Firebase client SDK
// is here too: the app has none, and Firebase Analytics and Crashlytics ride on it.
const DENYLIST = [
  /^@sentry\//,
  /sentry/,
  /bugsnag/,
  /crashlytics/,
  /^@react-native-firebase\//,
  /^firebase$/,
  /^@firebase\//,
  /datadog/,
  /^dd-trace$/,
  /newrelic/,
  /posthog/,
  /amplitude/,
  /mixpanel/,
  /^@segment\//,
  /^analytics-react-native$/,
  /logrocket/,
  /fullstory/,
  /^@opentelemetry\//,
  /^expo-insights$/,
  /^expo-updates$/,
  /^expo-firebase-/,
  /^expo-analytics/,
  /instabug/,
  /rollbar/,
  /honeybadger/,
  /^react-ga/,
  /^@vercel\/analytics$/,
  /appcenter/,
  /smartlook/,
  /^@microsoft\/applicationinsights/,
  /^heap-/,
  // LLM tracing: these record prompts and replies, which here are student turns.
  /langfuse/,
  /helicone/,
  /arize/,
  /traceloop/,
  /agentops/,
  /lunary/,
];
// Processors that may receive app data, with the owner decision that approved each one
// (POLICY DAT-5). Empty.
const ALLOWED_PROCESSORS: Record<string, string> = {};

const denied = (names: Iterable<string>) =>
  [...names].filter((name) => DENYLIST.some((pattern) => pattern.test(name)) && !(name in ALLOWED_PROCESSORS)).sort();

function manifestNames(): string[] {
  const manifest = JSON.parse(readFileSync(join(appRoot, 'package.json'), 'utf8')) as Record<string, unknown>;
  return ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'].flatMap((field) =>
    Object.keys((manifest[field] as Record<string, string> | undefined) ?? {}),
  );
}

function lockNames(): Set<string> {
  const lock = JSON.parse(readFileSync(join(appRoot, 'package-lock.json'), 'utf8')) as { packages: Record<string, unknown> };
  return new Set(
    Object.keys(lock.packages)
      .filter((key) => key.includes('node_modules/'))
      .map((key) => key.slice(key.lastIndexOf('node_modules/') + 'node_modules/'.length)),
  );
}

describe('no crash-reporting, analytics or telemetry SDK (T3)', () => {
  it('is in package.json', () => {
    const names = manifestNames();
    expect(names).toContain('expo');
    expect(denied(names)).toEqual([]);
  });

  it('is anywhere in package-lock.json, transitive packages included', () => {
    const names = lockNames();
    expect(names.has('react-native')).toBe(true);
    expect(denied(names)).toEqual([]);
  });

  it.each([
    '@sentry/react-native',
    'sentry-expo',
    '@bugsnag/expo',
    '@react-native-firebase/analytics',
    '@react-native-firebase/crashlytics',
    'firebase',
    '@firebase/analytics',
    '@datadog/mobile-react-native',
    'posthog-react-native',
    '@amplitude/analytics-react-native',
    'mixpanel-react-native',
    '@segment/analytics-react-native',
    '@logrocket/react-native',
    '@fullstory/react-native',
    '@opentelemetry/sdk-trace-web',
    'expo-insights',
    'expo-updates',
    'instabug-reactnative',
    'langfuse',
    '@arizeai/openinference-core',
    '@traceloop/node-server-sdk',
  ])('catches %s', (name) => {
    expect(denied([name])).toEqual([name]);
  });

  it.each(['expo-updates-interface', 'expo-secure-store', 'expo-router', 'react-native-web'])('lets %s through', (name) => {
    expect(denied([name])).toEqual([]);
  });

  it('allows no processor', () => {
    expect(ALLOWED_PROCESSORS).toEqual({});
  });
});

// Every place the browser or the device could keep data. SecureStore holds only the refresh token,
// in the one file allowed to use it.
const STORAGE_APIS: [string, RegExp][] = [
  ['localStorage', /\blocalStorage\b/],
  ['sessionStorage', /\bsessionStorage\b/],
  ['IndexedDB', /\bindexedDB\b|\bIDBFactory\b/],
  ['cookies', /document\.cookie|\bcookieStore\b/],
  ['Cache API', /\bcaches\s*[.[]|\bCacheStorage\b/],
  ['AsyncStorage', /AsyncStorage|async-storage/],
  ['file system', /expo-file-system|\bFileSystem\./],
  ['SQLite', /expo-sqlite|\bopenDatabase/],
  ['MMKV', /react-native-mmkv|\bMMKV\b/],
  ['Realm', /['"`]realm['"`]|@realm\/|\bRealm\./],
  ['react-native-fs', /react-native-fs|\bRNFS\b/],
  ['SecureStore', /expo-secure-store|\bSecureStore\b/],
];
const STORAGE_ALLOWED: Record<string, string[]> = {
  // The refresh token on native devices only (auth/tokenStore.ts). Never session content.
  SecureStore: ['auth/tokenStore.ts'],
  // The report PDF the student chooses to export (#42; POLICY REP-1 and DAT-1's export exception), on
  // iOS and Android only. It renames the printed PDF in the cache, shares it and then deletes it, so
  // the app keeps no copy. tests/report/export-native.test.ts proves the delete.
  'file system': ['report/exportReport.ts'],
};
const SERVICE_WORKER = /serviceWorker|workbox|navigator\.sendBeacon|\bsendBeacon\(|registerSW|vite-plugin-pwa|next-pwa/;

describe('what the app source may use (T8)', () => {
  it('finds the source', () => {
    expect(sources().map(([path]) => path)).toEqual(expect.arrayContaining(['session/sessionApi.ts', 'auth/tokenStore.ts']));
  });

  it.each(STORAGE_APIS)('uses %s only where it is allowed', (api, pattern) => {
    const users = sources()
      .filter(([, source]) => pattern.test(source))
      .map(([path]) => path);
    expect(users).toEqual(STORAGE_ALLOWED[api] ?? []);
  });

  it('registers no service worker and sends no beacon, in the source or the app config', () => {
    const config = ['app.json', 'app.config.ts'].map((file) => readFileSync(join(appRoot, file), 'utf8'));
    expect(sources().filter(([, source]) => SERVICE_WORKER.test(source)).map(([path]) => path)).toEqual([]);
    config.forEach((text) => expect(text).not.toMatch(SERVICE_WORKER));
  });

  it('imports no crash-reporting, analytics or telemetry module', () => {
    const imported = sources().flatMap(([path, source]) =>
      [...source.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)(['"`])([^'"`]+)\1/g)].map(([, , from]) => [path, from] as const),
    );
    expect(imported.length).toBeGreaterThan(50);
    const packageName = (from: string) => (from.startsWith('@') ? from.split('/').slice(0, 2).join('/') : from.split('/')[0]);
    expect(imported.filter(([, from]) => !from.startsWith('.') && denied([packageName(from)]).length > 0)).toEqual([]);
  });

  it('calls the session service and the score history only on fixed paths with no query string', () => {
    const paths = sources().flatMap(([path, source]) =>
      [...source.matchAll(/(['"`])(\/v1\/(?:sessions|scores)[^'"`]*)\1/g)].map(([, quote, value]) => [path, quote, value] as const),
    );
    expect(paths.map(([, , value]) => value)).toEqual(expect.arrayContaining(['/v1/sessions', '/v1/sessions/turns', '/v1/sessions/end', '/v1/scores']));
    // A template literal could interpolate text into a path; a query string would be logged by the gateway.
    expect(paths.filter(([, quote, value]) => quote === '`' || /[?#&=]|\$\{/.test(value))).toEqual([]);
    expect(sources().filter(([, source]) => /URLSearchParams|encodeURIComponent|\/v1\/(?:sessions|scores)[^'"`\s]*['"`]\s*\+/.test(source)).map(([p]) => p)).toEqual([]);
  });
});

describe('no console call anywhere in the app source (T8, lint)', () => {
  // ESLint runs on a probe through the app's own config, so this fails if the rule is narrowed
  // back to the bench. The paths do not need to exist.
  const lint = (path: string, input = 'export function probe(text: string) {\n  console.log(text);\n}\n') => {
    const eslint = join(appRoot, 'node_modules', 'eslint', 'bin', 'eslint.js');
    try {
      execFileSync(process.execPath, [eslint, '--stdin', '--stdin-filename', path, '--format', 'json'], {
        cwd: appRoot,
        input,
        encoding: 'utf8',
      });
      return [];
    } catch (error) {
      const output = (error as { stdout?: string }).stdout ?? '[]';
      const [result] = JSON.parse(output) as { messages: { ruleId: string | null }[] }[];
      return result.messages.map((message) => message.ruleId);
    }
  };

  it.each(['src/session/AuditProbe.tsx', 'src/auth/auditProbe.ts', 'src/app/(student)/auditProbe.tsx', 'src/bench/auditProbe.ts', 'src/voice/auditProbe.ts'])(
    'flags console.log in %s',
    (path) => {
      expect(lint(path)).toContain('no-console');
    },
    60_000,
  );

  it.each([
    ['globalThis.console', 'export function probe(text: string) {\n  globalThis.console.info(text);\n}\n'],
    ['window.console', 'export function probe(text: string) {\n  window.console.warn(text);\n}\n'],
  ])(
    'flags %s, which no-console does not see',
    (_, input) => {
      expect(lint('src/session/AuditProbe.tsx', input)).toContain('no-restricted-properties');
    },
    60_000,
  );
});

describe('the audit markers (T1, R5)', () => {
  it('finds a marker in any store and nothing else', () => {
    expect(leaks({ localStorage: `x${MARKERS.turn}`, console: ['a', { text: MARKERS.reply }], url: '/library' })).toEqual([
      'localStorage',
      'console',
    ]);
  });

  it('allows no store to keep session content', () => {
    // R5: SDD v1.0 RC-03. A retention change names its store in tests/support/auditMarkers.ts
    // and updates this check with it (docs/decisions/transcript-storage.md).
    expect(ALLOWED_SESSION_CONTENT_STORES).toEqual([]);
  });
});
