import * as SecureStore from 'expo-secure-store';
import { act, fireEvent, renderRouter, screen, waitFor, within } from 'expo-router/testing-library';
import { router } from 'expo-router';
import { ApiError } from '../src/auth/transport';
import { preparationCopy } from '../src/preparation/copy';
import { sessionCopy } from '../src/session/copy';
import { clearStartRequest, readStartRequest } from '../src/session/startRequest';
import { MARKERS, leaks } from './support/auditMarkers';
import { respond, testApi } from './support/auth';
import { resetConnectivity } from './support/connectivity';
import { libraryItems } from './support/scenarios';

// Session-data audit, native (#39, T7, R2, R3, A2). The whole app runs from the route table, so the
// screens, the root layout's sign-in guard and the real native token store (over a fake SecureStore)
// are the ones that ship, whatever the session screen is split into. Each exit — end, lost, leave,
// time-up and sign-out — is followed by a sweep of every place the device could keep something:
// SecureStore, the console, every navigation call, the URL, the rendered tree and the start handed
// over by the preparation screen. SecureStore may only ever hold the refresh token.

jest.mock('../src/auth/runtime', () => {
  const { Session } = jest.requireActual('../src/auth/session');
  const { tokenStore } = jest.requireActual('../src/auth/tokenStore');
  return { session: new Session(jest.requireActual('./support/auth').testApi, tokenStore) };
});
jest.mock('@react-native-google-signin/google-signin', () => jest.requireActual('./support/auth').googleSignInMock);
jest.mock('../src/preparation/connectivity', () => jest.requireActual('./support/connectivity').mockedConnectivity());
jest.mock('expo-secure-store', () => {
  const saved = new Map<string, string>();
  return {
    saved,
    getItemAsync: jest.fn(async (key: string) => saved.get(key) ?? null),
    setItemAsync: jest.fn(async (key: string, value: string) => void saved.set(key, value)),
    deleteItemAsync: jest.fn(async (key: string) => void saved.delete(key)),
    WHEN_UNLOCKED_THIS_DEVICE_ONLY: 0,
  };
});

// Each router a screen gets is wrapped once, so every navigation call is recorded with its arguments.
const mockRouterCalls: unknown[][] = [];
jest.mock('expo-router', () => {
  const actual = jest.requireActual('expo-router');
  const wrapped = new WeakMap<object, object>();
  const wrap = (real: Record<string, unknown>) => {
    const recorder: Record<string, unknown> = { ...real };
    ['push', 'replace', 'navigate', 'setParams', 'dismissTo', 'dismiss', 'back'].forEach((method) => {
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

const { session } = jest.requireMock('../src/auth/runtime') as { session: import('../src/auth/session').Session };
const secure = jest.requireMock('expo-secure-store') as typeof SecureStore & { saved: Map<string, string> };
const REFRESH_KEY = 'cst.refresh-token';
const [routine] = libraryItems;

type Answer = unknown | Error;
function serve(script: Partial<Record<string, Answer[]>>) {
  testApi.mockImplementation(async (path) => {
    const queue = script[path];
    if (!queue) return respond(path);
    const next = queue.length > 1 ? queue.shift() : queue[0];
    if (next instanceof Error) throw next;
    return next;
  });
}

const started = (remaining = 600000) => ({ session_id: 'test-session-id', state: `${MARKERS.state}-0`, time_limit_ms: 600000, remaining_ms: remaining });
const replied = (remaining = 500000) => ({ reply: MARKERS.reply, state: `${MARKERS.state}-1`, remaining_ms: remaining, conduct: 'none' });
const ended = (by: 'student' | 'time_limit') => ({ outcome: 'unscored', reason: 'grading_unavailable', ended_by: by });

beforeEach(async () => {
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = 'test-web-client-id';
  resetConnectivity(true);
  clearStartRequest();
  await session.signOut();
  secure.saved.clear();
  jest.mocked(secure.setItemAsync).mockClear();
  testApi.mockReset();
  testApi.mockImplementation(async (path) => respond(path));
  mockRouterCalls.length = 0;
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const box = () => screen.getByLabelText(sessionCopy.composer.label);
const tree = () => JSON.stringify(screen.toJSON());

// Signs in, opens Preparation, starts, says something and gets the reply, then types a draft.
async function holdAConversation() {
  await act(async () => session.signIn('test-google-credential'));
  const consoleSpies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) => jest.spyOn(console, level));
  const app = await renderRouter('./src/app', { initialUrl: `/library/preparation?scenario=${routine.id}` });
  await waitFor(() => expect(screen.getByRole('button', { name: preparationCopy.start.text })).toBeEnabled());
  await fireEvent.press(screen.getByRole('button', { name: preparationCopy.start.text }));
  await waitFor(() => expect(box()).toBeVisible());
  await fireEvent.changeText(box(), MARKERS.turn);
  await fireEvent.press(screen.getByRole('button', { name: sessionCopy.composer.sendName }));
  expect(await screen.findByText(MARKERS.reply)).toBeVisible();
  await fireEvent.changeText(box(), MARKERS.draft);
  // The sweep can see the tree: the conversation is in it now.
  expect(leaks({ tree: tree() })).toEqual(['tree']);
  // The start was handed over in memory and spent as the session opened.
  expect(readStartRequest()).toBeUndefined();
  return { app, consoleSpies };
}

function expectNothingKept({ app, consoleSpies }: Awaited<ReturnType<typeof holdAConversation>>) {
  const writes = jest.mocked(secure.setItemAsync).mock.calls;
  expect(writes.length).toBeGreaterThan(0);
  expect(writes.map(([key, value]) => [key, value])).toEqual(writes.map(() => [REFRESH_KEY, 'test-refresh-token']));
  expect(
    leaks({
      secureStore: [...secure.saved.entries()],
      secureStoreWrites: writes,
      console: consoleSpies.map((spy) => spy.mock.calls),
      navigation: mockRouterCalls,
      url: app.getPathnameWithParams(),
      tree: tree(),
      startRequest: readStartRequest() ?? null,
    }),
  ).toEqual([]);
  // The navigation record isn't empty, so a clean record means something.
  expect(mockRouterCalls.length).toBeGreaterThan(0);
  // The start request carried configuration only.
  const starts = testApi.mock.calls.filter(([path]) => path === '/v1/sessions').map(([, , body]) => body);
  expect(starts.length).toBeGreaterThan(0);
  starts.forEach((body) => expect(Object.keys(body as object).sort()).toEqual(['crisis_opt_in', 'modality', 'save_transcript', 'scenario_id']));
}

describe('nothing said is kept on the device after a session (T7)', () => {
  it('when the student ends it', async () => {
    serve({ '/v1/sessions': [started()], '/v1/sessions/turns': [replied()], '/v1/sessions/end': [ended('student')] });
    const held = await holdAConversation();
    await fireEvent.press(screen.getByRole('button', { name: sessionCopy.end.label }));
    const dialog = await screen.findByLabelText(sessionCopy.confirmEnd.title);
    await fireEvent.press(within(dialog).getByRole('button', { name: sessionCopy.confirmEnd.confirm }));
    expect(await screen.findByRole('heading', { name: sessionCopy.ended.student.title })).toBeVisible();
    expectNothingKept(held);
  });

  it('when the conversation is lost', async () => {
    serve({ '/v1/sessions': [started()], '/v1/sessions/turns': [replied(), new ApiError(503, 'persona_unavailable')] });
    const held = await holdAConversation();
    await fireEvent.press(screen.getByRole('button', { name: sessionCopy.composer.sendName }));
    expect(await screen.findByRole('heading', { name: sessionCopy.lost.title })).toBeVisible();
    expectNothingKept(held);
  });

  it('when the student leaves', async () => {
    serve({ '/v1/sessions': [started()], '/v1/sessions/turns': [replied()] });
    const held = await holdAConversation();
    await act(async () => router.back());
    await fireEvent.press(within(await screen.findByLabelText(sessionCopy.leave.title)).getByRole('button', { name: sessionCopy.leave.confirm }));
    await waitFor(() => expect(screen).toHavePathname('/library/preparation'));
    expectNothingKept(held);
  });

  it('when the time runs out', async () => {
    jest.useFakeTimers();
    serve({ '/v1/sessions': [started(60000)], '/v1/sessions/turns': [replied(3000)], '/v1/sessions/end': [ended('time_limit')] });
    const held = await holdAConversation();
    await act(async () => {
      jest.advanceTimersByTime(3500);
    });
    expect(await screen.findByRole('heading', { name: sessionCopy.ended.timeLimit.title })).toBeVisible();
    expectNothingKept(held);
  });

  it('when the student is signed out mid-session, and the refresh token goes too', async () => {
    serve({ '/v1/sessions': [started()], '/v1/sessions/turns': [replied()] });
    const held = await holdAConversation();
    expect([...secure.saved.keys()]).toEqual([REFRESH_KEY]);
    await act(async () => session.signOut());
    await waitFor(() => expect(screen).toHavePathname('/sign-in'));
    expectNothingKept(held);
    expect(secure.deleteItemAsync).toHaveBeenCalledWith(REFRESH_KEY);
    expect(secure.saved.size).toBe(0);
  });
});
