import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { ApiError } from '../src/auth/transport';
import type { ServerAccessState } from '../src/auth/session';
import {
  callsTo,
  copy,
  focusedLabels,
  googleSignInMock,
  resetSession,
  respond,
  setTestAccess,
  signInForTest,
  spyOnAccessibility,
  testApi,
  testSession,
  textsIn,
} from './support/auth';

jest.mock('../src/auth/runtime', () => ({ session: jest.requireActual('./support/auth').testSession }));
jest.mock('@react-native-google-signin/google-signin', () => jest.requireActual('./support/auth').googleSignInMock);
// The session screen watches the device connection (#32).
jest.mock('expo-network', () => jest.requireActual('./support/expoNetwork'));

const headings = {
  checking: 'Checking your access',
  missing: 'Request access',
  pending: 'Waiting for approval',
  denied: 'Access not granted',
  error: "We couldn't check your access",
} as const;

// The Library screen's heading on iOS, where the native tests run.
const libraryHeading = 'Choose a practice';

const protectedRoutes = ['/library', '/library/session', '/library/preparation', '/library/report', '/history', '/account'];
// Everything a student who is not approved may call. Any other path is a protected call.
const allowedPaths = ['/v1/auth/google', '/v1/auth/refresh', '/v1/access', '/v1/access/request', '/v1/account/deletion'];
// The one other call: asking the server whether this account is the admin (#76). Exactly this read,
// so any other admin path, filter or method still counts as protected.
const adminCheck = { path: '/v1/admin/access-requests?state=pending&limit=1', method: 'GET' };
const protectedCalls = () =>
  testApi.mock.calls
    .filter(([path, method]) => !allowedPaths.includes(path) && !(path === adminCheck.path && method === adminCheck.method))
    .map(([path]) => path);
const requestCalls = () => callsTo('/v1/access/request', 'POST');

type Held = { resolve(value: unknown): void; reject(error: unknown): void };

// Holds every call to `path` until the test settles it.
function holdAccess(path = '/v1/access') {
  const held: Held[] = [];
  testApi.mockImplementation((called) => {
    if (called !== path) return Promise.resolve(respond(called));
    return new Promise((resolve, reject) => held.push({ resolve, reject }));
  });
  return held;
}

function answerAccessWith(answer: () => unknown) {
  testApi.mockImplementation(async (path) => (path === '/v1/access' ? answer() : respond(path)));
}

async function expectAccessScreen(heading: string) {
  await waitFor(() => expect(screen.getByRole('heading', { name: heading })).toBeVisible());
  expect(screen).toHavePathname('/access');
  expect(screen.queryByRole('tab')).toBeNull();
  expect(screen.queryByRole('heading', { name: libraryHeading })).toBeNull();
}

// Signs in with `access`, then opens `path` the way a returning student would.
async function openAs(access: ServerAccessState, path = '/library') {
  await signInForTest(access);
  await renderRouter('./src/app', { initialUrl: path });
}

beforeEach(async () => {
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = 'test-web-client-id';
  googleSignInMock.GoogleSignin.signOut.mockClear();
  await resetSession();
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('each access state has its own screen and only approved opens the student screens', () => {
  it.each([
    ['missing', headings.missing, 'Your account needs to be approved before you can start practicing.'],
    ['pending', headings.pending, 'Your request is waiting for approval. You can close the app and come back later.'],
    [
      'denied',
      headings.denied,
      "This account doesn't have access to practice sessions. If you think this is a mistake, contact your program administrator.",
    ],
  ] as const)('shows %s as "%s"', async (access, heading, intro) => {
    await openAs(access);
    await expectAccessScreen(heading);
    expect(screen.getByText(intro)).toBeVisible();
    expect(screen.getAllByRole('heading', { name: heading })).toHaveLength(1);
    expect(screen.getByRole('heading', { name: 'Your account' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Delete account' })).toBeVisible();
  });

  it('offers exactly one request action, Check again, or nothing, per state', async () => {
    await openAs('missing');
    await expectAccessScreen(headings.missing);
    expect(screen.getByRole('button', { name: 'Request access' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Check again' })).toBeNull();
  });

  it('gives a denied account no way to ask again', async () => {
    await openAs('denied');
    await expectAccessScreen(headings.denied);
    expect(screen.getAllByRole('button').map((button) => textsIn(button).join(''))).toEqual(['Sign out', 'Delete account']);
  });

  it('shows Checking while access is read, with a polite status and the account actions', async () => {
    await signInForTest('approved');
    const held = holdAccess();
    await renderRouter('./src/app', { initialUrl: '/library' });
    await waitFor(() => expect(screen.getByRole('heading', { name: headings.checking })).toBeVisible());
    expect(screen.getByRole('status')).toHaveTextContent('Checking your access…');
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeVisible();
    expect(screen.queryByRole('heading', { name: libraryHeading })).toBeNull();
    await act(async () => held[0].resolve({ state: 'approved' }));
    await waitFor(() => expect(screen.getByRole('heading', { name: libraryHeading })).toBeVisible());
  });

  it.each([
    ['a service outage', () => { throw new ApiError(503); }],
    ['an unreadable answer', () => ({ state: 'APPROVED' })],
    ['a token-shaped answer', () => ({ id_token: 'x', refresh_token: 'y', expires_in: 3600 })],
  ])("shows Couldn't check, never the student screens, after %s", async (_, answer) => {
    await signInForTest('approved');
    answerAccessWith(answer);
    await renderRouter('./src/app', { initialUrl: '/library' });
    await expectAccessScreen(headings.error);
    expect(screen.getByRole('alert')).toHaveTextContent('Please try again. If it keeps happening, check your internet connection.');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();
  });

  it('opens Library for an approved student', async () => {
    await openAs('approved');
    await waitFor(() => expect(screen.getByRole('heading', { name: libraryHeading })).toBeVisible());
    expect(screen).toHavePathname('/library');
  });

  it('sends an approved student away from the access screen', async () => {
    await openAs('approved', '/access');
    await waitFor(() => expect(screen).toHavePathname('/library'));
  });

  it('sends a signed-out visitor from the access screen to Sign in', async () => {
    await renderRouter('./src/app', { initialUrl: '/access' });
    await waitFor(() => expect(screen).toHavePathname('/sign-in'));
  });

  it('never shows internal state names or codes', async () => {
    for (const access of ['missing', 'pending', 'denied'] as const) {
      await resetSession();
      await openAs(access);
      await expectAccessScreen(headings[access]);
      const texts = textsIn(screen.toJSON());
      // The copy may say "approved" in a sentence; a raw state name never appears on its own.
      expect(texts.filter((text) => /^\s*(missing|pending|denied|approved|checking|error)\s*$/i.test(text))).toEqual([]);
      expect(texts.join(' ')).not.toMatch(/\b(token|profile|access_\w+|not_approved|deletion_pending|40[13]|503)\b/i);
      screen.unmount();
    }
  });
});

describe('deep links while not approved', () => {
  it.each(
    (['missing', 'pending', 'denied'] as const).flatMap((access) => protectedRoutes.map((route) => [access, route] as const)),
  )('in %s, %s shows the access screen and calls nothing protected', async (access, route) => {
    await openAs(access, route);
    await expectAccessScreen(headings[access]);
    expect(protectedCalls()).toEqual([]);
  });

  it.each(protectedRoutes)('after a failed check, %s shows the access screen', async (route) => {
    await signInForTest('approved');
    answerAccessWith(() => { throw new ApiError(503); });
    await renderRouter('./src/app', { initialUrl: route });
    await expectAccessScreen(headings.error);
    expect(protectedCalls()).toEqual([]);
  });

  it.each([
    ['the admin', () => ({ requests: [], next_cursor: null })],
    ['not the admin', () => { throw new ApiError(403, 'not_authorized'); }],
    ['unknown, after a failed check', () => { throw new ApiError(503); }],
  ])('keeps the student screens closed when the account is %s', async (_, answer) => {
    await signInForTest('pending');
    testApi.mockImplementation(async (path) => (path === adminCheck.path ? answer() : respond(path)));
    await renderRouter('./src/app', { initialUrl: '/library' });
    await expectAccessScreen(headings.pending);
    await waitFor(() => expect(callsTo(adminCheck.path, 'GET')).toHaveLength(1));
    await act(async () => undefined);
    await expectAccessScreen(headings.pending);
    expect(testSession.state).toMatchObject({ status: 'authenticated', access: 'pending' });
    await expect(testSession.protectedRequest('/v1/scores')).rejects.toThrow('Access is not available.');
    expect(protectedCalls()).toEqual([]);
  });

  it('keeps the deep link when the saved sign-in turns out to be approved', async () => {
    await signInForTest('approved');
    await renderRouter('./src/app', { initialUrl: '/library/session' });
    await waitFor(() => expect(screen.getByRole('heading', { name: 'No practice session is open.' })).toBeVisible());
    expect(screen).toHavePathname('/library/session');
  });
});

describe('requesting access', () => {
  it('sends nothing until the student presses Request access, then exactly one request', async () => {
    await openAs('missing');
    await expectAccessScreen(headings.missing);
    expect(requestCalls()).toHaveLength(0);
    const held = holdAccess('/v1/access/request');
    await fireEvent.press(screen.getByRole('button', { name: 'Request access' }));
    expect(screen.getByRole('button', { name: 'Sending request…' })).toBeDisabled();
    await fireEvent.press(screen.getByRole('button', { name: 'Sending request…' }));
    expect(requestCalls()).toEqual([['/v1/access/request', 'POST', undefined, 'test-id-token']]);
    await act(async () => held[0].resolve({ state: 'pending' }));
    await expectAccessScreen(headings.pending);
    expect(screen.getByRole('status')).toHaveTextContent('Your request is saved.');
    expect(requestCalls()).toHaveLength(1);
  });

  it('moves focus to the Waiting heading after the request is saved', async () => {
    await openAs('missing');
    await expectAccessScreen(headings.missing);
    const { focus, announce } = spyOnAccessibility();
    await fireEvent.press(screen.getByRole('button', { name: 'Request access' }));
    await expectAccessScreen(headings.pending);
    expect(focusedLabels(focus)).toEqual([headings.pending]);
    expect(announce).toHaveBeenCalledWith('Your request is saved.');
  });

  it("says the request didn't go through, and keeps focus on the button, when it failed and access is unchanged", async () => {
    await openAs('missing');
    await expectAccessScreen(headings.missing);
    testApi.mockImplementation(async (path) => {
      if (path === '/v1/access/request') throw new TypeError('Network request failed');
      return respond(path);
    });
    const { focus } = spyOnAccessibility();
    await fireEvent.press(screen.getByRole('button', { name: 'Request access' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(
      "We couldn't send your request. Check your connection and try again.",
    ));
    expect(screen.getByRole('button', { name: 'Request access' })).toBeEnabled();
    expect(focusedLabels(focus)).toEqual([]);
    expect(requestCalls()).toHaveLength(1);
  });

  it('stays on Request access without the request button, and focuses the heading, when the account cannot ask', async () => {
    await openAs('missing');
    await expectAccessScreen(headings.missing);
    testApi.mockImplementation(async (path) => {
      if (path === '/v1/access/request') throw new ApiError(403, 'profile_unusable');
      return respond(path);
    });
    const { focus } = spyOnAccessibility();
    await fireEvent.press(screen.getByRole('button', { name: 'Request access' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(
      "We couldn't send your request. This account can't be used to request access. Sign out and try a different Google account, or contact your program administrator.",
    ));
    expect(screen.getByRole('heading', { name: headings.missing })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Request access' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Sending request…' })).toBeNull();
    expect(focusedLabels(focus)).toEqual([headings.missing]);
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Delete account' })).toBeEnabled();
    expect(requestCalls()).toHaveLength(1);
  });
});

describe('waiting for approval', () => {
  it('says "Still waiting for approval." after Check again finds no change, and sends no request', async () => {
    await openAs('pending');
    await expectAccessScreen(headings.pending);
    const { announce } = spyOnAccessibility();
    await fireEvent.press(screen.getByRole('button', { name: 'Check again' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Still waiting for approval.'));
    await fireEvent.press(screen.getByRole('button', { name: 'Check again' }));
    await waitFor(() => expect(announce.mock.calls.filter(([text]) => text === 'Still waiting for approval.')).toHaveLength(2));
    expect(requestCalls()).toHaveLength(0);
  });

  it('says the check failed when Check again errors, and stays on Waiting', async () => {
    await openAs('pending');
    await expectAccessScreen(headings.pending);
    answerAccessWith(() => { throw new ApiError(503); });
    await fireEvent.press(screen.getByRole('button', { name: 'Check again' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent("We couldn't check right now. Try again in a moment."));
    expect(screen.getByRole('heading', { name: headings.pending })).toBeVisible();
  });

  it('announces approval and opens Library with focus on its heading', async () => {
    await openAs('pending');
    await expectAccessScreen(headings.pending);
    const { focus, announce } = spyOnAccessibility();
    setTestAccess('approved');
    await fireEvent.press(screen.getByRole('button', { name: 'Check again' }));
    await waitFor(() => expect(screen.getByRole('heading', { name: libraryHeading })).toBeVisible());
    expect(screen).toHavePathname('/library');
    expect(announce).toHaveBeenCalledWith('Your access is approved.');
    expect(focusedLabels(focus)).toEqual([libraryHeading]);
  });

  it('moves to Access not granted with focus on its heading', async () => {
    await openAs('pending');
    await expectAccessScreen(headings.pending);
    const { focus } = spyOnAccessibility();
    setTestAccess('denied');
    await fireEvent.press(screen.getByRole('button', { name: 'Check again' }));
    await expectAccessScreen(headings.denied);
    expect(focusedLabels(focus)).toEqual([headings.denied]);
  });

  it('waits for an open delete confirmation to close before opening the student screens', async () => {
    await openAs('pending');
    await expectAccessScreen(headings.pending);
    await fireEvent.press(screen.getByRole('button', { name: 'Delete account' }));
    expect(screen.getByLabelText('Delete your account?')).toBeVisible();
    setTestAccess('approved');
    await act(async () => {
      await testSession.checkAccess();
    });
    expect(screen.getByLabelText('Delete your account?')).toBeVisible();
    expect(screen.getByRole('heading', { name: headings.pending })).toBeVisible();
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.getByRole('heading', { name: libraryHeading })).toBeVisible());
  });
});

describe("couldn't check", () => {
  it('keeps the screen while Try again runs, then shows the result', async () => {
    await signInForTest('approved');
    answerAccessWith(() => { throw new ApiError(503); });
    await renderRouter('./src/app', { initialUrl: '/library' });
    await expectAccessScreen(headings.error);
    const held = holdAccess();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByRole('button', { name: 'Checking…' })).toBeDisabled();
    expect(screen.getByRole('heading', { name: headings.error })).toBeVisible();
    await act(async () => held[0].resolve({ state: 'pending' }));
    await expectAccessScreen(headings.pending);
  });

  it('reads the alert out again after a failed retry and leaves focus on Try again', async () => {
    await signInForTest('approved');
    answerAccessWith(() => { throw new ApiError(503); });
    await renderRouter('./src/app', { initialUrl: '/library' });
    await expectAccessScreen(headings.error);
    const before = screen.getByRole('alert');
    const { focus } = spyOnAccessibility();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled());
    expect(screen.getByRole('alert')).not.toBe(before);
    expect(focusedLabels(focus)).toEqual([]);
    expect(requestCalls()).toHaveLength(0);
  });
});

describe('access taken away while using the app', () => {
  it('turns three refused requests into one re-check and the access screen with a notice', async () => {
    await openAs('approved');
    await waitFor(() => expect(screen.getByRole('heading', { name: libraryHeading })).toBeVisible());
    const before = callsTo('/v1/access').length;
    testApi.mockImplementation(async (path) => {
      if (path === '/v1/scores') throw new ApiError(403, 'access_not_approved');
      if (path === '/v1/access') return { state: 'pending' };
      return respond(path);
    });
    await act(async () => {
      await Promise.allSettled([1, 2, 3].map(() => testSession.protectedRequest('/v1/scores')));
    });
    await expectAccessScreen(headings.pending);
    expect(screen.getByRole('status')).toHaveTextContent('Your access has changed.');
    expect(callsTo('/v1/access').length - before).toBe(1);
    expect(callsTo('/v1/scores')).toHaveLength(3);
  });
});

describe('a re-check that finds access was taken away', () => {
  it('leaves the student screens and says access has changed', async () => {
    await openAs('approved');
    await waitFor(() => expect(screen.getByRole('heading', { name: libraryHeading })).toBeVisible());
    setTestAccess('denied');
    await act(async () => {
      await testSession.checkAccess();
    });
    await expectAccessScreen(headings.denied);
    expect(screen.getByRole('status')).toHaveTextContent('Your access has changed.');
  });
});

describe('the account actions work in every state that is not approved', () => {
  async function openState(access: ServerAccessState | 'checking' | 'error') {
    if (access === 'checking') {
      await signInForTest('approved');
      holdAccess();
      await renderRouter('./src/app', { initialUrl: '/library' });
      await waitFor(() => expect(screen.getByRole('heading', { name: headings.checking })).toBeVisible());
    } else if (access === 'error') {
      await signInForTest('approved');
      answerAccessWith(() => { throw new ApiError(503); });
      await renderRouter('./src/app', { initialUrl: '/library' });
      await expectAccessScreen(headings.error);
    } else {
      await openAs(access);
      await expectAccessScreen(headings[access as keyof typeof headings]);
    }
  }

  it.each(['checking', 'missing', 'pending', 'denied', 'error'] as const)('signs out from %s', async (access) => {
    await openState(access);
    await fireEvent.press(screen.getByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(screen).toHavePathname('/sign-in'));
    expect(testSession.state.status).toBe('anonymous');
    expect(googleSignInMock.GoogleSignin.signOut).toHaveBeenCalled();
  });

  it.each(['checking', 'missing', 'pending', 'denied', 'error'] as const)('deletes the account from %s', async (access) => {
    await openState(access);
    await fireEvent.press(screen.getByRole('button', { name: 'Delete account' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Delete my account' }));
    await waitFor(() => expect(screen).toHavePathname('/sign-in'));
    expect(callsTo('/v1/account/deletion')).toEqual([
      ['/v1/account/deletion', 'POST', { confirmation: 'DELETE' }, 'test-id-token'],
    ]);
    expect(screen.getByRole('status')).toHaveTextContent(copy.deletionReceived);
  });
});

describe('switching accounts', () => {
  it("starts the next account at Checking without the previous account's notice", async () => {
    await openAs('missing');
    await expectAccessScreen(headings.missing);
    await fireEvent.press(screen.getByRole('button', { name: 'Request access' }));
    await expectAccessScreen(headings.pending);
    await fireEvent.press(screen.getByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(screen).toHavePathname('/sign-in'));
    setTestAccess('pending');
    await act(async () => {
      await testSession.signIn('another-credential');
    });
    await expectAccessScreen(headings.pending);
    expect(screen.queryByText('Your request is saved.')).toBeNull();
  });
});

describe('document title', () => {
  it('names the web page after the heading', async () => {
    await openAs('pending');
    await expectAccessScreen(headings.pending);
    const { documentTitle } = jest.requireActual('../src/access/copy') as typeof import('../src/access/copy');
    expect(documentTitle(headings.pending)).toBe('Waiting for approval · CaseStudy Tech');
  });
});
