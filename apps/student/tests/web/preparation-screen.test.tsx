import { act, type ReactElement } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ApiError } from '../../src/auth/transport';
import { ConnectivityContext, DeviceConnectivity } from '../../src/preparation/connectivity';
import { PreparationScreen } from '../../src/preparation/PreparationScreen';
import type { Online } from '../../src/preparation/startGate';
import { clearStartRequest, readStartRequest } from '../../src/session/startRequest';
import { libraryBody } from '../support/scenarios';
import { buttonNamed, cleanupWeb, dropFocusWhenDisabled, expectNoAxeViolations, focusedName, press, renderWeb, tab } from './support/dom';

// The screen reads the app's one session; here it is a real Session over a fake API.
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

// The router's link gives its child the address, as it does in the app. The start buttons push
// the session screen through the router. Outside a navigator the screen counts as focused once
// mounted.
jest.mock('expo-router', () => {
  const { cloneElement, useEffect } = jest.requireActual('react') as typeof import('react');
  const push = jest.fn();
  return {
    Link: ({ children, href }: { children: ReactElement<{ href?: string }>; href: string }) => cloneElement(children, { href }),
    useRouter: () => ({ push }),
    useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
    push,
  };
});
const { push } = jest.requireMock('expo-router') as { push: jest.Mock };

// jsdom has no layout, so each test says whether the window is wide or narrow.
jest.mock('../../src/theme/layout', () => {
  const actual = jest.requireActual('../../src/theme/layout');
  let mode = 'stacked';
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

let libraryAnswer: () => unknown;
const recheck = jest.fn();

function answer(path: string): unknown {
  if (path === '/v1/auth/google' || path === '/v1/auth/refresh')
    return { id_token: 'id-token', refresh_token: 'refresh-token', expires_in: 3600 };
  if (path === '/v1/access') return { state: 'approved' };
  if (path === '/v1/scenarios') return libraryAnswer();
  throw new ApiError(404);
}

beforeEach(async () => {
  libraryAnswer = () => libraryBody();
  recheck.mockReset();
  push.mockReset();
  clearStartRequest();
  setLayoutModeForTest('stacked');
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

async function openPreparation(scenarioId: string | undefined, online: Online = true) {
  await act(async () => {
    await session.signIn('credential');
  });
  await renderWeb(
    <SafeAreaProvider initialMetrics={metrics}>
      <ConnectivityContext.Provider value={{ online, recheck }}>
        <PreparationScreen scenarioId={scenarioId} />
      </ConnectivityContext.Provider>
    </SafeAreaProvider>,
  );
  await settle();
}

const statement =
  'I understand this scenario includes simulated self-harm or imminent-danger content and I choose to practice it.';
const checkbox = () => document.querySelector<HTMLElement>('[role="checkbox"]');
const voice = 'Start voice practice';
const text = 'Start in text';
const disabled = (name: string) => buttonNamed(name).getAttribute('aria-disabled') === 'true';

async function tabThrough(steps: number) {
  const reached: (string | null)[] = [];
  for (let step = 0; step < steps; step += 1) {
    await tab();
    reached.push(focusedName());
  }
  return reached;
}

describe('the preparation screen on the web', () => {
  it('has one level-1 heading and names the page after it', async () => {
    document.title = 'CaseStudy Tech';
    await openPreparation('routine_intake');
    const headings = document.querySelectorAll('h1');
    expect(headings).toHaveLength(1);
    expect(headings[0].textContent).toBe('Prepare to meet Jordan');
    expect(document.title).toBe('Prepare to meet Jordan · CaseStudy Tech');
    expect(Array.from(document.querySelectorAll('h2')).map((node) => node.textContent)).toEqual(['Your objective', 'Session setup']);
  });

  it('has no axe problems for a routine scenario', async () => {
    await openPreparation('routine_intake');
    expect(document.body.textContent).toContain('10-minute session');
    expect([disabled(voice), disabled(text)]).toEqual([false, false]);
    await expectNoAxeViolations();
  });

  it('has no axe problems for the crisis scenario, unticked and ticked', async () => {
    await openPreparation('crisis_risk');
    expect(checkbox()?.getAttribute('aria-label')).toBe(statement);
    expect(checkbox()?.getAttribute('aria-checked')).toBe('false');
    await expectNoAxeViolations();
    await act(async () => checkbox()?.focus());
    await press(' ');
    expect(checkbox()?.getAttribute('aria-checked')).toBe('true');
    await expectNoAxeViolations();
  });

  it('has no axe problems while offline, and announces the banner as an alert', async () => {
    await openPreparation('crisis_risk', false);
    const alert = document.querySelector('[role="alert"]');
    expect(alert?.textContent).toBe("You're offline. Practice requires an internet connection.");
    expect([disabled(voice), disabled(text)]).toEqual([true, true]);
    await expectNoAxeViolations();
  });

  it('reaches Back to library, Retry connection and the opt-in from the keyboard, in reading order, but not the disabled starts', async () => {
    await openPreparation('crisis_risk', false);
    expect(await tabThrough(4)).toEqual(['Back to library', 'Retry connection', statement, 'Back to library']);
    expect([disabled(voice), disabled(text)]).toEqual([true, true]);
  });

  it('reaches both starts from the keyboard after the opt-in, after the opt-in itself', async () => {
    await openPreparation('crisis_risk');
    expect([disabled(voice), disabled(text)]).toEqual([true, true]);
    expect(await tabThrough(2)).toEqual(['Back to library', statement]);
    await press(' ');
    expect([disabled(voice), disabled(text)]).toEqual([false, false]);
    expect(await tabThrough(2)).toEqual([voice, text]);
  });

  it.each([
    ['narrow', 'stacked', 'row'],
    ['wide', 'wide', 'column'],
  ] as const)('ends the setup panel with the two starts on a %s screen, after the content notice and the opt-in (SES-1)', async (_width, mode, direction) => {
    setLayoutModeForTest(mode);
    await openPreparation('crisis_risk');
    const panel = document.querySelector('[data-testid="setup-panel"]');
    const voiceButton = buttonNamed(voice);
    const textButton = buttonNamed(text);
    expect(panel?.contains(voiceButton)).toBe(true);
    expect(panel?.contains(textButton)).toBe(true);
    const follows = (earlier: Node, later: Node) => Boolean(earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING);
    const notice = Array.from(panel?.querySelectorAll('*') ?? [])
      .filter((node) => node.textContent?.includes('Includes simulated self-harm or imminent-danger content.'))
      .at(-1);
    expect(notice).toBeDefined();
    expect(follows(notice as Node, checkbox() as Node)).toBe(true);
    expect(follows(checkbox() as Node, voiceButton)).toBe(true);
    expect(follows(voiceButton, textButton)).toBe(true);
    const buttons = voiceButton.parentElement?.parentElement as HTMLElement;
    expect(buttons.contains(textButton)).toBe(true);
    expect(getComputedStyle(buttons).flexDirection).toBe(direction);
    expect(document.querySelectorAll('[role="radio"], input[type="radio"]')).toHaveLength(0);
    await expectNoAxeViolations();
  });

  const hint = 'Tick the box above to start this scenario.';
  const hintNode = () => Array.from(document.querySelectorAll<HTMLElement>('[id]')).find((node) => node.textContent === hint);

  it.each(['stacked', 'wide'] as const)('describes both starts by the opt-in hint until the box is ticked (%s)', async (mode) => {
    setLayoutModeForTest(mode);
    await openPreparation('crisis_risk');
    const shown = hintNode();
    expect(shown).toBeDefined();
    for (const name of [voice, text]) expect(buttonNamed(name).getAttribute('aria-describedby')).toBe(shown?.id);
    expect(document.body.textContent?.match(new RegExp(hint, 'g'))).toHaveLength(1);
    await expectNoAxeViolations();
    await act(async () => checkbox()?.focus());
    await press(' ');
    expect(hintNode()).toBeUndefined();
    expect(document.body.textContent).not.toContain(hint);
    for (const name of [voice, text]) expect(buttonNamed(name).hasAttribute('aria-describedby')).toBe(false);
  });

  it.each([
    ['a scenario with no opt-in', 'routine_intake', true],
    ['the crisis scenario offline', 'crisis_risk', false],
  ] as const)('shows no opt-in hint for %s', async (_label, scenarioId, online) => {
    await openPreparation(scenarioId, online);
    expect(document.body.textContent).not.toContain(hint);
    for (const name of [voice, text]) expect(buttonNamed(name).hasAttribute('aria-describedby')).toBe(false);
  });

  it.each([
    ['Enter', voice, 'voice'],
    [' ', text, 'text'],
  ])('starts from the keyboard with %j on %s, handing the format over in memory', async (key, name, format) => {
    await openPreparation('crisis_risk');
    await act(async () => checkbox()?.focus());
    await press(' ');
    await act(async () => buttonNamed(name).focus());
    await press(key);
    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith('/library/session');
    expect(readStartRequest()).toEqual({
      scenarioId: 'crisis_risk',
      format,
      optedIn: true,
      clientName: 'Riley',
      avatarTone: 'amber',
      // The voice side card's scenario setup (#43), in memory only.
      scenarioTitle: 'Crisis-risk scenario',
      timeLimitMinutes: 10,
      feedbackTiming: 'After completion',
    });
  });

  it('does not start from a disabled button', async () => {
    await openPreparation('crisis_risk');
    await act(async () => buttonNamed(voice).click());
    expect(push).not.toHaveBeenCalled();
    expect(readStartRequest()).toBeUndefined();
  });

  it('checks the connection again when Retry connection is pressed, and keeps focus there', async () => {
    await openPreparation('routine_intake', false);
    await act(async () => buttonNamed('Retry connection').focus());
    await press('Enter');
    expect(recheck).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(buttonNamed('Retry connection'));
  });

  const failing = () => {
    throw new ApiError(503);
  };

  // Opens the screen with a scenario that can't load, presses Try again from the keyboard, and gives
  // `next` as the answer once `meanwhile` has run.
  async function retryPreparation(next: () => unknown, meanwhile: () => void = () => undefined) {
    libraryAnswer = failing;
    await openPreparation('routine_intake');
    const stop = dropFocusWhenDisabled();
    let release: () => void = () => undefined;
    libraryAnswer = () => new Promise<void>((resolve) => (release = resolve)).then(next);
    await act(async () => buttonNamed('Try again').focus());
    await press('Enter');
    await act(async () => meanwhile());
    await act(async () => release());
    await settle();
    stop();
  }

  it('keeps focus on Try again when the scenario fails to load again', async () => {
    await retryPreparation(failing);
    expect(document.activeElement).toBe(buttonNamed('Try again'));
  });

  it('moves focus to the heading when a retry brings the scenario', async () => {
    await retryPreparation(() => libraryBody());
    expect(focusedName()).toBe('Prepare to meet Jordan');
  });

  it('leaves a reader who has moved on where they are when a retry brings the scenario (#241)', async () => {
    const elsewhere = document.body.appendChild(document.createElement('button'));
    await retryPreparation(() => libraryBody(), () => elsewhere.focus());
    expect(document.querySelector('h1')?.textContent).toBe('Prepare to meet Jordan');
    expect(document.activeElement).toBe(elsewhere);
  });

  it('links Back to library to the library', async () => {
    await openPreparation('routine_intake');
    const link = Array.from(document.querySelectorAll('a')).find((node) => node.textContent === 'Back to library');
    expect(link?.getAttribute('href')).toBe('/library');
  });

  it('has no axe problems when the scenario is not available', async () => {
    await openPreparation('family_session');
    expect(document.querySelector('h1')?.textContent).toBe("This scenario isn't available.");
    expect(document.title).toBe("This scenario isn't available. · CaseStudy Tech");
    await expectNoAxeViolations();
  });

  it('has no axe problems when the scenario cannot load', async () => {
    libraryAnswer = () => {
      throw new ApiError(503);
    };
    await openPreparation('routine_intake');
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("We couldn't load this scenario.");
    await expectNoAxeViolations();
  });
});

// QA (T8): the screen over the browser's real online state (DeviceConnectivity), not a fixed
// context value, so the offline and online events reach the start buttons end to end (AC3, R8).
describe('the preparation screen over the browser connection (AC3)', () => {
  let browserOnline = true;
  const offlineAlert = "You're offline. Practice requires an internet connection.";
  const alertText = () => document.querySelector('[role="alert"]')?.textContent ?? null;

  beforeAll(() => {
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => browserOnline });
  });

  beforeEach(() => {
    browserOnline = true;
  });

  async function openOverBrowser(scenarioId: string) {
    await act(async () => {
      await session.signIn('credential');
    });
    await renderWeb(
      <SafeAreaProvider initialMetrics={metrics}>
        <DeviceConnectivity>
          <PreparationScreen scenarioId={scenarioId} />
        </DeviceConnectivity>
      </SafeAreaProvider>,
    );
    await settle();
  }

  async function browserGoes(online: boolean) {
    browserOnline = online;
    await act(async () => {
      window.dispatchEvent(new Event(online ? 'online' : 'offline'));
    });
  }

  it('disables both starts when the browser goes offline, never offers offline practice, and re-enables them back online', async () => {
    await openOverBrowser('routine_intake');
    expect([disabled(voice), disabled(text)]).toEqual([false, false]);
    expect(alertText()).toBeNull();
    await browserGoes(false);
    expect(alertText()).toBe(offlineAlert);
    expect([disabled(voice), disabled(text)]).toEqual([true, true]);
    expect(document.body.textContent).not.toMatch(/offline (mode|practice|session)|practi[cs]e offline|without (a|an internet) connection/i);
    await act(async () => buttonNamed(voice).click());
    expect(push).not.toHaveBeenCalled();
    await browserGoes(true);
    expect(alertText()).toBeNull();
    expect([disabled(voice), disabled(text)]).toEqual([false, false]);
  });

  it('opens offline with both starts disabled, and Retry connection clears it once the browser is back', async () => {
    browserOnline = false;
    await openOverBrowser('crisis_risk');
    expect(alertText()).toBe(offlineAlert);
    await act(async () => checkbox()?.focus());
    await press(' ');
    expect([disabled(voice), disabled(text)]).toEqual([true, true]);
    browserOnline = true;
    await act(async () => buttonNamed('Retry connection').click());
    expect(alertText()).toBeNull();
    expect([disabled(voice), disabled(text)]).toEqual([false, false]);
  });
});
