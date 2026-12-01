import { fireEvent } from '@testing-library/react-native';
import { renderRouter, screen, testRouter, waitFor, within } from 'expo-router/testing-library';
import { clearStartRequest } from '../src/session/startRequest';
import { copy, resetSession, signInForTest } from './support/auth';
import { connected, resetNetwork } from './support/expoNetwork';

jest.mock('../src/auth/runtime', () => ({ session: jest.requireActual('./support/auth').testSession }));
jest.mock('@react-native-google-signin/google-signin', () => jest.requireActual('./support/auth').googleSignInMock);
jest.mock('expo-network', () => jest.requireActual('./support/expoNetwork'));

const previewNotice = copy.previewNotice;
// The Library screen's heading on iOS, where the native tests run, and its first card's action.
const libraryHeading = 'Choose a practice';
const viewRoutineIntake = 'View scenario: Jordan, Routine intake';
const preparationHeading = 'Prepare to meet Jordan';
const startInText = 'Start in text';

beforeEach(async () => {
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = 'test-web-client-id';
  resetNetwork(connected);
  clearStartRequest();
  await resetSession();
});

describe('student navigation preview before sign-in', () => {
  it('signs in from Welcome, prepares a scenario, explores the practice preview, and returns to Library without creating a result', async () => {
    await renderRouter('./src/app', { initialUrl: '/' });
    expect(screen.getByRole('header', { name: 'Welcome' })).toBeVisible();
    await fireEvent.press(screen.getByRole('button', { name: 'Continue with Google' }));
    await waitFor(() => expect(screen).toHavePathname('/library'));
    await fireEvent.press(await screen.findByRole('button', { name: viewRoutineIntake }));
    expect(screen).toHavePathname('/library/preparation');
    expect(await screen.findByRole('heading', { name: preparationHeading })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Library', selected: true })).toBeVisible();
    await waitFor(() => expect(screen.getByRole('button', { name: startInText })).toBeEnabled());
    await fireEvent.press(screen.getByRole('button', { name: startInText }));
    await waitFor(() => expect(screen).toHavePathname('/library/session'));
    for (const [label, path] of [['Preview Report', '/library/report']]) {
      await fireEvent.press(screen.getByRole('link', { name: label }));
      expect(screen).toHavePathname(path);
      expect(screen.getByText('Preview')).toBeVisible();
      expect(screen.getByRole('button', { name: 'Library', selected: true })).toBeVisible();
    }
    await fireEvent.press(screen.getByRole('link', { name: 'Return to Library' }));
    expect(screen).toHavePathname('/library');
    expect(screen.getByRole('heading', { name: libraryHeading })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Library', selected: true })).toBeVisible();
  });

  it('discloses preview limitations when Welcome opens directly', async () => {
    await renderRouter('./src/app', { initialUrl: '/' });
    expect(screen.getByRole('header', { name: 'Welcome' })).toBeVisible();
    expect(screen.getByText('Preview')).toBeVisible();
    expect(screen.getByText(previewNotice)).toBeVisible();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('keeps the preview notice off Sign in', async () => {
    await renderRouter('./src/app', { initialUrl: '/sign-in' });
    expect(screen.queryByText('Preview')).toBeNull();
  });
});

describe('student navigation preview after sign-in', () => {
  beforeEach(signInForTest);

  it.each([
    // Without a start from Preparation, the session preview has no scenario to go back to.
    ['/library/session', 'Session', 'Back to library', '/library'],
    ['/library/report', 'Report', 'Back to Session', '/library/session'],
  ])('opens %s directly and provides a working backward destination', async (path, title, back, destination) => {
    await renderRouter('./src/app', { initialUrl: path });
    expect(screen.getByRole('header', { name: title })).toBeVisible();
    await fireEvent.press(screen.getByRole('link', { name: back }));
    expect(screen).toHavePathname(destination);
  });

  it('opens Preparation directly and goes back to Library', async () => {
    await renderRouter('./src/app', { initialUrl: '/library/preparation?scenario=routine_intake' });
    expect(await screen.findByRole('heading', { name: preparationHeading })).toBeVisible();
    await fireEvent.press(screen.getByRole('link', { name: 'Back to library' }));
    await waitFor(() => expect(screen).toHavePathname('/library'));
    expect(await screen.findByRole('heading', { name: libraryHeading })).toBeVisible();
  });

  it('backs through consecutive practice screens in navigation order', async () => {
    await renderRouter('./src/app', { initialUrl: '/library' });
    await fireEvent.press(await screen.findByRole('button', { name: viewRoutineIntake }));
    await screen.findByRole('heading', { name: preparationHeading });
    await waitFor(() => expect(screen.getByRole('button', { name: startInText })).toBeEnabled());
    await fireEvent.press(screen.getByRole('button', { name: startInText }));
    await waitFor(() => expect(screen).toHavePathname('/library/session'));
    await fireEvent.press(screen.getByRole('link', { name: 'Preview Report' }));
    for (const path of ['/library/session', '/library/preparation', '/library']) {
      await testRouter.back();
      expect(screen).toHavePathname(path);
      expect(screen.getByRole('button', { name: 'Library', selected: true })).toBeVisible();
    }
  });

  it('offers exactly three main destinations and preserves native back navigation', async () => {
    await renderRouter('./src/app', { initialUrl: '/library' });
    await screen.findByRole('button', { name: viewRoutineIntake });
    // Three tabs; every other button on Library is a scenario card's one action.
    const cards = screen.getAllByTestId('scenario-card');
    cards.forEach((card) => expect(within(card).getAllByRole('button')).toHaveLength(1));
    expect(screen.getAllByRole('button')).toHaveLength(3 + cards.length);
    for (const [name, path] of [['Score history', '/history'], ['Account', '/account']]) {
      await fireEvent.press(screen.getByRole('button', { name }));
      expect(screen).toHavePathname(path);
      expect(screen.getByRole('header', { name })).toBeVisible();
    }
    await fireEvent.press(screen.getByRole('button', { name: 'Library' }));
    expect(screen).toHavePathname('/library');
    expect(screen.getByRole('heading', { name: libraryHeading })).toBeVisible();
    await fireEvent.press(await screen.findByRole('button', { name: viewRoutineIntake }));
    await testRouter.back();
    expect(screen).toHavePathname('/library');
  });

  it.each([
    ['/library/session', 'Session'],
    ['/library/report', 'Report'], ['/history', 'Score history'], ['/account', 'Account'],
  ])('discloses preview limitations when %s opens directly', async (path, title) => {
    await renderRouter('./src/app', { initialUrl: path });
    expect(screen.getByRole('header', { name: title })).toBeVisible();
    expect(screen.getByText(previewNotice)).toBeVisible();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button', { name: /sign in|start practice|submit|finish/i })).toBeNull();
  });

  it('shows Preparation as the real screen, not a preview', async () => {
    await renderRouter('./src/app', { initialUrl: '/library/preparation?scenario=routine_intake' });
    expect(await screen.findByRole('heading', { name: preparationHeading })).toBeVisible();
    expect(screen.queryByText(previewNotice)).toBeNull();
    expect(screen.queryByText('Preview')).toBeNull();
  });

  it('shows Library as the real scenario list, not a preview', async () => {
    await renderRouter('./src/app', { initialUrl: '/library' });
    await screen.findByRole('button', { name: viewRoutineIntake });
    expect(screen.getByRole('heading', { name: libraryHeading })).toBeVisible();
    expect(screen.queryByText(previewNotice)).toBeNull();
    expect(screen.queryByText('Preview')).toBeNull();
  });
});
