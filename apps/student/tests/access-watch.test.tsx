import { act, renderHook } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';
import { useAccessWatch } from '../src/access/useAccessWatch';
import type { AccessState, SessionState, SignedInState } from '../src/auth/session';

// Captures the app-state listener so tests can move the app between foreground and background.
function fakeAppState() {
  const listeners = new Set<(state: AppStateStatus) => void>();
  const remove = jest.fn();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    listeners.add(listener as (state: AppStateStatus) => void);
    return {
      remove: () => {
        remove();
        listeners.delete(listener as (state: AppStateStatus) => void);
      },
    } as ReturnType<typeof AppState.addEventListener>;
  });
  return {
    remove,
    move: (state: AppStateStatus) => act(() => listeners.forEach((listener) => listener(state))),
  };
}

const signedIn = (access: AccessState, account = 1): SignedInState => ({ status: 'authenticated', account, access });

async function watch(initial: SessionState) {
  const session = { checkAccess: jest.fn(async () => 'pending' as const) };
  const hook = await renderHook(({ state }: { state: SessionState }) => useAccessWatch(session, state), {
    initialProps: { state: initial },
  });
  return { session, ...hook };
}

const advance = (ms: number) => act(async () => {
  await jest.advanceTimersByTimeAsync(ms);
});

beforeEach(() => {
  jest.useFakeTimers({ now: 1_000_000 });
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('watching for approval while waiting', () => {
  it('checks at 15 s, then doubles up to 5 minutes, and stops after about 30 minutes', async () => {
    fakeAppState();
    const { session } = await watch(signedIn('pending'));
    const schedule = [15, 30, 60, 120, 240, 300, 300, 300, 300];
    for (const [index, seconds] of schedule.entries()) {
      await advance(seconds * 1000 - 1);
      expect(session.checkAccess).toHaveBeenCalledTimes(index);
      await advance(1);
      expect(session.checkAccess).toHaveBeenCalledTimes(index + 1);
    }
    await advance(60 * 60 * 1000);
    expect(session.checkAccess).toHaveBeenCalledTimes(schedule.length);
    expect(session.checkAccess).toHaveBeenCalledWith();
  });

  it('waits for each check to finish before scheduling the next', async () => {
    fakeAppState();
    const { session } = await watch(signedIn('pending'));
    let finish!: () => void;
    session.checkAccess.mockImplementationOnce(() => new Promise((resolve) => {
      finish = () => resolve('pending');
    }));
    await advance(15_000);
    await advance(10 * 60 * 1000);
    expect(session.checkAccess).toHaveBeenCalledTimes(1);
    await act(async () => finish());
    await advance(30_000);
    expect(session.checkAccess).toHaveBeenCalledTimes(2);
  });

  it.each<AccessState>(['checking', 'missing', 'approved', 'denied', 'error'])('never polls while %s', async (access) => {
    fakeAppState();
    const { session } = await watch(signedIn(access));
    await advance(60 * 60 * 1000);
    expect(session.checkAccess).not.toHaveBeenCalled();
  });

  it('stops in the background and picks the schedule up where it left off on return', async () => {
    const app = fakeAppState();
    const { session } = await watch(signedIn('pending'));
    await advance(15_000);
    expect(session.checkAccess).toHaveBeenCalledTimes(1);
    await app.move('background');
    await advance(60 * 60 * 1000);
    expect(session.checkAccess).toHaveBeenCalledTimes(1);
    await app.move('active');
    expect(session.checkAccess).toHaveBeenCalledTimes(2);
    await advance(29_999);
    expect(session.checkAccess).toHaveBeenCalledTimes(2);
    await advance(1);
    expect(session.checkAccess).toHaveBeenCalledTimes(3);
  });

  it('keeps one 30-minute budget per waiting period, however often the app leaves and returns', async () => {
    const app = fakeAppState();
    const { session } = await watch(signedIn('pending'));
    const polls = () => session.checkAccess.mock.calls.length - returns;
    let returns = 0;
    for (let cycle = 0; cycle < 40; cycle += 1) {
      await advance(5 * 60 * 1000);
      await app.move('background');
      await advance(60_000);
      await app.move('active');
      returns += 1;
    }
    expect(polls()).toBe(9);
    await advance(60 * 60 * 1000);
    expect(polls()).toBe(9);
  });

  it('treats inactive as foreground: no extra check and no restart on an inactive bounce', async () => {
    const app = fakeAppState();
    const { session } = await watch(signedIn('pending'));
    await advance(14_000);
    await app.move('inactive');
    await app.move('active');
    expect(session.checkAccess).not.toHaveBeenCalled();
    await advance(1_000);
    expect(session.checkAccess).toHaveBeenCalledTimes(1);
    await app.move('inactive');
    await advance(30_000);
    expect(session.checkAccess).toHaveBeenCalledTimes(2);
  });

  it('starts a fresh budget when the student starts waiting again', async () => {
    fakeAppState();
    const { session, rerender } = await watch(signedIn('pending'));
    await advance(60 * 60 * 1000);
    expect(session.checkAccess).toHaveBeenCalledTimes(9);
    await rerender({ state: signedIn('missing') });
    await rerender({ state: signedIn('pending') });
    await advance(15_000);
    expect(session.checkAccess).toHaveBeenCalledTimes(10);
  });

  it('stops when access changes, the student signs out or the screen goes away', async () => {
    fakeAppState();
    const { session, rerender, unmount } = await watch(signedIn('pending'));
    await rerender({ state: signedIn('approved') });
    await advance(60 * 60 * 1000);
    await rerender({ state: signedIn('pending') });
    await rerender({ state: { status: 'anonymous' } });
    await advance(60 * 60 * 1000);
    await rerender({ state: signedIn('pending') });
    await unmount();
    await advance(60 * 60 * 1000);
    expect(session.checkAccess).not.toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('starts a new schedule for a different account', async () => {
    fakeAppState();
    const { session, rerender } = await watch(signedIn('pending', 1));
    await advance(14_000);
    await rerender({ state: signedIn('pending', 2) });
    await advance(14_000);
    expect(session.checkAccess).not.toHaveBeenCalled();
    await advance(1_000);
    expect(session.checkAccess).toHaveBeenCalledTimes(1);
  });

  it('keeps only one timer at a time', async () => {
    fakeAppState();
    const { session, rerender } = await watch(signedIn('pending'));
    await advance(5_000);
    await rerender({ state: signedIn('pending') });
    await rerender({ state: { ...signedIn('pending'), accessNotice: { kind: 'stillWaiting', id: 1 } } });
    await advance(10_000);
    expect(session.checkAccess).toHaveBeenCalledTimes(1);
    await advance(30_000);
    expect(session.checkAccess).toHaveBeenCalledTimes(2);
  });
});

describe('checking again when the app returns to the foreground', () => {
  it.each<AccessState>(['checking', 'missing', 'pending', 'approved', 'denied', 'error'])(
    're-checks a signed-in student in %s',
    async (access) => {
      const app = fakeAppState();
      const { session } = await watch(signedIn(access));
      await app.move('background');
      await app.move('active');
      expect(session.checkAccess).toHaveBeenCalledTimes(1);
    },
  );

  it('re-checks at most once every 30 seconds', async () => {
    const app = fakeAppState();
    const { session } = await watch(signedIn('approved'));
    const comeBack = async () => {
      await app.move('background');
      await app.move('active');
    };
    await comeBack();
    await advance(29_000);
    await comeBack();
    expect(session.checkAccess).toHaveBeenCalledTimes(1);
    await advance(1_000);
    await comeBack();
    expect(session.checkAccess).toHaveBeenCalledTimes(2);
  });

  it('does not re-check on an inactive bounce or a repeated active', async () => {
    const app = fakeAppState();
    const { session } = await watch(signedIn('approved'));
    await app.move('active');
    await app.move('inactive');
    await app.move('active');
    expect(session.checkAccess).not.toHaveBeenCalled();
  });

  it('does nothing for a signed-out student or when the app goes to the background', async () => {
    const app = fakeAppState();
    const { session } = await watch({ status: 'anonymous' });
    await app.move('active');
    await app.move('background');
    expect(session.checkAccess).not.toHaveBeenCalled();
  });

  it('stops listening when the screen goes away', async () => {
    const app = fakeAppState();
    const { unmount } = await watch(signedIn('approved'));
    await unmount();
    expect(app.remove).toHaveBeenCalled();
  });
});
