import { act } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ApiError } from '../../src/auth/transport';
import { ConnectivityContext } from '../../src/preparation/connectivity';
import { reportCopy } from '../../src/report/copy';
import { sessionCopy } from '../../src/session/copy';
import { SessionScreen } from '../../src/session/SessionScreen';
import type { StartRequest } from '../../src/session/startRequest';
import { buttonNamed, cleanupWeb, expectNoAxeViolations, finishModalAnimations, focusedName, press, recordSpoken, renderWeb } from './support/dom';

// The screen talks to the app's one session; here it is a real Session over a fake API.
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

// Outside a navigator: the router and the leave guard are stand-ins.
jest.mock('expo-router', () => {
  const dismissTo = jest.fn();
  return {
    useRouter: () => ({ dismissTo }),
    useNavigation: () => ({ dispatch: jest.fn() }),
    usePreventRemove: jest.fn(),
    dismissTo,
  };
});

jest.mock('../../src/theme/layout', () => {
  const actual = jest.requireActual('../../src/theme/layout');
  return { ...actual, useLayoutMode: () => 'wide' };
});

const { session, api } = jest.requireMock('../../src/auth/runtime') as {
  session: import('../../src/auth/session').Session;
  api: jest.Mock<Promise<unknown>, [string, string?, unknown?, string?]>;
};

const name = 'Jordan';
const request: StartRequest = { scenarioId: 'routine_intake', format: 'text', optedIn: false, clientName: name, avatarTone: 'sage' };
let endAnswer: () => unknown;
let turnAnswer: () => unknown;
let startRemaining: number;

function answer(path: string): unknown {
  if (path === '/v1/auth/google' || path === '/v1/auth/refresh')
    return { id_token: 'id-token', refresh_token: 'refresh-token', expires_in: 3600 };
  if (path === '/v1/access') return { state: 'approved' };
  if (path === '/v1/sessions') return { session_id: 'test-session-id', state: 'state-0', time_limit_ms: 600000, remaining_ms: startRemaining };
  if (path === '/v1/sessions/turns') return turnAnswer();
  if (path === '/v1/sessions/end') return endAnswer();
  throw new ApiError(404);
}

beforeEach(async () => {
  startRemaining = 600000;
  turnAnswer = () => ({ reply: 'School has been a lot.', state: 'state-1', remaining_ms: 590000, conduct: 'none' });
  endAnswer = () => ({ outcome: 'unscored', reason: 'grading_unavailable', ended_by: 'student' });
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

async function openSession() {
  await act(async () => {
    await session.signIn('credential');
  });
  await renderWeb(
    <SafeAreaProvider initialMetrics={metrics}>
      <ConnectivityContext.Provider value={{ online: true, recheck: () => undefined }}>
        <SessionScreen request={request} />
      </ConnectivityContext.Provider>
    </SafeAreaProvider>,
  );
  await settle();
}

const messageBox = () => document.querySelector<HTMLTextAreaElement>('textarea');
const turnCalls = () => api.mock.calls.filter(([path]) => path === '/v1/sessions/turns');

// Types into the box the way a browser does, so React sees the change.
async function typeInBox(text: string) {
  const box = messageBox() as HTMLTextAreaElement;
  const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
  await act(async () => {
    setValue?.call(box, text);
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

// Opens the end confirmation from the keyboard and confirms it.
async function endFromKeyboard({ check }: { check?: () => Promise<void> } = {}) {
  await act(async () => buttonNamed(sessionCopy.end.label).focus());
  await press('Enter');
  await finishModalAnimations();
  await settle();
  expect(focusedName()).toBe(sessionCopy.confirmEnd.cancel);
  await check?.();
  const dialog = document.querySelector(`[role="dialog"][aria-label="${sessionCopy.confirmEnd.title}"]`);
  const confirm = Array.from(dialog?.querySelectorAll<HTMLElement>('[role="button"], button') ?? []).filter(
    (button) => button.textContent === sessionCopy.confirmEnd.confirm,
  );
  expect(confirm).toHaveLength(1);
  await act(async () => confirm[0].focus());
  await press('Enter');
  await settle();
  await finishModalAnimations();
  await settle();
}

async function keyDown(init: KeyboardEventInit) {
  const target = document.activeElement as HTMLElement;
  let event: KeyboardEvent | undefined;
  await act(async () => {
    event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(event);
  });
  return event as KeyboardEvent;
}

describe('the text session on the web', () => {
  it('opens with focus in the message box and passes axe while active', async () => {
    await openSession();
    expect(document.activeElement).toBe(messageBox());
    expect(document.title).toBe(`Practice with ${name} · CaseStudy Tech`);
    const thread = document.querySelector('[role="log"]');
    expect(thread?.getAttribute('aria-label')).toBe(sessionCopy.thread.name);
    expect(thread?.getAttribute('tabindex')).toBe('0');
    expect(thread?.getAttribute('aria-live')).not.toBe('polite');
    expect(document.querySelector('[role="timer"]')).not.toBeNull();
    expect(buttonNamed(sessionCopy.composer.sendName).textContent).toBe(sessionCopy.composer.send);
    await expectNoAxeViolations();
  });

  it('sends with Ctrl+Enter or Cmd+Enter, but Enter alone starts a new line', async () => {
    await openSession();
    await typeInBox('Hello there');
    const plain = await keyDown({ key: 'Enter' });
    expect(plain.defaultPrevented).toBe(false);
    expect(turnCalls()).toHaveLength(0);
    const send = await keyDown({ key: 'Enter', ctrlKey: true });
    expect(send.defaultPrevented).toBe(true);
    await settle();
    expect(turnCalls()).toHaveLength(1);
    expect(turnCalls()[0][2]).toEqual({ state: 'state-0', text: 'Hello there' });
    await typeInBox('And again');
    await keyDown({ key: 'Enter', metaKey: true });
    await settle();
    expect(turnCalls()).toHaveLength(2);
  });

  it('reads the client turn out once in a polite live region, and passes axe with turns', async () => {
    await openSession();
    await typeInBox('Hello there');
    await act(async () => buttonNamed(sessionCopy.composer.sendName).click());
    await settle();
    const polite = Array.from(document.querySelectorAll('[aria-live="polite"]')).map((region) => region.textContent);
    expect(polite).toContain(`${name}: School has been a lot.`);
    expect(polite.some((text) => text?.includes('Hello there'))).toBe(false);
    await expectNoAxeViolations();
  });

  it('confirms the end with focus on "Keep practicing", then shows the ended card with its heading focused', async () => {
    await openSession();
    await endFromKeyboard({ check: expectNoAxeViolations });
    expect(focusedName()).toBe(sessionCopy.ended.student.title);
    expect(document.title).toBe(`${sessionCopy.documentTitle.ended} · CaseStudy Tech`);
    expect(document.querySelector('[role="timer"]')).toBeNull();
    expect(messageBox()).toBeNull();
    await expectNoAxeViolations();
  });

  it('drops the conversation and its state as the page is put away, so Back shows none of it', async () => {
    await openSession();
    await typeInBox('Said before leaving');
    await act(async () => buttonNamed(sessionCopy.composer.sendName).click());
    await settle();
    await typeInBox('An unsent draft');
    expect(document.body.textContent).toContain('School has been a lot.');

    // The page must already be clear when the browser stores it, before any later render.
    let storedPage = '';
    let storedBox: HTMLTextAreaElement | null = null;
    await act(async () => {
      window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
      storedPage = document.body.textContent ?? '';
      storedBox = messageBox();
    });
    for (const said of ['Said before leaving', 'School has been a lot.', 'An unsent draft']) expect(storedPage).not.toContain(said);
    expect(storedBox).toBeNull();
    expect(storedPage).toContain(sessionCopy.lost.title);

    // Back from the cache: the lost card, and a new session starts without the old state.
    await act(async () => {
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    });
    await settle();
    expect(focusedName()).toBe(sessionCopy.lost.title);
    await act(async () => buttonNamed(sessionCopy.lost.restart).click());
    await settle();
    await typeInBox('A fresh start');
    await act(async () => buttonNamed(sessionCopy.composer.sendName).click());
    await settle();
    expect(turnCalls().at(-1)?.[2]).toEqual({ state: 'state-0', text: 'A fresh start' });
    expect(api.mock.calls.filter(([path]) => path === '/v1/sessions/end')).toHaveLength(0);
  });

  it('stops listening for the page being put away once the screen is gone', async () => {
    const added = jest.spyOn(window, 'addEventListener');
    const removed = jest.spyOn(window, 'removeEventListener');
    await openSession();
    const listener = added.mock.calls.find(([type]) => type === 'pagehide')?.[1];
    expect(listener).toBeDefined();
    await cleanupWeb();
    expect(removed).toHaveBeenCalledWith('pagehide', listener);
    added.mockRestore();
    removed.mockRestore();
  });

  it('puts its content in one main landmark (#45 B2)', async () => {
    await openSession();
    const mains = document.querySelectorAll('main, [role="main"]');
    expect(mains).toHaveLength(1);
    expect(mains[0].contains(document.querySelector('[role="log"]'))).toBe(true);
    expect(mains[0].contains(messageBox())).toBe(true);
  });

  it('shows the app\'s focus ring, drawn inside, on the conversation log (#45 B1)', async () => {
    await openSession();
    const log = () => document.querySelector('[role="log"]') as HTMLElement;
    expect(getComputedStyle(log()).outlineWidth).not.toBe('3px');
    await act(async () => log().focus());
    expect(getComputedStyle(log()).outlineWidth).toBe('3px');
    expect(getComputedStyle(log()).outlineStyle).toBe('solid');
    expect(Number.parseFloat(getComputedStyle(log()).outlineOffset)).toBeLessThan(0);
    await act(async () => log().blur());
    expect(getComputedStyle(log()).outlineWidth).not.toBe('3px');
  });

  it('lets the keyboard scroll the waiting screen, and rings only that area when it has focus (#45, WCAG 2.1.1)', async () => {
    endAnswer = () => new Promise(() => undefined);
    await openSession();
    await endFromKeyboard();
    expect(focusedName()).toBe(reportCopy.W6);
    const area = () => document.querySelector('[data-testid="session-waiting"]') as HTMLElement;
    expect(area().getAttribute('tabindex')).toBe('0');
    expect(area().getAttribute('role')).toBe('region');
    expect(area().getAttribute('aria-label')).toBe(reportCopy.W6);
    // The heading inside takes focus as the wait begins; that must not ring the whole screen.
    expect(getComputedStyle(area()).outlineWidth).not.toBe('3px');
    await act(async () => area().focus());
    expect(getComputedStyle(area()).outlineWidth).toBe('3px');
    await expectNoAxeViolations();
  });

  it('keeps the conversation readable at 400% zoom: the log keeps its height and the screen scrolls (#45 D1, WCAG 1.4.10)', async () => {
    await openSession();
    const frame = document.querySelector('[role="log"]')?.parentElement as HTMLElement;
    expect(Number.parseFloat(getComputedStyle(frame).minHeight)).toBeGreaterThanOrEqual(160);
    // A fixed (not percentage) flex basis: in the scrolling screen a 0% basis would size the log
    // to the whole conversation, so the log would stop scrolling and push the message box away.
    expect(getComputedStyle(frame).flexBasis).toBe('0px');
    // When header, log and message box don't fit, the whole screen scrolls, so nothing is cut off.
    const screenScroller = (element: Element | null) => {
      for (let node = element?.parentElement; node; node = node.parentElement)
        if (getComputedStyle(node).overflowY === 'auto') return node;
      return null;
    };
    const header = document.querySelector('[data-testid="session-header"]');
    expect(screenScroller(header)).not.toBeNull();
    expect(screenScroller(frame)).toBe(screenScroller(header));
    expect(screenScroller(messageBox())).toBe(screenScroller(header));
  });

  it('lets the timer and End session wrap onto two lines on a narrow screen (#45 D1)', async () => {
    await openSession();
    const controls = document.querySelector('[data-testid="session-header-controls"]') as HTMLElement;
    expect(getComputedStyle(controls).flexWrap).toBe('wrap');
    expect(controls.contains(buttonNamed(sessionCopy.end.label))).toBe(true);
  });

  it('puts Try again under the keyboard when the end fails', async () => {
    endAnswer = () => {
      throw new TypeError('Network request failed');
    };
    await openSession();
    await endFromKeyboard();
    expect(focusedName()).toBe(sessionCopy.endFailed.action);
    expect(document.querySelector('[role="alert"]')?.textContent).toContain(sessionCopy.endFailed.title);
    await expectNoAxeViolations();
  });
});

describe('while a session is graded, on the web', () => {
  // Whether the browser would ask before unloading the page now.
  const unloadIsHeld = () => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };
  const announcer = () => document.querySelector('[data-testid="waiting-announcer"]');
  const body = () => document.querySelector('[data-testid="session-body"]') as HTMLElement;

  it('asks before a reload, says it is preparing the feedback, focuses the heading and passes axe', async () => {
    let settleEnd!: (value: unknown) => void;
    endAnswer = () => new Promise((resolve) => (settleEnd = resolve));
    await openSession();
    const region = announcer();
    expect(region?.getAttribute('aria-live')).toBe('polite');
    expect(region?.textContent).toBe('');
    expect(unloadIsHeld()).toBe(false);

    await endFromKeyboard();
    expect(announcer()).toBe(region);
    expect(region?.textContent).toBe(reportCopy.W10);
    expect(focusedName()).toBe(reportCopy.W6);
    expect(document.title).toBe(`${reportCopy.W6} · CaseStudy Tech`);
    expect(getComputedStyle(body()).display).toBe('none');
    expect(unloadIsHeld()).toBe(true);
    await expectNoAxeViolations();

    await act(async () => settleEnd({ outcome: 'unscored', reason: 'grading_unavailable', ended_by: 'student' }));
    await settle();
    expect(getComputedStyle(body()).display).not.toBe('none');
    expect(region?.textContent).toBe('');
    expect(unloadIsHeld()).toBe(false);
    expect(focusedName()).toBe(sessionCopy.ended.student.title);
  });

  it('lets the page go again after a failed end', async () => {
    endAnswer = () => {
      throw new TypeError('Network request failed');
    };
    await openSession();
    await endFromKeyboard();
    expect(focusedName()).toBe(sessionCopy.endFailed.action);
    expect(unloadIsHeld()).toBe(false);
  });

  const timeUp = sessionCopy.timeUp;
  const until = async (done: () => boolean) => {
    const deadline = Date.now() + 4000;
    while (!done() && Date.now() < deadline)
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
    expect(done()).toBe(true);
  };
  const waiting = () => announcer()?.textContent !== '';

  // Watches every live region on the page for the words.
  function listen() {
    const { said, stop } = recordSpoken();
    return { said, timeUps: () => said.filter((each) => each.includes(timeUp)), stop };
  }

  it('says the time is up once, then that the feedback is on its way, and not again when the end is tried again', async () => {
    startRemaining = 300;
    endAnswer = () => {
      throw new TypeError('Network request failed');
    };
    await openSession();
    const { said, timeUps, stop } = listen();
    await until(() => focusedName() === sessionCopy.endFailed.action);
    expect(timeUps()).toEqual([`${timeUp} ${reportCopy.W10}`]);
    endAnswer = () => new Promise(() => undefined);
    await press('Enter');
    await until(waiting);
    expect(announcer()?.textContent).toBe(reportCopy.W10);
    expect(timeUps()).toHaveLength(1);
    expect(said.at(-1)).toBe(reportCopy.W10);
    stop();
  });

  it('says the time is up at once while a last turn is in flight, and only the wait after it', async () => {
    startRemaining = 600;
    let land!: (value: unknown) => void;
    turnAnswer = () => new Promise((resolve) => (land = resolve));
    endAnswer = () => new Promise(() => undefined);
    await openSession();
    await typeInBox('Synthetic question');
    await act(async () => buttonNamed(sessionCopy.composer.sendName).focus());
    await press('Enter');
    const { said, timeUps, stop } = listen();
    await until(() => timeUps().length > 0);
    expect(timeUps()).toEqual([timeUp]);
    // Nothing else is said or moves, so it is said at once.
    expect(document.querySelector('[data-testid="time-up-announcer"]')?.getAttribute('aria-live')).toBe('assertive');
    expect(announcer()?.textContent).toBe('');
    await act(async () => land({ reply: 'Late.', state: 'state-1', remaining_ms: 0, conduct: 'none' }));
    await until(waiting);
    expect(timeUps()).toHaveLength(1);
    expect(said.at(-1)).toBe(reportCopy.W10);
    stop();
  });

  it('says the time is up once when it ran out during a wait that then failed (#253)', async () => {
    startRemaining = 1500;
    let fail!: (error: Error) => void;
    endAnswer = () => new Promise((_, reject) => (fail = reject));
    await openSession();
    const { timeUps, stop } = listen();
    await endFromKeyboard();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1700));
    });
    expect(timeUps()).toEqual([]);
    endAnswer = () => new Promise(() => undefined);
    await act(async () => fail(new TypeError('Network request failed')));
    await until(waiting);
    expect(timeUps()).toEqual([`${timeUp} ${reportCopy.W10}`]);
    stop();
  });
});
