import { act, fireEvent, renderRouter, screen, waitFor, within } from 'expo-router/testing-library';
import { router } from 'expo-router';
import { AccessibilityInfo, ScrollView } from 'react-native';
import { ApiError } from '../src/auth/transport';
import { preparationCopy } from '../src/preparation/copy';
import { reportCopy } from '../src/report/copy';
import { sessionCopy } from '../src/session/copy';
import { clearStartRequest, setStartRequest, type StartRequest } from '../src/session/startRequest';
import { createFakeVoice, type FakeTurn, type FakeVoice } from '../src/voice/fakeVoice';
import type { VoiceTurnResult } from '../src/voice/port';
import { callsTo, focusedLabels, resetSession, respond, signInForTest, spyOnAccessibility, testApi } from './support/auth';
import { resetConnectivity } from './support/connectivity';
import { libraryItems } from './support/scenarios';

jest.mock('../src/auth/runtime', () => ({ session: jest.requireActual('./support/auth').testSession }));
jest.mock('@react-native-google-signin/google-signin', () => jest.requireActual('./support/auth').googleSignInMock);
jest.mock('../src/preparation/connectivity', () => jest.requireActual('./support/connectivity').mockedConnectivity());

let mockVoicePort: FakeVoice | null = null;
jest.mock('../src/voice/runtime', () => ({
  get voicePort() {
    return mockVoicePort;
  },
}));

// The screen shown while a session is graded (#228, Figma state 18): the student sees that the work
// goes on and how long it takes, and a failed end brings the conversation back as it was.

const [routine, , crisis] = libraryItems;
const reply = { reply: 'School has been a lot.', state: 'state-1', remaining_ms: 500000, conduct: 'warning' };
const unscored = (by: 'student' | 'time_limit' = 'student') => ({ outcome: 'unscored', reason: 'grading_unavailable', ended_by: by });

// The end that is on its way; each test settles or fails it.
let end: { resolve(value: unknown): void; reject(error: Error): void };

function serve(remaining = 600000, turn: () => unknown = () => reply) {
  testApi.mockImplementation(async (path) => {
    if (path === '/v1/sessions') return { session_id: 'test-session-id', state: 'state-0', time_limit_ms: 600000, remaining_ms: remaining };
    if (path === '/v1/sessions/turns') return turn();
    if (path === '/v1/sessions/end')
      return new Promise((resolve, reject) => {
        end = { resolve, reject };
      });
    return respond(path);
  });
}

async function open(overrides: Partial<StartRequest> = {}) {
  await signInForTest('approved');
  setStartRequest({ scenarioId: routine.id, format: 'text', optedIn: false, clientName: routine.client_name, avatarTone: 'sage', ...overrides });
  await renderRouter('./src/app', { initialUrl: '/library/session' });
}

const box = () => screen.getByLabelText(sessionCopy.composer.label);
const endButtons = () => screen.queryAllByRole('button', { name: sessionCopy.end.label });

async function talk() {
  await waitFor(() => expect(box()).toBeVisible());
  await fireEvent.changeText(box(), 'What brings you in?');
  await fireEvent.press(screen.getByRole('button', { name: sessionCopy.composer.sendName }));
  await screen.findByText(reply.reply);
}

async function confirmEnd() {
  await fireEvent.press(endButtons()[0]);
  const dialog = await screen.findByLabelText(sessionCopy.confirmEnd.title);
  await fireEvent.press(within(dialog).getByRole('button', { name: sessionCopy.confirmEnd.confirm }));
}

async function openVoice(turns: FakeTurn[] = [{ heard: 'Hello' }], adapt: (port: FakeVoice) => FakeVoice = (port) => port) {
  const { session } = jest.requireMock('../src/auth/runtime') as typeof import('../src/auth/runtime');
  const { sendTurn } = jest.requireActual('../src/session/sessionApi') as typeof import('../src/session/sessionApi');
  const port = adapt(createFakeVoice({ demo: false, microphone: 'granted', turns, send: (state, text) => sendTurn(session, state, text) }));
  mockVoicePort = port;
  await open({ format: 'voice' });
  await fireEvent.press(await screen.findByRole('button', { name: sessionCopy.voice.check.begin }));
  await waitFor(() => expect(port.listening).toBe(true));
  return port;
}

const failEnd = () => act(async () => end.reject(new TypeError('Network request failed')));
const tryAgain = () => fireEvent.press(screen.getByRole('button', { name: sessionCopy.endFailed.action }));

const heading = () => screen.queryByRole('heading', { name: reportCopy.W6 });

function expectOnlyWaiting() {
  expect(heading()).toBeVisible();
  for (const words of [reportCopy.W5, reportCopy.W7, reportCopy.W10]) expect(screen.getByText(words)).toBeVisible();
  expect(screen.queryByText(reply.reply)).toBeNull();
  expect(screen.queryByRole('timer')).toBeNull();
  expect(screen.queryByTestId('conduct-warning')).toBeNull();
  expect(screen.queryByText(reportCopy.W44)).toBeNull();
  expect(screen.queryAllByRole('button')).toEqual([]);
}

// What iOS and Android are told to read out, from here on.
const spyOnAnnouncements = () =>
  jest.spyOn(AccessibilityInfo, 'announceForAccessibilityWithOptions').mockImplementation(() => undefined).mockClear();

beforeEach(async () => {
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = 'test-web-client-id';
  resetConnectivity(true);
  clearStartRequest();
  await resetSession();
  mockVoicePort = null;
  serve();
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('while a session is graded', () => {
  it('shows only the waiting screen, says so and moves focus to its heading', async () => {
    const { announce, focus } = spyOnAccessibility();
    await open();
    await talk();
    expect(screen.getByTestId('conduct-warning')).toBeVisible();
    await confirmEnd();
    expectOnlyWaiting();
    expect(announce).toHaveBeenCalledWith(reportCopy.W10);
    await waitFor(() => expect(focusedLabels(focus).at(-1)).toBe(reportCopy.W6));
    await act(async () => end.resolve(unscored()));
    expect(await screen.findByRole('heading', { name: sessionCopy.ended.student.title })).toBeVisible();
    expect(heading()).toBeNull();
  });

  it('brings the conversation, its warning, the draft and the timer back when the end fails', async () => {
    await open();
    await talk();
    await fireEvent.changeText(box(), 'An unsent draft');
    await confirmEnd();
    expectOnlyWaiting();
    await act(async () => end.reject(new TypeError('Network request failed')));
    expect(await screen.findByText(sessionCopy.endFailed.title)).toBeVisible();
    expect(heading()).toBeNull();
    expect(screen.getByText(reply.reply)).toBeVisible();
    expect(screen.getByTestId('conduct-warning')).toBeVisible();
    expect(box()).toHaveDisplayValue('An unsent draft');
    expect(screen.getByRole('timer')).toBeVisible();
    expect(endButtons()[0]).toBeEnabled();
    await fireEvent.press(screen.getByRole('button', { name: sessionCopy.endFailed.action }));
    expectOnlyWaiting();
  });

  it('keeps the place in the conversation through a failed end, and still follows a new turn', async () => {
    const toEnd = jest.spyOn(ScrollView.prototype, 'scrollToEnd').mockImplementation(() => undefined);
    await open();
    await talk();
    const size = (height: number, width = 300) => fireEvent(screen.getByLabelText(sessionCopy.thread.name, { includeHiddenElements: true }), 'contentSizeChange', width, height);
    await size(900);
    toEnd.mockClear();
    await confirmEnd();
    await size(0);
    await act(async () => end.reject(new TypeError('Network request failed')));
    await size(900);
    expect(toEnd).not.toHaveBeenCalled();
    await size(1000);
    expect(toEnd).toHaveBeenCalledTimes(1);
    // A narrower window can keep the height and still move the newest turn out of sight.
    await size(1000, 250);
    expect(toEnd).toHaveBeenCalledTimes(2);
  });

  it('shows it when the time runs out, and never counts the time down behind it', async () => {
    jest.useFakeTimers();
    serve(3000);
    const spoken = spyOnAnnouncements();
    await open();
    await waitFor(() => expect(box()).toBeVisible());
    await act(async () => {
      jest.advanceTimersByTime(3500);
    });
    expectOnlyWaiting();
    expect(spoken.mock.calls).toEqual([[sessionCopy.timeUp, { queue: false, priority: 'high' }]]);
  });

  it('never says the time is up while an ended session waits', async () => {
    jest.useFakeTimers();
    serve(30000);
    const spoken = spyOnAnnouncements();
    await open();
    await waitFor(() => expect(box()).toBeVisible());
    await confirmEnd();
    expectOnlyWaiting();
    await act(async () => {
      jest.advanceTimersByTime(60000);
    });
    expectOnlyWaiting();
    expect(spoken).not.toHaveBeenCalled();
  });

  it('keeps the 988 resources on a crisis attempt only', async () => {
    await open({ scenarioId: crisis.id, optedIn: true, clientName: crisis.client_name });
    await waitFor(() => expect(box()).toBeVisible());
    await confirmEnd();
    expect(heading()).toBeVisible();
    expect(screen.getByText(reportCopy.W44)).toBeVisible();
  });

  it('gives a voice session back as it was, still muted', async () => {
    const port = await openVoice();
    await fireEvent.press(screen.getByRole('button', { name: sessionCopy.voice.mute }));
    await confirmEnd();
    expect(heading()).toBeVisible();
    expect(screen.queryAllByRole('button')).toEqual([]);
    expect(port.listening).toBe(false);
    await act(async () => end.reject(new TypeError('Network request failed')));
    expect(await screen.findByText(sessionCopy.endFailed.title)).toBeVisible();
    expect(screen.getByRole('button', { name: sessionCopy.voice.unmute })).toBeVisible();
    expect(screen.getByRole('button', { name: sessionCopy.voice.useText })).toBeEnabled();
  });

  it('gives a voice session at its turn limit back as it was, without listening, and can end it again', async () => {
    serve(600000, () => {
      throw new ApiError(409, 'turn_limit_reached');
    });
    const port = await openVoice();
    await act(async () => port.hear());
    expect(await screen.findByText(sessionCopy.turnLimit.title)).toBeVisible();
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      if (attempt === 1) await confirmEnd();
      else await tryAgain();
      expectOnlyWaiting();
      expect([port.listening, port.speaking]).toEqual([false, false]);
      await failEnd();
      expect(screen.getByText(sessionCopy.endFailed.title)).toBeVisible();
      expect(screen.getByText(sessionCopy.turnLimit.title)).toBeVisible();
      expect(endButtons()).toHaveLength(2);
      expect(port.listening).toBe(false);
    }
    expect(callsTo('/v1/sessions/end')).toHaveLength(2);
  });

  it('gives the "voice interrupted" card back after a failed end, and can end again from it', async () => {
    const port = await openVoice([{ heard: 'Dropped', outcome: 'interrupted' }]);
    await act(async () => port.hear());
    expect(await screen.findByText(sessionCopy.voice.interrupted.title)).toBeVisible();
    await confirmEnd();
    expectOnlyWaiting();
    expect(screen.queryByText(sessionCopy.voice.interrupted.title)).toBeNull();
    await failEnd();
    expect(screen.getByText(sessionCopy.voice.interrupted.title)).toBeVisible();
    expect(screen.getByRole('button', { name: sessionCopy.voice.interrupted.retry })).toBeEnabled();
    expect(screen.getByRole('button', { name: sessionCopy.voice.continueInText })).toBeEnabled();
    expect(port.listening).toBe(false);
    await tryAgain();
    expectOnlyWaiting();
  });

  it.each(['End session', 'Try again', 'the time limit'] as const)('turns the microphone off when the wait begins by %s', async (by) => {
    jest.useFakeTimers();
    if (by === 'the time limit') serve(3000);
    const port = await openVoice();
    if (by === 'Try again') {
      await confirmEnd();
      await failEnd();
      await waitFor(() => expect(port.listening).toBe(true));
    }
    const release = jest.spyOn(port, 'release');
    if (by === 'End session') await confirmEnd();
    else if (by === 'Try again') await tryAgain();
    else
      await act(async () => {
        jest.advanceTimersByTime(3500);
      });
    expectOnlyWaiting();
    expect(release).toHaveBeenCalled();
    expect(port.listening).toBe(false);
  });

  it('moves focus to Try again after a failed end, and says what happened', async () => {
    const spoken = spyOnAnnouncements();
    await open();
    await talk();
    await confirmEnd();
    const { focus } = spyOnAccessibility();
    spoken.mockClear();
    await failEnd();
    expect(focusedLabels(focus).at(-1)).toBe(sessionCopy.endFailed.action);
    expect(spoken.mock.calls.map(([message]) => message)).toEqual([`${sessionCopy.endFailed.title} ${sessionCopy.endFailed.body}`]);
  });

  it.each(['text', 'voice'] as const)('says the time is up once by %s, and a failed end then never ends again on its own', async (format) => {
    jest.useFakeTimers();
    serve(3000);
    const spoken = spyOnAnnouncements();
    if (format === 'voice') await openVoice();
    else {
      await open();
      await waitFor(() => expect(box()).toBeVisible());
    }
    await act(async () => {
      jest.advanceTimersByTime(3500);
    });
    expectOnlyWaiting();
    await failEnd();
    expect(screen.getByText(sessionCopy.endFailed.title)).toBeVisible();
    expect(screen.getByText(sessionCopy.timeUpClosed)).toBeVisible();
    expect(screen.getByRole('timer')).toHaveTextContent(/^00:00/);
    expect(screen.queryByLabelText(sessionCopy.composer.label)).toBeNull();
    expect(endButtons()).toEqual([]);
    await act(async () => {
      jest.advanceTimersByTime(60000);
    });
    expect(callsTo('/v1/sessions/end')).toHaveLength(1);
    await tryAgain();
    expectOnlyWaiting();
    expect(spoken.mock.calls.filter(([message]) => /Time is up/.test(message))).toHaveLength(1);
  });

  it('says the time is up once when it ran out during a wait that then failed (#253)', async () => {
    jest.useFakeTimers();
    serve(5000);
    const spoken = spyOnAnnouncements();
    const timeUps = () => spoken.mock.calls.filter(([message]) => message === sessionCopy.timeUp);
    await open();
    await waitFor(() => expect(box()).toBeVisible());
    await confirmEnd();
    await act(async () => {
      jest.advanceTimersByTime(8000);
    });
    // The student ended it before the limit, so nothing is said while that end can still succeed.
    expect(timeUps()).toEqual([]);
    await failEnd();
    expect(timeUps()).toEqual([[sessionCopy.timeUp, { queue: false, priority: 'high' }]]);
    // The app ends it itself at the limit. That end fails too, and is tried again: not said again.
    expectOnlyWaiting();
    await failEnd();
    expect(screen.getByRole('timer')).toHaveTextContent(/^00:00/);
    await tryAgain();
    expectOnlyWaiting();
    expect(timeUps()).toHaveLength(1);
  });

  // By text a turn can't be in flight here: End session waits for it. A voice adapter may still settle
  // one, as when the microphone was opening as the end was tried again.
  it('gives way to a conduct ending that lands during the wait, and ignores the end that lands after it', async () => {
    let land!: (result: VoiceTurnResult) => void;
    await openVoice(undefined, (port) =>
      Object.create(port, {
        takeTurn: {
          value: (...turn: Parameters<FakeVoice['takeTurn']>) => {
            void port.takeTurn(...turn);
            return new Promise<VoiceTurnResult>((resolve) => {
              land = resolve;
            });
          },
        },
      }) as FakeVoice,
    );
    await confirmEnd();
    expectOnlyWaiting();
    const { focus } = spyOnAccessibility();
    await act(async () => land({ kind: 'conduct-ended' }));
    const conduct = () => screen.getByRole('heading', { name: sessionCopy.conductEnded.title });
    expect(conduct()).toBeVisible();
    expect(heading()).toBeNull();
    expect(focusedLabels(focus).at(-1)).toBe(sessionCopy.conductEnded.title);
    await act(async () => end.resolve({ outcome: 'report', ended_by: 'student', report: {} }));
    expect(conduct()).toBeVisible();
    expect(screen).toHavePathname('/library/session');
  });

  // Opens the session from its preparation, so there is a screen to go back to.
  async function openFromPreparation() {
    await signInForTest('approved');
    await renderRouter('./src/app', { initialUrl: `/library/preparation?scenario=${routine.id}` });
    await waitFor(() => expect(screen.getByRole('button', { name: preparationCopy.start.text })).toBeEnabled());
    await fireEvent.press(screen.getByRole('button', { name: preparationCopy.start.text }));
  }
  const goBack = () => act(async () => router.back());
  const question = (words: { title: string }) => screen.queryByLabelText(words.title);
  const choose = (words: { title: string }, name: string) =>
    fireEvent.press(within(screen.getByLabelText(words.title)).getByRole('button', { name }));
  const { leave, leaveWaiting } = sessionCopy;

  it('asks before leaving in words that fit the wait; staying keeps it, and leaving drops the late report (#251)', async () => {
    await openFromPreparation();
    await talk();
    await confirmEnd();
    await goBack();
    expect(question(leave)).toBeNull();
    expect(within(screen.getByLabelText(leaveWaiting.title)).getByText(leaveWaiting.body)).toBeVisible();
    const { focus } = spyOnAccessibility();
    await choose(leaveWaiting, leaveWaiting.cancel);
    expect(screen).toHavePathname('/library/session');
    expectOnlyWaiting();
    expect(focusedLabels(focus).at(-1)).toBe(reportCopy.W6);
    await goBack();
    await choose(leaveWaiting, leaveWaiting.confirm);
    await waitFor(() => expect(screen).toHavePathname('/library/preparation'));
    await act(async () => end.resolve({ outcome: 'report', ended_by: 'student', report: {} }));
    expect(screen).toHavePathname('/library/preparation');
    expect(callsTo('/v1/sessions/end')).toHaveLength(1);
  });

  it('changes the question with the session: to the wait at the time limit, and back when the end fails (#251)', async () => {
    jest.useFakeTimers();
    serve(3000);
    await openFromPreparation();
    await waitFor(() => expect(box()).toBeVisible());
    await goBack();
    expect(question(leave)).not.toBeNull();
    await act(async () => {
      jest.advanceTimersByTime(3500);
    });
    expect(question(leave)).toBeNull();
    expect(question(leaveWaiting)).not.toBeNull();
    await failEnd();
    expect(question(leaveWaiting)).toBeNull();
    const { focus } = spyOnAccessibility();
    await choose(leave, leave.cancel);
    expect(focusedLabels(focus).at(-1)).toBe(sessionCopy.endFailed.action);
  });

  it('closes the question when the session ends with nothing to wait for (#251)', async () => {
    await openFromPreparation();
    await talk();
    await confirmEnd();
    await goBack();
    const { focus } = spyOnAccessibility();
    await act(async () => end.resolve(unscored()));
    expect(question(leave)).toBeNull();
    expect(question(leaveWaiting)).toBeNull();
    expect(screen.getByRole('heading', { name: sessionCopy.ended.student.title })).toBeVisible();
    expect(focusedLabels(focus).at(-1)).toBe(sessionCopy.ended.student.title);
  });

  it('keeps focus in the question when the time runs out with the End question open behind it (#251)', async () => {
    jest.useFakeTimers();
    serve(3000);
    await openFromPreparation();
    await waitFor(() => expect(box()).toBeVisible());
    await fireEvent.press(endButtons()[0]);
    await goBack();
    const { focus } = spyOnAccessibility();
    await act(async () => {
      jest.advanceTimersByTime(3500);
    });
    expect(question(leaveWaiting)).not.toBeNull();
    expect(focusedLabels(focus)).not.toContain(reportCopy.W6);
    await choose(leaveWaiting, leaveWaiting.cancel);
    expect(focusedLabels(focus).at(-1)).toBe(reportCopy.W6);
  });

  it('does not ask an old question again in the next session (#251)', async () => {
    await openFromPreparation();
    await talk();
    await confirmEnd();
    await goBack();
    await act(async () => end.reject(new ApiError(409, 'state_invalid')));
    expect(question(leaveWaiting)).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: sessionCopy.lost.restart }));
    await waitFor(() => expect(box()).toBeVisible());
    expect(question(leave)).toBeNull();
  });
});
