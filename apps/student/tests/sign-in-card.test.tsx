import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { act, fireEvent, renderRouter, screen, waitFor, within } from 'expo-router/testing-library';
import { StyleSheet } from 'react-native';
import { productName } from '../src/access/copy';
import { EDUCATIONAL_BOUNDARY } from '../src/auth/SignInPanel';
import { ApiError } from '../src/auth/transport';
import { layout } from '../src/theme/layout';
import { palette } from '../src/theme/palette';
import { copy, googleSignInMock, resetSession, respond, testApi, textsIn } from './support/auth';

jest.mock('../src/auth/runtime', () => ({ session: jest.requireActual('./support/auth').testSession }));
jest.mock('@react-native-google-signin/google-signin', () => jest.requireActual('./support/auth').googleSignInMock);
jest.mock('expo-network', () => jest.requireActual('./support/expoNetwork'));

// The owner-approved words for the focused sign-in card (issue 164), written out so a copy change fails here.
const words = {
  heading: 'Sign in to CaseStudy Tech',
  intro: 'A space to practice counseling with simulated clients. Reflect on your skills before working with real people.',
  button: 'Sign in with Google',
  busy: 'Signing in…',
  trust: 'Use your university Google account. Google confirms who you are.',
  helper: "First time here? After you sign in, you'll request access. You can start once it's approved.",
  googleTitle: "We couldn't reach Google sign-in.",
  googleBody: 'Check your connection and try again.',
  boundaryLead: 'For education and practice only.',
};

const card = () => screen.getByTestId('sign-in-card');
// The heading keeps the product name on one line with a no-break space; compare the words with plain spaces.
const cardTexts = () => textsIn(card()).map((text) => text.replace(/\u00a0/g, ' '));
const googleButton = () => screen.getByRole('button', { name: words.button });

beforeEach(async () => {
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = 'test-web-client-id';
  googleSignInMock.GoogleSignin.signIn.mockClear();
  await resetSession();
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('the product name (AC2)', () => {
  it('reads "CaseStudy Tech"', () => {
    expect(productName).toBe('CaseStudy Tech');
  });

  it('names the product the same way in the educational boundary', () => {
    expect(EDUCATIONAL_BOUNDARY).toBe(
      "For education and practice only. CaseStudy Tech doesn't serve real clients, diagnose, recommend " +
        "treatment, or provide emergency services. It doesn't conduct a validated suicide-risk assessment, " +
        'certify competence, or replace a licensed instructor or supervisor.',
    );
  });

  it('leaves the old spelling nowhere in the app source', () => {
    const root = join(__dirname, '..', 'src');
    const files = (function walk(dir: string): string[] {
      return readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        return statSync(path).isDirectory() ? walk(path) : [path];
      });
    })(root);
    const offenders = files
      .filter((file) => /\.tsx?$/.test(file) && readFileSync(file, 'utf8').includes('Case-Study-Tech'))
      .map((file) => relative(root, file));
    expect(offenders).toEqual([]);
  });
});

describe.each([
  ['Sign in', '/sign-in'],
  ['Welcome', '/'],
])('the %s card (AC1, AC2)', (_name, path) => {
  it('holds the brand, heading, intro, Google button, trust line and helper line in that order', async () => {
    await renderRouter('./src/app', { initialUrl: path });
    const order = cardTexts();
    const at = (text: string) => order.indexOf(text);
    expect(at(productName)).toBe(0);
    expect(at(words.heading)).toBe(1);
    expect(at(words.intro)).toBe(2);
    expect(at(words.button)).toBeGreaterThan(at(words.intro));
    expect(at(words.trust)).toBe(at(words.button) + 1);
    expect(at(words.helper)).toBe(at(words.button) + 2);
    expect(order[order.length - 1]).toBe(words.helper);
    expect(screen.getByRole('header', { name: words.heading })).toBeVisible();
  });

  it('shows no old product name anywhere on the screen', async () => {
    await renderRouter('./src/app', { initialUrl: path });
    expect(screen.queryByText(/Case-Study-Tech/)).toBeNull();
  });

  it('puts the full educational boundary below the card, with its lead sentence in bold (AC3)', async () => {
    await renderRouter('./src/app', { initialUrl: path });
    const boundary = screen.getByText(EDUCATIONAL_BOUNDARY);
    expect(within(card()).queryByText(EDUCATIONAL_BOUNDARY)).toBeNull();
    const style = StyleSheet.flatten(boundary.props.style);
    expect(style.fontSize).toBeGreaterThanOrEqual(14);
    expect(style.color).toBe(palette.muted);
    const lead = within(boundary).getByText(words.boundaryLead);
    expect(StyleSheet.flatten(lead.props.style)).toMatchObject({ fontWeight: '700', color: palette.ink });
  });
});

describe('the heading (fix round 2, U2)', () => {
  it('keeps "CaseStudy Tech" together with a no-break space, so a narrow screen wraps before it', async () => {
    await renderRouter('./src/app', { initialUrl: '/sign-in' });
    const heading = screen.getByRole('header', { name: words.heading });
    expect(textsIn(heading)).toEqual(['Sign in to CaseStudy\u00a0Tech']);
  });
});

describe('the Google button (AC5)', () => {
  it('is the neutral Google style, at least 48 px tall, named by its label', async () => {
    await renderRouter('./src/app', { initialUrl: '/sign-in' });
    const button = googleButton();
    const style = StyleSheet.flatten(button.props.style);
    expect(style).toMatchObject({
      backgroundColor: palette.white,
      borderWidth: 1,
      borderColor: palette.googleEdge,
      alignSelf: 'stretch',
    });
    expect(style.minHeight).toBeGreaterThanOrEqual(layout.minControl.button);
    expect(StyleSheet.flatten(within(button).getByText(words.button).props.style).color).toBe(palette.googleInk);
    expect(button.props['aria-label']).toBeUndefined();
  });

  it('draws the G mark as a decoration hidden from screen readers', async () => {
    await renderRouter('./src/app', { initialUrl: '/sign-in' });
    const mark = within(googleButton()).getByTestId('google-mark', { includeHiddenElements: true });
    let wrapper = mark.parent;
    while (wrapper && wrapper.props.testID !== 'graphic') wrapper = wrapper.parent;
    expect(wrapper?.props).toMatchObject({ 'aria-hidden': true, importantForAccessibility: 'no-hide-descendants' });
  });
});

describe('busy and error states inside the card (AC4)', () => {
  it('turns the button into a disabled "Signing in…" with a spinner, and shows it nowhere else', async () => {
    let finish!: (value: unknown) => void;
    testApi.mockImplementationOnce(() => new Promise((resolve) => {
      finish = resolve;
    }));
    await renderRouter('./src/app', { initialUrl: '/sign-in' });
    await fireEvent.press(googleButton());
    const busy = await screen.findByRole('button', { name: words.busy });
    expect(busy).toBeDisabled();
    expect(busy).toBeBusy();
    expect(within(busy).getByTestId('google-busy', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getAllByText(words.busy)).toHaveLength(1);
    expect(within(card()).getByText(words.busy)).toHaveProp('accessibilityLiveRegion', 'polite');
    expect(screen.queryByRole('button', { name: words.button })).toBeNull();
    await act(async () => finish(respond('/v1/auth/google')));
    await waitFor(() => expect(screen).toHavePathname('/library'));
  });

  it('shows the Google-unreachable error as one banner above the button, title then body', async () => {
    googleSignInMock.GoogleSignin.signIn.mockRejectedValueOnce(new Error('network'));
    await renderRouter('./src/app', { initialUrl: '/sign-in' });
    await fireEvent.press(googleButton());
    const alert = await within(card()).findByRole('alert');
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(alert).toHaveTextContent(`${words.googleTitle} ${words.googleBody}`);
    expect(StyleSheet.flatten(within(alert).getByText(words.googleTitle).props.style).fontWeight).toBe('700');
    const order = textsIn(card());
    expect(order.indexOf(words.googleTitle)).toBeLessThan(order.indexOf(words.button));
    expect(order.indexOf(words.googleTitle)).toBeGreaterThan(order.indexOf(words.intro));
  });

  it('shows a refused sign-in as one banner in the same place, split into a bold title and a body (fix round 2, U3)', async () => {
    testApi.mockRejectedValueOnce(new Error('private-provider-detail'));
    await renderRouter('./src/app', { initialUrl: '/sign-in' });
    await fireEvent.press(googleButton());
    const alert = await within(card()).findByRole('alert');
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(alert).toHaveTextContent(copy.signInFailed);
    const title = within(alert).getByText("We couldn't sign you in.");
    expect(StyleSheet.flatten(title.props.style).fontWeight).toBe('700');
    expect(textsIn(alert)).toEqual(["We couldn't sign you in.", ' Please try again in a moment.']);
    const order = textsIn(card());
    expect(order.indexOf("We couldn't sign you in.")).toBeLessThan(order.indexOf(words.button));
  });

  it('keeps any other refusal whole, as the bold title', async () => {
    testApi.mockRejectedValueOnce(new ApiError(403, 'account_deletion_pending'));
    await renderRouter('./src/app', { initialUrl: '/sign-in' });
    await fireEvent.press(googleButton());
    const alert = await within(card()).findByRole('alert');
    expect(textsIn(alert)).toEqual([copy.beingDeleted]);
    expect(StyleSheet.flatten(within(alert).getByText(copy.beingDeleted).props.style).fontWeight).toBe('700');
  });

  it('replaces a refused sign-in with the newer Google error rather than showing two banners', async () => {
    testApi.mockRejectedValueOnce(new ApiError(403, 'account_deletion_pending'));
    await renderRouter('./src/app', { initialUrl: '/sign-in' });
    await fireEvent.press(googleButton());
    expect(await screen.findByRole('alert')).toHaveTextContent(copy.beingDeleted);
    googleSignInMock.GoogleSignin.signIn.mockRejectedValueOnce(new Error('network'));
    await fireEvent.press(googleButton());
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(`${words.googleTitle} ${words.googleBody}`));
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });
});

describe('Welcome (AC1)', () => {
  it('keeps the Preview notice inside the card, above the Google button', async () => {
    await renderRouter('./src/app', { initialUrl: '/' });
    const order = textsIn(card());
    expect(order.indexOf('Preview')).toBeGreaterThan(order.indexOf(words.intro));
    expect(order.indexOf(copy.previewNotice)).toBeLessThan(order.indexOf(words.button));
  });
});
