import { act, useState } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AccessScreen } from '../../src/access/AccessScreen';
import { PoliteAnnouncement, useApprovalArrival } from '../../src/access/arrival';
import type { SessionState } from '../../src/auth/session';
import { ApiError } from '../../src/auth/transport';
import { buttonNamed, cleanupWeb, dropFocusWhenDisabled, expectNoAxeViolations, press, renderWeb } from './support/dom';

// The screen reads the app's one session; here it is a real Session over a fake accounts API.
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

const runtime = jest.requireMock('../../src/auth/runtime') as {
  session: import('../../src/auth/session').Session;
  api: jest.Mock<Promise<unknown>, [string, string?, unknown?, string?]>;
};
const { session, api } = runtime;

type Answer = () => unknown;
let accessAnswer: Answer;
let requestAnswer: Answer;
let holdNext: { path: string; release?: () => void } | undefined;

function answer(path: string): unknown {
  if (path === '/v1/auth/google' || path === '/v1/auth/refresh')
    return { id_token: 'id-token', refresh_token: 'refresh-token', expires_in: 3600 };
  if (path === '/v1/access') return accessAnswer();
  if (path === '/v1/access/request') return requestAnswer();
  throw new ApiError(404);
}

beforeEach(async () => {
  accessAnswer = () => ({ state: 'missing' });
  requestAnswer = () => ({ state: 'pending' });
  holdNext = undefined;
  api.mockReset();
  api.mockImplementation(async (path: string) => {
    if (holdNext?.path === path) {
      const held = holdNext;
      holdNext = undefined;
      await new Promise<void>((resolve) => {
        held.release = resolve;
      });
    }
    return answer(path);
  });
  await session.signOut();
});

afterEach(cleanupWeb);

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };

async function openAccess(access: Answer) {
  accessAnswer = access;
  await act(async () => {
    await session.signIn('credential');
  });
  return renderWeb(
    <SafeAreaProvider initialMetrics={metrics}>
      <AccessScreen />
    </SafeAreaProvider>,
  );
}

const heading = () => document.querySelector('h1')?.textContent;

// Presses `name` from the keyboard and settles the held call. The button keeps the focus while it
// works, in a browser that takes focus from a disabled one (#241).
async function pressAndSettle(name: string, path: string, meanwhile: () => void = () => undefined) {
  const held: { path: string; release?: () => void } = { path };
  holdNext = held;
  const button = buttonNamed(name);
  const stop = dropFocusWhenDisabled();
  await act(async () => button.focus());
  await press('Enter');
  expect(document.activeElement).toBe(button);
  await act(async () => meanwhile());
  await act(async () => held.release?.());
  await settle();
  stop();
}

// Lets every queued answer and state change finish.
async function settle() {
  for (let round = 0; round < 5; round += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

describe('focus after a press that leaves the student on the same screen', () => {
  it('stays on Request access after the request fails', async () => {
    await openAccess(() => ({ state: 'missing' }));
    requestAnswer = () => {
      throw new TypeError('Network request failed');
    };
    await pressAndSettle('Request access', '/v1/access/request');
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("We couldn't send your request.");
    expect(document.activeElement).toBe(buttonNamed('Request access'));
  });

  it('stays on Check again after a check that finds no change', async () => {
    await openAccess(() => ({ state: 'pending' }));
    await pressAndSettle('Check again', '/v1/access');
    expect(document.querySelector('[role="status"]')?.textContent).toContain('Still waiting for approval.');
    expect(document.activeElement).toBe(buttonNamed('Check again'));
  });

  it('stays on Check again after a check that fails', async () => {
    await openAccess(() => ({ state: 'pending' }));
    accessAnswer = () => {
      throw new ApiError(503);
    };
    await pressAndSettle('Check again', '/v1/access');
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("We couldn't check right now.");
    expect(document.activeElement).toBe(buttonNamed('Check again'));
  });

  it('stays on Try again after a retry that fails', async () => {
    await openAccess(() => {
      throw new ApiError(503);
    });
    expect(heading()).toBe("We couldn't check your access");
    await pressAndSettle('Try again', '/v1/access');
    expect(heading()).toBe("We couldn't check your access");
    expect(document.activeElement).toBe(buttonNamed('Try again'));
  });

  it('moves to the new heading instead when the screen changes', async () => {
    await openAccess(() => ({ state: 'pending' }));
    accessAnswer = () => ({ state: 'denied' });
    await pressAndSettle('Check again', '/v1/access');
    expect(heading()).toBe('Access not granted');
    expect(document.activeElement).toBe(document.querySelector('h1'));
  });
});

describe('when this account cannot ask for access', () => {
  it('hides Request access and moves focus to the heading', async () => {
    await openAccess(() => ({ state: 'missing' }));
    requestAnswer = () => {
      throw new ApiError(403, 'profile_unusable');
    };
    await pressAndSettle('Request access', '/v1/access/request');
    expect(document.querySelector('[role="alert"]')?.textContent).toContain(
      "This account can't be used to request access. Sign out and try a different Google account, or contact your program administrator.",
    );
    expect(document.querySelectorAll('button')).toHaveLength(2);
    expect(document.activeElement).toBe(document.querySelector('h1'));
  });
});

describe('a reader who has moved on while access is asked for (#241)', () => {
  it('stays where they are when Request access goes away', async () => {
    await openAccess(() => ({ state: 'missing' }));
    requestAnswer = () => {
      throw new ApiError(403, 'profile_unusable');
    };
    await pressAndSettle('Request access', '/v1/access/request', () => buttonNamed('Sign out').focus());
    expect(document.querySelectorAll('button')).toHaveLength(2);
    expect(document.activeElement).toBe(buttonNamed('Sign out'));
  });
});

// The success tick in a notice. Only "Your request is saved." draws it.
const tick = 'm5 12.5 4.2 4.2L19 7';
const drawsTick = () => Array.from(document.querySelectorAll('path')).some((path) => path.getAttribute('d') === tick);

describe('notice marks', () => {
  it('draws the tick for a saved request', async () => {
    await openAccess(() => ({ state: 'missing' }));
    buttonNamed('Request access').focus();
    await press('Enter');
    await settle();
    expect(document.querySelector('[role="status"]')?.textContent).toContain('Your request is saved.');
    expect(drawsTick()).toBe(true);
  });

  it('draws no tick for Still waiting', async () => {
    await openAccess(() => ({ state: 'pending' }));
    await pressAndSettle('Check again', '/v1/access');
    expect(document.querySelector('[role="status"]')?.textContent).toContain('Still waiting for approval.');
    expect(drawsTick()).toBe(false);
  });

  it('draws no tick for Your access has changed', async () => {
    await openAccess(() => ({ state: 'approved' }));
    accessAnswer = () => ({ state: 'pending' });
    await act(async () => {
      await session.checkAccess();
    });
    await settle();
    expect(document.querySelector('[role="status"]')?.textContent).toContain('Your access has changed.');
    expect(drawsTick()).toBe(false);
  });
});

describe('the web page title', () => {
  it('names each state after its heading and the app, and gives the title back on leaving', async () => {
    document.title = 'CaseStudy Tech';
    await openAccess(() => ({ state: 'missing' }));
    expect(document.title).toBe('Request access · CaseStudy Tech');
    buttonNamed('Request access').focus();
    await press('Enter');
    await settle();
    expect(document.title).toBe('Waiting for approval · CaseStudy Tech');
    await cleanupWeb();
    expect(document.title).toBe('CaseStudy Tech');
  });

  it.each([
    ['Access not granted', () => ({ state: 'denied' })],
    ["We couldn't check your access", () => {
      throw new ApiError(503);
    }],
  ])('names the %s screen', async (title, access) => {
    await openAccess(access);
    expect(document.title).toBe(`${title} · CaseStudy Tech`);
  });

  it('has no axe problems while waiting', async () => {
    await openAccess(() => ({ state: 'pending' }));
    await expectNoAxeViolations();
  });
});

describe('saying access is approved on the web', () => {
  const waiting: SessionState = { status: 'authenticated', account: 1, access: 'pending' };
  const approved: SessionState = { status: 'authenticated', account: 1, access: 'approved' };
  let move: (state: SessionState) => void = () => undefined;
  let takeFocus: () => boolean = () => false;

  function Harness() {
    const [state, setState] = useState<SessionState>(waiting);
    move = setState;
    const { announcement, takeArrivalFocus } = useApprovalArrival(state, state.status === 'authenticated' && state.access === 'approved', true);
    takeFocus = takeArrivalFocus;
    return <PoliteAnnouncement text={announcement} />;
  }

  const region = () => document.querySelector('[aria-live="polite"]');

  it('fills a polite live region that was already on the page', async () => {
    await renderWeb(<Harness />);
    expect(region()).not.toBeNull();
    expect(region()?.textContent).toBe('');
    await act(async () => move(approved));
    expect(region()?.textContent).toBe('Your access is approved.');
  });

  it('says nothing for a student who was approved from the start', async () => {
    await renderWeb(<Harness />);
    await act(async () => move({ status: 'authenticated', account: 2, access: 'approved' }));
    expect(region()?.textContent).toBe('');
  });

  it('lets the sign-in screen take focus once after a session ends, because the control that had it is gone (#241)', async () => {
    await renderWeb(<Harness />);
    await act(async () => move({ status: 'authenticated', account: 2, access: 'approved' }));
    expect(takeFocus()).toBe(false);
    await act(async () => move({ status: 'anonymous', notice: 'Your session ended.' }));
    expect(takeFocus()).toBe(true);
    expect(takeFocus()).toBe(false);
  });

  it('leaves focus alone when signing in fails, since no one was signed in', async () => {
    await renderWeb(<Harness />);
    await act(async () => move({ status: 'anonymous' }));
    takeFocus();
    await act(async () => move({ status: 'loading' }));
    await act(async () => move({ status: 'error', error: 'Synthetic refusal.' }));
    expect(takeFocus()).toBe(false);
  });
});
