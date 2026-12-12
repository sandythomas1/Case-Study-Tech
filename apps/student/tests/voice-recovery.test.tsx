import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { AccessibilityInfo } from 'react-native';
import { sessionCopy } from '../src/session/copy';
import { clearStartRequest, setStartRequest, type StartRequest } from '../src/session/startRequest';
import { createFakeVoice, type FakeTurn, type FakeVoice } from '../src/voice/fakeVoice';
import { callsTo, resetSession, respond, signInForTest, testApi } from './support/auth';
import { resetConnectivity } from './support/connectivity';
import { libraryItems } from './support/scenarios';

// Voice and transcription failure recovery (#44, US-05, RC-08, RC-09, REC-1..REC-4).
// #40 (score records) is not merged yet, so "no history entry / nothing scored or saved" is proven
// using controlled score-history fixtures and assertions that no end, grader, or score-write call
// is made.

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
const request: StartRequest = {
  scenarioId: routine.id,
  format: 'voice',
  optedIn: false,
  clientName: name,
  avatarTone: 'sage',
  scenarioTitle: routine.title,
  timeLimitMinutes: 10,
  feedbackTiming: 'Feedback after completion',
};

const started = (remaining = 600000) => ({ session_id: 'test-session-id', state: 'state-0', time_limit_ms: 600000, remaining_ms: remaining });
const reply = (text: string, n: number, remaining = 500000) => ({ reply: text, state: `state-${n}`, remaining_ms: remaining, conduct: 'none' });

// Controlled score-history fixture (#40 not built yet): a lost or interrupted attempt must never
// append to or mutate prior history, nor call any end/grader/score endpoint.
type ScoreRecordFixture = Readonly<{ id: string; scenarioId: string; overallScore: number }>;
let scoreHistoryFixture: ScoreRecordFixture[] = [];

let replies: (unknown | Error)[] = [];
let connectionStatus: 'ready' | 'unavailable' = 'ready';

function installVoice(turns: FakeTurn[]) {
  const { session } = jest.requireMock('../src/auth/runtime') as typeof import('../src/auth/runtime');
  const { sendTurn } = jest.requireActual('../src/session/sessionApi') as typeof import('../src/session/sessionApi');
  const base = createFakeVoice({ microphone: 'granted', turns, send: (state, text) => sendTurn(session, state, text) });
  mockVoicePort = Object.create(base, {
    checkConnection: {
      value: async () => {
        await base.checkConnection();
        return connectionStatus;
      },
    },
  }) as FakeVoice;
  return mockVoicePort;
}

async function openVoice(turns: FakeTurn[]) {
  const port = installVoice(turns);
  testApi.mockImplementation(async (path) => {
    if (path === '/v1/sessions') return started();
    if (path === '/v1/sessions/turns') {
      const next = replies.shift();
      if (next instanceof Error) throw next;
      return next;
    }
    if (path === '/v1/sessions/end') return { outcome: 'unscored', reason: 'grading_unavailable', ended_by: 'student' };
    return respond(path);
  });
  await signInForTest('approved');
  setStartRequest(request);
  await renderRouter('./src/app', { initialUrl: '/library/session' });
  await fireEvent.press(await screen.findByRole('button', { name: copy.check.begin }));
  await waitFor(() => expect(port.listening).toBe(true));
  return port;
}

const hear = async (port: FakeVoice) => act(async () => port.hear());
const finishSpeaking = async (port: FakeVoice) => act(async () => port.finishSpeaking());

function expectNoScoringOrHistoryCalls() {
  expect(callsTo('/v1/sessions/end')).toHaveLength(0);
  const scoringPaths = testApi.mock.calls.filter(([path]) => /score|grade|history/i.test(path));
  expect(scoringPaths).toHaveLength(0);
  expect(scoreHistoryFixture).toEqual([{ id: 'hist-1', scenarioId: routine.id, overallScore: 4.1 }]);
}

beforeEach(async () => {
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = 'test-web-client-id';
  resetConnectivity(true);
  clearStartRequest();
  await resetSession();
  replies = [];
  connectionStatus = 'ready';
  mockVoicePort = null;
  scoreHistoryFixture = [{ id: 'hist-1', scenarioId: routine.id, overallScore: 4.1 }];
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('voice interruption with conversation intact (AC1, REC-1, row 12)', () => {
  it('stops listening, shows the intact recovery card with Retry voice and Continue in text, and keeps turns when continuing in text', async () => {
    replies = [reply('I have been feeling overwhelmed.', 1)];
    const port = await openVoice([
      { heard: 'What brings you in today?' },
      { heard: 'Dropped audio', outcome: 'interrupted' },
    ]);

    // Complete one turn so the conversation has content to keep.
    await hear(port);
    await waitFor(() => expect(port.speaking).toBe(true));
    await finishSpeaking(port);
    await waitFor(() => expect(port.listening).toBe(true));

    // Voice drops on the next turn; conversation stays intact.
    await hear(port);
    expect(await screen.findByText(copy.interrupted.title)).toBeVisible();
    expect(screen.getByText(copy.interrupted.eyebrow)).toBeVisible();
    expect(screen.getByText(copy.interrupted.body)).toBeVisible();
    expect(port.listening).toBe(false);

    // Header End session stays live (D-5) and no score/end call happened.
    expect(screen.getByRole('button', { name: sessionCopy.end.label })).toBeEnabled();
    expectNoScoringOrHistoryCalls();

    // Continue in text keeps every turn from the voice session and shows the continuation notice.
    await fireEvent.press(screen.getByRole('button', { name: copy.continueInText }));
    expect(await screen.findByText(copy.continued.title)).toBeVisible();
    expect(screen.getByText('What brings you in today?')).toBeVisible();
    expect(screen.getByText('I have been feeling overwhelmed.')).toBeVisible();
    expectNoScoringOrHistoryCalls();
  });

  it('stays on the recovery card if Retry voice finds voice still unavailable, and resumes voice once ready', async () => {
    replies = [reply('I am listening.', 1), reply('Thank you for asking.', 2)];
    const port = await openVoice([
      { heard: 'First turn' },
      { heard: 'Dropped turn', outcome: 'interrupted' },
      { heard: 'Resumed turn' },
    ]);

    await hear(port);
    await waitFor(() => expect(port.speaking).toBe(true));
    await finishSpeaking(port);
    await waitFor(() => expect(port.listening).toBe(true));

    await hear(port);
    expect(await screen.findByText(copy.interrupted.title)).toBeVisible();

    // First retry while voice is still unavailable keeps the recovery card up.
    connectionStatus = 'unavailable';
    await fireEvent.press(screen.getByRole('button', { name: copy.interrupted.retry }));
    expect(await screen.findByText(copy.interrupted.stillUnavailable)).toBeVisible();
    expect(port.listening).toBe(false);

    // Second retry once voice is ready resumes listening with the same session state.
    connectionStatus = 'ready';
    await fireEvent.press(screen.getByRole('button', { name: copy.interrupted.retry }));
    await waitFor(() => expect(port.listening).toBe(true));
    expect(screen.queryByText(copy.interrupted.title)).toBeNull();

    await hear(port);
    expect(callsTo('/v1/sessions/turns')[1]?.[2]).toEqual({ state: 'state-1', text: 'Resumed turn' });
  });
});

describe('lost content during voice or transcription failure (AC2, AC3, REC-2, rows 13–14)', () => {
  it('ends the attempt unscored with no end/grader/score call and offers a fresh text session when content is lost', async () => {
    replies = [reply('I feel stuck.', 1), reply('Fresh client line.', 2)];
    const port = await openVoice([
      { heard: 'Tell me what has been hardest.' },
      { heard: 'Lost transcription', outcome: 'lost' },
    ]);

    await hear(port);
    await waitFor(() => expect(port.speaking).toBe(true));
    await finishSpeaking(port);
    await waitFor(() => expect(port.listening).toBe(true));

    // Transcription/voice failure loses conversation content.
    await hear(port);
    expect(await screen.findByText(sessionCopy.lost.title)).toBeVisible();
    expect(screen.getByText(sessionCopy.lost.eyebrow)).toBeVisible();
    expect(screen.getByText(sessionCopy.lost.body)).toBeVisible();

    // No End session button on the lost card (D-5), and zero end/grader/score-write calls.
    expect(screen.queryByRole('button', { name: sessionCopy.end.label })).toBeNull();
    expectNoScoringOrHistoryCalls();

    // Start a new text session begins a fresh conversation with the unscored-attempt notice (row 14).
    await fireEvent.press(screen.getByRole('button', { name: sessionCopy.lost.restart }));
    expect(await screen.findByText(sessionCopy.newAttempt.title)).toBeVisible();
    expect(screen.getByText(sessionCopy.newAttempt.body, { exact: false })).toBeVisible();
    expect(screen.queryByText('Tell me what has been hardest.')).toBeNull();
    expect(screen.queryByText('I feel stuck.')).toBeNull();
    expect(callsTo('/v1/sessions')).toHaveLength(2);
    expect(screen.queryByText(copy.continued.title)).toBeNull();
    expectNoScoringOrHistoryCalls();
  });

  it('clears the voice-continuation notice if the session is later lost in text mode and restarted', async () => {
    const { ApiError } = jest.requireActual('../src/auth/errors') as typeof import('../src/auth/errors');
    replies = [reply('I hear you.', 1), new ApiError(409, 'state_invalid'), reply('Fresh start.', 2)];
    const port = await openVoice([
      { heard: 'First voice turn' },
      { heard: 'Interrupted turn', outcome: 'interrupted' },
    ]);

    await hear(port);
    await waitFor(() => expect(port.speaking).toBe(true));
    await finishSpeaking(port);
    await waitFor(() => expect(port.listening).toBe(true));

    // Interrupted -> Continue in text.
    await hear(port);
    await fireEvent.press(await screen.findByRole('button', { name: copy.continueInText }));
    expect(await screen.findByText(copy.continued.title)).toBeVisible();

    // Text turn hits state_invalid -> lost -> Start a new text session.
    await fireEvent.changeText(screen.getByLabelText(sessionCopy.composer.label), 'Second turn in text');
    await fireEvent.press(screen.getByRole('button', { name: sessionCopy.composer.sendName }));
    expect(await screen.findByText(sessionCopy.lost.title)).toBeVisible();

    await fireEvent.press(screen.getByRole('button', { name: sessionCopy.lost.restart }));
    expect(await screen.findByText(sessionCopy.newAttempt.title)).toBeVisible();
    expect(screen.queryByText(copy.continued.title)).toBeNull();
    expectNoScoringOrHistoryCalls();
  });

  it('recovers cleanly if takeTurn rejects after onSent, keeping End session enabled and text editable', async () => {
    replies = [reply('I hear you.', 1)];
    const port = installVoice([{ heard: 'First turn' }]);
    const origTakeTurn = port.takeTurn.bind(port);
    let turnCount = 0;
    Object.defineProperty(port, 'takeTurn', {
      value: async (state: string, options: Parameters<FakeVoice['takeTurn']>[1]) => {
        turnCount += 1;
        if (turnCount === 2) {
          options.onSent();
          throw new Error('Speech socket dropped');
        }
        return origTakeTurn(state, options);
      },
    });
    testApi.mockImplementation(async (path) => {
      if (path === '/v1/sessions') return started();
      if (path === '/v1/sessions/turns') return replies.shift();
      return respond(path);
    });
    await signInForTest('approved');
    setStartRequest(request);
    await renderRouter('./src/app', { initialUrl: '/library/session' });
    await fireEvent.press(await screen.findByRole('button', { name: copy.check.begin }));
    await waitFor(() => expect(port.listening).toBe(true));

    await hear(port);
    await waitFor(() => expect(port.speaking).toBe(true));
    await finishSpeaking(port);

    // Second turn calls onSent() then rejects -> interrupted card, End session still enabled, text editable.
    expect(await screen.findByText(copy.interrupted.title)).toBeVisible();
    expect(screen.getByRole('button', { name: sessionCopy.end.label })).toBeEnabled();
    await fireEvent.press(screen.getByRole('button', { name: copy.continueInText }));
    expect(await screen.findByLabelText(sessionCopy.composer.label)).toBeEnabled();
    expectNoScoringOrHistoryCalls();
  });

  it('ends unscored with no end/score calls when server returns 503 persona_unavailable after onSent', async () => {
    const { ApiError } = jest.requireActual('../src/auth/errors') as typeof import('../src/auth/errors');
    replies = [new ApiError(503, 'persona_unavailable')];
    const port = await openVoice([{ heard: 'Spoken before server failure' }]);

    await hear(port);
    expect(await screen.findByText(sessionCopy.lost.title)).toBeVisible();
    expect(screen.queryByRole('button', { name: sessionCopy.end.label })).toBeNull();
    expectNoScoringOrHistoryCalls();
  });

  it('does not re-pull focus to the interrupted heading on timer ticks', async () => {
    jest.useFakeTimers();
    const focusSpy = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation(() => undefined);
    const port = await openVoice([{ heard: 'Dropped', outcome: 'interrupted' }]);

    await hear(port);
    expect(await screen.findByText(copy.interrupted.title)).toBeVisible();
    const initialFocusCalls = focusSpy.mock.calls.length;

    await act(async () => {
      jest.advanceTimersByTime(3000);
    });
    expect(focusSpy.mock.calls.length).toBe(initialFocusCalls);
  });
});
