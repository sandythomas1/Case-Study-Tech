import { fireEvent } from '@testing-library/react-native';
import { renderRouter, screen, testRouter, waitFor, within } from 'expo-router/testing-library';
import { clearStartRequest } from '../src/session/startRequest';
import { copy, resetSession, signInForTest } from './support/auth';
import { connected, resetNetwork } from './support/expoNetwork';
import { historyCopy } from '../src/history/copy';

jest.mock('../src/auth/runtime', () => ({ session: jest.requireActual('./support/auth').testSession }));
jest.mock('@react-native-google-signin/google-signin', () => jest.requireActual('./support/auth').googleSignInMock);
jest.mock('expo-network', () => jest.requireActual('./support/expoNetwork'));

const previewNotice = copy.previewNotice;
// The Library screen's heading on iOS, where the native tests run, and its first card's action.
const libraryHeading = 'Choose a practice';
const viewRoutineIntake = 'View scenario: Jordan, Routine intake';
const preparationHeading = 'Prepare to meet Jordan';
const startInText = 'Start in text';
const sessionStartFailed = "We couldn't start your session.";
const noSession = 'No practice session is open.';
const noReport = 'No feedback report is open.';

beforeEach(async () => {
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = 'test-web-client-id';
  resetNetwork(connected);
  clearStartRequest();
  await resetSession();
});

describe('student navigation preview before sign-in', () => {
  it('signs in from Welcome, prepares a scenario, opens the session without the tab bar, and returns to Library without creating a result', async () => {
    await renderRouter('./src/app', { initialUrl: '/' });
    expect(screen.getByRole('header', { name: 'Sign in to CaseStudy Tech' })).toBeVisible();
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in with Google' }));
    await waitFor(() => expect(screen).toHavePathname('/library'));
    await fireEvent.press(await screen.findByRole('button', { name: viewRoutineIntake }));
    expect(screen).toHavePathname('/library/preparation');
    expect(await screen.findByRole('heading', { name: preparationHeading })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Library', selected: true })).toBeVisible();
    await waitFor(() => expect(screen.getByRole('button', { name: startInText })).toBeEnabled());
    await fireEvent.press(screen.getByRole('button', { name: startInText }));
    await waitFor(() => expect(screen).toHavePathname('/library/session'));
    // The fake API has no session service, so the start fails and nothing is created.
    expect(await screen.findByRole('heading', { name: sessionStartFailed })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Jordan' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Library' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Back to preparation' }));
    await waitFor(() => expect(screen).toHavePathname('/library/preparation'));
    expect(screen.getByRole('button', { name: 'Library', selected: true })).toBeVisible();
    await fireEvent.press(screen.getByRole('link', { name: 'Back to library' }));
    await waitFor(() => expect(screen).toHavePathname('/library'));
    expect(screen.getByRole('heading', { name: libraryHeading })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Library', selected: true })).toBeVisible();
  });

  it('discloses preview limitations when Welcome opens directly', async () => {
    await renderRouter('./src/app', { initialUrl: '/' });
    expect(screen.getByRole('header', { name: 'Sign in to CaseStudy Tech' })).toBeVisible();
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

  it('opens the report directly, says none is open, hides the tab bar, and goes back to Library', async () => {
    await renderRouter('./src/app', { initialUrl: '/library/report' });
    expect(screen.getByRole('heading', { name: noReport })).toBeVisible();
    expect(screen.queryByText(previewNotice)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Library' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Back to library' }));
    await waitFor(() => expect(screen).toHavePathname('/library'));
    expect(screen.getByRole('button', { name: 'Library', selected: true })).toBeVisible();
  });

  it('opens the session directly, says none is open, and goes back to Library', async () => {
    await renderRouter('./src/app', { initialUrl: '/library/session' });
    expect(screen.getByRole('heading', { name: noSession })).toBeVisible();
    expect(screen.queryByText(previewNotice)).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Back to library' }));
    await waitFor(() => expect(screen).toHavePathname('/library'));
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
    await screen.findByRole('heading', { name: sessionStartFailed });
    for (const path of ['/library/preparation', '/library']) {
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
    await fireEvent.press(screen.getByRole('button', { name: 'Score history' }));
    expect(screen).toHavePathname('/history');
    expect(await screen.findByRole('heading', { name: historyCopy.title })).toBeVisible();
    await fireEvent.press(screen.getByRole('button', { name: 'Account' }));
    expect(screen).toHavePathname('/account');
    expect(screen.getByRole('heading', { name: 'Your account' })).toBeVisible();
    await fireEvent.press(screen.getByRole('button', { name: 'Library' }));
    expect(screen).toHavePathname('/library');
    expect(screen.getByRole('heading', { name: libraryHeading })).toBeVisible();
    await fireEvent.press(await screen.findByRole('button', { name: viewRoutineIntake }));
    await testRouter.back();
    expect(screen).toHavePathname('/library');
  });

  it('keeps the native bottom tabs as they were: labels only, no web header (#60 F-3)', async () => {
    await renderRouter('./src/app', { initialUrl: '/library' });
    await screen.findByRole('button', { name: viewRoutineIntake });
    expect(screen.queryByTestId('web-header')).toBeNull();
    for (const icon of ['library', 'history', 'account']) {
      expect(screen.queryByTestId(`icon-${icon}`, { includeHiddenElements: true })).toBeNull();
    }
    expect(screen.getByRole('button', { name: 'Library', selected: true })).toBeVisible();
  });

  it('shows Score history as the real screen, not a preview (#41)', async () => {
    await renderRouter('./src/app', { initialUrl: '/history' });
    expect(await screen.findByRole('heading', { name: historyCopy.title })).toBeVisible();
    expect(screen.queryByText(previewNotice)).toBeNull();
    expect(screen.getByRole('button', { name: 'Score history', selected: true })).toBeVisible();
  });

  it('shows Account as the real screen: its two rows and no preview notice (#60 F-4)', async () => {
    await renderRouter('./src/app', { initialUrl: '/account' });
    // The eyebrow above the title, besides the tab's own label.
    expect(screen.getAllByText('Account')).toHaveLength(2);
    expect(screen.getByRole('heading', { name: 'Your account' })).toBeVisible();
    // No name, email or other identity (owner, 2026-12-14: "Figma rows, no identity").
    expect(screen.queryByText(/@/)).toBeNull();
    expect(screen.getByText('Leave your account on this device.')).toBeVisible();
    expect(screen.getByText('Ask to delete your account and saved scores.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Delete account' })).toBeVisible();
    expect(screen.queryByText(previewNotice)).toBeNull();
    expect(screen.queryByText('Preview')).toBeNull();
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
