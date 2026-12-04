import type { VoicePort } from './port';

// The app's voice adapter, or null when the build has none (#43, R8, S7). There is no live adapter
// until OQ-01 is settled, so a default build gets null and "Start voice practice" says voice isn't
// available yet. Only a local or test export made with EXPO_PUBLIC_VOICE_DEMO=granted or =denied gets
// the scripted demo. The flag is inlined at build time, so without it the require below is dropped
// and no demo or fake code ships. Deploy builds never set it.
export const voicePort: VoicePort | null =
  process.env.EXPO_PUBLIC_VOICE_DEMO === 'granted' || process.env.EXPO_PUBLIC_VOICE_DEMO === 'denied'
    ? // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('./demo').createDemoVoice(process.env.EXPO_PUBLIC_VOICE_DEMO)
    : null;
