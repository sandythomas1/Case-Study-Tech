import { session } from '../auth/runtime';
import { sendVoiceTurn } from './voiceTurnApi';
import { createBrowserVoice } from './liveVoice';
import type { VoicePort } from './port';

// The app's voice adapter, or null when the build or device has none (#43, R8, S7; Issue 219).
// - A local or test export made with EXPO_PUBLIC_VOICE_DEMO=granted or =denied gets the scripted demo.
//   The flag is inlined at build time, so without it the require below is dropped and no demo or fake
//   code ships. Deploy builds never set it.
// - Otherwise a browser that can capture audio gets the live adapter (Google speech, one request per
//   turn: OQ-01). Native builds have none yet (Issue 177), so "Start voice practice" says voice isn't
//   available and offers text.
export const voicePort: VoicePort | null =
  process.env.EXPO_PUBLIC_VOICE_DEMO === 'granted' || process.env.EXPO_PUBLIC_VOICE_DEMO === 'denied'
    ? // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('./demo').createDemoVoice(process.env.EXPO_PUBLIC_VOICE_DEMO)
    : createBrowserVoice((state, audio) => sendVoiceTurn(session, state, audio));
