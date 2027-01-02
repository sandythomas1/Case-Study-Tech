import { act, type ReactElement } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AccessRequestsScreen } from '../../src/admin/AccessRequestsScreen';
import { AdminEntry } from '../../src/admin/AdminEntry';
import { accessCopy, documentTitle } from '../../src/access/copy';
import { adminCopy as copy } from '../../src/admin/copy';
import { ApiError } from '../../src/auth/transport';
import { buttonNamed, cleanupWeb, dropFocusWhenDisabled, expectNoAxeViolations, press, renderWeb, ringedNames, tab } from './support/dom';

// #76 · the admin queue on the web, rendered by react-native-web into jsdom: roles, labels, focus
// and keyboard-only use (AC4). Every name and email here is synthetic.
jest.mock('../../src/auth/runtime', () => {
  const { Session } = jest.requireActual('../../src/auth/session');
  let saved: string | null = null;
  const api = jest.fn();
  const store = {
    read: async () => saved,
    write: async (value: string) => {
      saved = value;
    },
    clear: async () => {
      saved = null;
    },
  };
  return { session: new Session(api, store), api };
});

type LinkProps = { href?: string; onPress?(event: { preventDefault(): void }): void };

jest.mock('expo-router', () => {
  const { cloneElement } = jest.requireActual('react') as typeof import('react');
  const router = { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: jest.fn(() => false) };
  return {
    // Like the router's own asChild link: an address, and a press the router handles itself.
    Link: ({ children, href }: { children: ReactElement<LinkProps>; href: string }) =>
      cloneElement(children, {
        href,
        onPress: (event) => {
          event.preventDefault();
          router.push(href);
        },
      }),
    useRouter: () => router,
    router,
  };
});
const { router } = jest.requireMock('expo-router') as { router: Record<'push' | 'back' | 'replace' | 'canGoBack', jest.Mock> };

// jsdom has no layout, so each test says how wide the window is.
function setWindowWidth(width: number) {
  Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, value: width });
  window.dispatchEvent(new Event('resize'));
}

const runtime = jest.requireMock('../../src/auth/runtime') as {
  session: import('../../src/auth/session').Session;
  api: jest.Mock<Promise<unknown>, [string, string?, unknown?, string?]>;
};
const { session, api } = runtime;

const maria = { uid: 'uid-maria', display_name: 'Maria L.', email: 'maria.l@example.com', state: 'pending', requested_at: '2026-12-18T14:05:00Z', decided_at: null, version: 1 };
const sam = { uid: 'uid-sam', display_name: 'Sam K.', email: 'sam.k@example.com', state: 'approved', requested_at: '2026-12-17T09:30:00Z', decided_at: null, version: 3 };

let listAnswer: () => unknown;
let decideAnswer: () => unknown;

function answer(path: string): unknown {
  if (path === '/v1/auth/google' || path === '/v1/auth/refresh')
    return { id_token: 'id-token', refresh_token: 'refresh-token', expires_in: 3600 };
  if (path === '/v1/access') return { state: 'pending' };
  if (path.startsWith('/v1/admin/access-requests?')) return listAnswer();
  if (path === '/v1/admin/access-decisions') return decideAnswer();
  throw new ApiError(404);
}

beforeEach(async () => {
  listAnswer = () => ({ requests: [maria, sam], next_cursor: null });
  decideAnswer = () => ({ uid: 'uid-maria', state: 'approved', version: 2 });
  setWindowWidth(1280);
  router.canGoBack.mockReturnValue(false);
  for (const move of [router.push, router.back, router.replace]) move.mockClear();
  api.mockReset();
  api.mockImplementation(async (path: string) => answer(path));
  await session.signOut();
});

afterEach(cleanupWeb);

const metrics = { frame: { x: 0, y: 0, width: 1024, height: 768 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };

async function settle() {
  for (let round = 0; round < 5; round += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function openQueue() {
  await act(async () => {
    await session.signIn('credential');
  });
  await renderWeb(
    <SafeAreaProvider initialMetrics={metrics}>
      <AccessRequestsScreen />
    </SafeAreaProvider>,
  );
  await settle();
}

const named = (name: string) => buttonNamed(name);
const action = (label: string, email: string) => named(copy.actionName(label, email));

describe('AC4 · the wide table', () => {
  it('has no axe violations, and keeps a header row with every column', async () => {
    await openQueue();
    const table = document.querySelector('[role="table"]');
    expect(table).not.toBeNull();
    const headers = Array.from(document.querySelectorAll('[role="columnheader"]')).map((cell) => cell.textContent);
    expect(headers).toEqual([copy.columns.email, copy.columns.name, copy.columns.requested, copy.columns.status, copy.columns.actions]);
    expect(document.querySelectorAll('[role="row"]')).toHaveLength(3);
    expect(document.querySelectorAll('[role="cell"]')).toHaveLength(10);
    expect(document.querySelectorAll('h1')).toHaveLength(1);
    const mains = document.querySelectorAll('[role="main"]');
    expect(mains).toHaveLength(1);
    expect(mains[0].contains(table)).toBe(true);
    await expectNoAxeViolations();
  });

  it('names the filter group and exposes the current filter as pressed', async () => {
    await openQueue();
    const group = document.querySelector(`[role="group"][aria-label="${copy.filters.label}"]`);
    expect(group).not.toBeNull();
    const pressed = Array.from(group!.querySelectorAll('[aria-pressed]')).map((el) => [el.textContent, el.getAttribute('aria-pressed')]);
    expect(pressed).toEqual([
      [copy.filters.pending, 'true'],
      [copy.filters.approved, 'false'],
      [copy.filters.denied, 'false'],
      [copy.filters.all, 'false'],
    ]);
    named(copy.filters.approved).focus();
    await press('Enter');
    await settle();
    expect(named(copy.filters.approved).getAttribute('aria-pressed')).toBe('true');
    expect(document.activeElement).toBe(named(copy.filters.approved));
  });

  it('can be used from the keyboard alone, in reading order', async () => {
    await openQueue();
    const order: string[] = [];
    for (let step = 0; step < 9; step += 1) {
      await tab();
      const element = document.activeElement as HTMLElement;
      order.push(element.getAttribute('aria-label') ?? element.textContent ?? '');
    }
    expect(order).toEqual([
      copy.back,
      copy.filters.pending,
      copy.filters.approved,
      copy.filters.denied,
      copy.filters.all,
      copy.refresh,
      copy.actionName(copy.actions.approve, maria.email),
      copy.actionName(copy.actions.deny, maria.email),
      copy.actionName(copy.actions.revoke, sam.email),
    ]);
  });
});

describe('AC4 · what the live region says on the web', () => {
  const spoken = () => Array.from(document.querySelectorAll('[aria-live="polite"]')).map((region) => region.textContent);

  it('says the count after a load and after each filter change', async () => {
    await openQueue();
    expect(spoken()).toContain(copy.shown(2, false));
    listAnswer = () => ({ requests: [sam], next_cursor: null });
    named(copy.filters.approved).focus();
    await press('Enter');
    await settle();
    expect(spoken()).toContain(copy.shown(1, false));
    expect(spoken()).not.toContain(copy.shown(2, false));
  });

  it('says nothing about the requests once the admin is lost', async () => {
    await openQueue();
    listAnswer = () => {
      throw new ApiError(403, 'not_authorized');
    };
    named(copy.refresh).focus();
    await press('Enter');
    await settle();
    expect(document.activeElement?.textContent).toBe(copy.notAvailable.title);
    expect(spoken().join('')).toBe('');
    expect(document.body.textContent).not.toContain('example.com');
  });
});

describe('R9 · names and emails stay on screen only', () => {
  it('stores nothing in the browser and leaves the address and title free of them', async () => {
    await openQueue();
    action(copy.actions.approve, maria.email).focus();
    await press('Enter');
    await settle();
    expect(document.body.textContent).toContain(copy.done.approve(maria.email));
    expect(window.localStorage).toHaveLength(0);
    expect(window.sessionStorage).toHaveLength(0);
    expect(`${window.location.href} ${document.title}`).not.toMatch(/example\.com|Maria|uid-/);
  });
});

describe('the queue belongs to one sign-in', () => {
  it("clears the rows on sign-out, and never shows them or a late answer to the next account", async () => {
    await openQueue();
    expect(document.body.textContent).toContain(maria.email);
    let release: (value: unknown) => void = () => undefined;
    api.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));
    named(copy.refresh).focus();
    await press('Enter');
    await act(async () => {
      await session.signOut();
    });
    expect(document.body.textContent).toBe('');
    listAnswer = () => {
      throw new ApiError(403, 'not_authorized');
    };
    await act(async () => {
      await session.signIn('another-credential');
    });
    await act(async () => release({ requests: [maria, sam], next_cursor: null }));
    await settle();
    expect(document.querySelector('h1')?.textContent).toBe(copy.notAvailable.title);
    expect(document.body.textContent).toContain(copy.notAvailable.body);
    expect(document.body.textContent).not.toContain('example.com');
  });
});

describe('AC4 · the narrow cards', () => {
  it('has no axe violations, and labels every value with its column header', async () => {
    setWindowWidth(390);
    await openQueue();
    expect(document.querySelector('[role="table"]')).toBeNull();
    const emails = Array.from(document.querySelectorAll('h2')).map((h) => h.textContent);
    expect(emails).toEqual([maria.email, sam.email]);
    expect(document.querySelector('[role="list"], ul')?.getAttribute('aria-label')).toBe(copy.title);
    const card = document.querySelector('li');
    expect(card?.textContent).toContain(`${copy.columns.name}Maria L.`);
    expect(card?.textContent).toContain(copy.columns.requested);
    expect(card?.textContent).toContain(`${copy.columns.status}${copy.state.pending}`);
    await expectNoAxeViolations();
  });
});

describe('the table needs room', () => {
  it.each([
    [1039, false],
    [1040, true],
  ])('at %i px, the table is %s, and the filters and Refresh stay', async (width, table) => {
    setWindowWidth(width);
    await openQueue();
    expect(document.querySelector('[role="table"]') !== null).toBe(table);
    expect(document.querySelectorAll('li')).toHaveLength(table ? 0 : 2);
    expect(named(copy.refresh)).toBeTruthy();
  });
});

describe('AC4 · focus after a control that waits for an answer', () => {
  let stop: () => void;
  beforeEach(() => {
    stop = dropFocusWhenDisabled();
  });
  afterEach(() => stop());

  // Holds the next admin answer until the test gives it, as a value or a failure.
  function holdNext() {
    let answerWith: (make: () => unknown) => void = () => undefined;
    const held = new Promise<unknown>((resolve, reject) => {
      answerWith = (make) => {
        try {
          resolve(make());
        } catch (error) {
          reject(error as Error);
        }
      };
    });
    api.mockImplementationOnce(() => held);
    return async (make: () => unknown) => {
      await act(async () => answerWith(make));
      await settle();
    };
  }
  const fails = (status: number, code?: ConstructorParameters<typeof ApiError>[1]) => () => {
    throw new ApiError(status, code);
  };
  const rowsPage = (rows: unknown[], next_cursor: string | null = null) => () => ({ requests: rows, next_cursor });

  async function pressEnterOn(control: HTMLElement) {
    await act(async () => control.focus());
    await press('Enter');
    // While it waits, the pressed control keeps the focus, and the only ring (#241).
    expect(document.activeElement).toBe(control);
    expect(ringedNames()).toEqual([control.getAttribute('aria-label') ?? control.textContent]);
  }

  it.each([
    ['loads', rowsPage([maria])],
    ['fails', fails(503)],
  ])('Refresh keeps focus, with its ring, when the list %s', async (_, answer) => {
    await openQueue();
    const give = holdNext();
    await pressEnterOn(named(copy.refresh));
    await give(answer);
    expect(document.activeElement).toBe(named(copy.refresh));
    expect(ringedNames()).toEqual([copy.refresh]);
  });

  it('Load more moves to the first new email, or keeps focus when it fails', async () => {
    listAnswer = rowsPage([maria], 'bmV4dA');
    await openQueue();
    const giveFailure = holdNext();
    await pressEnterOn(named(copy.loadMore));
    await giveFailure(fails(503));
    expect(document.activeElement).toBe(named(copy.loadMore));
    expect(ringedNames()).toEqual([copy.loadMore]);
    const giveRows = holdNext();
    await pressEnterOn(named(copy.loadMore));
    await giveRows(rowsPage([sam]));
    expect(document.activeElement?.textContent).toBe(sam.email);
    expect(ringedNames()).toEqual([]);
  });

  it('Load more with nothing new moves to the last email instead of dropping focus', async () => {
    listAnswer = rowsPage([maria, sam], 'bmV4dA');
    await openQueue();
    const give = holdNext();
    await pressEnterOn(named(copy.loadMore));
    await give(rowsPage([]));
    expect(document.activeElement?.textContent).toBe(sam.email);
  });

  it('Try again keeps focus when it fails, and gives it to the heading when it works', async () => {
    await openQueue();
    listAnswer = fails(503);
    named(copy.refresh).focus();
    await press('Enter');
    await settle();
    const giveFailure = holdNext();
    await pressEnterOn(named(copy.loadError.action));
    await giveFailure(fails(503));
    expect(document.activeElement).toBe(named(copy.loadError.action));
    expect(ringedNames()).toEqual([copy.loadError.action]);
    const giveRows = holdNext();
    await pressEnterOn(named(copy.loadError.action));
    await giveRows(rowsPage([maria]));
    expect(document.activeElement).toBe(document.querySelector('h1'));
  });

  it.each([
    ['is saved', () => ({ uid: 'uid-maria', state: 'approved', version: 2 }), copy.state.approved],
    ['is refused (400)', fails(400), copy.rejected(maria.email)],
    ['conflicts', fails(409, 'version_conflict'), copy.conflict],
    ['finds no request', fails(404, 'access_request_not_found'), copy.notFound(maria.email)],
    ['finds an account being deleted', fails(409, 'account_deletion_pending'), copy.beingDeleted(maria.email)],
    ['is uncertain (503)', fails(503), `${copy.uncertain.title(maria.email)} ${copy.uncertain.body}`],
    ['is uncertain (unreadable answer)', () => ({ ok: true }), `${copy.uncertain.title(maria.email)} ${copy.uncertain.body}`],
    ['loses the admin (403)', fails(403, 'not_authorized'), copy.notAvailable.title],
  ])('a decision that %s moves focus to its outcome, and leaves no ring behind', async (_, answer, focused) => {
    await openQueue();
    const give = holdNext();
    await pressEnterOn(action(copy.actions.approve, maria.email));
    await give(answer);
    expect(document.activeElement?.textContent).toBe(focused);
    expect(ringedNames()).toEqual([]);
  });

  it('a confirmed decision that is refused moves focus to its message too', async () => {
    await openQueue();
    action(copy.actions.deny, maria.email).focus();
    await press('Enter');
    const give = holdNext();
    await pressEnterOn(named(copy.confirmDeny.confirm));
    await give(fails(400));
    expect(document.activeElement?.textContent).toBe(copy.rejected(maria.email));
    expect(ringedNames()).toEqual([]);
  });

  it('a saved decision whose row has left the list moves focus to its message', async () => {
    await openQueue();
    const giveDecision = holdNext();
    await pressEnterOn(action(copy.actions.approve, maria.email));
    const giveList = holdNext();
    // A click that moves no focus, as in Safari, so the reader is still on the row that goes.
    await act(async () => named(copy.refresh).click());
    await giveDecision(() => ({ uid: 'uid-maria', state: 'approved', version: 2 }));
    expect(document.activeElement?.textContent).toBe(copy.done.approve(maria.email));
    // The refresh finishes later, and leaves the reader on that message.
    await giveList(rowsPage([sam]));
    expect(document.activeElement?.textContent).toBe(copy.done.approve(maria.email));
  });

  it.each([
    ['Refresh', () => named(copy.refresh), rowsPage([maria])],
    ['Refresh that fails', () => named(copy.refresh), fails(503)],
    ['Approve', () => action(copy.actions.approve, maria.email), () => ({ uid: 'uid-maria', state: 'approved', version: 2 })],
    ['Approve whose row has left the list', () => action(copy.actions.approve, maria.email), fails(404, 'access_request_not_found')],
    ['Approve with an uncertain outcome', () => action(copy.actions.approve, maria.email), fails(503)],
  ])('%s leaves focus alone when the reader has moved on', async (_, control, answer) => {
    await openQueue();
    const give = holdNext();
    await pressEnterOn(control());
    named(copy.filters.all).focus();
    await give(answer);
    expect(document.activeElement).toBe(named(copy.filters.all));
  });
});

describe('AC4 · links work from the keyboard', () => {
  const back = () => Array.from(document.querySelectorAll<HTMLElement>('a')).find((link) => link.textContent === copy.back)!;

  it('Back follows Enter, to the screen before or to the home screen', async () => {
    await openQueue();
    expect(back().getAttribute('href')).toBe('/access');
    back().focus();
    await press('Enter');
    expect(router.replace.mock.calls).toEqual([['/access']]);
    router.canGoBack.mockReturnValue(true);
    await press('Enter');
    expect(router.back).toHaveBeenCalledTimes(1);
    expect(router.replace).toHaveBeenCalledTimes(1);
  });

  it('Back never lets the browser follow the address, which would reload the app', async () => {
    await openQueue();
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    await act(async () => {
      back().dispatchEvent(click);
    });
    expect(click.defaultPrevented).toBe(true);
    expect(router.replace).toHaveBeenCalledTimes(1);
  });

  it('Back follows Enter on the not-available page, its only control', async () => {
    listAnswer = () => {
      throw new ApiError(403, 'not_authorized');
    };
    await openQueue();
    back().focus();
    await press('Enter');
    expect(router.replace.mock.calls).toEqual([['/access']]);
  });

  it('Review access requests follows Enter', async () => {
    await act(async () => {
      await session.signIn('credential');
    });
    await renderWeb(<AdminEntry />);
    await settle();
    document.querySelector('a')!.focus();
    await press('Enter');
    expect(router.push.mock.calls).toEqual([['/admin/access-requests']]);
  });
});

describe('AC1 · AC4 · opening the page', () => {
  it('names nothing of the admin page until the first answer, and keeps focus on its one heading', async () => {
    let release: (value: unknown) => void = () => undefined;
    listAnswer = () => new Promise((resolve) => (release = resolve));
    await openQueue();
    const h1 = document.querySelector('h1');
    expect(h1?.textContent).toBe(accessCopy.checking.title);
    expect(document.activeElement).toBe(h1);
    expect(document.title).toBe(documentTitle(accessCopy.checking.title));
    expect(document.querySelectorAll('button, [role="button"], [role="group"]')).toHaveLength(0);
    expect(document.body.textContent).not.toContain(copy.title);
    await expectNoAxeViolations();
    await act(async () => release({ requests: [maria], next_cursor: null }));
    await settle();
    expect(document.activeElement).toBe(h1);
    expect(h1?.textContent).toBe(copy.title);
    expect(document.title).toBe(documentTitle(copy.title));
  });

  it('shows the neutral error, with no axe violations, when the first check fails', async () => {
    listAnswer = () => {
      throw new ApiError(503);
    };
    await openQueue();
    expect(document.querySelector('h1')?.textContent).toBe(accessCopy.error.title);
    expect(document.title).toBe(documentTitle(accessCopy.error.title));
    expect(document.querySelectorAll('button, [role="button"]')).toHaveLength(1);
    expect(document.body.textContent).not.toContain(copy.title);
    await expectNoAxeViolations();
  });

  it('leaves focus where the reader moved it while the first answer was on its way', async () => {
    let release: (value: unknown) => void = () => undefined;
    listAnswer = () => new Promise((resolve) => (release = resolve));
    await openQueue();
    const back = document.querySelector('a')!;
    back.focus();
    await act(async () => release({ requests: [maria], next_cursor: null }));
    await settle();
    expect(document.activeElement).toBe(back);
  });

  it('says that the page is not available to a non-admin', async () => {
    listAnswer = () => {
      throw new ApiError(403, 'not_authorized');
    };
    await openQueue();
    const spoken = Array.from(document.querySelectorAll('[aria-live="polite"]')).map((region) => region.textContent);
    expect(spoken).toEqual([copy.notAvailable.title]);
  });
});

describe('R9 · a hostile display name is only text', () => {
  const hostile = '<img src=x onerror="alert(1)"><script>alert(2)</script>'.padEnd(256, 'W');

  it.each([1280, 390])('at %i px it is shown as written, wraps, and stays out of the app sentences', async (width) => {
    setWindowWidth(width);
    listAnswer = () => ({ requests: [{ ...maria, display_name: hostile }], next_cursor: null });
    await openQueue();
    const name = () => Array.from(document.querySelectorAll<HTMLElement>('[dir="auto"]')).filter((el) => el.textContent === hostile && el.childElementCount === 0);
    expect(name()).toHaveLength(1);
    expect(getComputedStyle(name()[0]).overflowWrap).toBe('anywhere');
    action(copy.actions.deny, maria.email).focus();
    await press('Enter');
    await settle();
    const group = document.activeElement as HTMLElement;
    expect(group.getAttribute('role')).toBe('group');
    expect(name()).toHaveLength(2);
    for (const id of ['aria-labelledby', 'aria-describedby'])
      expect(document.getElementById(group.getAttribute(id) ?? '')?.textContent).not.toContain('<img');
    expect(document.querySelectorAll('img, script')).toHaveLength(0);
    await expectNoAxeViolations();
  });
});

describe('AC4 · the inline confirmation', () => {
  it('opens as a labelled group that takes focus, and Escape returns focus to Deny', async () => {
    await openQueue();
    action(copy.actions.deny, maria.email).focus();
    await press('Enter');
    await settle();
    const group = document.activeElement as HTMLElement;
    expect(group.getAttribute('role')).toBe('group');
    const label = document.getElementById(group.getAttribute('aria-labelledby') ?? '');
    expect(label?.textContent).toBe(copy.confirmDeny.question(maria.email));
    const description = document.getElementById(group.getAttribute('aria-describedby') ?? '');
    expect(description?.textContent).toBe(copy.confirmDeny.body);
    await expectNoAxeViolations();
    await press('Escape');
    await settle();
    expect(document.querySelector('[aria-labelledby]')).toBeNull();
    expect(document.activeElement).toBe(action(copy.actions.deny, maria.email));
  });

  it('Cancel returns focus to Revoke and sends nothing', async () => {
    await openQueue();
    action(copy.actions.revoke, sam.email).focus();
    await press('Enter');
    await settle();
    named(copy.cancel).focus();
    await press('Enter');
    await settle();
    expect(document.activeElement).toBe(action(copy.actions.revoke, sam.email));
    expect(api.mock.calls.filter(([path]) => path === '/v1/admin/access-decisions')).toHaveLength(0);
  });

  it('moves focus to the row status after a decision, and announces it politely', async () => {
    decideAnswer = () => ({ uid: 'uid-sam', state: 'denied', version: 4 });
    await openQueue();
    action(copy.actions.revoke, sam.email).focus();
    await press('Enter');
    await settle();
    named(copy.confirmRevoke.confirm).focus();
    await press('Enter');
    await settle();
    expect(document.activeElement?.textContent).toBe(copy.state.denied);
    expect(document.querySelector('[role="status"]')?.textContent).toContain(copy.done.revoke(sam.email));
    await expectNoAxeViolations();
  });

  it('moves focus to the alert after a conflict', async () => {
    decideAnswer = () => {
      throw new ApiError(409, 'version_conflict');
    };
    await openQueue();
    action(copy.actions.approve, maria.email).focus();
    await press('Enter');
    await settle();
    expect(document.activeElement?.textContent).toContain(copy.conflict);
    expect(document.querySelector('[role="alert"]')?.textContent).toContain(copy.conflict);
  });
});

describe('AC1 · the Admin entry on the web', () => {
  it('renders an h2 and a link only after the server says this is the admin, with no axe violations', async () => {
    await act(async () => {
      await session.signIn('credential');
    });
    await renderWeb(<AdminEntry />);
    await settle();
    expect(document.querySelector('h2')?.textContent).toBe(copy.entry.heading);
    const link = document.querySelector('a');
    expect(link?.textContent).toBe(copy.entry.link);
    expect(link?.getAttribute('href')).toBe('/admin/access-requests');
    await expectNoAxeViolations();
  });

  it('renders nothing for a non-admin', async () => {
    listAnswer = () => {
      throw new ApiError(403, 'not_authorized');
    };
    await act(async () => {
      await session.signIn('credential');
    });
    const { container } = await renderWeb(<AdminEntry />);
    await settle();
    expect(container.textContent).toBe('');
  });
});
