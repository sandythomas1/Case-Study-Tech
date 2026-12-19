import { act, fireEvent, renderRouter, screen, waitFor, within } from 'expo-router/testing-library';
import { AccessibilityInfo, ScrollView } from 'react-native';
import { reportCopy } from '../src/report/copy';
import { sessionCopy } from '../src/session/copy';
import { clearStartRequest, setStartRequest, type StartRequest } from '../src/session/startRequest';
import { createFakeVoice, type FakeVoice } from '../src/voice/fakeVoice';
import { focusedLabels, resetSession, respond, signInForTest, spyOnAccessibility, testApi } from './support/auth';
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

function serve(remaining = 600000) {
  testApi.mockImplementation(async (path) => {
    if (path === '/v1/sessions') return { session_id: 'test-session-id', state: 'state-0', time_limit_ms: 600000, remaining_ms: remaining };
    if (path === '/v1/sessions/turns') return reply;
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
    const size = (height: number) => fireEvent(screen.getByLabelText(sessionCopy.thread.name, { includeHiddenElements: true }), 'contentSizeChange', 300, height);
    await size(900);
    toEnd.mockClear();
    await confirmEnd();
    await size(0);
    await act(async () => end.reject(new TypeError('Network request failed')));
    await size(900);
    expect(toEnd).not.toHaveBeenCalled();
    await size(1000);
    expect(toEnd).toHaveBeenCalledTimes(1);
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
    expect(spoken.mock.calls.map(([message]) => message)).toEqual(['Time is up. The session has ended.']);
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
    const { session } = jest.requireMock('../src/auth/runtime') as typeof import('../src/auth/runtime');
    const { sendTurn } = jest.requireActual('../src/session/sessionApi') as typeof import('../src/session/sessionApi');
    const port = createFakeVoice({ demo: false, microphone: 'granted', turns: [{ heard: 'Hello' }], send: (state, text) => sendTurn(session, state, text) });
    mockVoicePort = port;
    await open({ format: 'voice' });
    await fireEvent.press(await screen.findByRole('button', { name: sessionCopy.voice.check.begin }));
    await waitFor(() => expect(port.listening).toBe(true));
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
});
