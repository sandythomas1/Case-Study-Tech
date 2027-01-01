import { act } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ApiError } from '../../src/auth/transport';
import { ConnectivityContext } from '../../src/preparation/connectivity';
import { sessionCopy } from '../../src/session/copy';
import { SessionScreen } from '../../src/session/SessionScreen';
import type { StartRequest } from '../../src/session/startRequest';
import { createFakeVoice, type FakeVoiceScript } from '../../src/voice/fakeVoice';
import { buttonNamed, cleanupWeb, expectNoAxeViolations, focusedName, renderWeb, tab } from './support/dom';

// The voice session on the web (#43, S3, S5): axe, the announcer, the mute pattern, the side card and
// the focus order.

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

let turn = 0;
// The time left the service reports, at the start and after each turn.
let remainingMs = 600000;
let turnRemainingMs = 590000;
function answer(path: string): unknown {
  if (path === '/v1/auth/google' || path === '/v1/auth/refresh')
    return { id_token: 'id-token', refresh_token: 'refresh-token', expires_in: 3600 };
  if (path === '/v1/access') return { state: 'approved' };
  if (path === '/v1/sessions') return { session_id: 'test-session-id', state: 'state-0', time_limit_ms: 600000, remaining_ms: remainingMs };
  if (path === '/v1/sessions/turns') {
    turn += 1;
    return { reply: `Reply ${turn}.`, state: `state-${turn}`, remaining_ms: turnRemainingMs, conduct: 'none' };
  }
  throw new ApiError(404);
}

beforeEach(async () => {
  turn = 0;
  remainingMs = 600000;
  turnRemainingMs = 590000;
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

const { sendTurn } = jest.requireActual('../../src/session/sessionApi') as typeof import('../../src/session/sessionApi');

async function openVoiceSession(script: Partial<FakeVoiceScript> = {}, start: StartRequest = request) {
  const voice = createFakeVoice({
    microphone: 'granted',
    turns: [{ heard: 'What brings you in?' }, { heard: 'Go on.' }],
    send: (state, text) => sendTurn(session, state, text),
    ...script,
  });
  await act(async () => {
    await session.signIn('credential');
  });
  await renderWeb(
    <SafeAreaProvider initialMetrics={metrics}>
      <ConnectivityContext.Provider value={{ online: true, recheck: () => undefined }}>
        <SessionScreen request={start} voice={voice} />
      </ConnectivityContext.Provider>
    </SafeAreaProvider>,
  );
  await settle();
  await act(async () => buttonNamed(copy.check.begin).click());
  await settle();
  return voice;
}

const announcer = () => document.querySelector('[data-testid="voice-announcer"]');
const pill = () => document.querySelector('[data-testid="voice-pill"]')?.textContent;
const sideCard = () => document.querySelector('[data-testid="voice-side-card"]');

const withCard: StartRequest = {
  ...request,
  scenarioTitle: 'Routine intake',
  timeLimitMinutes: 10,
  feedbackTiming: 'After completion',
};

describe('the voice session on the web', () => {
  it('focuses the client’s name, passes axe, and goes h1 → End → the session area → Mute → Use text instead → End by keyboard', async () => {
    const voice = await openVoiceSession();
    expect(voice.listening).toBe(true);
    expect(focusedName()).toBe(name);
    expect(pill()).toBe(copy.pill.listening);
    expect(announcer()?.getAttribute('aria-live')).toBe('polite');
    expect(document.querySelector('[data-testid="voice-pill"]')?.getAttribute('aria-live')).toBeNull();
    await expectNoAxeViolations();
    const order: (string | null)[] = [];
    for (let stop = 0; stop < 5; stop += 1) {
      await tab();
      order.push(focusedName());
    }
    expect(order).toEqual([sessionCopy.end.label, copy.side.eyebrow, copy.mute, copy.useText, sessionCopy.end.label]);
  });

  it('marks mute by its label only, never a pressed state (D-24)', async () => {
    await openVoiceSession();
    const mute = buttonNamed(copy.mute);
    expect(mute.hasAttribute('aria-pressed')).toBe(false);
    await act(async () => mute.click());
    const unmute = buttonNamed(copy.unmute);
    expect(unmute.hasAttribute('aria-pressed')).toBe(false);
    expect(unmute.hasAttribute('aria-checked')).toBe(false);
    expect(pill()).toBe(copy.pill.muted);
    expect(announcer()?.textContent).toBe(copy.announce.muted);
  });

  it('says nothing while the client speaks, then "Listening to you." in the announcer; passes axe while speaking', async () => {
    const voice = await openVoiceSession();
    await act(async () => voice.hear());
    await settle();
    expect(voice.speaking).toBe(true);
    expect(pill()).toBe(copy.pill.speaking(name));
    expect(announcer()?.textContent).not.toMatch(/speaking|replying/);
    await expectNoAxeViolations();
    await act(async () => voice.finishSpeaking());
    await settle();
    expect(announcer()?.textContent).toBe(copy.announce.listening);
  });

  it('shows and announces a reply it can’t speak, and passes axe', async () => {
    const voice = await openVoiceSession({ turns: [{ heard: 'Hello.', synthesis: 'unavailable' }] });
    await act(async () => voice.hear());
    await settle();
    expect(document.body.textContent).toContain(copy.cantHear.title(name));
    expect(document.querySelector('[data-testid="voice-reply"]')?.textContent).toContain('Reply 1.');
    expect(announcer()?.textContent).toBe(`${sessionCopy.thread.announce(name, 'Reply 1.')}${copy.announce.listening}`);
    await expectNoAxeViolations();
  });

  it('shows the side card on wide web with the scenario’s setup, and hides it without', async () => {
    await openVoiceSession({}, withCard);
    const card = sideCard();
    expect(card?.textContent).toContain('Routine intake');
    expect(card?.textContent).toContain(copy.side.length(10));
    expect(card?.textContent).toContain(copy.side.modes);
    expect(card?.textContent).toContain('After completion');
    expect(card?.textContent).toContain(copy.side.temporary);
    expect(card?.querySelectorAll('button, [tabindex]')).toHaveLength(0);
    await expectNoAxeViolations();
    await cleanupWeb();
    await openVoiceSession();
    expect(sideCard()).toBeNull();
  });

  it('moves focus to the message box on "Use text instead", with the notice, and passes axe', async () => {
    const voice = await openVoiceSession();
    await act(async () => buttonNamed(copy.useText).click());
    await settle();
    expect(document.activeElement).toBe(document.querySelector('textarea'));
    expect(document.body.textContent).toContain(copy.continued.title);
    expect(voice.releases).toBeGreaterThanOrEqual(1);
    await expectNoAxeViolations();
  });
});

describe('the controls stay in view (D1, S3)', () => {
  it('keeps Mute, Use text instead and End outside the scrolling content, after it in focus order', async () => {
    const voice = await openVoiceSession({ demo: true, turns: [{ heard: 'Hello.', synthesis: 'unavailable' }] });
    await act(async () => voice.hear());
    await settle();
    expect(document.querySelector('[data-testid="voice-reply"]')).not.toBeNull();
    const stage = document.querySelector('[data-testid="voice-stage"]');
    const controls = document.querySelector('[data-testid="voice-controls"]');
    expect(stage?.contains(document.querySelector('[data-testid="voice-reply"]'))).toBe(true);
    for (const label of [copy.mute, copy.useText, sessionCopy.end.label]) {
      const found = Array.from(controls?.querySelectorAll('button, [role="button"]') ?? []).filter((button) => button.textContent === label);
      expect(found).toHaveLength(1);
      expect(stage?.contains(found[0])).toBe(false);
    }
    expect(controls?.contains(stage ?? null)).toBe(false);
    // The banner and the card come first in the page, so focus reaches them before the controls.
    expect(Boolean(stage!.compareDocumentPosition(controls!) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
    await expectNoAxeViolations();
  });

  it('keeps the session area readable at 400% zoom, also when voice is interrupted (#45 D3, WCAG 1.4.10)', async () => {
    const stageHeight = () =>
      Number.parseFloat(getComputedStyle(document.querySelector('[data-testid="voice-stage"]') as Element).minHeight);
    const voice = await openVoiceSession({ turns: [{ heard: 'Dropped audio', outcome: 'interrupted' }] });
    expect(stageHeight()).toBeGreaterThanOrEqual(160);
    await act(async () => voice.hear());
    await settle();
    expect(document.body.textContent).toContain(copy.interrupted.title);
    expect(stageHeight()).toBeGreaterThanOrEqual(160);
  });
});

// Every text a live region gains, in the order the page wrote it.
function recordLiveRegions() {
  const written: { region: 'announcer' | 'timer'; text: string }[] = [];
  const regionOf = (node: Node) => {
    const element = (node.nodeType === Node.ELEMENT_NODE ? node : node.parentNode) as Element | null;
    const live = element?.closest('[aria-live]');
    if (!live) return undefined;
    if (live.closest('[data-testid="voice-announcer"]')) return 'announcer' as const;
    if (live.closest('[data-testid="session-header"]')) return 'timer' as const;
    return undefined;
  };
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      const region = regionOf(record.target);
      if (!region) continue;
      const text =
        record.type === 'characterData'
          ? (record.target.textContent ?? '')
          : Array.from(record.addedNodes)
              .map((node) => node.textContent ?? '')
              .join('');
      if (text) written.push({ region, text });
    }
  });
  observer.observe(document.body, { subtree: true, childList: true, characterData: true });
  return {
    written,
    stop: () => {
      const records = observer.takeRecords();
      observer.disconnect();
      return records;
    },
  };
}

describe('a timer warning held while the client speaks (D2, S5)', () => {
  // The countdown reads `Date.now()` on a one-second `setInterval` (useNow). Faking only those two keeps
  // the clock still however slow the host is (#193), while `settle()` keeps its real `setTimeout`.
  beforeEach(() => {
    jest.useFakeTimers({
      doNotFake: [
        'hrtime',
        'nextTick',
        'performance',
        'queueMicrotask',
        'requestAnimationFrame',
        'cancelAnimationFrame',
        'requestIdleCallback',
        'cancelIdleCallback',
        'setImmediate',
        'clearImmediate',
        'setTimeout',
        'clearTimeout',
      ],
    });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('is written after "Listening to you." on the web, never with it', async () => {
    // 5:00.9 left, so the 5-minute mark passes 0.9 s into the client's turn.
    remainingMs = 300900;
    turnRemainingMs = 300900;
    const voice = await openVoiceSession();
    await act(async () => voice.hear());
    await settle();
    expect(voice.speaking).toBe(true);
    const live = recordLiveRegions();
    // Exactly 1.3 s: one tick, which crosses the mark while the client is still speaking.
    await act(async () => {
      jest.advanceTimersByTime(1300);
    });
    await settle();
    expect(document.querySelector('[role="timer"]')?.textContent).toMatch(/^05:00/);
    expect(live.written.filter(({ region }) => region === 'timer')).toEqual([]);

    await act(async () => voice.finishSpeaking());
    await settle();
    live.stop();
    const listening = live.written.findIndex(({ region, text }) => region === 'announcer' && text.includes(copy.announce.listening));
    const warning = live.written.findIndex(({ region, text }) => region === 'timer' && /5 minutes remaining/.test(text));
    expect(listening).toBeGreaterThanOrEqual(0);
    expect(warning).toBeGreaterThan(listening);
  });
});

describe('the session area scrolls (D3)', () => {
  const stage = () => document.querySelector<HTMLElement>('[data-testid="voice-stage"]');

  it('can be scrolled by keyboard: a named, focusable region that passes axe with a reply shown as text', async () => {
    const voice = await openVoiceSession({ demo: true, turns: [{ heard: 'Hello.', synthesis: 'unavailable' }] });
    await act(async () => voice.hear());
    await settle();
    expect(stage()?.getAttribute('tabindex')).toBe('0');
    expect(stage()?.getAttribute('role')).toBe('region');
    expect(stage()?.getAttribute('aria-label')).toBe(copy.side.eyebrow);
    expect(stage()?.getAttribute('aria-live')).toBeNull();
    await expectNoAxeViolations();
  });

  it('scrolls to the top, where the reply and its banner are, when a reply is shown as text, without smooth motion', async () => {
    const scroll = jest.fn();
    const original = HTMLElement.prototype.scroll;
    HTMLElement.prototype.scroll = scroll as unknown as typeof HTMLElement.prototype.scroll;
    try {
      const voice = await openVoiceSession({ turns: [{ heard: 'Hello.', synthesis: 'unavailable' }] });
      scroll.mockClear();
      await act(async () => voice.hear());
      await settle();
      const calls = scroll.mock.contexts.map((element, index) => ({ element, options: scroll.mock.calls[index][0] }));
      const onStage = calls.filter(({ element }) => element === stage());
      expect(onStage.at(-1)?.options).toEqual({ top: 0, left: 0, behavior: 'auto' });
      // The reply card comes before the client, near the top of the area.
      const card = document.querySelector('[data-testid="voice-reply"]');
      const rings = document.querySelector('[data-testid="voice-rings"]');
      expect(Boolean(card!.compareDocumentPosition(rings!) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
    } finally {
      HTMLElement.prototype.scroll = original;
    }
  });
});
