import type { TurnResult } from '../session/sessionApi';
import type { MicrophoneAccess, TurnOptions, VoicePort, VoiceReplyAudio, VoiceTurnResult } from './port';

// A scripted voice adapter (#43, R8): the only VoicePort in this slice. Tests drive it directly, and
// the demo build (demo.ts) runs it on timers. It never touches a microphone, a speaker, storage or
// the console; it keeps its call names (never their content) so tests can check what a screen asked.

// One student line: what the adapter "hears", whether the reply can be spoken, or a scripted
// failure (`interrupted` keeps the conversation intact; `lost` drops it). `unavailable` gives no
// reply audio; `fails` gives audio that won't play (R5 either way).
export type FakeTurn = Readonly<{
  heard: string;
  synthesis?: 'ok' | 'unavailable' | 'fails';
  outcome?: 'interrupted' | 'lost';
}>;

export type FakeVoiceScript = Readonly<{
  demo?: boolean;
  connection?: 'ready' | 'unavailable';
  // What checkMicrophone says before any request. Default: not asked yet.
  microphone?: MicrophoneAccess;
  // What each requestMicrophone answers, in order; the last one repeats. Default: granted.
  requests?: readonly MicrophoneAccess[];
  // The student's lines in order. Once they run out, the fake listens until it is stopped.
  turns?: readonly FakeTurn[];
  // Sends a heard line to the client, as the live adapter's transport will.
  send(state: string, text: string): Promise<TurnResult>;
  // How long the student speaks before a line is sent. Leave out to send only on `hear()`.
  listenMs?: number;
  // How long a reply of this many characters plays. Leave out to finish only on `finishSpeaking()`.
  speakMs?(characters: number): number;
}>;

export type FakeVoiceCall =
  | 'checkConnection'
  | 'checkMicrophone'
  | 'requestMicrophone'
  | 'takeTurn'
  | 'speak'
  | 'setMuted'
  | 'release';

export type FakeVoice = VoicePort & {
  readonly calls: readonly FakeVoiceCall[];
  readonly muted: boolean;
  readonly releases: number;
  // A turn is waiting for the student to speak.
  readonly listening: boolean;
  // A reply is playing.
  readonly speaking: boolean;
  // The student finishes saying the next line (manual listening).
  hear(): void;
  // The reply that is playing finishes (manual playback).
  finishSpeaking(): void;
};

type Wait = { done: Promise<'finished' | 'stopped'>; finish(): void; stop(): void };

// Waits until `finish`, `stop`, an abort, or `ms` (when given and `ready()` holds then).
function wait(signal: AbortSignal, ms: number | undefined, ready: () => boolean = () => true): Wait {
  let settle: (outcome: 'finished' | 'stopped') => void = () => undefined;
  const done = new Promise<'finished' | 'stopped'>((resolve) => {
    settle = resolve;
  });
  let open = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const close = (outcome: 'finished' | 'stopped') => {
    if (!open) return;
    open = false;
    if (timer !== undefined) clearTimeout(timer);
    signal.removeEventListener('abort', stop);
    settle(outcome);
  };
  const stop = () => close('stopped');
  const finish = () => close('finished');
  const arm = () => {
    if (ms !== undefined) timer = setTimeout(() => (ready() ? finish() : arm()), ms);
  };
  signal.addEventListener('abort', stop);
  arm();
  return { done, finish, stop };
}

const cancelled: VoiceTurnResult = { kind: 'cancelled' };

export function createFakeVoice(script: FakeVoiceScript): FakeVoice {
  const calls: FakeVoiceCall[] = [];
  const requests = script.requests ?? ['granted'];
  const turns = script.turns ?? [];
  let requested = 0;
  let microphone: MicrophoneAccess = script.microphone ?? 'unknown';
  let nextLine = 0;
  let muted = false;
  let releases = 0;
  let listen: Wait | undefined;
  let playback: Wait | undefined;
  // How long each reply is, by its audio, so playback can last that long. Never the words.
  const replyLengths = new WeakMap<object, { characters: number; plays: boolean }>();

  function audioFor(reply: string, synthesis: FakeTurn['synthesis']): VoiceReplyAudio | undefined {
    if (synthesis === 'unavailable') return undefined;
    const audio = Object.freeze({});
    replyLengths.set(audio, { characters: reply.length, plays: synthesis !== 'fails' });
    return audio as unknown as VoiceReplyAudio;
  }

  async function takeTurn(state: string, { signal, onSent }: TurnOptions): Promise<VoiceTurnResult> {
    calls.push('takeTurn');
    if (signal.aborted) return cancelled;
    const line = turns[nextLine];
    const waiting = wait(signal, line === undefined ? undefined : script.listenMs, () => !muted);
    listen = waiting;
    const outcome = await waiting.done;
    if (listen === waiting) listen = undefined;
    if (outcome === 'stopped' || line === undefined) return cancelled;
    nextLine += 1;
    if (line.outcome === 'interrupted') return { kind: 'interrupted' };
    if (line.outcome === 'lost') return { kind: 'lost' };
    onSent();
    const result = await script.send(state, line.heard);
    if (result.kind !== 'reply') return result;
    return { ...result, heard: line.heard, audio: audioFor(result.reply, line.synthesis) };
  }

  async function speak(audio: VoiceReplyAudio, { signal }: { signal: AbortSignal }): Promise<'spoken' | 'unavailable'> {
    calls.push('speak');
    const reply = replyLengths.get(audio);
    if (!reply?.plays || signal.aborted) return 'unavailable';
    const playing = wait(signal, script.speakMs?.(reply.characters));
    playback = playing;
    const outcome = await playing.done;
    if (playback === playing) playback = undefined;
    return outcome === 'finished' ? 'spoken' : 'unavailable';
  }

  return {
    demo: script.demo ?? false,
    get calls() {
      return calls;
    },
    get muted() {
      return muted;
    },
    get releases() {
      return releases;
    },
    get listening() {
      return listen !== undefined;
    },
    get speaking() {
      return playback !== undefined;
    },
    async checkConnection() {
      calls.push('checkConnection');
      return script.connection ?? 'ready';
    },
    async checkMicrophone() {
      calls.push('checkMicrophone');
      return microphone;
    },
    async requestMicrophone() {
      calls.push('requestMicrophone');
      microphone = requests[Math.min(requested, requests.length - 1)] ?? 'granted';
      requested += 1;
      return microphone;
    },
    takeTurn,
    speak,
    setMuted(next: boolean) {
      calls.push('setMuted');
      muted = next;
    },
    release() {
      calls.push('release');
      releases += 1;
      listen?.stop();
      playback?.stop();
    },
    hear() {
      if (!muted && turns[nextLine] !== undefined) listen?.finish();
    },
    finishSpeaking() {
      playback?.finish();
    },
  };
}
