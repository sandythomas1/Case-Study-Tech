import { act, fireEvent, renderRouter, screen, waitFor, within } from 'expo-router/testing-library';
import { Dimensions, Platform } from 'react-native';
import { historyCopy } from '../src/history/copy';
import { reportCopy } from '../src/report/copy';
import { resetSession, signInForTest } from './support/auth';

jest.mock('../src/auth/runtime', () => ({ session: jest.requireActual('./support/auth').testSession }));
jest.mock('@react-native-google-signin/google-signin', () => jest.requireActual('./support/auth').googleSignInMock);
// The browser's online events don't exist here; Preparation and the session read a stand-in.
jest.mock('../src/preparation/connectivity', () => jest.requireActual('./support/connectivity').mockedConnectivity());

// #60 F-3: the wide web layout swaps the bottom tab bar for a header (brand and section links with
// the current one marked, D-23), as in the reference's web captures. The native project renders as
// iOS at 750 px wide, so switching the platform to web gives the wide layout; narrow and native keep
// the bottom tabs (tests/navigation.test.tsx).
const libraryTitle = 'What would you like to practice?';
const sections = ['Library', 'Score history', 'Account'];

const header = () => screen.getByTestId('web-header');

// The native project has no DOM. Web-only code here touches only the page title and the focused
// element, so a stand-in page is enough.
const page = globalThis as { document?: unknown };

beforeEach(async () => {
  jest.replaceProperty(Platform, 'OS', 'web');
  page.document = { title: '', activeElement: null };
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = 'test-web-client-id';
  await resetSession();
  await signInForTest('approved');
});

afterEach(() => {
  jest.restoreAllMocks();
  delete page.document;
});

describe('the web header on the wide layout (#60 F-3)', () => {
  it('shows the brand and the three sections as links in a named navigation landmark, with no bottom tab bar', async () => {
    await renderRouter('./src/app', { initialUrl: '/library' });
    expect(await screen.findByRole('heading', { name: libraryTitle })).toBeVisible();
    expect(within(header()).getByText('CaseStudy Tech')).toBeVisible();
    // The brand sits beside the navigation, so the header is a landmark of its own (#45 B5).
    expect(header()).toHaveProp('role', 'banner');
    const nav = within(header()).getByLabelText('Main');
    expect(nav).toHaveProp('role', 'navigation');
    expect(within(header()).getAllByRole('link')).toHaveLength(sections.length);
    for (const name of sections) expect(within(nav).getByRole('link', { name })).toBeVisible();
    // A browser follows Enter only on a link with an address (#240).
    expect(sections.map((name) => within(nav).getByRole('link', { name }).props.href)).toEqual(['/library', '/history', '/account']);
    for (const name of sections) expect(screen.queryByRole('button', { name })).toBeNull();
  });

  it('marks only the current section as the current page and moves between sections', async () => {
    await renderRouter('./src/app', { initialUrl: '/library' });
    await screen.findByRole('heading', { name: libraryTitle });
    const current = () =>
      sections.filter((name) => within(header()).getByRole('link', { name }).props['aria-current'] === 'page');
    expect(current()).toEqual(['Library']);
    await fireEvent.press(within(header()).getByRole('link', { name: 'Score history' }));
    await waitFor(() => expect(screen).toHavePathname('/history'));
    expect(await screen.findByRole('heading', { name: historyCopy.title })).toBeVisible();
    expect(current()).toEqual(['Score history']);
    await fireEvent.press(within(header()).getByRole('link', { name: 'Account' }));
    await waitFor(() => expect(screen).toHavePathname('/account'));
    expect(screen.getByRole('heading', { name: 'Your account' })).toBeVisible();
    expect(current()).toEqual(['Account']);
    await fireEvent.press(within(header()).getByRole('link', { name: 'Library' }));
    await waitFor(() => expect(screen).toHavePathname('/library'));
    expect(current()).toEqual(['Library']);
  });

  it('keeps the header on Preparation', async () => {
    await renderRouter('./src/app', { initialUrl: '/library/preparation?scenario=routine_intake' });
    expect(await screen.findByRole('heading', { name: 'Prepare to meet Jordan' })).toBeVisible();
    expect(within(header()).getByRole('link', { name: 'Library' })).toHaveProp('aria-current', 'page');
  });

  it.each([
    ['/library/session', 'No practice session is open.'],
    ['/library/report', 'No feedback report is open.'],
  ])('hides the header and its section links on %s, so nothing drops the practice (#32 R5, REP-2)', async (path, title) => {
    await renderRouter('./src/app', { initialUrl: path });
    expect(screen.getByRole('heading', { name: title })).toBeVisible();
    expect(screen.queryByTestId('web-header')).toBeNull();
    for (const name of sections) {
      expect(screen.queryByRole('link', { name })).toBeNull();
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
  });

  it('gives a report with written feedback the web header: Back and the brand, no section links', async () => {
    await renderRouter('./src/app', { initialUrl: '/library/report?preview=scored-standard' });
    expect(await screen.findByRole('heading', { name: reportCopy.W2 })).toBeVisible();
    expect(screen.queryByTestId('web-header')).toBeNull();
    const bar = screen.getByTestId('report-top-bar');
    expect(bar).toHaveStyle({ minHeight: 72 });
    expect(within(bar).getByText('CaseStudy Tech')).toBeVisible();
    expect(within(bar).getByRole('button', { name: reportCopy.W13.label })).toHaveProp('accessibilityHint', reportCopy.W13.hint);
    for (const name of sections) expect(screen.queryByRole('link', { name })).toBeNull();
    // Back still asks before leaving (REP-2).
    await fireEvent.press(within(bar).getByRole('button', { name: reportCopy.W13.label }));
    expect(screen.getByRole('header', { name: reportCopy.leaveDialog.title })).toBeVisible();
  });
});

describe('the bottom tab bar on the narrow web layout (#60 F-3)', () => {
  const wide = Dimensions.get('window');

  beforeEach(() => {
    Dimensions.set({ window: { ...wide, width: 390, height: 844 } });
  });

  afterEach(async () => {
    await act(async () => Dimensions.set({ window: wide }));
  });

  it('keeps the bottom tabs with their visible labels, adds an icon to each, and shows no header', async () => {
    await renderRouter('./src/app', { initialUrl: '/library' });
    await screen.findByRole('heading', { name: libraryTitle });
    expect(screen.queryByTestId('web-header')).toBeNull();
    const hidden = { includeHiddenElements: true } as const;
    for (const [name, icon] of [['Library', 'library'], ['Score history', 'history'], ['Account', 'account']] as const) {
      const tab = screen.getByRole('button', { name });
      expect(within(tab).getByText(name)).toBeVisible();
      // React Navigation draws the selected and unselected icon on top of each other.
      expect(within(tab).getAllByTestId(`icon-${icon}`, hidden).length).toBeGreaterThan(0);
    }
  });
});
