import { act } from 'react';
import { AccessibilityInfo } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ApiError } from '../../src/auth/transport';
import { ConnectivityContext } from '../../src/preparation/connectivity';
import { sessionCopy } from '../../src/session/copy';
import { SessionScreen } from '../../src/session/SessionScreen';
import type { StartRequest } from '../../src/session/startRequest';
import { buttonNamed, cleanupWeb, expectNoAxeViolations, focusedName, renderWeb } from './support/dom';

// The conduct safeguards on the web build (#33, R5): the warning strip is one alert under the
// session header, and the conduct-ended card takes focus, passes axe and offers only the library.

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
const { dismissTo } = jest.requireMock('expo-router') as { dismissTo: jest.Mock };

const name = 'Jordan';
const request: StartRequest = { scenarioId: 'routine_intake', format: 'text', optedIn: false, clientName: name, avatarTone: 'sage' };
const warning = sessionCopy.conductWarning;
const endedCopy = sessionCopy.conductEnded;
let turns: unknown[];

function answer(path: string): unknown {
  if (path === '/v1/auth/google' || path === '/v1/auth/refresh')
    return { id_token: 'id-token', refresh_token: 'refresh-token', expires_in: 3600 };
  if (path === '/v1/access') return { state: 'approved' };
  if (path === '/v1/sessions') return { session_id: 'test-session-id', state: 'state-0', time_limit_ms: 600000, remaining_ms: 600000 };
  if (path === '/v1/sessions/turns') return turns.shift();
  if (path === '/v1/sessions/end') return { outcome: 'unscored', reason: 'grading_unavailable', ended_by: 'student' };
  throw new ApiError(404);
}

beforeEach(async () => {
  turns = [];
  dismissTo.mockClear();
  api.mockReset();
  api.mockImplementation(async (path: string) => answer(path));
  await session.signOut();
});

afterEach(cleanupWeb);

// The web build has no announceForAccessibilityWithOptions, so a stand-in records any call to it.
function spyOnNativeAnnouncements() {
  const withOptions = jest.fn();
  Object.defineProperty(AccessibilityInfo, 'announceForAccessibilityWithOptions', { value: withOptions, configurable: true });
  const plain = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
  return {
    calls: () => [...withOptions.mock.calls, ...plain.mock.calls],
    restore: () => {
      delete (AccessibilityInfo as { announceForAccessibilityWithOptions?: unknown }).announceForAccessibilityWithOptions;
      plain.mockRestore();
    },
  };
}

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
const calls = (path: string) => api.mock.calls.filter(([called]) => called === path);
const alerts = () => Array.from(document.querySelectorAll('[role="alert"]')).map((alert) => alert.textContent);

async function send(text: string) {
  const box = messageBox() as HTMLTextAreaElement;
  const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
  await act(async () => {
    setValue?.call(box, text);
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => buttonNamed(sessionCopy.composer.sendName).click());
  await settle();
}

describe('the conduct safeguards on the web', () => {
  it('shows the warning as one alert, keeps the box and End session, and passes axe', async () => {
    turns = [
      { reply: 'That was hard to hear.', state: 'state-1', remaining_ms: 590000, conduct: 'warning' },
      { reply: 'Okay.', state: 'state-2', remaining_ms: 580000, conduct: 'none' },
    ];
    await openSession();
    expect(alerts()).toEqual([]);
    const announcements = spyOnNativeAnnouncements();
    try {
      await send('First message');
      // The alert speaks on the web; the native announcement never runs here.
      expect(announcements.calls()).toEqual([]);
    } finally {
      announcements.restore();
    }
    expect(alerts()).toEqual([`${warning.title} ${warning.body}`]);
    const strip = document.querySelector<HTMLElement>('[data-testid="conduct-warning"]');
    expect(strip).not.toBeNull();
    // Flush with the 820 px conversation card on the wide layout.
    expect(getComputedStyle(strip as HTMLElement).paddingLeft).toBe('0px');
    expect(getComputedStyle(strip as HTMLElement).paddingRight).toBe('0px');
    expect(getComputedStyle(strip as HTMLElement).maxWidth).toBe('820px');
    expect(messageBox()).not.toBeNull();
    expect(buttonNamed(sessionCopy.end.label)).toBeTruthy();
    await expectNoAxeViolations();

    // The same strip stays, so it isn't read out again.
    await send('Second message');
    expect(document.querySelector('[data-testid="conduct-warning"]')).toBe(strip);
    expect(alerts()).toEqual([`${warning.title} ${warning.body}`]);
  });

  it('ends the session for conduct: the heading takes focus, End session goes, and only the library is offered', async () => {
    turns = [{ reply: null, state: null, remaining_ms: null, conduct: 'ended' }];
    await openSession();
    await send('A message the safeguards end the session on');

    expect(focusedName()).toBe(endedCopy.title);
    expect(document.querySelector('[role="heading"][aria-level="2"]')?.textContent).toBe(endedCopy.title);
    expect(document.body.textContent).toContain(endedCopy.eyebrow);
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("Your conversation has been cleared and wasn't saved.");
    expect(document.title).toBe(`${sessionCopy.documentTitle.ended} · CaseStudy Tech`);
    expect(() => buttonNamed(sessionCopy.end.label)).toThrow();
    expect(document.querySelector('[role="timer"]')).toBeNull();
    expect(messageBox()).toBeNull();
    expect(document.body.textContent).not.toContain('A message the safeguards end the session on');
    await expectNoAxeViolations();

    await act(async () => buttonNamed(endedCopy.action).click());
    expect(dismissTo).toHaveBeenCalledWith('/library');
    expect(calls('/v1/sessions/end')).toHaveLength(0);
  });
});
