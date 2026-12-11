import type { TurnResult } from '../src/session/sessionApi';
import { createFakeVoice, type FakeVoiceScript } from '../src/voice/fakeVoice';
import type { VoiceTurnResult } from '../src/voice/port';

// The scripted voice adapter (#43, R8): what tests and the demo build stand on until a live adapter.

const reply = (text: string, n: number): TurnResult => ({ kind: 'reply', reply: text, state: `state-${n}`, remainingMs: 500000, warning: false });

function fake(overrides: Partial<FakeVoiceScript> = {}) {
  const send = jest.fn<Promise<TurnResult>, [string, string]>(async () => reply('Mostly tired.', 1));
  const voice = createFakeVoice({ turns: [{ heard: 'How are you feeling?' }], send, ...overrides });
  return { voice, send: (overrides.send as typeof send | undefined) ?? send };
}

// Lets pending promise callbacks run.
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function turn(voice: ReturnType<typeof fake>['voice'], state = 'state-0') {
  const controller = new AbortController();
  const onSent = jest.fn();
  let settled: VoiceTurnResult | undefined;
  const result = voice.takeTurn(state, { signal: controller.signal, onSent }).then((value) => (settled = value));
  return { controller, onSent, result, settled: () => settled };
}

afterEach(() => jest.useRealTimers());

describe('the fake voice adapter', () => {
  it('is not a demo unless its script says so', () => {
    expect(fake().voice.demo).toBe(false);
    expect(fake({ demo: true }).voice.demo).toBe(true);
  });

  it('answers the connection and microphone checks from its script', async () => {
    const { voice } = fake({ connection: 'unavailable', microphone: 'denied' });
    expect(await voice.checkConnection()).toBe('unavailable');
    expect(await voice.checkMicrophone()).toBe('denied');
    expect(voice.calls).toEqual(['checkConnection', 'checkMicrophone']);
  });

  it('is ready with the microphone not asked yet by default', async () => {
    const { voice } = fake();
    expect(await voice.checkConnection()).toBe('ready');
    expect(await voice.checkMicrophone()).toBe('unknown');
  });

  it('answers each microphone request in order, repeats the last, and remembers the answer', async () => {
    const { voice } = fake({ requests: ['denied', 'granted'] });
    expect(await voice.requestMicrophone()).toBe('denied');
    expect(await voice.checkMicrophone()).toBe('denied');
    expect(await voice.requestMicrophone()).toBe('granted');
    expect(await voice.requestMicrophone()).toBe('granted');
    expect(await voice.checkMicrophone()).toBe('granted');
  });

  it('sends the heard line with the state once the student finishes, and returns it with the reply', async () => {
    const { voice, send } = fake();
    const spoken = turn(voice);
    await flush();
    expect(voice.listening).toBe(true);
    expect(send).not.toHaveBeenCalled();
    voice.hear();
    const result = await spoken.result;
    expect(spoken.onSent).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith('state-0', 'How are you feeling?');
    expect(result).toMatchObject({ kind: 'reply', heard: 'How are you feeling?', reply: 'Mostly tired.', state: 'state-1' });
    expect(result.kind === 'reply' && result.audio).toBeTruthy();
    expect(voice.listening).toBe(false);
  });

  it('passes a failed turn through as it came', async () => {
    const { voice } = fake({ send: async () => ({ kind: 'retryable' }) });
    const spoken = turn(voice);
    voice.hear();
    expect(await spoken.result).toEqual({ kind: 'retryable' });
  });

  it('cancels a turn aborted before it was sent, and sends nothing', async () => {
    const { voice, send } = fake();
    const spoken = turn(voice);
    await flush();
    spoken.controller.abort();
    expect(await spoken.result).toEqual({ kind: 'cancelled' });
    expect(spoken.onSent).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    // The line was never said, so the next turn says it.
    const next = turn(voice);
    voice.hear();
    expect(await next.result).toMatchObject({ heard: 'How are you feeling?' });
  });

  it('cancels at once when the signal is already aborted', async () => {
    const { voice } = fake();
    const controller = new AbortController();
    controller.abort();
    expect(await voice.takeTurn('state-0', { signal: controller.signal, onSent: jest.fn() })).toEqual({ kind: 'cancelled' });
  });

  it('keeps a turn aborted after it was sent: the reply still comes back', async () => {
    let answer: (value: TurnResult) => void = () => undefined;
    const { voice } = fake({ send: () => new Promise<TurnResult>((resolve) => (answer = resolve)) });
    const spoken = turn(voice);
    voice.hear();
    await flush();
    expect(spoken.onSent).toHaveBeenCalled();
    spoken.controller.abort();
    voice.release();
    answer(reply('Still here.', 2));
    expect(await spoken.result).toMatchObject({ kind: 'reply', reply: 'Still here.', heard: 'How are you feeling?' });
  });

  it('listens until stopped once its lines run out', async () => {
    const { voice, send } = fake({ turns: [] });
    const spoken = turn(voice);
    voice.hear();
    await flush();
    expect(spoken.settled()).toBeUndefined();
    voice.release();
    expect(await spoken.result).toEqual({ kind: 'cancelled' });
    expect(send).not.toHaveBeenCalled();
  });

  it('speaks reply audio until it finishes', async () => {
    const { voice } = fake();
    const spoken = turn(voice);
    voice.hear();
    const result = await spoken.result;
    if (result.kind !== 'reply' || !result.audio) throw new Error('Expected reply audio');
    const playing = voice.speak(result.audio, { signal: new AbortController().signal });
    await flush();
    expect(voice.speaking).toBe(true);
    voice.finishSpeaking();
    expect(await playing).toBe('spoken');
    expect(voice.speaking).toBe(false);
  });

  it('stops speaking at once when aborted or released', async () => {
    const { voice } = fake({ turns: [{ heard: 'One' }, { heard: 'Two' }] });
    const first = turn(voice);
    voice.hear();
    const one = await first.result;
    const controller = new AbortController();
    if (one.kind !== 'reply' || !one.audio) throw new Error('Expected reply audio');
    const aborted = voice.speak(one.audio, { signal: controller.signal });
    controller.abort();
    expect(await aborted).toBe('unavailable');
    const released = voice.speak(one.audio, { signal: new AbortController().signal });
    voice.release();
    expect(await released).toBe('unavailable');
  });

  it.each([
    ['gives no audio', 'unavailable'],
    ['gives audio that will not play', 'fails'],
  ] as const)('can be scripted so a reply cannot be spoken: it %s', async (_label, synthesis) => {
    const { voice } = fake({ turns: [{ heard: 'Hello', synthesis }] });
    const spoken = turn(voice);
    voice.hear();
    const result = await spoken.result;
    if (result.kind !== 'reply') throw new Error('Expected a reply');
    if (synthesis === 'unavailable') expect(result.audio).toBeUndefined();
    else expect(await voice.speak(result.audio!, { signal: new AbortController().signal })).toBe('unavailable');
  });

  it('hears nothing while muted, and listens again once unmuted', async () => {
    const { voice, send } = fake();
    voice.setMuted(true);
    expect(voice.muted).toBe(true);
    const spoken = turn(voice);
    voice.hear();
    await flush();
    expect(send).not.toHaveBeenCalled();
    voice.setMuted(false);
    voice.hear();
    expect(await spoken.result).toMatchObject({ kind: 'reply' });
  });

  it('counts each release and stops a listen', async () => {
    const { voice } = fake();
    const spoken = turn(voice);
    voice.release();
    expect(await spoken.result).toEqual({ kind: 'cancelled' });
    expect(voice.releases).toBe(1);
    expect(voice.calls).toEqual(['takeTurn', 'release']);
  });

  it('runs on timers when its script gives them, waiting while muted', async () => {
    jest.useFakeTimers();
    const { voice, send } = fake({ listenMs: 1000, speakMs: (characters) => characters * 10 });
    voice.setMuted(true);
    const spoken = turn(voice);
    await jest.advanceTimersByTimeAsync(1500);
    expect(send).not.toHaveBeenCalled();
    voice.setMuted(false);
    await jest.advanceTimersByTimeAsync(1000);
    const result = await spoken.result;
    if (result.kind !== 'reply' || !result.audio) throw new Error('Expected reply audio');
    const playing = voice.speak(result.audio, { signal: new AbortController().signal });
    await jest.advanceTimersByTimeAsync('Mostly tired.'.length * 10);
    expect(await playing).toBe('spoken');
  });

  it.each(['interrupted', 'lost'] as const)('returns a scripted %s outcome without calling send or onSent', async (outcome) => {
    const { voice, send } = fake({ turns: [{ heard: 'Dropped line', outcome }] });
    const spoken = turn(voice);
    voice.hear();
    expect(await spoken.result).toEqual({ kind: outcome });
    expect(spoken.onSent).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });
});
