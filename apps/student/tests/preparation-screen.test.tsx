import { act, fireEvent, renderRouter, screen, waitFor, within } from 'expo-router/testing-library';
import { router } from 'expo-router';
import { StyleSheet } from 'react-native';
import { ApiError } from '../src/auth/transport';
import { preparationCopy, preparationHeading, sessionLength } from '../src/preparation/copy';
import { clearStartRequest, readStartRequest, setStartRequest } from '../src/session/startRequest';
import { palette } from '../src/theme/palette';
import {
  callsTo,
  copy,
  focusedLabels,
  resetSession,
  respond,
  signInForTest,
  spyOnAccessibility,
  testApi,
} from './support/auth';
import { recheck, resetConnectivity, setOnline } from './support/connectivity';
import { libraryBody, libraryItems } from './support/scenarios';

jest.mock('../src/auth/runtime', () => ({ session: jest.requireActual('./support/auth').testSession }));
jest.mock('@react-native-google-signin/google-signin', () => jest.requireActual('./support/auth').googleSignInMock);
jest.mock('../src/preparation/connectivity', () => jest.requireActual('./support/connectivity').mockedConnectivity());

const [routine, , crisis] = libraryItems;
const errorAlert = "We couldn't load this scenario. Please try again. If it keeps happening, check your internet connection.";
const offlineAlert = "You're offline. Practice requires an internet connection.";
const unavailable = "This scenario isn't available.";
const libraryHeading = 'Choose a practice';

type Held = { resolve(value: unknown): void; reject(error: unknown): void };

function holdLibrary() {
  const held: Held[] = [];
  testApi.mockImplementation((path) => {
    if (path !== '/v1/scenarios') return Promise.resolve(respond(path));
    return new Promise((resolve, reject) => held.push({ resolve, reject }));
  });
  return held;
}

function answerLibraryWith(answer: () => unknown) {
  testApi.mockImplementation(async (path) => (path === '/v1/scenarios' ? answer() : respond(path)));
}

const preparationUrl = (scenario?: string) =>
  scenario === undefined ? '/library/preparation' : `/library/preparation?scenario=${scenario}`;

async function openPreparation(scenario?: string) {
  await signInForTest('approved');
  await renderRouter('./src/app', { initialUrl: preparationUrl(scenario) });
}

async function openLoaded(item: (typeof libraryItems)[number]) {
  await openPreparation(item.id);
  await waitFor(() => expect(screen.getByRole('heading', { name: preparationHeading(item.client_name) })).toBeVisible());
}

// The colour of the nearest box around `node` that has one.
function backgroundOf(node: { parent: unknown; props: { style?: unknown } } | null): unknown {
  for (let current = node; current; current = current.parent as typeof node) {
    const style = StyleSheet.flatten(current.props.style as never) as { backgroundColor?: string } | undefined;
    if (style?.backgroundColor) return style.backgroundColor;
  }
  return undefined;
}

const offlineBanner = () => screen.queryByTestId('offline-banner');

beforeEach(async () => {
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = 'test-web-client-id';
  resetConnectivity(true);
  clearStartRequest();
  await resetSession();
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('the preparation copy', () => {
  it('words the heading and the length the way Fig. 4 does', () => {
    expect(preparationHeading('Riley')).toBe('Prepare to meet Riley');
    expect(sessionLength(10)).toBe('10-minute session');
  });

  it('never suggests that practice works offline (R6, AC3)', () => {
    const { title, body, action } = preparationCopy.offline;
    expect([title, body, action]).toEqual(["You're offline.", 'Practice requires an internet connection.', 'Retry connection']);
    expect(`${title} ${body} ${action}`).not.toMatch(/offline (mode|practice|session)|practi[cs]e offline|without (a|an internet) connection|continue/i);
  });
});

describe('a scenario that is not available (R1)', () => {
  it.each([
    ['no scenario', undefined],
    ['an unknown scenario', 'family_session'],
    ['an empty scenario', ''],
  ])('says so for %s, without reading the library', async (_label, scenario) => {
    await openPreparation(scenario);
    expect(screen.getByRole('heading', { name: unavailable })).toBeVisible();
    expect(screen.getByText('Go back to the library to choose a scenario.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Back to library' })).toBeVisible();
    expect(screen.queryByTestId('setup-panel')).toBeNull();
    expect(callsTo('/v1/scenarios')).toHaveLength(0);
  });

  it('says so for a scenario that is not released, and announces it', async () => {
    const { announce } = spyOnAccessibility();
    answerLibraryWith(() => libraryBody(libraryItems.slice(0, 2)));
    await openPreparation('crisis_risk');
    await waitFor(() => expect(screen.getByRole('heading', { name: unavailable })).toBeVisible());
    expect(announce).toHaveBeenCalledWith(unavailable);
    expect(screen.queryByText(crisis.content_notice)).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(callsTo('/v1/scenarios', 'GET')).toHaveLength(1);
  });

  it('goes back to the library', async () => {
    await openPreparation('family_session');
    await fireEvent.press(screen.getByRole('link', { name: 'Back to library' }));
    await waitFor(() => expect(screen).toHavePathname('/library'));
    expect(await screen.findByRole('heading', { name: libraryHeading })).toBeVisible();
  });
});

describe('every scenario shows its preparation information (AC1, R3)', () => {
  it.each(libraryItems.map((item) => [item.id, item] as const))('%s', async (_id, item) => {
    await openLoaded(item);
    expect(screen.getByText(item.title)).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Your objective' })).toBeVisible();
    expect(within(screen.getByTestId('objective-card')).getByText(item.learning_objective)).toBeVisible();
    const panel = within(screen.getByTestId('setup-panel'));
    expect(panel.getByRole('heading', { name: 'Session setup' })).toBeVisible();
    for (const [label, value] of [
      ['Conversation', item.session_format],
      ['Length', '10-minute session'],
      ['Feedback', item.feedback_timing],
    ]) {
      expect(panel.getByText(label)).toBeVisible();
      expect(panel.getByText(value)).toBeVisible();
    }
    expect(panel.getByText('Content notice')).toBeVisible();
    expect(panel.getByText(item.content_notice, { exact: false })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Back to library' })).toBeVisible();
    expect(offlineBanner()).toBeNull();
  });

  it('uses the client name from the server, never a placeholder', async () => {
    await openLoaded(crisis);
    expect(screen.queryByText(/Sam\b/)).toBeNull();
  });

  it.each([
    ['amber for the crisis scenario', crisis, palette.amber],
    ['sage for a routine scenario', routine, palette.sage],
  ])('draws the content notice in %s', async (_label, item, colour) => {
    await openLoaded(item);
    expect(backgroundOf(screen.getByText('Content notice'))).toBe(colour);
  });

  it('shows a polite loading status first, without moving focus', async () => {
    const held = holdLibrary();
    const { focus, announce } = spyOnAccessibility();
    await openPreparation(routine.id);
    expect(screen.getByRole('status')).toHaveTextContent('Loading scenario…');
    expect(announce).toHaveBeenCalledWith('Loading scenario…');
    expect(screen.queryByTestId('setup-panel')).toBeNull();
    const before = focusedLabels(focus);
    await act(async () => held[0].resolve(libraryBody()));
    await waitFor(() => expect(screen.getByTestId('setup-panel')).toBeVisible());
    expect(focusedLabels(focus)).toEqual(before);
  });

  it('opens from the library card for that scenario', async () => {
    await signInForTest('approved');
    await renderRouter('./src/app', { initialUrl: '/library' });
    await fireEvent.press(await screen.findByRole('button', { name: /^View scenario: Riley/ }));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Prepare to meet Riley' })).toBeVisible());
    expect(screen).toHaveSearchParams({ scenario: 'crisis_risk' });
  });
});

describe('the crisis opt-in (R4)', () => {
  it('appears only for the scenario that needs it, labelled with its statement and unticked', async () => {
    await openLoaded(crisis);
    const box = screen.getByRole('checkbox', { name: crisis.opt_in_statement });
    expect(box).not.toBeChecked();
    await fireEvent.press(box);
    expect(screen.getByRole('checkbox', { name: crisis.opt_in_statement })).toBeChecked();
    await fireEvent.press(screen.getByRole('checkbox', { name: crisis.opt_in_statement }));
    expect(screen.getByRole('checkbox', { name: crisis.opt_in_statement })).not.toBeChecked();
  });

  it.each([libraryItems[0], libraryItems[1]].map((item) => [item.id, item] as const))('is not shown for %s', async (_id, item) => {
    await openLoaded(item);
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByText(/I understand/)).toBeNull();
  });

  it('starts unticked again on the next visit', async () => {
    await signInForTest('approved');
    await renderRouter('./src/app', { initialUrl: '/library' });
    await fireEvent.press(await screen.findByRole('button', { name: /^View scenario: Riley/ }));
    await fireEvent.press(await screen.findByRole('checkbox', { name: crisis.opt_in_statement }));
    expect(screen.getByRole('checkbox')).toBeChecked();
    await fireEvent.press(screen.getByRole('link', { name: 'Back to library' }));
    await waitFor(() => expect(screen).toHavePathname('/library'));
    await fireEvent.press(await screen.findByRole('button', { name: /^View scenario: Riley/ }));
    expect(await screen.findByRole('checkbox', { name: crisis.opt_in_statement })).not.toBeChecked();
  });
});

describe('offline (R6, AC3)', () => {
  it('shows the offline alert and Retry connection in the setup panel, and announces it', async () => {
    setOnline(false);
    const { announce } = spyOnAccessibility();
    await openLoaded(routine);
    const banner = within(screen.getByTestId('setup-panel')).getByTestId('offline-banner');
    expect(within(banner).getByRole('alert')).toHaveTextContent(offlineAlert);
    expect(within(banner).getByRole('button', { name: 'Retry connection' })).toBeEnabled();
    expect(announce).toHaveBeenCalledWith(offlineAlert);
    // The scenario's information is still there to read.
    expect(screen.getByText('10-minute session')).toBeVisible();
  });

  it('asks the device again on Retry, and reads the alert out again while still offline', async () => {
    setOnline(false);
    await openLoaded(routine);
    const before = screen.getByRole('alert');
    const { announce } = spyOnAccessibility();
    await fireEvent.press(screen.getByRole('button', { name: 'Retry connection' }));
    expect(recheck).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('alert')).not.toBe(before);
    expect(screen.getByRole('alert')).toHaveTextContent(offlineAlert);
    expect(announce).toHaveBeenCalledWith(offlineAlert);
  });

  it('clears when Retry finds the device online, and moves focus to the setup heading', async () => {
    setOnline(false);
    await openLoaded(routine);
    recheck.mockImplementation(() => setOnline(true));
    const { focus } = spyOnAccessibility();
    await fireEvent.press(screen.getByRole('button', { name: 'Retry connection' }));
    expect(offlineBanner()).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(focusedLabels(focus)).toEqual(['Session setup']);
  });

  it('clears by itself when the device comes back online', async () => {
    setOnline(false);
    await openLoaded(crisis);
    const { focus } = spyOnAccessibility();
    await act(async () => setOnline(true));
    expect(offlineBanner()).toBeNull();
    expect(recheck).not.toHaveBeenCalled();
    expect(focusedLabels(focus)).toEqual([]);
  });

  it('appears when the device goes offline while the screen is open', async () => {
    await openLoaded(routine);
    expect(offlineBanner()).toBeNull();
    await act(async () => setOnline(false));
    expect(screen.getByRole('alert')).toHaveTextContent(offlineAlert);
  });

  it('is not shown while the connection is still unknown', async () => {
    setOnline('unknown');
    await openLoaded(routine);
    expect(offlineBanner()).toBeNull();
  });
});

describe('load failure and retry (R2)', () => {
  it.each([
    ['a network failure', () => { throw new TypeError('Network request failed'); }],
    ['a server error', () => { throw new ApiError(500); }],
    ['a malformed answer', () => ({ scenarios: 'all' })],
  ])('shows the error and Try again after %s, and no scenario', async (_label, answer) => {
    answerLibraryWith(answer);
    await openPreparation(routine.id);
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(errorAlert));
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();
    expect(screen.getByRole('heading', { name: 'Preparation' })).toBeVisible();
    expect(screen.queryByTestId('setup-panel')).toBeNull();
  });

  it('shows the scenario after a successful retry and moves focus to the heading', async () => {
    answerLibraryWith(() => { throw new ApiError(503); });
    await openPreparation(crisis.id);
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(errorAlert));
    const held = holdLibrary();
    const { focus } = spyOnAccessibility();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    const busy = screen.getByRole('button', { name: 'Loading scenario…' });
    expect(busy).toBeDisabled();
    expect(busy).toBeBusy();
    await act(async () => held[0].resolve(libraryBody()));
    await waitFor(() => expect(screen.getByTestId('setup-panel')).toBeVisible());
    expect(screen.queryByRole('alert')).toBeNull();
    expect(focusedLabels(focus)).toEqual(['Prepare to meet Riley']);
    expect(screen.getByRole('checkbox', { name: crisis.opt_in_statement })).not.toBeChecked();
  });

  it('reads the alert out again after a failed retry', async () => {
    answerLibraryWith(() => { throw new ApiError(503); });
    await openPreparation(routine.id);
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(errorAlert));
    const before = screen.getByRole('alert');
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled());
    expect(screen.getByRole('alert')).not.toBe(before);
    expect(callsTo('/v1/scenarios')).toHaveLength(2);
  });

  it('says the scenario is not available when a retry finds it no longer released', async () => {
    answerLibraryWith(() => { throw new ApiError(503); });
    await openPreparation(crisis.id);
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(errorAlert));
    answerLibraryWith(() => libraryBody(libraryItems.slice(0, 2)));
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getByRole('heading', { name: unavailable })).toBeVisible());
  });
});

describe('a refused read goes to sign-in or the access screens, never the error (R2)', () => {
  it('sends an expired sign-in to Sign in', async () => {
    await signInForTest('approved');
    answerLibraryWith(() => { throw new ApiError(401); });
    await renderRouter('./src/app', { initialUrl: preparationUrl(routine.id) });
    await waitFor(() => expect(screen).toHavePathname('/sign-in'));
    expect(screen.getByText(copy.expired)).toBeVisible();
    expect(screen.queryByText("We couldn't load this scenario.", { exact: false })).toBeNull();
  });

  it('sends a student whose access was withdrawn to the access screen', async () => {
    await signInForTest('approved');
    let withdrawn = false;
    testApi.mockImplementation(async (path) => {
      if (path === '/v1/scenarios') {
        withdrawn = true;
        throw new ApiError(403, 'access_not_approved');
      }
      if (path === '/v1/access') return { state: withdrawn ? 'pending' : 'approved' };
      return respond(path);
    });
    await renderRouter('./src/app', { initialUrl: preparationUrl(crisis.id) });
    await waitFor(() => expect(screen).toHavePathname('/access'));
    expect(screen.queryByText("We couldn't load this scenario.", { exact: false })).toBeNull();
    expect(screen.queryByText(crisis.content_notice)).toBeNull();
  });
});

const voice = 'Start voice practice';
const text = 'Start in text';
const startButtons = () => [screen.getByRole('button', { name: voice }), screen.getByRole('button', { name: text })];

function expectStarts(enabled: boolean) {
  for (const button of startButtons()) {
    if (enabled) expect(button).toBeEnabled();
    else expect(button).toBeDisabled();
  }
}

type Node = { parent: Node | null; children: (Node | string)[]; props: { style?: unknown } };

// Every piece of text under `node`, in reading order.
function textsIn(node: Node): string[] {
  return node.children.flatMap((child) => (typeof child === 'string' ? [child] : textsIn(child)));
}

const styleOf = (node: Node | null) => StyleSheet.flatten(node?.props.style as never) ?? {};
const optInHint = 'Tick the box above to start this scenario.';

describe('the start buttons (R5, R7, D-8)', () => {
  it('offers both formats as two buttons, with no format choice to make first', async () => {
    await openLoaded(routine);
    expectStarts(true);
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
    expect(screen.queryByRole('radiogroup')).toBeNull();
  });

  it('ends the setup panel, after the content notice and the opt-in, so the notice comes first (SES-1, RC-13)', async () => {
    await openLoaded(crisis);
    const panel = screen.getByTestId('setup-panel');
    expect(within(panel).getByRole('button', { name: voice })).toBeVisible();
    expect(within(panel).getByRole('button', { name: text })).toBeVisible();
    const texts = textsIn(panel as unknown as Node);
    const at = (words: string) => texts.findIndex((piece) => piece.includes(words));
    expect(at(crisis.content_notice)).toBeGreaterThan(-1);
    expect(at(crisis.content_notice)).toBeLessThan(at(crisis.opt_in_statement));
    expect(at(crisis.opt_in_statement)).toBeLessThan(at(voice));
    expect(at(voice)).toBeLessThan(at(text));
    expect(texts.at(-1)).toBe(text);
  });

  it('puts them side by side on a phone, both stretched to the same height', async () => {
    await openLoaded(routine);
    const [voiceButton, textButton] = startButtons() as unknown as Node[];
    const row = voiceButton.parent?.parent ?? null;
    expect(textButton.parent?.parent).toBe(row);
    expect(styleOf(row)).toMatchObject({ flexDirection: 'row', alignItems: 'stretch' });
    for (const button of [voiceButton, textButton]) {
      expect(styleOf(button.parent)).toMatchObject({ flex: 1 });
      expect(styleOf(button)).toMatchObject({ alignSelf: 'stretch', flexGrow: 1 });
    }
  });

  it('explains an unticked opt-in above both buttons, and drops it once ticked (R5)', async () => {
    await openLoaded(crisis);
    const panel = screen.getByTestId('setup-panel');
    const texts = textsIn(panel as unknown as Node);
    expect(texts.indexOf(crisis.opt_in_statement)).toBeLessThan(texts.indexOf(optInHint));
    expect(texts.indexOf(optInHint)).toBeLessThan(texts.indexOf(voice));
    for (const button of startButtons()) expect(button.props.accessibilityHint).toBe(optInHint);
    await fireEvent.press(screen.getByRole('checkbox', { name: crisis.opt_in_statement }));
    expect(screen.queryByText(optInHint)).toBeNull();
    for (const button of startButtons()) expect(button.props.accessibilityHint).toBeUndefined();
  });

  it.each([
    ['a scenario with no opt-in', routine, true],
    ['the crisis scenario offline, where the banner explains it', crisis, false],
    ['the crisis scenario while the connection is unknown', crisis, 'unknown'],
  ] as const)('shows no opt-in hint for %s', async (_label, item, online) => {
    setOnline(online);
    await openLoaded(item);
    expect(screen.queryByText(optInHint)).toBeNull();
    for (const button of startButtons()) expect(button.props.accessibilityHint).toBeUndefined();
  });

  it('forgets an earlier start when the screen opens, so a new start needs a new opt-in (R4)', async () => {
    setStartRequest({ scenarioId: crisis.id, format: 'voice', optedIn: true });
    await openLoaded(crisis);
    expect(readStartRequest()).toBeUndefined();
  });

  it('keeps both disabled for the crisis scenario until the opt-in is ticked, and again once unticked (AC2)', async () => {
    await openLoaded(crisis);
    expectStarts(false);
    await fireEvent.press(screen.getByRole('checkbox', { name: crisis.opt_in_statement }));
    expectStarts(true);
    await fireEvent.press(screen.getByRole('checkbox', { name: crisis.opt_in_statement }));
    expectStarts(false);
  });

  it.each([voice, text])('does nothing when %s is pressed before the opt-in (AC2)', async (name) => {
    await openLoaded(crisis);
    await fireEvent.press(screen.getByRole('button', { name }));
    expect(screen).toHavePathname('/library/preparation');
    expect(readStartRequest()).toBeUndefined();
  });

  it('keeps both disabled while offline, even after the opt-in, and never offers offline practice (AC3)', async () => {
    setOnline(false);
    await openLoaded(crisis);
    await fireEvent.press(screen.getByRole('checkbox', { name: crisis.opt_in_statement }));
    expectStarts(false);
    expect(screen.getByRole('alert')).toHaveTextContent(offlineAlert);
    expect(screen.queryByText(/offline (mode|practice|session)|practi[cs]e offline|without (a|an internet) connection/i)).toBeNull();
    for (const name of [voice, text]) await fireEvent.press(screen.getByRole('button', { name }));
    expect(screen).toHavePathname('/library/preparation');
    expect(readStartRequest()).toBeUndefined();
    await act(async () => setOnline(true));
    expectStarts(true);
  });

  it('disables both when the device goes offline while the screen is open (AC3)', async () => {
    await openLoaded(routine);
    expectStarts(true);
    await act(async () => setOnline(false));
    expectStarts(false);
  });

  it('keeps both disabled while the connection is still unknown', async () => {
    setOnline('unknown');
    await openLoaded(routine);
    expectStarts(false);
  });

  const noStarts = () => {
    expect(screen.queryByRole('button', { name: voice })).toBeNull();
    expect(screen.queryByRole('button', { name: text })).toBeNull();
  };

  it('offers no start while the scenario is still loading (AC1)', async () => {
    const held = holdLibrary();
    await openPreparation(crisis.id);
    expect(screen.getByRole('status')).toHaveTextContent('Loading scenario…');
    noStarts();
    await act(async () => held[0].resolve(libraryBody()));
    await waitFor(() => expect(screen.getByTestId('setup-panel')).toBeVisible());
    expectStarts(false);
  });

  it('offers no start when the scenario cannot load (AC1)', async () => {
    answerLibraryWith(() => { throw new ApiError(503); });
    await openPreparation(routine.id);
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(errorAlert));
    noStarts();
  });

  it.each([
    ['an unknown scenario', 'family_session', undefined],
    ['a scenario that is not released', 'crisis_risk', () => libraryBody(libraryItems.slice(0, 2))],
  ] as const)('offers no start for %s (AC1, R1)', async (_label, id, library) => {
    if (library) answerLibraryWith(library);
    await openPreparation(id);
    await waitFor(() => expect(screen.getByRole('heading', { name: unavailable })).toBeVisible());
    noStarts();
  });

  it('closes again when the crisis opt-in is unticked offline, and stays closed back online until it is ticked (AC2, AC3)', async () => {
    await openLoaded(crisis);
    const box = () => screen.getByRole('checkbox', { name: crisis.opt_in_statement });
    await fireEvent.press(box());
    expectStarts(true);
    await act(async () => setOnline(false));
    expectStarts(false);
    await fireEvent.press(box());
    await act(async () => setOnline(true));
    expect(offlineBanner()).toBeNull();
    expectStarts(false);
    await fireEvent.press(box());
    expectStarts(true);
  });

  it.each([
    [voice, 'voice', routine, false],
    [text, 'text', routine, false],
    [voice, 'voice', crisis, true],
    [text, 'text', crisis, true],
  ] as const)('%s hands %s and the opt-in to the session in app memory, not the URL (%s)', async (name, format, item, optIn) => {
    await openLoaded(item);
    if (optIn) await fireEvent.press(screen.getByRole('checkbox', { name: crisis.opt_in_statement }));
    await fireEvent.press(screen.getByRole('button', { name }));
    await waitFor(() => expect(screen).toHavePathname('/library/session'));
    expect(screen).toHaveSearchParams({});
    // The session screen takes the handoff once and spends it (#32).
    expect(readStartRequest()).toBeUndefined();
    if (format === 'voice') {
      expect(screen.getByRole('heading', { name: "Voice practice isn't available yet." })).toBeVisible();
      expect(callsTo('/v1/sessions')).toHaveLength(0);
    } else {
      await waitFor(() => expect(callsTo('/v1/sessions')).toHaveLength(1));
      expect(callsTo('/v1/sessions')[0][2]).toMatchObject({ scenario_id: item.id, crisis_opt_in: optIn });
      expect(screen.getByRole('heading', { name: item.client_name })).toBeVisible();
    }
  });
});

describe('the session screen after a start (R7)', () => {
  it('goes back to the preparation for the same scenario, with the opt-in unticked again', async () => {
    await openLoaded(crisis);
    await fireEvent.press(screen.getByRole('checkbox', { name: crisis.opt_in_statement }));
    await fireEvent.press(screen.getByRole('button', { name: text }));
    await waitFor(() => expect(screen).toHavePathname('/library/session'));
    // The fake API has no session service, so the start fails and offers the way back.
    await fireEvent.press(await screen.findByRole('button', { name: 'Back to preparation' }));
    await waitFor(() => expect(screen.getByRole('heading', { name: preparationHeading(crisis.client_name) })).toBeVisible());
    expect(screen).toHavePathname('/library/preparation');
    expect(screen).toHaveSearchParams({ scenario: 'crisis_risk' });
    expect(screen.getByRole('checkbox', { name: crisis.opt_in_statement })).not.toBeChecked();
  });

  it.each([voice, text])('treats a system back after %s as a new visit: opt-in unticked, starts closed, the start forgotten (R4)', async (name) => {
    await openLoaded(crisis);
    const box = () => screen.getByRole('checkbox', { name: crisis.opt_in_statement });
    await fireEvent.press(box());
    await fireEvent.press(screen.getByRole('button', { name }));
    await waitFor(() => expect(screen).toHavePathname('/library/session'));
    const loads = callsTo('/v1/scenarios').length;
    await act(async () => router.back());
    await waitFor(() => expect(screen.getByRole('heading', { name: preparationHeading(crisis.client_name) })).toBeVisible());
    expect(screen).toHavePathname('/library/preparation');
    // The same screen, still mounted under the session one: it didn't load the scenario again.
    expect(callsTo('/v1/scenarios')).toHaveLength(loads);
    expect(box()).not.toBeChecked();
    expectStarts(false);
    expect(screen.getByText(optInHint)).toBeVisible();
    expect(readStartRequest()).toBeUndefined();
    await fireEvent.press(box());
    expectStarts(true);
  });

  it('ignores a format or opt-in in a deep link, and goes back to the library', async () => {
    await signInForTest('approved');
    await renderRouter('./src/app', { initialUrl: '/library/session?scenario=crisis_risk&format=voice&optedIn=true' });
    expect(screen.getByRole('heading', { name: 'No practice session is open.' })).toBeVisible();
    expect(readStartRequest()).toBeUndefined();
    expect(callsTo('/v1/sessions')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: 'Back to preparation' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Back to library' }));
    await waitFor(() => expect(screen).toHavePathname('/library'));
  });
});
