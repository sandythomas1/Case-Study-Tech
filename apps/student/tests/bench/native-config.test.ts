import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// T3: the speech bench plays audio and never captures it. The resolved native configuration a
// prebuild would write must ask for no microphone, no background audio and no foreground service.

const appRoot = resolve(__dirname, '../..');

type ManifestEntry = { $: Record<string, string> };
type Introspected = {
  plugins: unknown[];
  _internal: {
    modResults: {
      ios: { infoPlist: Record<string, unknown> };
      android: { manifest: { manifest: { 'uses-permission'?: ManifestEntry[]; application: { service?: ManifestEntry[] }[] } } };
    };
  };
};

function introspect(): Introspected {
  const env: NodeJS.ProcessEnv = { ...process.env, EXPO_NO_DOTENV: '1', EXPO_NO_TELEMETRY: '1' };
  delete env.EXPO_PUBLIC_SPEECH_BENCH;
  const output = execFileSync(process.execPath, ['node_modules/expo/bin/cli', 'config', '--type', 'introspect', '--json'], {
    cwd: appRoot,
    env,
    encoding: 'utf8',
  });
  return JSON.parse(output) as Introspected;
}

let config: Introspected;

beforeAll(() => {
  config = introspect();
}, 120_000);

describe('speech bench native configuration (T3)', () => {
  it('lists the audio plugin with background audio, the foreground service and its permissions off', () => {
    expect(config.plugins).toContainEqual([
      'react-native-audio-api',
      { iosBackgroundMode: false, androidForegroundService: false, androidPermissions: [] },
    ]);
  });

  it('asks iOS for no microphone and no background audio', () => {
    const plist = config._internal.modResults.ios.infoPlist;
    expect(plist.NSMicrophoneUsageDescription).toBeUndefined();
    expect(plist.UIBackgroundModes ?? []).not.toContain('audio');
  });

  it('asks Android for no recording, audio-settings or foreground-service permission', () => {
    const manifest = config._internal.modResults.android.manifest.manifest;
    const permissions = (manifest['uses-permission'] ?? []).map((entry) => entry.$['android:name']);
    expect(permissions).not.toContain('android.permission.RECORD_AUDIO');
    expect(permissions).not.toContain('android.permission.MODIFY_AUDIO_SETTINGS');
    expect(permissions.filter((name) => name.includes('FOREGROUND_SERVICE'))).toEqual([]);
    const services = manifest.application.flatMap((app) => app.service ?? []).map((entry) => entry.$['android:name']);
    expect(services.filter((name) => name.includes('audioapi'))).toEqual([]);
  });

  it('relies on a library manifest that declares no permission of its own', () => {
    const manifest = readFileSync(resolve(appRoot, 'node_modules/react-native-audio-api/android/src/main/AndroidManifest.xml'), 'utf8');
    expect(manifest).not.toMatch(/uses-permission|<service/);
  });
});
