import { act, fireEvent, renderRouter, screen, waitFor, within } from 'expo-router/testing-library';
import { AccessibilityInfo, AppState, ScrollView, type AppStateStatus } from 'react-native';
import { sessionCopy } from '../src/session/copy';
import { clearStartRequest, setStartRequest, type StartRequest } from '../src/session/startRequest';
import { pillWords, voiceAnnouncement, voicePill, type VoiceMoment } from '../src/session/voiceState';
import { ApiError } from '../src/auth/transport';
import { createFakeVoice, type FakeTurn, type FakeVoice } from '../src/voice/fakeVoice';
import { callsTo, resetSession, respond, signInForTest, testApi } from './support/auth';
import { resetConnectivity, setOnline } from './support/connectivity';
import { libraryItems } from './support/scenarios';

// The voice session (rows 10–11, R3–R5, R7; S3, S4, S5) on the scripted adapter. The adapter's turns
// go through the real session API client, so the conversation is the same one text mode uses.

jest.mock('../src/auth/runtime', () => ({ session: jest.requireActual('./support/auth').testSession }));
jest.mock('@react-native-google-signin/google-signin', () => jest.requireActual('./support/auth').googleSignInMock);
jest.mock('../src/preparation/connectivity', () => jest.requireActual('./support/connectivity').mockedConnectivity());

let mockVoicePort: FakeVoice | null = null;
jest.mock('../src/voice/runtime', () => ({
  get voicePort() {
    return mockVoicePort;
  },
}));

const copy = sessionCopy.voice;
const [routine] = libraryItems;
const name = routine.client_name;
const request: StartRequest = { scenarioId: routine.id, format: 'voice', optedIn: false, clientName: name, avatarTone: 'sage' };

const started = (remaining = 600000) => ({ session_id: 'test-session-id', state: 'state-0', time_limit_ms: 600000, remaining_ms: remaining });

// Turn replies, in order; a function answers later, when the test settles it.
let replies: (unknown | (() => Promise<unknown>))[] = [];
// The answers to each end, in order; the last one repeats.
let ends: unknown[] = [];
const reply = (text: string, n: number, remaining = 500000) => ({ reply: text, state: `state-${n}`, remaining_ms: remaining, conduct: 'none' });

function held() {
  let settle!: (value: unknown) => void;
  const promise = new Promise<unknown>((resolve) => (settle = resolve));
  return { answer: () => promise, settle };
}

function voice(turns: FakeTurn[], demo = false) {
  const { session } = jest.requireMock('../src/auth/runtime') as typeof import('../src/auth/runtime');
  const { sendTurn } = jest.requireActual('../src/session/sessionApi') as typeof import('../src/session/sessionApi');
  mockVoicePort = createFakeVoice({ demo, microphone: 'granted', turns, send: (state, text) => sendTurn(session, state, text) });
  return mockVoicePort;
}

async function openVoiceSession(turns: FakeTurn[] = [{ heard: 'What brings you in?' }, { heard: 'Tell me more.' }], { remaining = 600000, demo = false } = {}) {
  const port = voice(turns, demo);
  testApi.mockImplementation(async (path) => {
    if (path === '/v1/sessions') return started(remaining);
    if (path === '/v1/sessions/end') {
      const next = ends.length > 1 ? ends.shift() : ends[0];
      if (next instanceof Error) throw next;
      return next ?? { outcome: 'unscored', reason: 'grading_unavailable', ended_by: 'student' };
    }
    if (path === '/v1/sessions/turns') {
      const next = replies.shift();
      if (typeof next === 'function') return (next as () => Promise<unknown>)();
      if (next instanceof Error) throw next;
      return next;
    }
    return respond(path);
  });
  await signInForTest('approved');
  setStartRequest(request);
  await renderRouter('./src/app', { initialUrl: '/library/session' });
  await fireEvent.press(await screen.findByRole('button', { name: copy.check.begin }));
  await waitFor(() => expect(port.listening).toBe(true));
  return port;
}

const pill = () => screen.getByTestId('voice-pill');
const useText = () => screen.getByRole('button', { name: copy.useText });
const endButtons = () => screen.getAllByRole('button', { name: sessionCopy.end.label });
const turnBodies = () => callsTo('/v1/sessions/turns').map(([, , body]) => body);

function spyOnAnnouncements() {
  return jest.spyOn(AccessibilityInfo, 'announceForAccessibilityWithOptions').mockClear().mockImplementation(() => undefined);
}
const said = (spy: ReturnType<typeof spyOnAnnouncements>) => spy.mock.calls.map(([message]) => message);

// The controls S3 needs in every voice-session state.
function expectWayOut() {
  expect(screen.getByRole('timer')).toBeVisible();
  expect(endButtons().length).toBeGreaterThanOrEqual(1);
  expect(useText()).toBeEnabled();
}

async function hear(port: FakeVoice) {
  await act(async () => port.hear());
}

async function finishSpeaking(port: FakeVoice) {
  await act(async () => port.finishSpeaking());
}

beforeEach(async () => {
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = 'test-web-client-id';
  resetConnectivity(true);
  clearStartRequest();
  await resetSession();
  replies = [];
  ends = [];
  mockVoicePort = null;
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('the pill and the announcer, as rules (S5)', () => {
  const moment = (pillState: VoiceMoment['pill'], textReply?: VoiceMoment['textReply']): VoiceMoment => ({ pill: pillState, textReply });

  it('derives the pill from the turn and the view', () => {
    expect(voicePill({ sending: false, speaking: false, muted: false, anyTurns: false })).toBe('first');
    expect(voicePill({ sending: false, speaking: false, muted: false, anyTurns: true })).toBe('listening');
    expect(voicePill({ sending: true, speaking: false, muted: true, anyTurns: true })).toBe('replying');
    expect(voicePill({ sending: false, speaking: true, muted: true, anyTurns: true })).toBe('speaking');
    expect(voicePill({ sending: false, speaking: false, muted: true, anyTurns: true })).toBe('muted');
    expect(pillWords('speaking', name)).toBe(copy.pill.speaking(name));
    expect(pillWords('replying', name)).toBe(sessionCopy.thread.replying(name));
  });

  it.each<[string, VoiceMoment | undefined, VoiceMoment, string[]]>([
    ['arrival on the first turn', undefined, moment('first'), [sessionCopy.thread.ready(name)]],
    ['the student finishing a turn', moment('listening'), moment('replying'), []],
    ['the client starting to speak', moment('replying'), moment('speaking'), []],
    ['the client’s turn ending', moment('speaking'), moment('listening'), [copy.announce.listening]],
    ['the client’s turn ending while muted', moment('speaking'), moment('muted'), [copy.announce.muted]],
    ['muting on the student’s turn', moment('listening'), moment('muted'), [copy.announce.muted]],
    ['unmuting on the student’s turn', moment('muted'), moment('listening'), [copy.announce.listening]],
    ['muting before anyone spoke', moment('first'), moment('muted'), [copy.announce.muted]],
    ['a failed turn', moment('replying'), moment('listening'), []],
    ['nothing changing', moment('listening'), moment('listening'), []],
    [
      'a reply shown as text',
      moment('replying'),
      moment('listening', { id: 1, text: 'I’m fine.' }),
      [sessionCopy.thread.announce(name, 'I’m fine.'), copy.announce.listening],
    ],
    ['the same text reply again', moment('listening', { id: 1, text: 'x' }), moment('listening', { id: 1, text: 'x' }), []],
  ])('on %s says %p', (_label, before, after, messages) => {
    expect(voiceAnnouncement(before, after, name)).toEqual(messages);
  });

  it('never says "speaking" or "replying"', () => {
    const pills: VoiceMoment['pill'][] = ['first', 'listening', 'replying', 'speaking', 'muted'];
    for (const before of pills)
      for (const after of pills)
        for (const message of voiceAnnouncement(moment(before), moment(after), name)) expect(message).not.toMatch(/speaking|replying/);
  });
});

describe('the voice session screen (S3)', () => {
  it('shows the client, the pill, the timer, End session and "Use text instead", and listens', async () => {
    const announce = spyOnAnnouncements();
    const port = await openVoiceSession();
    expect(screen.getByRole('heading', { name })).toBeVisible();
    expect(pill()).toHaveTextContent(copy.pill.listening);
    expect(screen.getByText(sessionCopy.thread.ready(name))).toBeVisible();
    expect(screen.getByRole('button', { name: copy.mute })).toBeVisible();
    expect(endButtons()).toHaveLength(2);
    expectWayOut();
    // The avatar and rings are hidden from assistive technology.
    expect(screen.queryByTestId('voice-rings')).toBeNull();
    expect(screen.getByTestId('voice-rings', { includeHiddenElements: true })).toBeTruthy();
    expect(said(announce)).toEqual([sessionCopy.thread.ready(name)]);
    expect(port.calls).toContain('takeTurn');
    // No demo notice outside a demo build, and nothing that suggests recording or scoring.
    expect(screen.queryByText(copy.demo.title)).toBeNull();
    expect(screen.queryByText(/score|rating|hint|record/i)).toBeNull();
  });

  it('takes a turn: replying, then the client speaking, then the student’s turn again', async () => {
    const turn = held();
    replies = [turn.answer];
    const announce = spyOnAnnouncements();
    const port = await openVoiceSession();
    announce.mockClear();
    await hear(port);
    expect(pill()).toHaveTextContent(sessionCopy.thread.replying(name));
    expectWayOut();
    endButtons().forEach((button) => expect(button).toBeDisabled());
    expect(turnBodies()).toEqual([{ state: 'state-0', text: 'What brings you in?' }]);

    await act(async () => turn.settle(reply('School has been a lot.', 1)));
    await waitFor(() => expect(pill()).toHaveTextContent(copy.pill.speaking(name)));
    expectWayOut();
    expect(port.speaking).toBe(true);
    expect(port.listening).toBe(false);
    expect(screen.getByTestId('voice-rings-moving', { includeHiddenElements: true })).toBeTruthy();
    // The reply is heard, not shown.
    expect(screen.queryByText('School has been a lot.')).toBeNull();
    expect(said(announce)).toEqual([]);

    await finishSpeaking(port);
    await waitFor(() => expect(port.listening).toBe(true));
    expect(pill()).toHaveTextContent(copy.pill.listening);
    expect(screen.queryByText(sessionCopy.thread.ready(name))).toBeNull();
    expect(said(announce)).toEqual([copy.announce.listening]);
  });

  it('keeps the rings still under reduced motion', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    replies = [reply('Okay.', 1)];
    const port = await openVoiceSession();
    await hear(port);
    await waitFor(() => expect(pill()).toHaveTextContent(copy.pill.speaking(name)));
    expect(screen.getByTestId('voice-rings-still', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.queryByTestId('voice-rings-moving', { includeHiddenElements: true })).toBeNull();
  });

  it('shows the demo notice in a demo build', async () => {
    await openVoiceSession(undefined, { demo: true });
    expect(screen.getByText(copy.demo.title)).toBeVisible();
    expect(screen.getByText(copy.demo.body(name), { exact: false })).toBeVisible();
  });

  it.each([
    ['retryable', () => new TypeError('Network request failed')],
    ['rejected', () => new (jest.requireActual('../src/auth/transport') as typeof import('../src/auth/transport')).ApiError(400)],
  ])('shows the voice turn-failed banner after a %s spoken turn and listens again (F2)', async (_kind, failure) => {
    replies = [failure(), reply('Okay.', 1)];
    const port = await openVoiceSession();
    await hear(port);
    expect(await screen.findByText(copy.turnFailed.title, { exact: false })).toBeVisible();
    expect(screen.getByText(copy.turnFailed.body, { exact: false })).toBeVisible();
    // Text mode's words for a failed message aren't used in voice.
    expect(screen.queryByText(sessionCopy.turnFailed.title, { exact: false })).toBeNull();
    expect(screen.queryByText(sessionCopy.turnFailed.body, { exact: false })).toBeNull();
    await waitFor(() => expect(port.listening).toBe(true));
    expect(pill()).toHaveTextContent(copy.pill.listening);
    expectWayOut();
  });
});

describe('mute (R7, D-24)', () => {
  it('starts unmuted, as its button says, after a session that ended muted', async () => {
    const port = voice([]);
    port.setMuted(true);
    testApi.mockImplementation(async (path) => (path === '/v1/sessions' ? started() : respond(path)));
    await signInForTest('approved');
    setStartRequest(request);
    await renderRouter('./src/app', { initialUrl: '/library/session' });
    await fireEvent.press(await screen.findByRole('button', { name: copy.check.begin }));
    expect(await screen.findByRole('button', { name: copy.mute })).toBeVisible();
    expect(port.muted).toBe(false);
  });

  it('changes its label with no pressed state, keeps focus, stops listening and says the change', async () => {
    const announce = spyOnAnnouncements();
    const port = await openVoiceSession();
    announce.mockClear();
    const mute = screen.getByRole('button', { name: copy.mute });
    expect(mute.props.accessibilityState ?? {}).not.toHaveProperty('selected', true);
    expect(mute.props['aria-pressed']).toBeUndefined();
    expect(mute.props.accessibilityState?.checked).toBeUndefined();

    await fireEvent.press(mute);
    const unmute = screen.getByRole('button', { name: copy.unmute });
    expect(unmute.props['aria-pressed']).toBeUndefined();
    expect(unmute.props.accessibilityState?.checked).toBeUndefined();
    expect(unmute.props.accessibilityState?.selected).toBeUndefined();
    expect(pill()).toHaveTextContent(copy.pill.muted);
    expect(port.muted).toBe(true);
    await waitFor(() => expect(port.listening).toBe(false));
    expectWayOut();
    // Nothing the student says while muted becomes a turn.
    await hear(port);
    expect(turnBodies()).toEqual([]);

    await fireEvent.press(unmute);
    expect(port.muted).toBe(false);
    await waitFor(() => expect(port.listening).toBe(true));
    expect(said(announce)).toEqual([copy.announce.muted, copy.announce.listening]);
  });

  it('keeps the pill while the client speaks, and says "Microphone muted." when their turn ends', async () => {
    replies = [reply('Okay then.', 1)];
    const announce = spyOnAnnouncements();
    const port = await openVoiceSession();
    await hear(port);
    await waitFor(() => expect(pill()).toHaveTextContent(copy.pill.speaking(name)));
    announce.mockClear();
    await fireEvent.press(screen.getByRole('button', { name: copy.mute }));
    expect(pill()).toHaveTextContent(copy.pill.speaking(name));
    expect(screen.getByRole('button', { name: copy.unmute })).toBeVisible();
    expect(said(announce)).toEqual([]);
    await finishSpeaking(port);
    await waitFor(() => expect(pill()).toHaveTextContent(copy.pill.muted));
    expect(said(announce)).toEqual([copy.announce.muted]);
    expect(port.listening).toBe(false);
  });
});

describe('a reply that can’t be spoken (S4, R5)', () => {
  it.each(['unavailable', 'fails'] as const)('shows it as text and carries on listening (synthesis %s)', async (synthesis) => {
    replies = [reply('I don’t know where to start.', 1), reply('Maybe with school.', 2)];
    const announce = spyOnAnnouncements();
    const port = await openVoiceSession([{ heard: 'What brings you in?', synthesis }, { heard: 'Take your time.' }]);
    announce.mockClear();
    await hear(port);
    expect(await screen.findByText(copy.cantHear.title(name), { exact: false })).toBeVisible();
    const card = screen.getByTestId('voice-reply');
    expect(within(card).getByText(copy.replyLabel(name))).toBeVisible();
    expect(within(card).getByText('I don’t know where to start.')).toBeVisible();
    await waitFor(() => expect(port.listening).toBe(true));
    expect(pill()).toHaveTextContent(copy.pill.listening);
    expectWayOut();
    const messages = said(announce);
    expect(messages.slice(-2)).toEqual([sessionCopy.thread.announce(name, 'I don’t know where to start.'), copy.announce.listening]);

    // A reply that is spoken again takes the banner and the card away.
    await hear(port);
    await waitFor(() => expect(port.speaking).toBe(true));
    await finishSpeaking(port);
    await waitFor(() => expect(screen.queryByText(copy.cantHear.title(name), { exact: false })).toBeNull());
    expect(screen.queryByTestId('voice-reply')).toBeNull();
  });
});

describe('a spoken turn that lands after the time is up (#255)', () => {
  const late = 'I was about to tell you something.';

  // A turn is on its way when the time runs out. Every end fails, so the conversation comes back.
  async function runOutMidTurn(answers: typeof replies, turns: FakeTurn[]) {
    jest.useFakeTimers();
    const last = held();
    replies = [...answers, last.answer];
    ends = [new TypeError('Network request failed')];
    const port = await openVoiceSession(turns, { remaining: 3000 });
    for (let turn = 0; turn < turns.length; turn += 1) {
      await waitFor(() => expect(port.listening).toBe(true));
      await hear(port);
    }
    await waitFor(() => expect(turnBodies()).toHaveLength(turns.length));
    await act(async () => {
      jest.advanceTimersByTime(3500);
    });
    return { port, land: (value: unknown) => act(async () => last.settle(value)) };
  }

  it.each(['unavailable', 'fails', 'ok'] as const)('never shows, plays or says the reply, even when the end fails (synthesis %s)', async (synthesis) => {
    const announce = spyOnAnnouncements();
    const { port, land } = await runOutMidTurn([], [{ heard: 'How are you?', synthesis }]);
    await land(reply(late, 1, 100));
    expect(await screen.findByText(sessionCopy.endFailed.title)).toBeVisible();
    expect(screen.queryByText(late)).toBeNull();
    expect(screen.queryByTestId('voice-reply')).toBeNull();
    expect(screen.queryByText(copy.cantHear.title(name), { exact: false })).toBeNull();
    expect(port.calls).not.toContain('speak');
    expect(said(announce).filter((message) => message.includes(late))).toEqual([]);
    // What the student said is still graded: the end carries the state that came with the reply.
    expect(callsTo('/v1/sessions/end').map(([, , body]) => body)).toEqual([{ state: 'state-1' }]);
  });

  it('never asks the student to say it again once they can’t', async () => {
    const { ApiError } = jest.requireActual('../src/auth/transport') as typeof import('../src/auth/transport');
    const { land } = await runOutMidTurn([new ApiError(400)], [{ heard: 'How are you?' }, { heard: 'How are you today?' }]);
    await land(Promise.reject(new TypeError('Network request failed')));
    expect(await screen.findByText(sessionCopy.endFailed.title)).toBeVisible();
    expect(screen.queryByText(copy.turnFailed.title, { exact: false })).toBeNull();
  });

  it('never asks for it at the message limit either', async () => {
    const { ApiError } = jest.requireActual('../src/auth/transport') as typeof import('../src/auth/transport');
    replies = [new ApiError(400), new ApiError(409, 'turn_limit_reached')];
    const port = await openVoiceSession();
    await hear(port);
    expect(await screen.findByText(copy.turnFailed.title, { exact: false })).toBeVisible();
    await waitFor(() => expect(port.listening).toBe(true));
    await hear(port);
    expect(await screen.findByText(sessionCopy.turnLimit.title, { exact: false })).toBeVisible();
    expect(screen.queryByText(copy.turnFailed.title, { exact: false })).toBeNull();
  });

  it('keeps a reply that was shown as text in time', async () => {
    jest.useFakeTimers();
    replies = [reply('School has been a lot.', 1, 3000)];
    ends = [new TypeError('Network request failed')];
    const port = await openVoiceSession([{ heard: 'How are you?', synthesis: 'unavailable' }], { remaining: 3000 });
    await hear(port);
    expect(await screen.findByText('School has been a lot.')).toBeVisible();
    await act(async () => {
      jest.advanceTimersByTime(3500);
    });
    expect(await screen.findByText(sessionCopy.endFailed.title)).toBeVisible();
    expect(screen.getByText('School has been a lot.')).toBeVisible();
  });
});

describe('the controls stay in view (D1, S3)', () => {
  it('keeps Mute, Use text instead and End outside the scrolling content, with a reply shown as text', async () => {
    replies = [reply('A long reply that can’t be heard.', 1)];
    const port = await openVoiceSession([{ heard: 'Hello.', synthesis: 'unavailable' }], { demo: true });
    await hear(port);
    await screen.findByTestId('voice-reply');
    const stage = screen.getByTestId('voice-stage');
    const controls = screen.getByTestId('voice-controls');
    expect(within(stage).getByTestId('voice-reply')).toBeTruthy();
    for (const name of [copy.mute, copy.useText, sessionCopy.end.label]) {
      expect(within(controls).getByRole('button', { name })).toBeVisible();
      expect(within(stage).queryByRole('button', { name })).toBeNull();
    }
    expect(within(controls).queryByTestId('voice-stage')).toBeNull();
  });
});

describe('bringing what appears into view (D3)', () => {
  const scrollTo = () => ScrollView.prototype.scrollTo as unknown as jest.Mock;

  it.each([
    ['moves', false, true],
    ['jumps under reduced motion', true, false],
  ])('%s to the top of the session area when a reply is shown as text', async (_label, reduced, animated) => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(reduced);
    replies = [reply('I can’t be heard.', 1)];
    const port = await openVoiceSession([{ heard: 'Hello.', synthesis: 'unavailable' }], { demo: true });
    scrollTo().mockClear();
    await hear(port);
    await screen.findByTestId('voice-reply');
    expect(scrollTo()).toHaveBeenCalledWith({ y: 0, animated });
  });

  it('moves to the top when the offline warning appears', async () => {
    await openVoiceSession();
    scrollTo().mockClear();
    await act(async () => setOnline(false));
    expect(scrollTo()).toHaveBeenCalledWith({ y: 0, animated: true });
  });

  it('puts the reply card above the client, near the top of the area', async () => {
    replies = [reply('Shown first.', 1)];
    const port = await openVoiceSession([{ heard: 'Hello.', synthesis: 'unavailable' }]);
    await hear(port);
    await screen.findByTestId('voice-reply');
    const stage = screen.getByTestId('voice-stage');
    const order = within(stage)
      .getAllByTestId(/^voice-(reply|pill)$/)
      .map((element) => element.props.testID);
    expect(order).toEqual(['voice-reply', 'voice-pill']);
  });
});

describe('switching to text (S3, R4)', () => {
  it('keeps every turn, including one in flight, and the same timer; the voice adapter is released', async () => {
    const second = held();
    replies = [reply('School has been a lot.', 1), second.answer];
    const port = await openVoiceSession();
    await hear(port);
    await waitFor(() => expect(port.speaking).toBe(true));
    await finishSpeaking(port);
    await waitFor(() => expect(port.listening).toBe(true));
    await hear(port);
    expect(pill()).toHaveTextContent(sessionCopy.thread.replying(name));
    const takes = port.calls.filter((call) => call === 'takeTurn').length;
    const plays = port.calls.filter((call) => call === 'speak').length;

    await fireEvent.press(useText());
    expect(port.releases).toBeGreaterThanOrEqual(1);
    const box = screen.getByLabelText(sessionCopy.composer.label);
    expect(box).toBeVisible();
    expect(screen.getByText(copy.continued.title)).toBeVisible();
    expect(screen.getByText('What brings you in?')).toBeVisible();
    expect(screen.getByText('School has been a lot.')).toBeVisible();
    expect(screen.getByText(sessionCopy.thread.replying(name))).toBeVisible();
    expect(screen.getByRole('timer')).toBeVisible();
    // The header doesn't move: the same heading and one End session.
    expect(endButtons()).toHaveLength(1);
    expect(screen.queryByRole('button', { name: copy.mute })).toBeNull();
    expect(screen.queryByRole('button', { name: copy.useText })).toBeNull();

    await act(async () => second.settle(reply('It started in September.', 2)));
    expect(await screen.findByText('It started in September.')).toBeVisible();
    expect(screen.getByText('Tell me more.')).toBeVisible();
    expect(screen.getByText(sessionCopy.thread.student(2))).toBeVisible();
    // Text mode never calls the voice adapter.
    expect(port.calls.filter((call) => call === 'takeTurn')).toHaveLength(takes);
    expect(port.calls.filter((call) => call === 'speak')).toHaveLength(plays);

    await fireEvent.changeText(screen.getByLabelText(sessionCopy.composer.label), 'Typed now');
    replies = [reply('Okay.', 3)];
    await fireEvent.press(screen.getByRole('button', { name: sessionCopy.composer.sendName }));
    expect(await screen.findByText('Okay.')).toBeVisible();
    expect(turnBodies().at(-1)).toEqual({ state: 'state-2', text: 'Typed now' });
  });

  it('drops what was being said and sends nothing', async () => {
    const port = await openVoiceSession();
    expect(port.listening).toBe(true);
    await fireEvent.press(useText());
    expect(port.listening).toBe(false);
    await hear(port);
    expect(turnBodies()).toEqual([]);
    expect(screen.getByText(sessionCopy.thread.ready(name))).toBeVisible();
    expect(screen.queryByTestId('student-bubble')).toBeNull();
  });

  it('switches while the client is speaking, stopping the voice at once', async () => {
    replies = [reply('Mm.', 1)];
    const port = await openVoiceSession();
    await hear(port);
    await waitFor(() => expect(port.speaking).toBe(true));
    await fireEvent.press(useText());
    expect(port.speaking).toBe(false);
    expect(screen.getByText('Mm.')).toBeVisible();
  });
});

describe('offline in voice (F4)', () => {
  it('holds listening with the offline warning, keeps the way out, and listens again when back online', async () => {
    const port = await openVoiceSession();
    await act(async () => setOnline(false));
    expect(screen.getByText(sessionCopy.offline.title, { exact: false })).toBeVisible();
    expect(screen.getByText(copy.offline.body, { exact: false })).toBeVisible();
    // Text mode's offline words talk about sending; voice has its own.
    expect(screen.queryByText(sessionCopy.offline.body, { exact: false })).toBeNull();
    await waitFor(() => expect(port.listening).toBe(false));
    await hear(port);
    expect(turnBodies()).toEqual([]);
    expectWayOut();
    expect(screen.getByRole('button', { name: copy.mute })).toBeVisible();

    await act(async () => setOnline(true));
    expect(screen.queryByText(sessionCopy.offline.title, { exact: false })).toBeNull();
    await waitFor(() => expect(port.listening).toBe(true));
  });

  it('keeps playing a reply that is already speaking, and listens only once back online', async () => {
    replies = [reply('Mm-hm.', 1)];
    const port = await openVoiceSession();
    await hear(port);
    await waitFor(() => expect(port.speaking).toBe(true));
    await act(async () => setOnline(false));
    expect(port.speaking).toBe(true);
    await finishSpeaking(port);
    expect(port.listening).toBe(false);
    await act(async () => setOnline(true));
    await waitFor(() => expect(port.listening).toBe(true));
  });
});

describe('Mute only while the student can talk (F5)', () => {
  const mute = () => screen.queryByRole('button', { name: copy.mute });

  it('goes once the time is up, and stays gone when that end fails, with "Use text instead" kept', async () => {
    jest.useFakeTimers();
    ends = [new TypeError('Network request failed')];
    const port = await openVoiceSession(undefined, { remaining: 3000 });
    expect(mute()).toBeVisible();
    await act(async () => {
      jest.advanceTimersByTime(3500);
    });
    expect(await screen.findByText(sessionCopy.endFailed.title)).toBeVisible();
    expect(mute()).toBeNull();
    expect(screen.queryByRole('button', { name: copy.unmute })).toBeNull();
    expect(useText()).toBeEnabled();
    expect(port.listening).toBe(false);
  });

  it('goes at the turn limit, with "Use text instead" and End kept', async () => {
    const { ApiError } = jest.requireActual('../src/auth/transport') as typeof import('../src/auth/transport');
    replies = [new ApiError(409, 'turn_limit_reached')];
    const port = await openVoiceSession();
    await hear(port);
    expect(await screen.findByText(sessionCopy.turnLimit.title)).toBeVisible();
    expect(mute()).toBeNull();
    expect(useText()).toBeEnabled();
    expect(endButtons()).toHaveLength(2);
  });

  it('stays while the student can still talk after an end fails', async () => {
    ends = [new TypeError('Network request failed')];
    const port = await openVoiceSession();
    await fireEvent.press(endButtons()[0]);
    await fireEvent.press(within(await screen.findByLabelText(sessionCopy.confirmEnd.title)).getByRole('button', { name: sessionCopy.confirmEnd.confirm }));
    expect(await screen.findByText(sessionCopy.endFailed.title)).toBeVisible();
    expect(mute()).toBeVisible();
    await waitFor(() => expect(port.listening).toBe(true));
  });
});

describe('ending a voice session', () => {
  it('pauses listening while the end dialog is open, with the voice wording, and ends from it', async () => {
    const port = await openVoiceSession();
    await fireEvent.press(endButtons()[1]);
    const dialog = await screen.findByLabelText(sessionCopy.confirmEnd.title);
    expect(within(dialog).getByText(copy.confirmEndBody)).toBeVisible();
    await waitFor(() => expect(port.listening).toBe(false));
    await hear(port);
    expect(turnBodies()).toEqual([]);

    await fireEvent.press(within(dialog).getByRole('button', { name: sessionCopy.confirmEnd.cancel }));
    await waitFor(() => expect(port.listening).toBe(true));

    await fireEvent.press(endButtons()[0]);
    await fireEvent.press(within(await screen.findByLabelText(sessionCopy.confirmEnd.title)).getByRole('button', { name: sessionCopy.confirmEnd.confirm }));
    expect(await screen.findByRole('heading', { name: sessionCopy.ended.student.title })).toBeVisible();
    expect(port.releases).toBeGreaterThanOrEqual(1);
    expect(port.listening).toBe(false);
    expect(callsTo('/v1/sessions/end')).toHaveLength(1);
  });

  it('closes the microphone and stops the voice at the time limit, and ends the session', async () => {
    jest.useFakeTimers();
    replies = [reply('One last thing.', 1, 2000)];
    const port = await openVoiceSession(undefined, { remaining: 3000 });
    await hear(port);
    await waitFor(() => expect(port.speaking).toBe(true));
    await act(async () => {
      jest.advanceTimersByTime(3500);
    });
    expect(port.speaking).toBe(false);
    expect(port.listening).toBe(false);
    // The fake service answers every end as the student's; the app ended it itself, at the limit.
    await waitFor(() => expect(callsTo('/v1/sessions/end')).toHaveLength(1));
    expect(await screen.findByRole('heading', { name: sessionCopy.ended.student.title })).toBeVisible();
  });

  it('holds the 5-minute warning while the client speaks and says it after', async () => {
    jest.useFakeTimers();
    replies = [reply('Let me think.', 1, 301000)];
    const announce = spyOnAnnouncements();
    const port = await openVoiceSession(undefined, { remaining: 302000 });
    await hear(port);
    await waitFor(() => expect(port.speaking).toBe(true));
    announce.mockClear();
    await act(async () => {
      jest.advanceTimersByTime(2000);
    });
    expect(screen.getByRole('timer')).toHaveTextContent(/^04:59/);
    expect(said(announce)).toEqual([]);
    await finishSpeaking(port);
    // The tick that crossed 5:00 came while the client spoke, so it says "Less than", once, after.
    await waitFor(() => expect(said(announce).filter((message) => /5 minutes remaining/.test(message))).toEqual(['Less than 5 minutes remaining.']));
  });
});

// Captures the app-state listeners so a test can send the app to the background and back.
function fakeAppState() {
  const listeners = new Set<(state: AppStateStatus) => void>();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    listeners.add(listener as (state: AppStateStatus) => void);
    return { remove: () => listeners.delete(listener as (state: AppStateStatus) => void) } as ReturnType<typeof AppState.addEventListener>;
  });
  return { move: (state: AppStateStatus) => act(async () => listeners.forEach((listener) => listener(state))) };
}

describe('while the conversation goes on', () => {
  it('keeps one microphone from "Begin session" through a whole spoken turn', async () => {
    const pending = held();
    replies = [pending.answer];
    const port = await openVoiceSession();
    expect(port.releases).toBe(0);
    await hear(port);
    await waitFor(() => expect(turnBodies()).toHaveLength(1));
    expect(port.releases).toBe(0);
    await act(async () => pending.settle(reply('Mostly school.', 1)));
    await waitFor(() => expect(port.speaking).toBe(true));
    await finishSpeaking(port);
    await waitFor(() => expect(port.listening).toBe(true));
    expect(port.releases).toBe(0);
  });
});

describe('when the student can no longer talk', () => {
  it('turns the microphone off when time runs out with a spoken turn still in flight', async () => {
    jest.useFakeTimers();
    const pending = held();
    replies = [pending.answer];
    const port = await openVoiceSession(undefined, { remaining: 3000 });
    await hear(port);
    await waitFor(() => expect(turnBodies()).toHaveLength(1));
    expect(port.releases).toBe(0);
    await act(async () => {
      jest.advanceTimersByTime(3500);
    });
    expect(port.releases).toBeGreaterThanOrEqual(1);
    expect(callsTo('/v1/sessions/end')).toHaveLength(0);
    await act(async () => pending.settle(reply('Too late.', 1, 100)));
    await waitFor(() => expect(callsTo('/v1/sessions/end')).toHaveLength(1));
    expect(screen.queryByText('Too late.')).toBeNull();
  });

  it('turns the microphone off at the message limit', async () => {
    const port = await openVoiceSession();
    const before = port.releases;
    replies = [new ApiError(409, 'turn_limit_reached')];
    await hear(port);
    await waitFor(() => expect(port.releases).toBeGreaterThan(before));
    expect(screen.queryByRole('button', { name: copy.mute })).toBeNull();
    expect(endButtons()[0]).toBeEnabled();
    expect(port.listening).toBe(false);
  });

  it('turns the microphone off behind the lost card', async () => {
    const port = await openVoiceSession();
    const before = port.releases;
    replies = [new ApiError(409, 'session_expired')];
    await hear(port);
    expect(await screen.findByText(sessionCopy.lost.title)).toBeVisible();
    expect(port.releases).toBeGreaterThan(before);
    expect(port.listening).toBe(false);
  });

  it.each([
    ['could not start', new ApiError(503), sessionCopy.startFailed.title],
    ['is refused', new ApiError(404, 'scenario_unavailable'), undefined],
  ])('turns it off when the session %s', async (_, failure, title) => {
    const port = voice([]);
    testApi.mockImplementation(async (path) => {
      if (path === '/v1/sessions') throw failure;
      return respond(path);
    });
    await signInForTest('approved');
    setStartRequest(request);
    await renderRouter('./src/app', { initialUrl: '/library/session' });
    await fireEvent.press(await screen.findByRole('button', { name: copy.check.begin }));
    await waitFor(() => expect(callsTo('/v1/sessions')).toHaveLength(1));
    if (title) expect(await screen.findByText(title)).toBeVisible();
    await waitFor(() => expect(port.releases).toBeGreaterThanOrEqual(1));
    expect(port.listening).toBe(false);
  });

  it('listens again when a failed start is tried again and works', async () => {
    const port = voice([]);
    let attempts = 0;
    testApi.mockImplementation(async (path) => {
      if (path !== '/v1/sessions') return respond(path);
      attempts += 1;
      if (attempts === 1) throw new ApiError(503);
      return started();
    });
    await signInForTest('approved');
    setStartRequest(request);
    await renderRouter('./src/app', { initialUrl: '/library/session' });
    await fireEvent.press(await screen.findByRole('button', { name: copy.check.begin }));
    await fireEvent.press(await screen.findByRole('button', { name: sessionCopy.startFailed.action }));
    await waitFor(() => expect(port.listening).toBe(true));
  });
});

describe('going away', () => {
  it('stops listening while the app is out of sight, covers the screen, and listens again on return', async () => {
    const appState = fakeAppState();
    const port = await openVoiceSession();
    await appState.move('background');
    expect(port.listening).toBe(false);
    expect(screen.queryByTestId('privacy-cover', { includeHiddenElements: true })).not.toBeNull();
    await hear(port);
    expect(turnBodies()).toEqual([]);
    await appState.move('active');
    await waitFor(() => expect(port.listening).toBe(true));
  });
});

describe('what a voice session never does', () => {
  it('reaches the session service only with text turns, and saves no transcript', async () => {
    replies = [reply('Fine.', 1)];
    const port = await openVoiceSession();
    await hear(port);
    await waitFor(() => expect(port.speaking).toBe(true));
    expect(turnBodies()).toEqual([{ state: 'state-0', text: 'What brings you in?' }]);
    expect(callsTo('/v1/sessions')[0][2]).toMatchObject({ modality: 'text', save_transcript: false });
  });
});
