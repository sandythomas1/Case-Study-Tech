import { session } from '../auth/runtime';
import { sendTurn } from '../session/sessionApi';
import { createFakeVoice } from './fakeVoice';
import type { VoicePort } from './port';

// The voice demo build (#43, S7): the scripted adapter on timers, reachable only through runtime.ts
// in a build made with EXPO_PUBLIC_VOICE_DEMO. It "hears" fixed synthetic student lines, sends them
// to the session service as text turns, and "plays" silence for about as long as each reply would
// take to say. No microphone, no speaker, no audio. The screen labels it a demo, never a session.

// Synthetic lines written for the demo. They are never anyone's real words.
const studentLines = [
  'Hi, thanks for coming in today. What would you like to talk about?',
  'That sounds like a lot to carry. Can you tell me more about how school has been?',
  "It makes sense that you'd feel worn out with all of that going on.",
  'What would feel like a manageable first step this week?',
] as const;

const LISTEN_MS = 4000;

// About as long as the reply would take to say aloud, within a few seconds either way.
const speakMs = (characters: number) => Math.min(8000, 1500 + characters * 40);

export function createDemoVoice(microphone: 'granted' | 'denied'): VoicePort {
  return createFakeVoice({
    demo: true,
    connection: 'ready',
    requests: [microphone],
    turns: studentLines.map((heard) => ({ heard })),
    send: (state, text) => sendTurn(session, state, text),
    listenMs: LISTEN_MS,
    speakMs,
  });
}
