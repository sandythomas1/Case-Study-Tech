import { usePreventRemove } from 'expo-router';
import { act } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ApiError } from '../../src/auth/transport';
import { ConnectivityContext } from '../../src/preparation/connectivity';
import { reportCopy } from '../../src/report/copy';
import { sessionCopy } from '../../src/session/copy';
import { SessionScreen } from '../../src/session/SessionScreen';
import type { StartRequest } from '../../src/session/startRequest';
import { buttonNamed, cleanupWeb, finishModalAnimations, focusedName, press, renderWeb } from './support/dom';

// The screen talks to the app's one session; here it is a real Session over a fake API.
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

// Outside a navigator: the router and the leave guard are stand-ins.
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

const name = 'Jordan';
const request: StartRequest = { scenarioId: 'routine_intake', format: 'text', optedIn: false, clientName: name, avatarTone: 'sage' };
let endAnswer: () => unknown;

function answer(path: string): unknown {
  if (path === '/v1/auth/google' || path === '/v1/auth/refresh')
    return { id_token: 'id-token', refresh_token: 'refresh-token', expires_in: 3600 };
  if (path === '/v1/access') return { state: 'approved' };
  if (path === '/v1/sessions') return { session_id: 'test-session-id', state: 'state-0', time_limit_ms: 600000, remaining_ms: 600000 };
  if (path === '/v1/sessions/turns') return { reply: 'School has been a lot.', state: 'state-1', remaining_ms: 590000, conduct: 'none' };
  if (path === '/v1/sessions/end') return endAnswer();
  throw new ApiError(404);
}

beforeEach(async () => {
  endAnswer = () => ({ outcome: 'unscored', reason: 'grading_unavailable', ended_by: 'student' });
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

async function openSession() {
  await act(async () => {
    await session.signIn('credential');
  });
  await renderWeb(
    <SafeAreaProvider initialMetrics={metrics}>
      <ConnectivityContext.Provider value={{ online: true, recheck: () => undefined }}>
        <SessionScreen request={request} />
      </ConnectivityContext.Provider>
    </SafeAreaProvider>,
  );
  await settle();
}

// What a screen reader would land on while the end confirmation closes (QA O3): every element that
// takes focus from the moment End is confirmed until the ended card is shown.
function recordFocus() {
  const landed: HTMLElement[] = [];
  const record = (event: FocusEvent) => landed.push(event.target as HTMLElement);
  document.addEventListener('focusin', record, true);
  return { landed, stop: () => document.removeEventListener('focusin', record, true) };
}

const nameOf = (element: Element | null) => element?.getAttribute('aria-label') ?? element?.textContent ?? null;
const endDialog = () => document.querySelector(`[role="dialog"][aria-label="${sessionCopy.confirmEnd.title}"]`);

// Opens the end confirmation and puts focus on its End button.
async function askToEnd() {
  await act(async () => buttonNamed(sessionCopy.end.label).focus());
  await press('Enter');
  await finishModalAnimations();
  await settle();
  const dialog = endDialog();
  expect(dialog).not.toBeNull();
  const confirm = Array.from(dialog!.querySelectorAll<HTMLElement>('[role="button"], button')).find(
    (button) => button.textContent === sessionCopy.confirmEnd.confirm,
  );
  await act(async () => confirm!.focus());
  return dialog;
}

it('keeps focus off the closing dialog after End is confirmed, then moves it to "Session ended"', async () => {
  await openSession();
  const dialog = await askToEnd();

  const focus = recordFocus();
  await press('Enter');
  await settle();
  // The dialog is still fading out, and nothing in it, nor any End button, holds focus.
  expect(dialog!.contains(document.activeElement)).toBe(false);
  expect(nameOf(document.activeElement)).not.toBe(sessionCopy.confirmEnd.confirm);

  await finishModalAnimations();
  await settle();
  focus.stop();
  expect(focusedName()).toBe(sessionCopy.ended.student.title);
  for (const element of focus.landed) {
    expect(dialog!.contains(element)).toBe(false);
    expect(nameOf(element)).not.toBe(sessionCopy.confirmEnd.confirm);
    expect(nameOf(element)).not.toBe(sessionCopy.end.label);
  }
});

it('moves focus to "Session ended" when the student goes back in the very moment the session ends (#251)', async () => {
  let land!: () => void;
  endAnswer = () =>
    new Promise((resolve) => {
      land = () => resolve({ outcome: 'unscored', reason: 'grading_unavailable', ended_by: 'student' });
    });
  await openSession();
  await askToEnd();
  await press('Enter');
  await finishModalAnimations();
  await settle();
  expect(focusedName()).toBe(reportCopy.W6);

  // Both land before the screen is drawn again, so the question never shows.
  const [, goBack] = jest.mocked(usePreventRemove).mock.calls.at(-1)!;
  await act(async () => {
    goBack!({ data: { action: { type: 'GO_BACK' } }, repeat: () => undefined });
    land();
    for (let step = 0; step < 20; step += 1) await Promise.resolve();
  });
  await finishModalAnimations();
  await settle();
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(focusedName()).toBe(sessionCopy.ended.student.title);
});

it('still returns focus to End session when the confirmation is cancelled', async () => {
  await openSession();
  await act(async () => buttonNamed(sessionCopy.end.label).focus());
  await press('Enter');
  await finishModalAnimations();
  await settle();
  expect(focusedName()).toBe(sessionCopy.confirmEnd.cancel);
  await press('Escape');
  await settle();
  await finishModalAnimations();
  await settle();
  expect(focusedName()).toBe(sessionCopy.end.label);
});
