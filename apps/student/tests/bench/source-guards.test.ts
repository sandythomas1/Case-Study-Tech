import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';

// Static guards for the speech bench (#20): no capture anywhere in the app (T3), no vendor hosts or
// keys in the bench (T1), and nothing logged or stored by it (L3).

const src = resolve(__dirname, '../../src');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

const read = (path: string) => readFileSync(path, 'utf8');

describe('speech bench source guards', () => {
  it.each(['getUserMedia', 'expo-av', 'expo-audio', 'AudioRecorder', 'MediaRecorder', 'createMediaStreamSource', 'RECORD_AUDIO'])(
    'never captures audio: no %s in the app',
    (term) => {
      for (const path of files(src)) expect(`${path}: ${read(path).includes(term)}`).toBe(`${path}: false`);
    },
  );

  it.each(['console.', 'AsyncStorage', 'SecureStore', 'localStorage', 'sessionStorage', 'FileSystem', 'indexedDB'])(
    'logs and stores nothing: no %s in the bench',
    (term) => {
      for (const path of files(join(src, 'bench'))) expect(`${path}: ${read(path).includes(term)}`).toBe(`${path}: false`);
    },
  );

  it('names no vendor host, SDK or key in the bench', () => {
    for (const path of files(join(src, 'bench'))) {
      expect(read(path)).not.toMatch(/https?:\/\/|deepgram\.com|googleapis|api[_-]?key|Bearer /i);
    }
  });

  it('scores WER against the reference lines the server sends, never a client copy of the script', () => {
    for (const path of files(src)) expect(`${path}: ${/from '[./]*(bench\/)?script'/.test(read(path))}`).toBe(`${path}: false`);
  });

  it('is reached from one place only, behind the build-time flag', () => {
    const importers = files(src).filter((path) => !path.includes(join('src', 'bench')) && /bench\//.test(read(path)));
    expect(importers.map((path) => path.slice(src.length + 1).split(sep).join('/'))).toEqual(['app/(student)/_layout.tsx']);
    expect(read(importers[0])).toMatch(/process\.env\.EXPO_PUBLIC_SPEECH_BENCH === '1'\s*\?[\s\S]*require\('\.\.\/\.\.\/bench\/BenchScreen'\)/);
  });
});
