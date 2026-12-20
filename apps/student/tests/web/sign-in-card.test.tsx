import { createHash, webcrypto } from 'node:crypto';
import { TextEncoder } from 'node:util';
import { act } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { accessCopy } from '../../src/access/copy';
import { signInCopy } from '../../src/auth/copy';
import { GoogleButton } from '../../src/auth/GoogleButton.web';
import { EDUCATIONAL_BOUNDARY, SignInPanel } from '../../src/auth/SignInPanel';
import { ApiError } from '../../src/auth/transport';
import { buttonNamed, cleanupWeb, expectNoAxeViolations, renderWeb } from './support/dom';

// The panel reads the app's one session; here it is a real Session over a fake accounts API.
jest.mock('../../src/auth/runtime', () => {
  const { Session } = jest.requireActual('../../src/auth/session');
  const api = jest.fn();
  const store = { read: async () => null, write: async () => undefined, clear: async () => undefined };
  return { session: new Session(api, store), api };
});

const runtime = jest.requireMock('../../src/auth/runtime') as {
  session: import('../../src/auth/session').Session;
  api: jest.Mock<Promise<unknown>, [string, string?, unknown?, string?]>;
};
const { session, api } = runtime;

type GoogleIdMock = {
  initialize: jest.Mock;
  renderButton: jest.Mock;
  disableAutoSelect: jest.Mock;
};

let googleId: GoogleIdMock;

const metrics = { frame: { x: 0, y: 0, width: 1280, height: 820 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };

// Google's button is drawn once the attempt's nonce is ready, so this waits for it.
async function openPanel(showPreviewNotice = false) {
  const view = await renderWeb(
    <SafeAreaProvider initialMetrics={metrics}>
      <SignInPanel showPreviewNotice={showPreviewNotice} />
    </SafeAreaProvider>,
  );
  await settle();
  return view;
}

const googleOptions = (call: number) =>
  googleId.initialize.mock.calls[call][0] as { nonce: string; callback(response: { credential: string }): void };
const signInBodies = () => api.mock.calls.filter(([path]) => path === '/v1/auth/google').map(([, , body]) => body as { credential: string; nonce: string });

// Signs in with the credential Google would hand back, as the rendered Google button does.
function credentialFromGoogle() {
  const { callback } = googleId.initialize.mock.calls[0][0] as { callback(response: { credential: string }): void };
  return act(async () => callback({ credential: 'credential' }));
}

async function settle() {
  for (let round = 0; round < 5; round += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

beforeEach(async () => {
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = 'test-web-client-id';
  // Browsers have both; jsdom has neither crypto.subtle nor TextEncoder.
  Object.defineProperty(globalThis, 'crypto', { configurable: true, value: webcrypto });
  Object.defineProperty(globalThis, 'TextEncoder', { configurable: true, value: TextEncoder });
  googleId = { initialize: jest.fn(), renderButton: jest.fn(), disableAutoSelect: jest.fn() };
  window.google = { accounts: { id: googleId } };
  api.mockReset();
  await session.signOut();
});

afterEach(async () => {
  await cleanupWeb();
  delete window.google;
  // The Google script lives in <head>, which cleanupWeb leaves alone.
  document.head.querySelectorAll('script[data-cst-google]').forEach((script) => script.remove());
});

const googleScripts = () => Array.from(document.querySelectorAll<HTMLScriptElement>('script[data-cst-google]'));
const googleSlot = () => document.querySelector<HTMLElement>('[data-google-button]') as HTMLElement;
const alerts = () => Array.from(document.querySelectorAll<HTMLElement>('[role="alert"]'));
const tryAgain = () =>
  Array.from(document.querySelectorAll<HTMLElement>('[role="button"], button')).filter(
    (element) => element.textContent === accessCopy.error.action,
  );

async function fire(target: EventTarget | undefined, type: 'load' | 'error') {
  await act(async () => {
    target?.dispatchEvent(new Event(type));
  });
  await settle();
}

describe('the one-time value that ties a Google credential to this page (Issue 104)', () => {
  const signInWith = (call: number, credential: string) => act(async () => googleOptions(call).callback({ credential }));

  it('gives Google the SHA-256 of a random value and sends the service the value itself', async () => {
    api.mockRejectedValue(new ApiError(503));
    await openPanel();
    await signInWith(0, 'first');
    const [{ credential, nonce }] = signInBodies();
    expect(credential).toBe('first');
    expect(nonce).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(googleOptions(0).nonce).toBe(createHash('sha256').update(nonce).digest('hex'));
  });

  it('uses a new value for each attempt, and each value once', async () => {
    api.mockRejectedValue(new ApiError(503));
    await openPanel();
    await signInWith(0, 'first');
    await settle();
    expect(googleId.initialize).toHaveBeenCalledTimes(2);
    expect(googleOptions(1).nonce).not.toBe(googleOptions(0).nonce);
    await signInWith(0, 'repeated');
    expect(signInBodies()).toHaveLength(1);
    await signInWith(1, 'second');
    const bodies = signInBodies();
    expect(bodies.map(({ credential }) => credential)).toEqual(['first', 'second']);
    expect(bodies[1].nonce).not.toBe(bodies[0].nonce);
  });

  it('takes one credential per value, even when Google repeats it straight away', async () => {
    const onCredential = jest.fn();
    await renderWeb(<GoogleButton busy={false} onCredential={onCredential} onError={jest.fn()} onRetry={jest.fn()} />);
    await settle();
    const { callback } = googleOptions(0);
    await act(async () => {
      callback({ credential: 'first' });
      callback({ credential: 'repeated' });
    });
    expect(onCredential.mock.calls.map(([credential]) => credential)).toEqual(['first']);
  });

  it('keeps the sign-in in progress when a double click brings a second credential', async () => {
    let finish!: (value: unknown) => void;
    api.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    api.mockResolvedValue({ state: 'approved' });
    await openPanel();
    await signInWith(0, 'first');
    await settle();
    // Google may hand the second credential to the newest callback, which has a newer value.
    await signInWith(1, 'second');
    expect(signInBodies().map(({ credential }) => credential)).toEqual(['first']);
    await act(async () => finish({ id_token: 'id-token', refresh_token: 'refresh-token', expires_in: 3600 }));
    await settle();
    expect(session.state.status).not.toBe('error');
    expect(alerts()).toHaveLength(0);
  });

  it('never stores or logs the value', async () => {
    api.mockRejectedValue(new ApiError(503));
    const write = jest.spyOn(Storage.prototype, 'setItem');
    const logs = (['log', 'info', 'debug', 'warn', 'error'] as const).map((level) => jest.spyOn(console, level));
    await openPanel();
    await signInWith(0, 'first');
    const { nonce } = signInBodies()[0];
    expect(JSON.stringify(write.mock.calls)).not.toContain(nonce);
    expect(document.documentElement.outerHTML).not.toContain(nonce);
    expect(document.cookie + window.location.href).not.toContain(nonce);
    for (const log of logs) {
      expect(log.mock.calls.flat().map(String).join(' ')).not.toContain(nonce);
      log.mockRestore();
    }
    write.mockRestore();
  });

  it('says sign-in is unavailable, and draws no button, when the browser cannot make one', async () => {
    Object.defineProperty(globalThis, 'crypto', { configurable: true, value: { getRandomValues: webcrypto.getRandomValues.bind(webcrypto) } });
    await openPanel();
    expect(googleId.initialize).not.toHaveBeenCalled();
    expect(googleId.renderButton).not.toHaveBeenCalled();
    expect(alerts()).toHaveLength(1);
  });

  it('starts nothing when the student leaves while the value is being made', async () => {
    let finish!: (digest: ArrayBuffer) => void;
    const digest = jest.spyOn(webcrypto.subtle, 'digest').mockImplementation(() => new Promise((resolve) => (finish = resolve)));
    await openPanel();
    await cleanupWeb();
    await act(async () => finish(new ArrayBuffer(32)));
    expect(googleId.initialize).not.toHaveBeenCalled();
    digest.mockRestore();
  });
});

describe('the focused sign-in card on the web', () => {
  it('has one level-1 heading that names the product, and no axe problems (AC2, AC5)', async () => {
    await openPanel();
    const headings = document.querySelectorAll('h1');
    expect(headings).toHaveLength(1);
    expect(headings[0].textContent).toBe(signInCopy.heading);
    expect(headings[0].textContent?.replace(/\u00a0/g, ' ')).toBe('Sign in to CaseStudy Tech');
    await expectNoAxeViolations();
  });

  it('has no axe problems on Welcome, with the Preview notice', async () => {
    await openPanel(true);
    expect(document.body.textContent).toContain('Preview');
    await expectNoAxeViolations();
  });

  it("asks Google for its neutral 'Sign in with Google' button, as wide as the card allows (AC5)", async () => {
    await openPanel();
    expect(googleId.renderButton).toHaveBeenCalledTimes(1);
    const options = googleId.renderButton.mock.calls[0][1] as Record<string, string | number>;
    expect(options).toMatchObject({ type: 'standard', theme: 'outline', size: 'large', text: 'signin_with', shape: 'pill', logo_alignment: 'center' });
    expect(options.width).toBeGreaterThanOrEqual(200);
    expect(options.width).toBeLessThanOrEqual(400);
  });

  it('shows the full educational boundary after the card (AC3)', async () => {
    await openPanel();
    const card = document.querySelector('[data-testid="sign-in-card"]');
    expect(card).not.toBeNull();
    expect(card?.textContent).not.toContain(EDUCATIONAL_BOUNDARY);
    expect(document.body.textContent).toContain(EDUCATIONAL_BOUNDARY);
    const strong = Array.from(document.querySelectorAll('[dir], span, div')).find(
      (element) => element.textContent === 'For education and practice only.' && element.children.length === 0,
    );
    expect(strong).toBeDefined();
  });

  it('replaces the Google button with a disabled, busy "Signing in…" while the sign-in finishes (AC4)', async () => {
    let finish!: (value: unknown) => void;
    api.mockImplementation(() => new Promise((resolve) => {
      finish = resolve;
    }));
    await openPanel();
    await credentialFromGoogle();
    const busy = buttonNamed('Signing in…');
    expect(busy.getAttribute('aria-disabled')).toBe('true');
    expect(busy.getAttribute('aria-busy')).toBe('true');
    const googleSlot = document.querySelector<HTMLElement>('[data-google-button]');
    expect(googleSlot?.style.display).toBe('none');
    await expectNoAxeViolations();
    await act(async () => finish({ id_token: 'id-token', refresh_token: 'refresh-token', expires_in: 3600 }));
  });

  // jsdom lays nothing out, so this checks the width rules both buttons are given instead of sizes.
  it('keeps "Signing in…" as wide as the Google button it replaces, centred in the card (fix round 1, D1)', async () => {
    api.mockImplementation(() => new Promise(() => undefined));
    await openPanel();
    await credentialFromGoogle();
    const busyBox = buttonNamed('Signing in…').parentElement as HTMLElement;
    const googleSlot = document.querySelector<HTMLElement>('[data-google-button]') as HTMLElement;
    const widthRule = (element: HTMLElement) => ({
      width: element.style.width,
      minWidth: element.style.minWidth,
      maxWidth: element.style.maxWidth,
    });
    expect(widthRule(busyBox)).toEqual({ width: '100%', minWidth: '200px', maxWidth: '400px' });
    expect(widthRule(googleSlot)).toEqual(widthRule(busyBox));
    // A flex column, so the busy button's own stretch fills its box.
    expect(busyBox.style).toMatchObject({ display: 'flex', flexDirection: 'column' });
    const frame = busyBox.parentElement as HTMLElement;
    expect(frame).toBe(googleSlot.parentElement);
    expect(frame.style).toMatchObject({ display: 'flex', flexDirection: 'column', alignItems: 'center', width: '100%' });
  });

  it('shows the Google-unreachable error as one banner when Google sign-in does not load (AC4)', async () => {
    await openPanel();
    const script = document.querySelector('script[data-cst-google]');
    await act(async () => {
      script?.dispatchEvent(new Event('error'));
    });
    const alerts = document.querySelectorAll('[role="alert"]');
    expect(alerts).toHaveLength(1);
    expect(alerts[0].textContent).toBe("We couldn't reach Google sign-in. Check your connection and try again.");
    await expectNoAxeViolations();
  });

  it('shows a refused sign-in as one banner in the same place (AC4)', async () => {
    api.mockRejectedValue(new ApiError(503));
    await openPanel();
    await credentialFromGoogle();
    await settle();
    const alerts = document.querySelectorAll('[role="alert"]');
    expect(alerts).toHaveLength(1);
    expect(alerts[0].textContent).toBe("We couldn't sign you in. Please try again in a moment.");
    expect(document.querySelector<HTMLElement>('[data-google-button]')?.style.display).not.toBe('none');
    await expectNoAxeViolations();
  });
});

describe('trying Google sign-in again after it did not load (fix round 2, U1)', () => {
  it('offers Try again in the button slot, reloads Google, and shows the Google button once it loads', async () => {
    delete window.google;
    await openPanel();
    const first = googleScripts()[0];
    await fire(first, 'error');
    expect(alerts()).toHaveLength(1);
    expect(alerts()[0].textContent).toBe("We couldn't reach Google sign-in. Check your connection and try again.");
    expect(tryAgain()).toHaveLength(1);
    expect(googleSlot().style.display).toBe('none');
    const retryBox = tryAgain()[0].parentElement as HTMLElement;
    expect([retryBox.style.width, retryBox.style.minWidth, retryBox.style.maxWidth]).toEqual(['100%', '200px', '400px']);
    await expectNoAxeViolations();

    await act(async () => tryAgain()[0].click());
    expect(alerts()).toHaveLength(0);
    expect(tryAgain()).toHaveLength(0);
    expect(first.isConnected).toBe(false);
    expect(googleScripts()).toHaveLength(1);
    expect(googleScripts()[0]).not.toBe(first);

    window.google = { accounts: { id: googleId } };
    await fire(googleScripts()[0], 'load');
    expect(googleId.renderButton).toHaveBeenCalledTimes(1);
    expect(googleSlot().style.display).not.toBe('none');
  });

  it('keeps the banner and Try again when Google fails to load again', async () => {
    delete window.google;
    await openPanel();
    await fire(googleScripts()[0], 'error');
    await act(async () => tryAgain()[0].click());
    await fire(googleScripts()[0], 'error');
    expect(alerts()).toHaveLength(1);
    expect(alerts()[0].textContent).toBe("We couldn't reach Google sign-in. Check your connection and try again.");
    expect(tryAgain()).toHaveLength(1);
    expect(googleId.renderButton).not.toHaveBeenCalled();
  });

  // Try again goes away when pressed, so keyboard focus must not drop to the top of the page (QA F1).
  it('keeps keyboard focus in the card after Try again, on the heading, then on the banner if Google fails again', async () => {
    delete window.google;
    await openPanel();
    await fire(googleScripts()[0], 'error');
    tryAgain()[0].focus();
    await act(async () => tryAgain()[0].click());
    expect(document.activeElement).toBe(document.querySelector('h1'));
    await fire(googleScripts()[0], 'error');
    const focused = document.activeElement as HTMLElement;
    expect(focused).not.toBe(document.body);
    expect(focused.contains(alerts()[0])).toBe(true);
  });

  it('leaves focus on the heading when Google loads after Try again', async () => {
    delete window.google;
    await openPanel();
    await fire(googleScripts()[0], 'error');
    await act(async () => tryAgain()[0].click());
    window.google = { accounts: { id: googleId } };
    await fire(googleScripts()[0], 'load');
    expect(document.activeElement).toBe(document.querySelector('h1'));
  });

  it('offers Try again on a new visit when the earlier Google script already failed', async () => {
    delete window.google;
    await openPanel();
    await fire(googleScripts()[0], 'error');
    await cleanupWeb();
    await openPanel();
    expect(alerts()).toHaveLength(1);
    expect(tryAgain()).toHaveLength(1);
  });
});

describe('Google sign-in that is not set up (fix round 2, U8)', () => {
  it("says so in the card's one message slot, as a banner with nothing in the button slot", async () => {
    delete process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
    await openPanel();
    expect(alerts()).toHaveLength(1);
    expect(alerts()[0].textContent).toBe("Google sign-in isn't available right now. Please try again later.");
    expect(document.querySelector('[data-testid="sign-in-card"]')?.contains(alerts()[0])).toBe(true);
    expect(document.querySelector('[data-google-button]')).toBeNull();
    expect(tryAgain()).toHaveLength(0);
    expect(googleScripts()).toHaveLength(0);
    await expectNoAxeViolations();
  });
});

describe('screen reader status on the web (fix round 2, U7)', () => {
  const statusRegion = () =>
    document.querySelector<HTMLElement>('[data-testid="sign-in-card"] [data-testid="sign-in-status"]') as HTMLElement;

  it('keeps one polite live region in the card from the start and fills it while signing in', async () => {
    api.mockImplementation(() => new Promise(() => undefined));
    await openPanel();
    const region = statusRegion();
    expect(region.getAttribute('aria-live')).toBe('polite');
    expect(region.textContent).toBe('');
    await credentialFromGoogle();
    expect(statusRegion()).toBe(region);
    expect(region.textContent).toBe('Signing in…');
    expect(buttonNamed('Signing in…').querySelector('[aria-live]')).toBeNull();
  });

  it('moves focus to the error banner when signing in fails', async () => {
    let refuse!: (error: unknown) => void;
    api.mockImplementation(() => new Promise((_resolve, reject) => {
      refuse = reject;
    }));
    await openPanel();
    await credentialFromGoogle();
    await act(async () => refuse(new ApiError(503)));
    await settle();
    expect(alerts()).toHaveLength(1);
    const focused = document.activeElement as HTMLElement;
    expect(focused).not.toBe(document.body);
    expect(focused.contains(alerts()[0])).toBe(true);
    expect(statusRegion().textContent).toBe('');
  });
});
