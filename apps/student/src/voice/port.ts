import type { TurnResult } from '../session/sessionApi';

// The one way the screens reach speech (#43, R8). A live adapter sits behind it once the speech
// vendor and the turn transport are settled (OQ-01); until then the only implementation is the
// scripted fake, in tests and in an explicit demo build. Everything an implementation holds stays in
// app memory: it never logs, stores or sends audio or words anywhere but the session service.

// `unknown`: not asked yet. `unusable`: no microphone, or one that another app holds.
export type MicrophoneAccess = 'granted' | 'denied' | 'unusable' | 'unknown';

// Reply audio, opaque to the screens: only the adapter that made it can play it.
declare const replyAudio: unique symbol;
export type VoiceReplyAudio = { readonly [replyAudio]: true };

// One spoken turn: listen, send what was heard, and get the reply.
export type VoiceTurnResult =
  | Exclude<TurnResult, { kind: 'reply' }>
  | {
      kind: 'reply';
      // What the student was heard to say.
      heard: string;
      reply: string;
      state: string;
      remainingMs: number;
      // The safeguards warned about what was said (#33); the session carries on.
      warning: boolean;
      // Undefined when the reply can't be spoken (R5): the screen shows it as text.
      audio: VoiceReplyAudio | undefined;
    }
  // Voice or transcription dropped while the conversation in app memory is still intact (#44, REC-1).
  | { kind: 'interrupted' }
  // Stopped before anything was sent.
  | { kind: 'cancelled' };

export type TurnOptions = {
  // Aborting before `onSent` cancels the turn. After it, the turn still resolves with the reply, so a
  // switch to text never drops a turn the client already has.
  signal: AbortSignal;
  // Called once, when what the student said leaves the device.
  onSent(): void;
};

export interface VoicePort {
  // A demo build's scripted adapter: the screen says so (ui.md "Voice demo").
  readonly demo: boolean;
  // Whether voice can run right now.
  checkConnection(): Promise<'ready' | 'unavailable'>;
  // The microphone permission as it stands, without asking.
  checkMicrophone(): Promise<MicrophoneAccess>;
  // Asks for the microphone; may show the device's prompt. "Retry microphone permission" asks again.
  requestMicrophone(): Promise<MicrophoneAccess>;
  takeTurn(state: string, options: TurnOptions): Promise<VoiceTurnResult>;
  // Plays a reply. Aborting stops it at once and resolves `unavailable`.
  speak(audio: VoiceReplyAudio, options: { signal: AbortSignal }): Promise<'spoken' | 'unavailable'>;
  // Mutes capture only; playback carries on.
  setMuted(muted: boolean): void;
  // Stops capture and playback now.
  release(): void;
}
