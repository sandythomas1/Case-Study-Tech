import { act, type ReactElement } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AccessRequestsScreen } from '../../src/admin/AccessRequestsScreen';
import { AdminEntry } from '../../src/admin/AdminEntry';
import { adminCopy as copy } from '../../src/admin/copy';
import { ApiError } from '../../src/auth/transport';
import { buttonNamed, cleanupWeb, expectNoAxeViolations, press, renderWeb, tab } from './support/dom';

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

jest.mock('expo-router', () => {
  const { cloneElement } = jest.requireActual('react') as typeof import('react');
  const router = { back: jest.fn(), replace: jest.fn(), canGoBack: jest.fn(() => false) };
  return {
    Link: ({ children, href }: { children: ReactElement<{ href?: string }>; href: string }) => cloneElement(children, { href }),
    useRouter: () => router,
    router,
  };
});

// jsdom has no layout, so each test says whether the window is wide or narrow.
jest.mock('../../src/theme/layout', () => {
  const actual = jest.requireActual('../../src/theme/layout');
  let mode = 'wide';
  return { ...actual, useLayoutMode: () => mode, setLayoutModeForTest: (next: string) => (mode = next) };
});
const { setLayoutModeForTest } = jest.requireMock('../../src/theme/layout') as {
  setLayoutModeForTest(mode: 'wide' | 'stacked'): void;
};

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
  setLayoutModeForTest('wide');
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
    setLayoutModeForTest('stacked');
    await openQueue();
    expect(document.querySelector('[role="table"]')).toBeNull();
    expect(Array.from(document.querySelectorAll('h2')).map((h) => h.textContent)).toEqual([copy.filters.pending]);
    const emails = Array.from(document.querySelectorAll('h3')).map((h) => h.textContent);
    expect(emails).toEqual([maria.email, sam.email]);
    const card = document.querySelector('li');
    expect(card?.textContent).toContain(`${copy.columns.name}Maria L.`);
    expect(card?.textContent).toContain(copy.columns.requested);
    expect(card?.textContent).toContain(`${copy.columns.status}${copy.state.pending}`);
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
