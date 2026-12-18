import { act, fireEvent, renderRouter, screen, waitFor, within } from 'expo-router/testing-library';
import { accessCopy } from '../../src/access/copy';
import { adminCopy as copy } from '../../src/admin/copy';
import { requestedTime } from '../../src/admin/format';
import { adminStatus } from '../../src/admin/runtime';
import { ApiError } from '../../src/auth/transport';
import { callsTo, copy as authCopy, focusedLabels, resetSession, respond, signInForTest, spyOnAccessibility, testApi, testSession, textsIn } from '../support/auth';

jest.mock('../../src/auth/runtime', () => ({ session: jest.requireActual('../support/auth').testSession }));
jest.mock('@react-native-google-signin/google-signin', () => jest.requireActual('../support/auth').googleSignInMock);
jest.mock('expo-network', () => jest.requireActual('../support/expoNetwork'));

// #76 · the admin access-request queue, rendered through the app's routes (iOS, the stacked
// layout). Every name and email here is synthetic.
type Item = {
  uid: string;
  display_name: string;
  email: string;
  state: 'pending' | 'approved' | 'denied';
  requested_at: string;
  decided_at: string | null;
  version: number;
};

const maria: Item = { uid: 'uid-maria', display_name: 'Maria L.', email: 'maria.l@example.com', state: 'pending', requested_at: '2026-12-18T14:05:00Z', decided_at: null, version: 1 };
const sam: Item = { uid: 'uid-sam', display_name: '', email: 'sam.k@example.com', state: 'approved', requested_at: '2026-12-17T09:30:00Z', decided_at: '2026-12-17T10:00:00Z', version: 3 };
const ada: Item = { uid: 'uid-ada', display_name: 'Ada P.', email: 'ada.p@example.com', state: 'denied', requested_at: 'not a time', decided_at: '2026-12-16T10:00:00Z', version: 2 };
const everyone = [maria, sam, ada];

type Page = { requests: Item[]; next_cursor: string | null };
let listAnswer: (state: string, cursor: string | null) => Page;
let decideAnswer: (body: { uid: string; action: string; version: number }) => unknown;

const page = (requests: Item[], next_cursor: string | null = null): Page => ({ requests, next_cursor });
const byFilter = (state: string) => page(state === 'all' ? everyone : everyone.filter((item) => item.state === state));
const decided = (body: { uid: string; action: string; version: number }) => ({
  uid: body.uid,
  state: body.action === 'approve' ? 'approved' : 'denied',
  version: body.version + 1,
  decided_at: '2026-12-18T15:00:00Z',
});
const notAdmin = () => {
  throw new ApiError(403, 'not_authorized');
};

function answerAdmin() {
  testApi.mockImplementation(async (path, _method, body) => {
    if (path.startsWith('/v1/admin/access-requests?')) {
      const query = new URLSearchParams(path.split('?')[1]);
      return listAnswer(query.get('state') ?? '', query.get('cursor'));
    }
    if (path === '/v1/admin/access-decisions') return decideAnswer(body as { uid: string; action: string; version: number });
    return respond(path);
  });
}

const listCalls = () => testApi.mock.calls.filter(([path]) => path.startsWith('/v1/admin/access-requests?')).map(([path]) => path);
const decisionCalls = () => callsTo('/v1/admin/access-decisions', 'POST').map(([, , body]) => body);

async function openQueue(access: 'approved' | 'missing' | 'pending' | 'denied' = 'approved') {
  await signInForTest(access);
  await renderRouter('./src/app', { initialUrl: '/admin/access-requests' });
  await waitFor(() => {
    expect(screen.queryByText(copy.loading)).toBeNull();
    expect(screen.queryByText(accessCopy.checking.status)).toBeNull();
  });
}

const rows = () => screen.queryAllByTestId(/^admin-request-/);
const row = (uid: string) => screen.getByTestId(`admin-request-${uid}`);
const allText = () => textsIn(screen.toJSON()).join(' ');
const button = (name: string) => screen.getByRole('button', { name });
const action = (label: string, email: string) => button(copy.actionName(label, email));
const heading = (name: string) => {
  const found = screen.getByRole('heading', { name });
  expect(found).toHaveProp('aria-level', 1);
  return found;
};
// Props of the elements that received screen-reader focus, oldest first.
const focusedProps = (spy: jest.SpyInstance): Record<string, unknown>[] =>
  spy.mock.calls.filter(([, type]) => type === 'focus').map(([node]) => node.props);
const settle = () => act(async () => undefined);

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: unknown) => void = () => undefined;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

beforeEach(async () => {
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = 'test-web-client-id';
  await resetSession();
  listAnswer = byFilter;
  decideAnswer = decided;
  answerAdmin();
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('AC1 · only the admin sees the queue', () => {
  it('shows a direct visit by a non-admin the not-available state, and nothing of the queue', async () => {
    listAnswer = notAdmin;
    await openQueue();
    expect(heading(copy.notAvailable.title)).toBeVisible();
    expect(screen.getByText(copy.notAvailable.body)).toBeVisible();
    expect(screen.getByRole('link', { name: copy.back })).toBeVisible();
    expect(screen.queryByRole('group', { name: copy.filters.label })).toBeNull();
    expect(screen.queryByText(copy.refresh)).toBeNull();
    expect(rows()).toHaveLength(0);
    expect(adminStatus.current()).toBe('notAdmin');
  });

  it.each(['missing', 'pending', 'denied'] as const)('opens for the admin whose own access is %s', async (access) => {
    await openQueue(access);
    expect(heading(copy.title)).toBeVisible();
    expect(rows()).toHaveLength(1);
    expect(adminStatus.current()).toBe('admin');
  });

  it('sends a signed-out visit to Sign in, asking nothing', async () => {
    await renderRouter('./src/app', { initialUrl: '/admin/access-requests' });
    await waitFor(() => expect(screen).toHavePathname('/sign-in'));
    expect(listCalls()).toHaveLength(0);
  });

  it('takes Back to the access screen when there is no history and the admin is not approved', async () => {
    await openQueue('pending');
    await fireEvent.press(screen.getByRole('link', { name: copy.back }));
    await waitFor(() => expect(screen).toHavePathname('/access'));
  });

  it('takes Back to the library for an approved admin with no history', async () => {
    await openQueue('approved');
    await fireEvent.press(screen.getByRole('link', { name: copy.back }));
    await waitFor(() => expect(screen).toHavePathname('/library'));
  });
});

describe('AC1 · before the server first says who this is', () => {
  const expectNothingOfTheAdminPage = () => {
    expect(screen.queryByText(copy.title)).toBeNull();
    expect(screen.queryByText(copy.intro)).toBeNull();
    expect(screen.queryByText(copy.loading)).toBeNull();
    expect(screen.queryByText(copy.refresh)).toBeNull();
    expect(screen.queryByTestId('admin-filter-pending')).toBeNull();
    expect(screen.getByRole('link', { name: copy.back })).toBeVisible();
  };

  it('says only that it is checking access, then opens for the admin with focus left on the one heading', async () => {
    const held = deferred<Page>();
    const answer = byFilter('pending');
    testApi.mockImplementation(async (path) => (path.startsWith('/v1/admin/') ? held.promise : respond(path)));
    await signInForTest('approved');
    const { focus } = spyOnAccessibility();
    await renderRouter('./src/app', { initialUrl: '/admin/access-requests' });
    await waitFor(() => expect(heading(accessCopy.checking.title)).toBeVisible());
    expect(screen.getByRole('status')).toHaveTextContent(accessCopy.checking.status);
    expectNothingOfTheAdminPage();
    expect(focusedLabels(focus).at(-1)).toBe(accessCopy.checking.title);
    focus.mockClear();
    await act(async () => held.resolve(answer));
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(heading(copy.title)).toBeVisible();
    expect(screen.getByTestId('admin-filter-pending')).toBeVisible();
    expect(focusedLabels(focus)).toEqual([]);
  });

  it('shows a neutral error with Try again when the first check fails, then who this is', async () => {
    const fail = () => {
      throw new ApiError(503);
    };
    listAnswer = fail;
    await openQueue();
    expect(heading(accessCopy.error.title)).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent(`${accessCopy.error.bannerTitle} ${accessCopy.error.bannerBody}`);
    expectNothingOfTheAdminPage();
    await fireEvent.press(button(accessCopy.error.action));
    await waitFor(() => expect(listCalls()).toHaveLength(2));
    expect(heading(accessCopy.error.title)).toBeVisible();
    expectNothingOfTheAdminPage();
    listAnswer = notAdmin;
    await fireEvent.press(button(accessCopy.error.action));
    await waitFor(() => expect(heading(copy.notAvailable.title)).toBeVisible());
    expect(screen.getByText(copy.notAvailable.body)).toBeVisible();
  });

  it('opens at once through the Admin link, with focus on its heading, and Back returns to Account', async () => {
    await signInForTest('approved');
    await renderRouter('./src/app', { initialUrl: '/account' });
    await waitFor(() => expect(screen.getByRole('link', { name: copy.entry.link })).toBeVisible());
    const held = deferred<Page>();
    listAnswer = () => page([]);
    testApi.mockImplementation(async (path) => (path.startsWith('/v1/admin/') ? held.promise : respond(path)));
    const { focus } = spyOnAccessibility();
    await fireEvent.press(screen.getByRole('link', { name: copy.entry.link }));
    await waitFor(() => expect(heading(copy.title)).toBeVisible());
    expect(screen.getByText(copy.loading)).toBeVisible();
    expect(screen.queryByText(accessCopy.checking.title)).toBeNull();
    expect(focusedLabels(focus)).toEqual([copy.title]);
    await act(async () => held.resolve(byFilter('pending')));
    await waitFor(() => expect(rows()).toHaveLength(1));
    // The answer, and a later Refresh, leave focus alone.
    expect(focusedLabels(focus)).toEqual([copy.title]);
    await fireEvent.press(screen.getByRole('link', { name: copy.back }));
    await waitFor(() => expect(screen).toHavePathname('/account'));
  });
});

describe('AC1 · the Admin entry (owner decision O1 a)', () => {
  const entry = () => screen.queryByTestId('admin-entry');

  it.each([
    ['the Account tab', 'approved', '/account'],
    ['the access screen', 'pending', '/access'],
  ] as const)('never shows on %s for a non-admin', async (_, access, url) => {
    listAnswer = notAdmin;
    await signInForTest(access);
    await renderRouter('./src/app', { initialUrl: url });
    await waitFor(() => expect(adminStatus.current()).toBe('notAdmin'));
    expect(listCalls()).toEqual(['/v1/admin/access-requests?state=pending&limit=1']);
    expect(entry()).toBeNull();
    expect(screen.queryByRole('heading', { name: copy.entry.heading })).toBeNull();
    expect(screen.queryByText(copy.entry.link)).toBeNull();
  });

  it('shows the Admin section on the Account tab, above Sign out, and opens the queue', async () => {
    await signInForTest('approved');
    await renderRouter('./src/app', { initialUrl: '/account' });
    await waitFor(() => expect(entry()).not.toBeNull());
    expect(screen.getByRole('heading', { name: copy.entry.heading })).toBeVisible();
    expect(screen.getByRole('heading', { name: copy.entry.heading })).toHaveProp('aria-level', 2);
    const texts = allText();
    expect(texts.indexOf(copy.entry.link)).toBeLessThan(texts.indexOf('Sign out'));
    await fireEvent.press(screen.getByRole('link', { name: copy.entry.link }));
    await waitFor(() => expect(screen).toHavePathname('/admin/access-requests'));
    await waitFor(() => expect(rows()).toHaveLength(1));
  });

  it('shows the Admin section on the access screen, above "Your account", for an admin without approval', async () => {
    await signInForTest('pending');
    await renderRouter('./src/app', { initialUrl: '/access' });
    await waitFor(() => expect(entry()).not.toBeNull());
    const texts = allText();
    expect(texts.indexOf(copy.entry.link)).toBeLessThan(texts.indexOf('Your account'));
    await fireEvent.press(screen.getByRole('link', { name: copy.entry.link }));
    await waitFor(() => expect(screen).toHavePathname('/admin/access-requests'));
  });

  it('disappears as soon as an admin call answers 403 not_authorized', async () => {
    await signInForTest('approved');
    await renderRouter('./src/app', { initialUrl: '/account' });
    await waitFor(() => expect(entry()).not.toBeNull());
    decideAnswer = notAdmin;
    await act(async () => {
      await adminStatus.decide({ uid: 'uid-maria', action: 'approve', version: 1 });
    });
    expect(entry()).toBeNull();
  });

  it('is forgotten on sign-out, so the next account is asked again', async () => {
    await signInForTest('approved');
    await act(async () => {
      await adminStatus.check();
    });
    expect(adminStatus.current()).toBe('admin');
    await act(async () => {
      await testSession.signOut();
    });
    expect(adminStatus.current()).toBe('unknown');
  });
});

describe('the list (R2)', () => {
  it('asks for pending requests first, 25 at a time, and shows email, name, time and status as text', async () => {
    await openQueue();
    expect(listCalls()).toEqual(['/v1/admin/access-requests?state=pending&limit=25']);
    expect(screen.getByRole('button', { name: copy.filters.pending })).toBeSelected();
    const card = within(row('uid-maria'));
    expect(screen.queryByRole('heading', { name: copy.filters.pending })).toBeNull();
    expect(screen.getByTestId('admin-requests')).toHaveProp('aria-label', copy.title);
    expect(card.getByRole('heading', { name: maria.email })).toBeVisible();
    expect(card.getByRole('heading', { name: maria.email })).toHaveProp('aria-level', 2);
    expect(textsIn(row('uid-maria'))).toEqual(
      expect.arrayContaining([copy.columns.name, 'Maria L.', copy.columns.requested, requestedTime(maria.requested_at), copy.columns.status, copy.state.pending]),
    );
  });

  it('words an empty name and an unreadable time', async () => {
    listAnswer = () => page([sam, ada]);
    await openQueue();
    expect(textsIn(row('uid-sam'))).toContain(copy.noName);
    expect(textsIn(row('uid-ada'))).toContain(copy.noTime);
  });

  it('shows Approve and Deny on pending, Revoke on approved, and Approve again on denied, each naming the account', async () => {
    listAnswer = () => page(everyone);
    await openQueue();
    expect(action(copy.actions.approve, maria.email)).toBeEnabled();
    expect(action(copy.actions.deny, maria.email)).toBeEnabled();
    expect(within(row('uid-sam')).getAllByRole('button').map((b) => b.props.accessibilityLabel ?? b.props['aria-label'])).toEqual([
      copy.actionName(copy.actions.revoke, sam.email),
    ]);
    expect(within(row('uid-ada')).getAllByRole('button')).toHaveLength(1);
    expect(action(copy.actions.approveAgain, ada.email)).toBeEnabled();
  });

  it('changes filter, asks for that filter, and announces the count', async () => {
    await openQueue();
    const { announce } = spyOnAccessibility();
    await fireEvent.press(button(copy.filters.approved));
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(listCalls().at(-1)).toBe('/v1/admin/access-requests?state=approved&limit=25');
    expect(button(copy.filters.approved)).toBeSelected();
    expect(button(copy.filters.pending)).not.toBeSelected();
    expect(announce).toHaveBeenCalledWith(copy.shown(1, false));
    await fireEvent.press(button(copy.filters.all));
    await waitFor(() => expect(rows()).toHaveLength(3));
    expect(listCalls().at(-1)).toBe('/v1/admin/access-requests?state=all&limit=25');
  });

  it('reloads page 1 of the current filter on Refresh', async () => {
    await openQueue();
    await fireEvent.press(button(copy.filters.denied));
    await waitFor(() => expect(rows()).toHaveLength(1));
    await fireEvent.press(button(copy.refresh));
    await waitFor(() => expect(listCalls()).toHaveLength(3));
    expect(listCalls().at(-1)).toBe('/v1/admin/access-requests?state=denied&limit=25');
  });

  it('shows a load error with Try again, and recovers', async () => {
    let fail = false;
    listAnswer = (state) => {
      if (fail) throw new ApiError(503);
      return byFilter(state);
    };
    await openQueue();
    fail = true;
    await fireEvent.press(button(copy.refresh));
    await waitFor(() => expect(screen.getByText(copy.loadError.title)).toBeVisible());
    expect(rows()).toHaveLength(0);
    fail = false;
    await fireEvent.press(button(copy.loadError.action));
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(screen.queryByText(copy.loadError.title)).toBeNull();
  });
});

describe('AC3 · empty queue and empty filter (R6)', () => {
  it('says there is nothing to review when Pending is empty', async () => {
    listAnswer = () => page([]);
    await openQueue();
    expect(screen.getByText(copy.emptyQueue)).toBeVisible();
    expect(screen.queryByText(copy.emptyFilter)).toBeNull();
  });

  it('says no request matches when Approved or Denied is empty, and nothing to review for All', async () => {
    listAnswer = () => page([]);
    await openQueue();
    await fireEvent.press(button(copy.filters.approved));
    await waitFor(() => expect(screen.getByText(copy.emptyFilter)).toBeVisible());
    await fireEvent.press(button(copy.filters.denied));
    await waitFor(() => expect(listCalls().at(-1)).toContain('state=denied'));
    expect(screen.getByText(copy.emptyFilter)).toBeVisible();
    await fireEvent.press(button(copy.filters.all));
    await waitFor(() => expect(screen.getByText(copy.emptyQueue)).toBeVisible());
  });
});

describe('AC2 · each action', () => {
  it('approves a pending request at once, with its version, and keeps the row with its new status', async () => {
    await openQueue();
    const { focus } = spyOnAccessibility();
    await fireEvent.press(action(copy.actions.approve, maria.email));
    await waitFor(() => expect(screen.getByText(copy.done.approve(maria.email))).toBeVisible());
    expect(decisionCalls()).toEqual([{ uid: 'uid-maria', action: 'approve', version: 1 }]);
    expect(rows()).toHaveLength(1);
    expect(textsIn(row('uid-maria'))).toContain(copy.state.approved);
    expect(action(copy.actions.revoke, maria.email)).toBeEnabled();
    expect(focusedLabels(focus).at(-1)).toBe(copy.state.approved);
  });

  it('sends the new version with the next decision on the same row', async () => {
    await openQueue();
    await fireEvent.press(action(copy.actions.approve, maria.email));
    await waitFor(() => expect(action(copy.actions.revoke, maria.email)).toBeVisible());
    await fireEvent.press(action(copy.actions.revoke, maria.email));
    await fireEvent.press(button(copy.confirmRevoke.confirm));
    await waitFor(() => expect(screen.getByText(copy.done.revoke(maria.email))).toBeVisible());
    expect(decisionCalls()).toEqual([
      { uid: 'uid-maria', action: 'approve', version: 1 },
      { uid: 'uid-maria', action: 'revoke', version: 2 },
    ]);
  });

  it('asks before denying, naming the account, and Cancel sends nothing and returns focus to Deny', async () => {
    await openQueue();
    const { focus } = spyOnAccessibility();
    await fireEvent.press(action(copy.actions.deny, maria.email));
    const group = screen.getByTestId('admin-confirmation');
    expect(group.props.role).toBe('group');
    expect(within(group).getByText(copy.confirmDeny.question(maria.email))).toBeVisible();
    // The name has its own labelled line, and the app's sentence never contains it.
    expect(textsIn(group).slice(0, 4)).toEqual([copy.confirmDeny.question(maria.email), copy.columns.name, 'Maria L.', copy.confirmDeny.body]);
    expect(screen.queryByRole('button', { name: copy.actionName(copy.actions.approve, maria.email) })).toBeNull();
    expect(focusedLabels(focus).at(-1)).toBe(copy.confirmDeny.question(maria.email));
    // Danger first, then the quiet Cancel (the Dialog order).
    expect(within(group).getAllByRole('button').map((b) => textsIn(b).join(''))).toEqual([copy.confirmDeny.confirm, copy.cancel]);

    await fireEvent.press(button(copy.cancel));
    expect(screen.queryByTestId('admin-confirmation')).toBeNull();
    expect(decisionCalls()).toHaveLength(0);
    expect(focusedProps(focus).at(-1)?.['aria-label'] ?? focusedProps(focus).at(-1)?.accessibilityLabel).toBe(copy.actionName(copy.actions.deny, maria.email));

    await fireEvent.press(action(copy.actions.deny, maria.email));
    await fireEvent.press(button(copy.confirmDeny.confirm));
    await waitFor(() => expect(screen.getByText(copy.done.deny(maria.email))).toBeVisible());
    expect(decisionCalls()).toEqual([{ uid: 'uid-maria', action: 'deny', version: 1 }]);
    expect(textsIn(row('uid-maria'))).toContain(copy.state.denied);
    expect(screen.queryByTestId('admin-confirmation')).toBeNull();
  });

  it('asks before revoking, wording an account with no name, then revokes', async () => {
    listAnswer = () => page([sam]);
    await openQueue();
    await fireEvent.press(action(copy.actions.revoke, sam.email));
    const group = screen.getByTestId('admin-confirmation');
    expect(within(group).getByText(copy.confirmRevoke.question(sam.email))).toBeVisible();
    expect(textsIn(group).slice(0, 4)).toEqual([copy.confirmRevoke.question(sam.email), copy.columns.name, copy.noName, copy.confirmRevoke.body]);
    await fireEvent.press(button(copy.confirmRevoke.confirm));
    await waitFor(() => expect(screen.getByText(copy.done.revoke(sam.email))).toBeVisible());
    expect(decisionCalls()).toEqual([{ uid: 'uid-sam', action: 'revoke', version: 3 }]);
  });

  it('approves a denied request again at once', async () => {
    listAnswer = () => page([ada]);
    await openQueue();
    await fireEvent.press(action(copy.actions.approveAgain, ada.email));
    await waitFor(() => expect(screen.getByText(copy.done.approveAgain(ada.email))).toBeVisible());
    expect(decisionCalls()).toEqual([{ uid: 'uid-ada', action: 'approve', version: 2 }]);
  });

  it('keeps only one confirmation open', async () => {
    listAnswer = () => page(everyone);
    await openQueue();
    await fireEvent.press(action(copy.actions.deny, maria.email));
    await fireEvent.press(action(copy.actions.revoke, sam.email));
    expect(screen.getAllByTestId('admin-confirmation')).toHaveLength(1);
    expect(screen.getByText(copy.confirmRevoke.question(sam.email))).toBeVisible();
    expect(screen.queryByText(copy.confirmDeny.question(maria.email))).toBeNull();
  });
});

describe('R5 · only the row being changed waits', () => {
  it('disables that row alone, shows its busy label, and sends once', async () => {
    listAnswer = () => page(everyone);
    const held = deferred<unknown>();
    decideAnswer = () => held.promise;
    await openQueue();
    await fireEvent.press(action(copy.actions.approve, maria.email));
    const busyButton = action(copy.actions.busyApprove, maria.email);
    expect(busyButton).toBeDisabled();
    expect(busyButton).toBeBusy();
    expect(action(copy.actions.deny, maria.email)).toBeDisabled();
    expect(action(copy.actions.revoke, sam.email)).toBeEnabled();
    expect(action(copy.actions.approveAgain, ada.email)).toBeEnabled();
    expect(button(copy.refresh)).toBeEnabled();
    expect(button(copy.filters.all)).toBeEnabled();
    await fireEvent.press(busyButton);
    expect(decisionCalls()).toHaveLength(1);
    await act(async () => held.resolve(decided({ uid: 'uid-maria', action: 'approve', version: 1 })));
    await waitFor(() => expect(action(copy.actions.revoke, maria.email)).toBeEnabled());
  });

  it('shows the busy label on the confirm button and keeps Cancel unavailable meanwhile', async () => {
    const held = deferred<unknown>();
    decideAnswer = () => held.promise;
    await openQueue();
    await fireEvent.press(action(copy.actions.deny, maria.email));
    await fireEvent.press(button(copy.confirmDeny.confirm));
    expect(button(copy.actions.busyDeny)).toBeDisabled();
    expect(button(copy.cancel)).toBeDisabled();
    await act(async () => held.resolve(decided({ uid: 'uid-maria', action: 'deny', version: 1 })));
    await waitFor(() => expect(screen.queryByTestId('admin-confirmation')).toBeNull());
  });
});

describe('AC3 · conflict and uncertain outcomes (R4)', () => {
  it.each(['version_conflict', 'invalid_transition'] as const)('shows the conflict words on 409 %s and reloads', async (code) => {
    await openQueue();
    decideAnswer = () => {
      throw new ApiError(409, code);
    };
    await fireEvent.press(action(copy.actions.approve, maria.email));
    await waitFor(() => expect(screen.getByText(copy.conflict)).toBeVisible());
    await waitFor(() => expect(listCalls()).toHaveLength(2));
    expect(listCalls()[1]).toBe('/v1/admin/access-requests?state=pending&limit=25');
    expect(decisionCalls()).toHaveLength(1);
    expect(screen.getByRole('alert')).toHaveTextContent(copy.conflict);
  });

  it.each([
    ['a network error', () => new TypeError('Network request failed')],
    ['a timeout', () => new DOMException('The operation timed out.', 'TimeoutError')],
    ['HTTP 500', () => new ApiError(500)],
    ['HTTP 503', () => new ApiError(503)],
    ['HTTP 504', () => new ApiError(504)],
  ])('claims neither success nor failure after %s, reloads, and never resends', async (_, failure) => {
    await openQueue();
    decideAnswer = () => {
      throw failure();
    };
    await fireEvent.press(action(copy.actions.approve, maria.email));
    await waitFor(() => expect(screen.getByText(copy.uncertain.title(maria.email))).toBeVisible());
    await waitFor(() => expect(listCalls()).toHaveLength(2));
    await settle();
    expect(decisionCalls()).toHaveLength(1);
    expect(allText()).not.toContain(copy.done.approve(maria.email));
    expect(screen.getByRole('alert')).toHaveTextContent(`${copy.uncertain.title(maria.email)} ${copy.uncertain.body}`);
    expect(allText()).not.toMatch(/Nothing was changed/);
    expect(textsIn(row('uid-maria'))).toContain(copy.state.pending);
  });

  it('claims nothing for a 200 the app cannot read', async () => {
    await openQueue();
    decideAnswer = () => ({ uid: 'uid-maria', state: 'pending', version: 2 });
    await fireEvent.press(action(copy.actions.approve, maria.email));
    await waitFor(() => expect(screen.getByText(copy.uncertain.title(maria.email))).toBeVisible());
    expect(decisionCalls()).toHaveLength(1);
  });

  it('keeps both the alert and the load error when the reload fails too', async () => {
    await openQueue();
    decideAnswer = () => {
      throw new ApiError(503);
    };
    listAnswer = () => {
      throw new ApiError(503);
    };
    await fireEvent.press(action(copy.actions.approve, maria.email));
    await waitFor(() => expect(screen.getByText(copy.loadError.title)).toBeVisible());
    expect(screen.getByText(copy.uncertain.title(maria.email))).toBeVisible();
  });

  it('moves focus to the message', async () => {
    await openQueue();
    const { focus } = spyOnAccessibility();
    decideAnswer = () => {
      throw new ApiError(409, 'version_conflict');
    };
    await fireEvent.press(action(copy.actions.approve, maria.email));
    await waitFor(() => expect(screen.getByText(copy.conflict)).toBeVisible());
    expect(focusedProps(focus).map((props) => props.testID)).toContain('admin-message');
  });

  it.each([
    ['404 access_request_not_found', new ApiError(404, 'access_request_not_found'), copy.notFound(maria.email), true],
    ['409 account_deletion_pending', new ApiError(409, 'account_deletion_pending'), copy.beingDeleted(maria.email), true],
    ['400', new ApiError(400), copy.rejected(maria.email), false],
  ])('words %s', async (_, error, words, reloads) => {
    await openQueue();
    decideAnswer = () => {
      throw error;
    };
    await fireEvent.press(action(copy.actions.approve, maria.email));
    await waitFor(() => expect(screen.getByText(words)).toBeVisible());
    await settle();
    expect(listCalls()).toHaveLength(reloads ? 2 : 1);
  });

  it('clears the message when the filter changes', async () => {
    await openQueue();
    await fireEvent.press(action(copy.actions.approve, maria.email));
    await waitFor(() => expect(screen.getByText(copy.done.approve(maria.email))).toBeVisible());
    await fireEvent.press(button(copy.filters.denied));
    await waitFor(() => expect(listCalls()).toHaveLength(2));
    expect(screen.queryByText(copy.done.approve(maria.email))).toBeNull();
  });
});

describe('an uncertain outcome stays until that account gets a definite answer', () => {
  const messages = () => screen.queryAllByTestId('admin-message').map((node) => textsIn(node).join(''));
  const unsure = `${copy.uncertain.title(maria.email)} ${copy.uncertain.body}`;

  // Approving maria's request answers 503 once; everything after that answers as usual.
  async function openWithUncertainMaria() {
    listAnswer = () => page(everyone);
    await openQueue();
    decideAnswer = () => {
      throw new ApiError(503);
    };
    await fireEvent.press(action(copy.actions.approve, maria.email));
    await waitFor(() => expect(rows()).toHaveLength(3));
    decideAnswer = decided;
    expect(messages()).toEqual([unsure]);
  }

  it('survives a filter change and Refresh', async () => {
    await openWithUncertainMaria();
    await fireEvent.press(button(copy.filters.all));
    await waitFor(() => expect(rows()).toHaveLength(3));
    await fireEvent.press(button(copy.refresh));
    await waitFor(() => expect(rows()).toHaveLength(3));
    expect(messages()).toEqual([unsure]);
  });

  it("shows beside another account's message, which the next filter change clears", async () => {
    await openWithUncertainMaria();
    const { focus } = spyOnAccessibility();
    await fireEvent.press(action(copy.actions.approveAgain, ada.email));
    await waitFor(() => expect(messages()).toEqual([unsure, copy.done.approveAgain(ada.email)]));
    expect(focusedLabels(focus).at(-1)).toBe(copy.state.approved);
    await fireEvent.press(button(copy.filters.all));
    await waitFor(() => expect(messages()).toEqual([unsure]));
  });

  it('goes when a later decision on the same account is answered', async () => {
    await openWithUncertainMaria();
    await fireEvent.press(action(copy.actions.approve, maria.email));
    await waitFor(() => expect(messages()).toEqual([copy.done.approve(maria.email)]));
  });

  it('is shown once, again, when the same account is uncertain a second time', async () => {
    await openWithUncertainMaria();
    const before = screen.getByTestId('admin-message');
    decideAnswer = () => {
      throw new ApiError(503);
    };
    await fireEvent.press(action(copy.actions.approve, maria.email));
    await waitFor(() => expect(decisionCalls()).toHaveLength(2));
    await waitFor(() => expect(rows()).toHaveLength(3));
    expect(messages()).toEqual([unsure]);
    expect(screen.getByTestId('admin-message')).not.toBe(before);
  });

  it('goes when the queue closes', async () => {
    await openWithUncertainMaria();
    listAnswer = notAdmin;
    await fireEvent.press(button(copy.refresh));
    await waitFor(() => expect(heading(copy.notAvailable.title)).toBeVisible());
    expect(messages()).toEqual([]);
  });
});

describe('R7 · losing admin mid-session', () => {
  it('clears the rows at once on a 403 not_authorized decision, and moves focus to the heading', async () => {
    listAnswer = () => page(everyone);
    await openQueue();
    await fireEvent.press(action(copy.actions.deny, maria.email));
    const { focus } = spyOnAccessibility();
    decideAnswer = notAdmin;
    await fireEvent.press(action(copy.actions.approveAgain, ada.email));
    await waitFor(() => expect(heading(copy.notAvailable.title)).toBeVisible());
    expect(rows()).toHaveLength(0);
    expect(screen.queryByTestId('admin-confirmation')).toBeNull();
    expect(screen.getByText(copy.notAvailable.lost)).toBeVisible();
    expect(allText()).not.toMatch(/example\.com|Maria|Ada/);
    expect(focusedLabels(focus).at(-1)).toBe(copy.notAvailable.title);
    expect(adminStatus.current()).toBe('notAdmin');
  });

  it('closes the queue when a refresh answers 403 not_authorized', async () => {
    await openQueue();
    listAnswer = notAdmin;
    await fireEvent.press(button(copy.refresh));
    await waitFor(() => expect(heading(copy.notAvailable.title)).toBeVisible());
    expect(rows()).toHaveLength(0);
    expect(screen.getByText(copy.notAvailable.lost)).toBeVisible();
  });

  it('stays closed when another row answers after the 403, and shows no row or email again', async () => {
    listAnswer = () => page(everyone);
    await openQueue();
    const held = deferred<unknown>();
    decideAnswer = (body) => (body.uid === 'uid-maria' ? held.promise : notAdmin());
    await fireEvent.press(action(copy.actions.approve, maria.email));
    await fireEvent.press(action(copy.actions.approveAgain, ada.email));
    await waitFor(() => expect(heading(copy.notAvailable.title)).toBeVisible());
    const before = listCalls().length;
    await act(async () => held.reject(new ApiError(503)));
    await settle();
    expect(heading(copy.notAvailable.title)).toBeVisible();
    expect(listCalls()).toHaveLength(before);
    expect(allText()).not.toMatch(/example\.com|Maria|Ada/);
  });

  it('closes on a 403 while loading more, and moves focus to the heading', async () => {
    listAnswer = (_state, cursor) => (cursor ? notAdmin() : page([maria], 'bmV4dA'));
    await openQueue();
    const { focus } = spyOnAccessibility();
    await fireEvent.press(button(copy.loadMore));
    await waitFor(() => expect(heading(copy.notAvailable.title)).toBeVisible());
    expect(rows()).toHaveLength(0);
    expect(focusedLabels(focus).at(-1)).toBe(copy.notAvailable.title);
  });
});

describe('the sign-in ends', () => {
  it('goes to Sign in on a 401 decision', async () => {
    await openQueue();
    decideAnswer = () => {
      throw new ApiError(401);
    };
    await fireEvent.press(action(copy.actions.approve, maria.email));
    await waitFor(() => expect(screen).toHavePathname('/sign-in'));
    expect(screen.getByText(authCopy.expired)).toBeVisible();
  });

  it("goes to Sign in when the admin's own deletion is pending", async () => {
    await openQueue();
    listAnswer = () => {
      throw new ApiError(403, 'account_deletion_pending');
    };
    await fireEvent.press(button(copy.refresh));
    await waitFor(() => expect(screen).toHavePathname('/sign-in'));
    expect(screen.getByText(authCopy.beingDeleted)).toBeVisible();
  });

  // Holds the next list answer, then lets every later call answer as usual.
  function holdNextList() {
    const held = deferred<Page>();
    let first = true;
    testApi.mockImplementation(async (path) => {
      if (!path.startsWith('/v1/admin/access-requests?')) return respond(path);
      if (!first) return page([]);
      first = false;
      return held.promise;
    });
    return held;
  }

  it('drops a list answer that arrives after sign-out', async () => {
    await openQueue();
    const held = holdNextList();
    await fireEvent.press(button(copy.refresh));
    await act(async () => {
      await testSession.signOut();
    });
    await act(async () => held.resolve(page(everyone)));
    await waitFor(() => expect(screen).toHavePathname('/sign-in'));
    expect(rows()).toHaveLength(0);
    expect(allText()).not.toMatch(/example\.com/);
    expect(adminStatus.current()).toBe('unknown');
  });

  it("never shows one account's rows to the next account", async () => {
    await openQueue();
    expect(rows()).toHaveLength(1);
    const held = holdNextList();
    await fireEvent.press(button(copy.refresh));
    await act(async () => {
      await testSession.signIn('another-credential');
    });
    await act(async () => held.resolve(page(everyone)));
    await settle();
    expect(rows()).toHaveLength(0);
    expect(allText()).not.toMatch(/example\.com/);
  });
});

describe('paging', () => {
  it('loads more with the cursor, appends the rows, focuses the first new one and announces them', async () => {
    listAnswer = (_state, cursor) => (cursor ? page([sam]) : page([maria], 'bmV4dA'));
    await openQueue();
    const { announce, focus } = spyOnAccessibility();
    await fireEvent.press(button(copy.loadMore));
    await waitFor(() => expect(rows()).toHaveLength(2));
    expect(listCalls().at(-1)).toBe('/v1/admin/access-requests?state=pending&limit=25&cursor=bmV4dA');
    expect(announce).toHaveBeenCalledWith(copy.moreShown(1));
    expect(focusedLabels(focus).at(-1)).toBe(sam.email);
    expect(screen.queryByText(copy.loadMore)).toBeNull();
  });

  it('keeps the rows and the button when Load more fails', async () => {
    listAnswer = (_state, cursor) => {
      if (cursor) throw new ApiError(503);
      return page([maria], 'bmV4dA');
    };
    await openQueue();
    await fireEvent.press(button(copy.loadMore));
    await waitFor(() => expect(screen.getByText(copy.loadMoreError)).toBeVisible());
    expect(rows()).toHaveLength(1);
    expect(button(copy.loadMore)).toBeEnabled();
  });
});

describe('R9 · names and emails stay on screen only', () => {
  it('never puts a name, email or uid in an address, and never logs them', async () => {
    const logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) => jest.spyOn(console, level).mockImplementation(() => undefined));
    listAnswer = () => page(everyone);
    await openQueue();
    await fireEvent.press(action(copy.actions.approve, maria.email));
    await waitFor(() => expect(screen.getByText(copy.done.approve(maria.email))).toBeVisible());
    for (const [path] of testApi.mock.calls) expect(path).not.toMatch(/example\.com|Maria|Ada|uid-/);
    for (const log of logs) {
      for (const args of log.mock.calls) expect(JSON.stringify(args)).not.toMatch(/example\.com|Maria L|Ada P/);
    }
  });
});
