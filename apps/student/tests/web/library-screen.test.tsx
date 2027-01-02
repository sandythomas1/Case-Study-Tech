import { act } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ApiError } from '../../src/auth/transport';
import { LibraryScreen } from '../../src/library/LibraryScreen';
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

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));

const runtime = jest.requireMock('../../src/auth/runtime') as {
  session: import('../../src/auth/session').Session;
  api: jest.Mock<Promise<unknown>, [string, string?, unknown?, string?]>;
};
const { session, api } = runtime;

let libraryAnswer: () => unknown;
let holdNext = false;
let release: (() => void) | undefined;

function answer(path: string): unknown {
  if (path === '/v1/auth/google' || path === '/v1/auth/refresh')
    return { id_token: 'id-token', refresh_token: 'refresh-token', expires_in: 3600 };
  if (path === '/v1/access') return { state: 'approved' };
  if (path === '/v1/scenarios') return libraryAnswer();
  throw new ApiError(404);
}

beforeEach(async () => {
  libraryAnswer = () => libraryBody();
  holdNext = false;
  release = undefined;
  mockPush.mockReset();
  api.mockReset();
  api.mockImplementation(async (path: string) => {
    if (path === '/v1/scenarios' && holdNext) {
      holdNext = false;
      await new Promise<void>((resolve) => {
        release = resolve;
      });
    }
    return answer(path);
  });
  await session.signOut();
});

afterEach(cleanupWeb);

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const failing = () => {
  throw new ApiError(503);
};

// Lets every queued answer and state change finish.
async function settle() {
  for (let round = 0; round < 5; round += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function openLibrary() {
  await act(async () => {
    await session.signIn('credential');
  });
  await renderWeb(
    <SafeAreaProvider initialMetrics={metrics}>
      <LibraryScreen />
    </SafeAreaProvider>,
  );
  await settle();
}

// Presses `name` from the keyboard, then settles the held read. The button keeps the focus while it
// works, in a browser that takes focus from a disabled one (#241).
async function pressAndSettle(name: string, meanwhile: () => void = () => undefined) {
  holdNext = true;
  const button = buttonNamed(name);
  const stop = dropFocusWhenDisabled();
  await act(async () => button.focus());
  await press('Enter');
  expect(document.activeElement).toBe(button);
  await act(async () => meanwhile());
  await act(async () => release?.());
  await settle();
  stop();
}

const viewNames = [
  'View scenario: Jordan, Routine intake',
  'View scenario: Alex, Resistant client',
  'View scenario: Riley, Crisis-risk scenario. Sensitive content, explicit opt-in.',
];

describe('the scenario library on the web', () => {
  it('uses the web heading and page title', async () => {
    document.title = 'CaseStudy Tech';
    await openLibrary();
    expect(document.querySelector('h1')?.textContent).toBe('What would you like to practice?');
    expect(document.title).toBe('What would you like to practice? · CaseStudy Tech');
  });

  it('puts its content in one main landmark (#45 B2)', async () => {
    await openLibrary();
    const mains = document.querySelectorAll('main, [role="main"]');
    expect(mains).toHaveLength(1);
    expect(mains[0].contains(document.querySelector('h1'))).toBe(true);
    expect(mains[0].querySelectorAll('[data-testid="scenario-card"]')).toHaveLength(3);
  });

  it('has no axe problems with the cards shown', async () => {
    await openLibrary();
    expect(document.querySelectorAll('[data-testid="scenario-card"]')).toHaveLength(3);
    await expectNoAxeViolations();
  });

  it('reaches each card action from the keyboard in order and opens preparation with Enter', async () => {
    await openLibrary();
    const reached: (string | null)[] = [];
    for (let step = 0; step < viewNames.length; step += 1) {
      await tab();
      reached.push(focusedName());
    }
    expect(reached).toEqual(viewNames);
    await press('Enter');
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/library/preparation', params: { scenario: 'crisis_risk' } });
  });

  it('has no axe problems when the scenarios cannot load, and keeps focus on Try again after a failed retry', async () => {
    libraryAnswer = failing;
    await openLibrary();
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("We couldn't load the scenarios.");
    await expectNoAxeViolations();
    await pressAndSettle('Try again');
    expect(document.activeElement).toBe(buttonNamed('Try again'));
  });

  it('moves focus to the heading when a retry brings the cards', async () => {
    libraryAnswer = failing;
    await openLibrary();
    libraryAnswer = () => libraryBody();
    await pressAndSettle('Try again');
    expect(document.querySelectorAll('[data-testid="scenario-card"]')).toHaveLength(3);
    expect(document.activeElement).toBe(document.querySelector('h1'));
  });

  it('leaves a reader who has moved on where they are when a retry brings the cards (#241)', async () => {
    libraryAnswer = failing;
    await openLibrary();
    const elsewhere = document.body.appendChild(document.createElement('button'));
    libraryAnswer = () => libraryBody();
    await pressAndSettle('Try again', () => elsewhere.focus());
    expect(document.querySelectorAll('[data-testid="scenario-card"]')).toHaveLength(3);
    expect(document.activeElement).toBe(elsewhere);
  });

  it('has no axe problems when no scenarios are available, and keeps focus on Check again', async () => {
    libraryAnswer = () => libraryBody([]);
    await openLibrary();
    expect(document.body.textContent).toContain('No scenarios are available right now.');
    await expectNoAxeViolations();
    await pressAndSettle('Check again');
    expect(document.activeElement).toBe(buttonNamed('Check again'));
  });
});
