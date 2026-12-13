import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';

// Static guards for voice mode (#43): the scripted adapter is reachable only behind the demo flag
// (S7), and nothing in the voice code or the screens around it logs, stores or reaches a vendor
// (DAT-1, RC-03, #63). The speech bench's own guards (tests/bench) still cover capture app-wide.

jest.mock('../src/auth/runtime', () => ({ session: jest.requireActual('./support/auth').testSession }));

const src = resolve(__dirname, '../src');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

const read = (path: string) => readFileSync(path, 'utf8');
const relative = (path: string) => path.slice(src.length + 1).split(sep).join('/');
const voiceFiles = () => files(join(src, 'voice'));

// The voice code and the session screens that hold a voice conversation.
const voiceScreens = [
  'session/useConversation.ts',
  'session/PracticeSession.tsx',
  'session/TextSession.tsx',
  'session/VoiceCheck.tsx',
  'session/VoiceSession.tsx',
  'session/voiceState.ts',
  'session/SessionParts.tsx',
].map((path) => join(src, path));

describe('voice source guards', () => {
  it('has the voice port, the fake, the demo, the live adapter and the runtime switch', () => {
    expect(voiceFiles().map(relative).sort()).toEqual([
      'voice/demo.ts',
      'voice/fakeVoice.ts',
      'voice/liveVoice.ts',
      'voice/pcmAudio.ts',
      'voice/port.ts',
      'voice/runtime.ts',
      'voice/voiceTurnApi.ts',
    ]);
  });

  it.each(['console.', 'AsyncStorage', 'SecureStore', 'localStorage', 'sessionStorage', 'FileSystem', 'indexedDB', 'tokenStore'])(
    'logs and stores nothing: no %s in the voice code or the screens that hold a voice conversation',
    (term) => {
      for (const path of [...voiceFiles(), ...voiceScreens]) expect(`${relative(path)}: ${read(path).includes(term)}`).toBe(`${relative(path)}: false`);
    },
  );

  it('names no vendor host, SDK or key, and plays or records nothing itself', () => {
    for (const path of [...voiceFiles(), ...voiceScreens]) {
      expect(read(path)).not.toMatch(/https?:\/\/|deepgram|googleapis|api[_-]?key|Bearer |react-native-audio-api|expo-av|new Audio\(/i);
    }
  });

  it('puts nothing said in the URL or the router', () => {
    for (const path of [...voiceFiles(), ...voiceScreens]) {
      expect(read(path)).not.toMatch(/setParams|history\.(push|replace)State|Linking\./);
    }
  });

  it('reaches the demo only from the runtime switch, and the fake only from the demo', () => {
    const importers = (module: RegExp) =>
      files(src)
        .filter((path) => module.test(read(path)))
        .map(relative);
    expect(importers(/from '\.\/demo'|require\('\.\/demo'\)|voice\/demo/)).toEqual(['voice/runtime.ts']);
    expect(importers(/fakeVoice'|fakeVoice"/)).toEqual(['voice/demo.ts']);
  });

  it('requires the demo only behind the build-time flag', () => {
    expect(read(join(src, 'voice/runtime.ts'))).toMatch(
      /process\.env\.EXPO_PUBLIC_VOICE_DEMO === 'granted' \|\| process\.env\.EXPO_PUBLIC_VOICE_DEMO === 'denied'\s*\?[\s\S]*require\('\.\/demo'\)/,
    );
  });

  it('is the only way the screens reach voice: the route passes the runtime port to the session screen', () => {
    const importers = files(src)
      .filter((path) => /voice\/runtime/.test(read(path)))
      .map(relative);
    expect(importers).toEqual(['app/(student)/library/session.tsx']);
  });
});

describe('the voice port a build gets (S7)', () => {
  const original = process.env.EXPO_PUBLIC_VOICE_DEMO;
  afterEach(() => {
    if (original === undefined) delete process.env.EXPO_PUBLIC_VOICE_DEMO;
    else process.env.EXPO_PUBLIC_VOICE_DEMO = original;
  });

  const portFor = (flag: string | undefined) => {
    if (flag === undefined) delete process.env.EXPO_PUBLIC_VOICE_DEMO;
    else process.env.EXPO_PUBLIC_VOICE_DEMO = flag;
    let port: unknown;
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      port = (require('../src/voice/runtime') as typeof import('../src/voice/runtime')).voicePort;
    });
    return port as import('../src/voice/port').VoicePort | null;
  };

  it('is none in a default build without browser audio (native, tests)', () => {
    expect(portFor(undefined)).toBeNull();
  });

  it.each(['', '1', 'true', 'GRANTED', 'live'])('is none for any other flag value (%p)', (flag) => {
    expect(portFor(flag)).toBeNull();
  });

  it.each(['granted', 'denied'] as const)('is the labelled demo in a demo build (%s)', async (flag) => {
    const port = portFor(flag);
    expect(port?.demo).toBe(true);
    expect(await port?.requestMicrophone()).toBe(flag);
  });
});
