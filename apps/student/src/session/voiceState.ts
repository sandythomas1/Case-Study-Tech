import type { Online } from '../preparation/startGate';
import type { MicrophoneAccess } from '../voice/port';
import { sessionCopy } from './copy';

// The pure rules behind the voice check and the voice session (#43, ui.md "Voice check states" and
// "Voice session states"), kept apart from the screens so each rule is tested on its own.

const copy = sessionCopy.voice;

export type ConnectionCheck = 'checking' | 'ready' | 'unavailable';
// `not-asked`: the microphone hasn't been looked at yet. `prompting`: the device is asking.
export type MicrophoneCheck = 'not-asked' | 'prompting' | MicrophoneAccess;

export type CheckInput = Readonly<{
  online: Online;
  connection: ConnectionCheck;
  microphone: MicrophoneCheck;
  // How many times the student pressed "Retry microphone permission".
  retries: number;
}>;

// `unreachable`: the device is online but voice can't run right now.
export type VoiceCheckState =
  | 'checking'
  | 'prompting'
  | 'ready'
  | 'offline'
  | 'unreachable'
  | 'denied'
  | 'denied-again'
  | 'unusable';

// Where the voice check stands. A denied or unusable microphone is final until the student retries:
// voice never starts after it (SES-6). Offline asks for nothing (SES-3).
export function voiceCheckState({ online, connection, microphone, retries }: CheckInput): VoiceCheckState {
  if (microphone === 'denied') return retries > 0 ? 'denied-again' : 'denied';
  if (microphone === 'unusable') return 'unusable';
  if (online === false) return 'offline';
  if (connection === 'unavailable') return 'unreachable';
  if (online === true && connection === 'ready' && microphone === 'granted') return 'ready';
  if (microphone === 'prompting') return 'prompting';
  return 'checking';
}

// The words on the voice check's two status rows.
export function checkRows(state: VoiceCheckState, connectionCheck: ConnectionCheck, microphone: MicrophoneCheck) {
  const { connection: words, microphone: mic } = copy.check;
  let connection: string = words.checking;
  if (state === 'offline') connection = words.offline;
  else if (state === 'unreachable') connection = words.unreachable;
  else if (connectionCheck === 'ready') connection = words.ready;
  let microphoneWords: string = mic.checking;
  if (microphone === 'granted') microphoneWords = mic.ready;
  else if (state === 'prompting') microphoneWords = mic.prompting;
  else if (state === 'offline' || state === 'unreachable') microphoneWords = mic.notChecked;
  return {
    connection: { words: connection, ready: connection === words.ready },
    microphone: { words: microphoneWords, ready: microphone === 'granted' },
  };
}

// The status pill. `first`: the student's turn before anyone has spoken.
export type PillState = 'first' | 'listening' | 'replying' | 'speaking' | 'muted';

export function voicePill({ sending, speaking, muted, anyTurns }: { sending: boolean; speaking: boolean; muted: boolean; anyTurns: boolean }): PillState {
  // Muting while the client speaks keeps the pill; the label on the button changes.
  if (speaking) return 'speaking';
  if (sending) return 'replying';
  if (muted) return 'muted';
  return anyTurns ? 'listening' : 'first';
}

export function pillWords(pill: PillState, name: string): string {
  switch (pill) {
    case 'first':
    case 'listening':
      return copy.pill.listening;
    case 'replying':
      return sessionCopy.thread.replying(name);
    case 'speaking':
      return copy.pill.speaking(name);
    case 'muted':
      return copy.pill.muted;
  }
}

// One moment of the voice session, as the announcer sees it. `textReply` is the latest reply shown
// as text (R5); its id changes with each one.
export type VoiceMoment = Readonly<{ pill: PillState; textReply?: Readonly<{ id: number; text: string }> }>;

const studentsTurn = (pill: PillState) => pill === 'first' || pill === 'listening' || pill === 'muted';
const turnWords = (pill: PillState) => (pill === 'muted' ? copy.announce.muted : copy.announce.listening);

// What to say, in order, going from `previous` to `next` (ui.md "Announced"). Only real turn changes:
// the start of the student's turn, a mute change on it, and a reply shown as text. Never on a timer,
// never while the client's voice plays, and never "speaking" or "replying" (D-16).
export function voiceAnnouncement(previous: VoiceMoment | undefined, next: VoiceMoment, name: string): string[] {
  if (!studentsTurn(next.pill)) return [];
  if (previous === undefined) return next.pill === 'first' ? [sessionCopy.thread.ready(name)] : [];
  const reply = next.textReply;
  if (reply && reply.id !== previous.textReply?.id) return [sessionCopy.thread.announce(name, reply.text), turnWords(next.pill)];
  if (previous.pill === next.pill) return [];
  // The client's turn ended, or the student muted or unmuted on their own turn.
  if (previous.pill === 'speaking' || previous.pill === 'muted' || next.pill === 'muted') return [turnWords(next.pill)];
  return [];
}
