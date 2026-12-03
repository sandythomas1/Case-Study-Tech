import { act } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ApiError } from '../../src/auth/transport';
import { ConnectivityContext } from '../../src/preparation/connectivity';
import type { Online } from '../../src/preparation/startGate';
import { sessionCopy } from '../../src/session/copy';
import { SessionScreen } from '../../src/session/SessionScreen';
import type { StartRequest } from '../../src/session/startRequest';
import { createFakeVoice, type FakeVoiceScript } from '../../src/voice/fakeVoice';
import { buttonNamed, cleanupWeb, expectNoAxeViolations, focusedName, renderWeb, tab } from './support/dom';

// The voice check and the denied card on the web (#43, S1, S2): axe, focus and the row semantics.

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

const copy = sessionCopy.voice;
const name = 'Jordan';
const request: StartRequest = { scenarioId: 'routine_intake', format: 'voice', optedIn: false, clientName: name, avatarTone: 'sage' };

function answer(path: string): unknown {
  if (path === '/v1/auth/google' || path === '/v1/auth/refresh')
    return { id_token: 'id-token', refresh_token: 'refresh-token', expires_in: 3600 };
  if (path === '/v1/access') return { state: 'approved' };
  if (path === '/v1/sessions') return { session_id: 'test-session-id', state: 'state-0', time_limit_ms: 600000, remaining_ms: 600000 };
  throw new ApiError(404);
}

beforeEach(async () => {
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

async function openCheck(script: Partial<FakeVoiceScript> = {}, online: Online = true) {
  const voice = createFakeVoice({ send: async () => ({ kind: 'retryable' }), ...script });
  await act(async () => {
    await session.signIn('credential');
  });
  await renderWeb(
    <SafeAreaProvider initialMetrics={metrics}>
      <ConnectivityContext.Provider value={{ online, recheck: () => undefined }}>
        <SessionScreen request={request} voice={voice} />
      </ConnectivityContext.Provider>
    </SafeAreaProvider>,
  );
  await settle();
  return voice;
}

const sessionStarts = () => api.mock.calls.filter(([path]) => path === '/v1/sessions');

describe('the voice check on the web', () => {
  it('focuses its heading, names the page, reads each row as one element, and passes axe when ready', async () => {
    await openCheck({ microphone: 'granted' });
    expect(focusedName()).toBe(copy.check.title);
    expect(document.title).toBe(`${copy.check.title} · Case-Study-Tech`);
    const rows = Array.from(document.querySelectorAll('[data-testid="voice-check-row"]'));
    expect(rows.map((row) => row.getAttribute('aria-label'))).toEqual([
      copy.check.row(copy.check.connection.label, copy.check.connection.ready),
      copy.check.row(copy.check.microphone.label, copy.check.microphone.ready),
    ]);
    expect(buttonNamed(copy.check.begin)).toBeTruthy();
    expect(sessionStarts()).toHaveLength(0);
    await expectNoAxeViolations();
  });

  it('goes h1 → Begin session → Use text instead by keyboard', async () => {
    await openCheck({ microphone: 'granted' });
    await tab();
    expect(focusedName()).toBe(copy.check.begin);
    await tab();
    expect(focusedName()).toBe(copy.useText);
  });

  it('passes axe while offline, with Use text instead held and nothing asked', async () => {
    const voice = await openCheck({}, false);
    expect(buttonNamed(copy.useText).getAttribute('aria-disabled')).toBe('true');
    expect(voice.calls).toEqual([]);
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("You're offline.");
    await expectNoAxeViolations();
  });
});

describe('the denied card on the web (S2)', () => {
  it('focuses its heading, names the page after it, offers text first, and passes axe', async () => {
    const voice = await openCheck({ requests: ['denied'] });
    expect(focusedName()).toBe(copy.denied.title);
    expect(document.title).toBe(`${copy.denied.title} · Case-Study-Tech`);
    await tab();
    expect(focusedName()).toBe(copy.continueInText);
    await tab();
    expect(focusedName()).toBe(copy.denied.retry);
    expect(voice.calls).not.toContain('takeTurn');
    expect(sessionStarts()).toHaveLength(0);
    await expectNoAxeViolations();
  });

  it('says what to change in the browser after a second denial, keeps focus on Retry, and passes axe', async () => {
    await openCheck({ requests: ['denied'] });
    await act(async () => buttonNamed(copy.denied.retry).click());
    await settle();
    expect(document.body.textContent).toContain(copy.denied.againWeb);
    expect(focusedName()).toBe(copy.denied.retry);
    expect(sessionStarts()).toHaveLength(0);
    await expectNoAxeViolations();
  });
});
