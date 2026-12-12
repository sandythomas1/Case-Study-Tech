import { act } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import SessionRoute from '../../src/app/(student)/library/session';
import { ApiError } from '../../src/auth/transport';
import { clearReport, handReport, handedReport } from '../../src/report/handoff';
import { sessionCopy } from '../../src/session/copy';
import { clearStartRequest, readStartRequest, setStartRequest } from '../../src/session/startRequest';
import { MARKERS, leaks } from '../support/auditMarkers';
import { buttonNamed, cleanupWeb, finishModalAnimations, renderWeb } from './support/dom';

// Session-data audit, web (#39, T7, R2, R3, A2). The session route the router opens is rendered
// into jsdom by react-dom, as the web build runs it, with the real session client, the real web
// token store and the real page-hide handling; only the API and the router are stand-ins. After
// each exit — end, lost, leave, time-up, page hide and sign-out — every place a browser could keep
// something is swept for markers: localStorage, sessionStorage, IndexedDB, cookies, the Cache API,
// the URL and history, the console, beacons and network calls, the router, the page itself and the
// start the preparation screen handed over. jsdom has no IndexedDB or Cache API, so recording
// stand-ins are installed: any use at all fails the sweep.

jest.mock('../../src/auth/runtime', () => {
  const { Session } = jest.requireActual('../../src/auth/session');
  const { tokenStore } = jest.requireActual('../../src/auth/tokenStore');
  const api = jest.fn();
  return { session: new Session(api, tokenStore), api, tokenStore };
});

// The router stand-in records every call. The leave guard keeps its latest callback so a test can
// press Back the way the navigator would.
jest.mock('expo-router', () => {
  const calls: unknown[][] = [];
  const record =
    (method: string) =>
    (...args: unknown[]) =>
      void calls.push([method, ...args]);
  const router = Object.fromEntries(['push', 'replace', 'navigate', 'dismissTo', 'dismiss', 'back', 'setParams'].map((m) => [m, record(m)]));
  const navigation = { dispatch: record('dispatch') };
  const guard: { prevent: boolean; onBack?: (event: { data: { action: unknown } }) => void } = { prevent: false };
  return {
    useRouter: () => router,
    useNavigation: () => navigation,
    usePreventRemove: (prevent: boolean, onBack: (event: { data: { action: unknown } }) => void) => {
      guard.prevent = prevent;
      guard.onBack = onBack;
    },
    calls,
    guard,
  };
});

jest.mock('../../src/theme/layout', () => {
  const actual = jest.requireActual('../../src/theme/layout');
  return { ...actual, useLayoutMode: () => 'wide' };
});

const runtime = jest.requireMock('../../src/auth/runtime') as {
  session: import('../../src/auth/session').Session;
  api: jest.Mock<Promise<unknown>, [string, string?, unknown?, string?]>;
  tokenStore: import('../../src/auth/session').TokenStore;
};
const routerMock = jest.requireMock('expo-router') as {
  calls: unknown[][];
  guard: { prevent: boolean; onBack?: (event: { data: { action: unknown } }) => void };
};
const { session, api, tokenStore } = runtime;

type Answer = unknown | Error;
let script: Record<string, Answer[]> = {};

function answer(path: string): unknown {
  if (path === '/v1/auth/google' || path === '/v1/auth/refresh') return { id_token: 'id-token', refresh_token: 'refresh-token', expires_in: 3600 };
  if (path === '/v1/access') return { state: 'approved' };
  const queue = script[path];
  if (!queue) throw new ApiError(404);
  const next = queue.length > 1 ? queue.shift() : queue[0];
  if (next instanceof Error) throw next;
  return next;
}

const started = (remaining = 600000) => ({ session_id: 'test-session-id', state: `${MARKERS.state}-0`, time_limit_ms: 600000, remaining_ms: remaining });
const replied = (remaining = 500000) => ({ reply: MARKERS.reply, state: `${MARKERS.state}-1`, remaining_ms: remaining, conduct: 'none' });
const ended = (by: 'student' | 'time_limit') => ({ outcome: 'unscored', reason: 'grading_unavailable', ended_by: by });

// Recording stand-ins for the browser stores jsdom lacks, and spies on the ones it has.
const browser = {
  indexedDB: { open: jest.fn(), deleteDatabase: jest.fn(), databases: jest.fn() },
  caches: { open: jest.fn(), match: jest.fn(), has: jest.fn(), keys: jest.fn(), delete: jest.fn() },
  sendBeacon: jest.fn(() => true),
  fetch: jest.fn(async () => {
    throw new Error('No network in this test.');
  }),
};
const cookieWrites: string[] = [];
const cookie = Object.getOwnPropertyDescriptor(Document.prototype, 'cookie');

beforeAll(() => {
  Object.defineProperty(window, 'indexedDB', { value: browser.indexedDB, configurable: true });
  Object.defineProperty(window, 'caches', { value: browser.caches, configurable: true });
  Object.defineProperty(window.navigator, 'sendBeacon', { value: browser.sendBeacon, configurable: true });
  Object.defineProperty(globalThis, 'fetch', { value: browser.fetch, configurable: true, writable: true });
  Object.defineProperty(document, 'cookie', {
    configurable: true,
    get: () => cookie?.get?.call(document),
    set: (value: string) => {
      cookieWrites.push(value);
      cookie?.set?.call(document, value);
    },
  });
});

let watched: { mock: { calls: unknown[] } }[] = [];

beforeEach(async () => {
  script = {};
  api.mockReset();
  api.mockImplementation(async (path: string) => answer(path));
  await session.signOut();
  clearStartRequest();
  clearReport();
  routerMock.calls.length = 0;
  routerMock.guard.onBack = undefined;
  localStorage.clear();
  sessionStorage.clear();
  cookieWrites.length = 0;
  Object.values(browser).forEach((value) => (typeof value === 'function' ? value.mockClear() : Object.values(value).forEach((fn) => fn.mockClear())));
  watched = [
    ...(['log', 'info', 'warn', 'error', 'debug', 'trace'] as const).map((level) => jest.spyOn(console, level)),
    jest.spyOn(Storage.prototype, 'setItem'),
    jest.spyOn(window.history, 'pushState'),
    jest.spyOn(window.history, 'replaceState'),
  ];
});

afterEach(async () => {
  await cleanupWeb();
  jest.restoreAllMocks();
});

async function settle(rounds = 5) {
  for (let round = 0; round < rounds; round += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

const messageBox = () => document.querySelector<HTMLTextAreaElement>('textarea');
const page = () => `${document.body.textContent ?? ''} ${document.body.innerHTML}`;

async function typeInBox(text: string) {
  const box = messageBox() as HTMLTextAreaElement;
  const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
  await act(async () => {
    setValue?.call(box, text);
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function click(name: string) {
  await act(async () => buttonNamed(name).click());
  await settle();
  await finishModalAnimations();
  await settle();
}

// Signs in, opens the session route with the start the preparation screen hands over, says
// something, gets the reply and leaves a draft in the box.
async function holdAConversation() {
  await act(async () => {
    await session.signIn('credential');
  });
  setStartRequest({ scenarioId: 'routine_intake', format: 'text', optedIn: false, clientName: 'Jordan', avatarTone: 'sage' });
  await renderWeb(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 1024, height: 768 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <SessionRoute />
    </SafeAreaProvider>,
  );
  await settle();
  await typeInBox(MARKERS.turn);
  await click(sessionCopy.composer.sendName);
  await typeInBox(MARKERS.draft);
  // The sweep can see the page: the conversation is on it now.
  expect(leaks({ page: page() })).toEqual(['page']);
  expect(readStartRequest()).toBeUndefined();
}

async function sweep() {
  const storage = (store: Storage) => Array.from({ length: store.length }, (_, index) => [store.key(index), store.getItem(store.key(index) ?? '')]);
  const browserCalls = [browser.indexedDB, browser.caches].flatMap((store) => Object.values(store).flatMap((fn) => fn.mock.calls));
  expect(browserCalls).toEqual([]);
  expect(browser.sendBeacon).not.toHaveBeenCalled();
  expect(browser.fetch).not.toHaveBeenCalled();
  expect(
    leaks({
      localStorage: storage(localStorage),
      sessionStorage: storage(sessionStorage),
      cookies: [document.cookie, cookieWrites],
      url: window.location.href,
      history: [window.history.state, window.history.length],
      console: watched.map((spy) => spy.mock.calls),
      router: routerMock.calls,
      page: page(),
      startRequest: readStartRequest() ?? null,
      tokenStore: await tokenStore.read(),
    }),
  ).toEqual([]);
  // What a test may store is nothing at all.
  expect(storage(localStorage)).toEqual([]);
  expect(storage(sessionStorage)).toEqual([]);
  const starts = api.mock.calls.filter(([path]) => path === '/v1/sessions').map(([, , body]) => body);
  expect(starts.length).toBeGreaterThan(0);
  starts.forEach((body) => expect(Object.keys(body as object).sort()).toEqual(['crisis_opt_in', 'modality', 'save_transcript', 'scenario_id']));
}

describe('nothing said is kept in the browser after a session (T7)', () => {
  it('when the student ends it', async () => {
    script = { '/v1/sessions': [started()], '/v1/sessions/turns': [replied()], '/v1/sessions/end': [ended('student')] };
    await holdAConversation();
    await click(sessionCopy.end.label);
    const dialog = document.querySelector(`[role="dialog"][aria-label="${sessionCopy.confirmEnd.title}"]`);
    const confirm = Array.from(dialog?.querySelectorAll<HTMLElement>('[role="button"], button') ?? []).find(
      (button) => button.textContent === sessionCopy.confirmEnd.confirm,
    );
    await act(async () => confirm?.click());
    await settle();
    await finishModalAnimations();
    await settle();
    expect(document.body.textContent).toContain(sessionCopy.ended.student.title);
    await sweep();
  });

  it('when the conversation is lost', async () => {
    script = { '/v1/sessions': [started()], '/v1/sessions/turns': [replied(), new ApiError(503, 'persona_unavailable')] };
    await holdAConversation();
    await click(sessionCopy.composer.sendName);
    expect(document.body.textContent).toContain(sessionCopy.lost.title);
    await sweep();
  });

  it('when the student leaves', async () => {
    script = { '/v1/sessions': [started()], '/v1/sessions/turns': [replied()] };
    await holdAConversation();
    expect(routerMock.guard.prevent).toBe(true);
    await act(async () => routerMock.guard.onBack?.({ data: { action: { type: 'GO_BACK' } } }));
    await settle();
    await finishModalAnimations();
    const dialog = document.querySelector(`[role="dialog"][aria-label="${sessionCopy.leave.title}"]`);
    const leave = Array.from(dialog?.querySelectorAll<HTMLElement>('[role="button"], button') ?? []).find(
      (button) => button.textContent === sessionCopy.leave.confirm,
    );
    await act(async () => leave?.click());
    await settle();
    expect(routerMock.calls).toContainEqual(['dispatch', { type: 'GO_BACK' }]);
    // The navigator removes the screen once the leave goes through.
    await cleanupWeb();
    await sweep();
  });

  it('when the time runs out', async () => {
    script = { '/v1/sessions': [started()], '/v1/sessions/turns': [replied(1200)], '/v1/sessions/end': [ended('time_limit')] };
    await holdAConversation();
    // The session clock ticks once a second on the real clock.
    for (let waited = 0; waited < 40 && !document.body.textContent?.includes(sessionCopy.ended.timeLimit.title); waited += 1) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 100));
      });
    }
    expect(document.body.textContent).toContain(sessionCopy.ended.timeLimit.title);
    await sweep();
  }, 15_000);

  it('when the page is put away, before the browser stores it', async () => {
    script = { '/v1/sessions': [started()], '/v1/sessions/turns': [replied()] };
    await holdAConversation();
    let stored = '';
    await act(async () => {
      window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
      stored = page();
    });
    expect(leaks({ storedPage: stored })).toEqual([]);
    await sweep();
  });

  it('when the page is put away, it drops a report not yet opened (#68, REP-1)', async () => {
    script = { '/v1/sessions': [started()], '/v1/sessions/turns': [replied()] };
    await holdAConversation();
    handReport({ kind: 'report', document: { strengths: [{ text: MARKERS.reply }] } });
    await act(async () => {
      window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
    });
    expect(handedReport()).toBeUndefined();
    await sweep();
  });

  it('when it ends graded, the report goes to the report screen in memory only (#68, REP-1)', async () => {
    const report = { contract: 'cst.report', strengths: [{ text: MARKERS.reply }] };
    script = {
      '/v1/sessions': [started()],
      '/v1/sessions/turns': [replied()],
      '/v1/sessions/end': [{ outcome: 'report', ended_by: 'student', report }],
    };
    await holdAConversation();
    await click(sessionCopy.end.label);
    const dialog = document.querySelector(`[role="dialog"][aria-label="${sessionCopy.confirmEnd.title}"]`);
    const confirm = Array.from(dialog?.querySelectorAll<HTMLElement>('[role="button"], button') ?? []).find(
      (button) => button.textContent === sessionCopy.confirmEnd.confirm,
    );
    await act(async () => confirm?.click());
    await settle();
    expect(routerMock.calls).toContainEqual(['replace', '/library/report']);
    expect(handedReport()).toEqual({ kind: 'report', document: report, scenario: undefined });
    await sweep();
  });

  it('when the student signs out mid-session', async () => {
    script = { '/v1/sessions': [started()], '/v1/sessions/turns': [replied()] };
    await holdAConversation();
    expect(await tokenStore.read()).toBe('refresh-token');
    await act(async () => session.signOut());
    // The root layout's sign-in guard removes the student screens.
    await cleanupWeb();
    expect(await tokenStore.read()).toBeNull();
    await sweep();
  });
});
