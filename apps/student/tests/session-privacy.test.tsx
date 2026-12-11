import * as SecureStore from 'expo-secure-store';
import { act, fireEvent, renderRouter, screen, waitFor, within } from 'expo-router/testing-library';
import { router } from 'expo-router';
import { ApiError } from '../src/auth/transport';
import { preparationCopy } from '../src/preparation/copy';
import { sessionCopy } from '../src/session/copy';
import { clearStartRequest } from '../src/session/startRequest';
import { resetSession, respond, signInForTest, testApi, testStore } from './support/auth';
import { resetConnectivity } from './support/connectivity';
import { libraryItems } from './support/scenarios';

// The runtime half of the source guards in session-screen.test.tsx: a whole journey runs while every
// place the conversation could leak to is watched, and none of them may ever see what was said or the
// session state (DAT-1, AC4). AsyncStorage isn't installed in this app, so there is nothing to watch.

jest.mock('../src/auth/runtime', () => ({ session: jest.requireActual('./support/auth').testSession }));
jest.mock('@react-native-google-signin/google-signin', () => jest.requireActual('./support/auth').googleSignInMock);
jest.mock('../src/preparation/connectivity', () => jest.requireActual('./support/connectivity').mockedConnectivity());
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 0,
}));

// `useRouter()` hands each screen its own router, so the global `router` alone misses its calls.
// Every router a screen gets is wrapped once, and each navigation call is recorded.
const mockRouterCalls: unknown[][] = [];
jest.mock('expo-router', () => {
  const actual = jest.requireActual('expo-router');
  const wrapped = new WeakMap<object, object>();
  const recorded = ['push', 'replace', 'navigate', 'setParams', 'dismissTo', 'dismiss', 'back'];
  const wrap = (real: Record<string, unknown>) => {
    const recorder: Record<string, unknown> = { ...real };
    recorded.forEach((method) => {
      const call = real[method];
      if (typeof call !== 'function') return;
      recorder[method] = (...args: unknown[]) => {
        mockRouterCalls.push([method, ...args]);
        return call.apply(real, args);
      };
    });
    return recorder;
  };
  return {
    ...actual,
    useRouter: () => {
      const real = actual.useRouter();
      if (!wrapped.has(real)) wrapped.set(real, wrap(real));
      return wrapped.get(real);
    },
  };
});

const [routine] = libraryItems;
const TURN = 'SENTINEL-TURN-7f3a';
const REPLY = 'SENTINEL-REPLY-91bc';
const STATE = 'SENTINEL-STATE-c2d4';
const leaked = /SENTINEL/;

const started = () => ({ session_id: 'test-session-id', state: `${STATE}-0`, time_limit_ms: 600000, remaining_ms: 600000 });

beforeEach(async () => {
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = 'test-web-client-id';
  resetConnectivity(true);
  clearStartRequest();
  await resetSession();
  mockRouterCalls.length = 0;
});

afterEach(() => {
  jest.restoreAllMocks();
});

function watchEveryExit(app: { getPathnameWithParams(): string }) {
  const watched: { mock: { calls: unknown[] } }[] = [
    jest.mocked(SecureStore.setItemAsync),
    jest.spyOn(testStore, 'write'),
    ...(['log', 'info', 'warn', 'error', 'debug'] as const).map((level) => jest.spyOn(console, level)),
    ...(['push', 'replace', 'navigate', 'setParams'] as const).map((method) => jest.spyOn(router, method)),
  ];
  return () => {
    watched.forEach((spy) => expect(JSON.stringify(spy.mock.calls)).not.toMatch(leaked));
    expect(JSON.stringify(mockRouterCalls)).not.toMatch(leaked);
    expect(app.getPathnameWithParams()).not.toMatch(leaked);
  };
}

const box = () => screen.getByLabelText(sessionCopy.composer.label);
const waitForActive = () => waitFor(() => expect(box()).toBeVisible());

async function startFromPreparation() {
  await waitFor(() => expect(screen.getByRole('button', { name: preparationCopy.start.text })).toBeEnabled());
  await fireEvent.press(screen.getByRole('button', { name: preparationCopy.start.text }));
  await waitForActive();
}

async function send(text: string) {
  await fireEvent.changeText(box(), text);
  await fireEvent.press(screen.getByRole('button', { name: sessionCopy.composer.sendName }));
}

it('never hands what was said, or the session state, to storage, logs or navigation', async () => {
  const replies: unknown[] = [{ reply: REPLY, state: `${STATE}-1`, remaining_ms: 500000, conduct: 'none' }, new ApiError(503, 'persona_unavailable')];
  testApi.mockImplementation(async (path) => {
    if (path === '/v1/sessions') return started();
    if (path === '/v1/sessions/end') return { outcome: 'unscored', reason: 'grading_unavailable', ended_by: 'student' };
    if (path === '/v1/sessions/turns') {
      const next = replies.shift();
      if (next instanceof Error) throw next;
      return next;
    }
    return respond(path);
  });
  await signInForTest('approved');
  const expectNoLeak = watchEveryExit(
    await renderRouter('./src/app', { initialUrl: `/library/preparation?scenario=${routine.id}` }),
  );

  // Start, a turn and its reply, then End.
  await startFromPreparation();
  await send(TURN);
  expect(await screen.findByText(REPLY)).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: sessionCopy.end.label }));
  const dialog = await screen.findByLabelText(sessionCopy.confirmEnd.title);
  await fireEvent.press(within(dialog).getByRole('button', { name: sessionCopy.confirmEnd.confirm }));
  expect(await screen.findByRole('heading', { name: sessionCopy.ended.student.title })).toBeVisible();
  expectNoLeak();

  // Again, and this time the conversation is lost.
  await fireEvent.press(screen.getByRole('button', { name: sessionCopy.ended.again }));
  await startFromPreparation();
  await send(`${TURN}-lost`);
  expect(await screen.findByRole('heading', { name: sessionCopy.lost.title })).toBeVisible();
  expectNoLeak();

  // A fresh session, a draft, and the student leaves.
  await fireEvent.press(screen.getByRole('button', { name: sessionCopy.lost.restart }));
  await waitForActive();
  await fireEvent.changeText(box(), `${TURN}-draft`);
  await act(async () => router.back());
  await fireEvent.press(within(await screen.findByLabelText(sessionCopy.leave.title)).getByRole('button', { name: sessionCopy.leave.confirm }));
  await waitFor(() => expect(screen).toHavePathname('/library/preparation'));
  // The recorder did see the screens navigate, so a clean record means something.
  expect(mockRouterCalls.length).toBeGreaterThan(0);
  expectNoLeak();
});

it('never hands what was said to logs, storage or navigation when the safeguards warn and then end the session (#33, AC4)', async () => {
  const replies: unknown[] = [
    { reply: REPLY, state: `${STATE}-1`, remaining_ms: 500000, conduct: 'warning' },
    { reply: null, state: null, remaining_ms: null, conduct: 'ended' },
  ];
  testApi.mockImplementation(async (path) => {
    if (path === '/v1/sessions') return started();
    if (path === '/v1/sessions/turns') return replies.shift();
    return respond(path);
  });
  await signInForTest('approved');
  const expectNoLeak = watchEveryExit(
    await renderRouter('./src/app', { initialUrl: `/library/preparation?scenario=${routine.id}` }),
  );

  await startFromPreparation();
  await send(`${TURN}-warned`);
  expect(await screen.findByText(REPLY)).toBeVisible();
  expect(screen.getByText(sessionCopy.conductWarning.title)).toBeVisible();
  expectNoLeak();

  await send(`${TURN}-ended`);
  expect(await screen.findByRole('heading', { name: sessionCopy.conductEnded.title })).toBeVisible();
  expect(screen.queryByText(new RegExp(`${TURN}|${REPLY}`))).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: sessionCopy.conductEnded.action }));
  await waitFor(() => expect(screen).toHavePathname('/library'));
  expect(mockRouterCalls.length).toBeGreaterThan(0);
  expectNoLeak();
});
