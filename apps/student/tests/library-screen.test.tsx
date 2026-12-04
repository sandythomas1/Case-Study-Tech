import { act, fireEvent, renderRouter, screen, waitFor, within } from 'expo-router/testing-library';
import { ApiError } from '../src/auth/transport';
import { libraryIntro, libraryTitle, readyAnnouncement, viewScenarioName } from '../src/library/copy';
import {
  callsTo,
  copy,
  focusedLabels,
  resetSession,
  respond,
  signInForTest,
  spyOnAccessibility,
  testApi,
  textsIn,
} from './support/auth';
import { libraryBody, libraryItems } from './support/scenarios';

jest.mock('../src/auth/runtime', () => ({ session: jest.requireActual('./support/auth').testSession }));
jest.mock('@react-native-google-signin/google-signin', () => jest.requireActual('./support/auth').googleSignInMock);
// Preparation, opened from a card, reads the phone's network (#29).
jest.mock('expo-network', () => jest.requireActual('./support/expoNetwork'));

// The native tests run as iOS, which has its own heading (Fig. 3).
const heading = 'Choose a practice';
const intro = {
  three: 'Three guided scenarios, designed for rehearsal. Scenarios cannot be created or edited.',
  none: 'Guided scenarios, designed for rehearsal. Scenarios cannot be created or edited.',
};
const actionNames = [
  'View scenario: Jordan, Routine intake',
  'View scenario: Alex, Resistant client',
  'View scenario: Riley, Crisis-risk scenario. Sensitive content, explicit opt-in.',
];
const errorAlert = "We couldn't load the scenarios. Please try again. If it keeps happening, check your internet connection.";
const tabs = ['Library', 'Score history', 'Account'];

type Held = { resolve(value: unknown): void; reject(error: unknown): void };

// Holds every library read until the test settles it.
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

async function openLibrary() {
  await signInForTest('approved');
  await renderRouter('./src/app', { initialUrl: '/library' });
  await waitFor(() => expect(screen.getByRole('heading', { name: heading })).toBeVisible());
}

const cards = () => screen.queryAllByTestId('scenario-card');

beforeEach(async () => {
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = 'test-web-client-id';
  await resetSession();
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('the library copy', () => {
  it.each([
    ['ios', 'Choose a practice'],
    ['android', 'What would you like to practice?'],
    ['web', 'What would you like to practice?'],
  ] as const)('titles the screen on %s as "%s"', (os, title) => {
    expect(libraryTitle(os)).toBe(title);
  });

  it.each([
    [undefined, intro.none],
    [0, intro.none],
    [1, 'One guided scenario, designed for rehearsal. Scenarios cannot be created or edited.'],
    [2, 'Two guided scenarios, designed for rehearsal. Scenarios cannot be created or edited.'],
    [3, intro.three],
    [4, intro.none],
  ])('states a count in the intro only for what is shown (%s)', (shown, expected) => {
    expect(libraryIntro(shown)).toBe(expected);
  });

  it.each([
    [1, 'One scenario is ready.'],
    [2, 'Two scenarios are ready.'],
    [3, 'Three scenarios are ready.'],
    [0, undefined],
  ])('announces %s ready scenarios as "%s"', (shown, expected) => {
    expect(readyAnnouncement(shown)).toBe(expected);
  });

  it('names each card action starting with its visible words, repeating only the crisis badge', () => {
    const cardsAsSent = libraryItems.map((item) => ({
      clientName: item.client_name,
      title: item.title,
      crisis: item.crisis,
      summary: item.summary,
    }));
    expect(cardsAsSent.map(viewScenarioName)).toEqual(actionNames);
  });
});

describe('the scenario library (AC1, R5, R6)', () => {
  it('shows the three released scenarios as cards, in server order, with the server words', async () => {
    const { announce } = spyOnAccessibility();
    await openLibrary();
    await waitFor(() => expect(cards()).toHaveLength(3));
    expect(screen.getAllByRole('heading')).toHaveLength(4);
    expect(screen.getByText('Scenario library')).toBeVisible();
    expect(screen.getByText(intro.three)).toBeVisible();
    expect(cards().map((card) => textsIn(card))).toEqual([
      ['A supportive place to begin', 'Routine intake', 'Jordan', 'Build trust through listening', 'View scenario'],
      ['Practice collaboration', 'Resistant client', 'Alex', 'Meet hesitation with curiosity', 'View scenario'],
      ['Sensitive content · explicit opt-in', 'Crisis-risk scenario', 'Riley', 'Practice a safety-sensitive response', 'View scenario'],
    ]);
    expect(screen.getAllByRole('heading').slice(1).map((node) => textsIn(node).join(''))).toEqual(['Jordan', 'Alex', 'Riley']);
    cards().forEach((card, index) => {
      expect(within(card).getByRole('button', { name: actionNames[index] })).toHaveTextContent('View scenario');
    });
    expect(announce).toHaveBeenCalledWith('Three scenarios are ready.');
    expect(callsTo('/v1/scenarios', 'GET')).toHaveLength(1);
  });

  it('draws each scenario in its own tone', async () => {
    await openLibrary();
    await waitFor(() => expect(cards()).toHaveLength(3));
    const { palette } = jest.requireActual('../src/theme/palette') as typeof import('../src/theme/palette');
    expect(cards()[0]).toHaveStyle({ backgroundColor: palette.sage });
    expect(cards()[1]).toHaveStyle({ backgroundColor: palette.lavender });
    expect(cards()[2]).toHaveStyle({ backgroundColor: palette.amber });
  });

  it('speaks the crisis badge with a comma for the middle dot', async () => {
    await openLibrary();
    await waitFor(() => expect(cards()).toHaveLength(3));
    expect(within(cards()[2]).getByText('Sensitive content · explicit opt-in')).toHaveProp(
      'accessibilityLabel',
      'Sensitive content, explicit opt-in',
    );
  });

  it('shows fewer cards, and says how many, when fewer are released', async () => {
    const { announce } = spyOnAccessibility();
    answerLibraryWith(() => libraryBody(libraryItems.slice(0, 2)));
    await openLibrary();
    await waitFor(() => expect(cards()).toHaveLength(2));
    expect(screen.getByText('Two guided scenarios, designed for rehearsal. Scenarios cannot be created or edited.')).toBeVisible();
    expect(announce).toHaveBeenCalledWith('Two scenarios are ready.');
  });

  it('opens Preparation for the chosen scenario', async () => {
    await openLibrary();
    await waitFor(() => expect(cards()).toHaveLength(3));
    await fireEvent.press(screen.getByRole('button', { name: actionNames[2] }));
    expect(screen).toHavePathname('/library/preparation');
    expect(screen).toHaveSearchParams({ scenario: 'crisis_risk' });
  });
});

describe('the crisis card warns without showing crisis material (R7)', () => {
  it('shows no content notice or opt-in statement on any card', async () => {
    await openLibrary();
    await waitFor(() => expect(cards()).toHaveLength(3));
    for (const item of libraryItems) {
      expect(screen.queryByText(item.content_notice, { exact: false })).toBeNull();
    }
    expect(screen.queryByText(libraryItems[2].opt_in_statement, { exact: false })).toBeNull();
    expect(screen.queryByText(/self-harm|imminent|I understand/i)).toBeNull();
  });
});

describe('scenarios cannot be created or edited (AC2, R9)', () => {
  it('offers only the three View scenario actions and the tabs', async () => {
    await openLibrary();
    await waitFor(() => expect(cards()).toHaveLength(3));
    // One action per card, plus the three tabs.
    expect(screen.getAllByRole('button')).toHaveLength(6);
    cards().forEach((card) => expect(within(card).getAllByRole('button')).toHaveLength(1));
    for (const name of tabs) expect(screen.getByRole('button', { name })).toBeVisible();
    expect(screen.getAllByText('View scenario')).toHaveLength(3);
    expect(screen.queryByRole('button', { name: /create|new|add|edit|delete|remove|reorder|move/i })).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByRole('adjustable')).toBeNull();
  });

  it('only ever reads the library', async () => {
    await openLibrary();
    await waitFor(() => expect(cards()).toHaveLength(3));
    expect(callsTo('/v1/scenarios')).toEqual(callsTo('/v1/scenarios', 'GET'));
  });
});

describe('loading (AC3)', () => {
  it('shows a polite status under the header without moving focus, then the cards', async () => {
    const held = holdLibrary();
    const { focus, announce } = spyOnAccessibility();
    await openLibrary();
    expect(screen.getByRole('status')).toHaveTextContent('Loading scenarios…');
    expect(announce).toHaveBeenCalledWith('Loading scenarios…');
    expect(screen.getByText(intro.none)).toBeVisible();
    expect(cards()).toHaveLength(0);
    expect(screen.queryAllByText('View scenario')).toHaveLength(0);
    // Only the access check before the library opened has moved focus.
    const before = focusedLabels(focus);
    expect(before).not.toContain(heading);
    await act(async () => held[0].resolve(libraryBody()));
    await waitFor(() => expect(cards()).toHaveLength(3));
    expect(screen.queryByRole('status')).toBeNull();
    expect(focusedLabels(focus)).toEqual(before);
  });
});

describe('error and retry (AC3)', () => {
  it.each([
    ['a network failure', () => { throw new TypeError('Network request failed'); }],
    ['a server error', () => { throw new ApiError(500); }],
    ['an unavailable service', () => { throw new ApiError(503); }],
    ['a malformed answer', () => ({ scenarios: [{ id: 'routine_intake', title: 'Routine intake' }] })],
    ['a scenario id that is not text', () => libraryBody([{ ...libraryItems[0], id: 7 }])],
    ['an answer that is not a list', () => ({ scenarios: 'all' })],
  ])('shows the error and Try again after %s, and no cards', async (_label, answer) => {
    answerLibraryWith(answer);
    await openLibrary();
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(errorAlert));
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();
    expect(screen.getByText(intro.none)).toBeVisible();
    expect(cards()).toHaveLength(0);
    expect(screen).toHavePathname('/library');
  });

  it('keeps the banner while retrying, then shows the cards and moves focus to the heading', async () => {
    answerLibraryWith(() => { throw new ApiError(503); });
    await openLibrary();
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(errorAlert));
    const held = holdLibrary();
    const { focus, announce } = spyOnAccessibility();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    const busy = screen.getByRole('button', { name: 'Loading scenarios…' });
    expect(busy).toBeDisabled();
    expect(busy).toBeBusy();
    expect(screen.getByRole('alert')).toHaveTextContent(errorAlert);
    await act(async () => held[0].resolve(libraryBody()));
    await waitFor(() => expect(cards()).toHaveLength(3));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('button', { name: /Try again|Loading/ })).toBeNull();
    expect(focusedLabels(focus)).toEqual([heading]);
    expect(announce).toHaveBeenCalledWith('Three scenarios are ready.');
  });

  it('reads the alert out again after a failed retry and leaves focus where it was on iOS', async () => {
    answerLibraryWith(() => { throw new ApiError(503); });
    await openLibrary();
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(errorAlert));
    const before = screen.getByRole('alert');
    const { focus } = spyOnAccessibility();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled());
    expect(screen.getByRole('alert')).not.toBe(before);
    expect(screen.getByRole('alert')).toHaveTextContent(errorAlert);
    expect(focusedLabels(focus)).toEqual([]);
    expect(callsTo('/v1/scenarios')).toHaveLength(2);
  });
});

describe('no scenarios released', () => {
  it('says none are available and offers Check again, which finds them once released', async () => {
    const { announce } = spyOnAccessibility();
    answerLibraryWith(() => ({ scenarios: [] }));
    await openLibrary();
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent('No scenarios are available right now. Check back later.'),
    );
    expect(announce).toHaveBeenCalledWith('No scenarios are available right now. Check back later.');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText(intro.none)).toBeVisible();
    expect(cards()).toHaveLength(0);
    const held = holdLibrary();
    const { focus } = spyOnAccessibility();
    await fireEvent.press(screen.getByRole('button', { name: 'Check again' }));
    expect(screen.getByRole('button', { name: 'Checking…' })).toBeDisabled();
    expect(screen.getByText('No scenarios are available right now.', { exact: false })).toBeVisible();
    await act(async () => held[0].resolve(libraryBody()));
    await waitFor(() => expect(cards()).toHaveLength(3));
    expect(focusedLabels(focus)).toEqual([heading]);
  });

  it('reads the notice out again when Check again still finds none', async () => {
    answerLibraryWith(() => ({ scenarios: [] }));
    await openLibrary();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Check again' })).toBeEnabled());
    const { announce } = spyOnAccessibility();
    await fireEvent.press(screen.getByRole('button', { name: 'Check again' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Check again' })).toBeEnabled());
    expect(announce).toHaveBeenCalledWith('No scenarios are available right now. Check back later.');
  });

  it('says none are available when the only scenario is one this build does not know', async () => {
    answerLibraryWith(() => libraryBody([{ ...libraryItems[0], id: 'family_session' }]));
    await openLibrary();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Check again' })).toBeEnabled());
    expect(screen.getByText('No scenarios are available right now.', { exact: false })).toBeVisible();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(cards()).toHaveLength(0);
  });

  it('moves to the error when Check again fails', async () => {
    answerLibraryWith(() => ({ scenarios: [] }));
    await openLibrary();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Check again' })).toBeEnabled());
    answerLibraryWith(() => { throw new ApiError(503); });
    await fireEvent.press(screen.getByRole('button', { name: 'Check again' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(errorAlert));
    expect(screen.queryByRole('button', { name: 'Check again' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();
  });
});

describe('a refused read goes to sign-in or the access screens, never the error (R8)', () => {
  it('sends a student whose access was withdrawn to the access screen', async () => {
    await signInForTest('approved');
    // Approved until the library read is refused; the re-read after it finds the account pending.
    let withdrawn = false;
    testApi.mockImplementation(async (path) => {
      if (path === '/v1/scenarios') {
        withdrawn = true;
        throw new ApiError(403, 'access_not_approved');
      }
      if (path === '/v1/access') return { state: withdrawn ? 'pending' : 'approved' };
      return respond(path);
    });
    await renderRouter('./src/app', { initialUrl: '/library' });
    await waitFor(() => expect(screen).toHavePathname('/access'));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Waiting for approval' })).toBeVisible());
    expect(screen.getByRole('status')).toHaveTextContent('Your access has changed.');
    expect(screen.queryByText("We couldn't load the scenarios.", { exact: false })).toBeNull();
    expect(cards()).toHaveLength(0);
  });

  it('signs out an account that is being deleted', async () => {
    await signInForTest('approved');
    answerLibraryWith(() => { throw new ApiError(403, 'account_deletion_pending'); });
    await renderRouter('./src/app', { initialUrl: '/library' });
    await waitFor(() => expect(screen).toHavePathname('/sign-in'));
    expect(screen.getByText(copy.beingDeleted)).toBeVisible();
    expect(screen.queryByText("We couldn't load the scenarios.", { exact: false })).toBeNull();
  });

  it('sends an expired sign-in to Sign in', async () => {
    await signInForTest('approved');
    answerLibraryWith(() => { throw new ApiError(401); });
    await renderRouter('./src/app', { initialUrl: '/library' });
    await waitFor(() => expect(screen).toHavePathname('/sign-in'));
    expect(screen.getByText(copy.expired)).toBeVisible();
    expect(screen.queryByText("We couldn't load the scenarios.", { exact: false })).toBeNull();
  });
});
