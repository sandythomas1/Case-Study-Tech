import { AccessibilityInfo } from 'react-native';
import { render, screen } from '@testing-library/react-native';
import { SessionTimer, formatClock, spokenDuration, thresholdCrossed } from '../../src/components/SessionTimer';

function spyOnAnnouncements() {
  // The React Native jest setup already mocks this, and spyOn reuses that mock, so clear earlier calls.
  return jest.spyOn(AccessibilityInfo, 'announceForAccessibilityWithOptions').mockClear().mockImplementation(() => undefined);
}

afterEach(() => {
  jest.restoreAllMocks();
});

describe('formatClock', () => {
  it.each([
    [0, '00:00'],
    [9, '00:09'],
    [61, '01:01'],
    [300, '05:00'],
    [3600, '60:00'],
    [5999, '99:59'],
    [6000, '100:00'],
  ])('shows %i seconds as %s', (seconds, clock) => {
    expect(formatClock(seconds)).toBe(clock);
  });

  it.each([
    [-5, '00:00'],
    [Number.NaN, '00:00'],
    [61.9, '01:01'],
  ])('treats %p as a whole number of seconds that is never negative', (seconds, clock) => {
    expect(formatClock(seconds)).toBe(clock);
  });
});

describe('spokenDuration', () => {
  it.each([
    [0, '0 seconds'],
    [1, '1 second'],
    [45, '45 seconds'],
    [60, '1 minute'],
    [61, '1 minute 1 second'],
    [300, '5 minutes'],
    [299, '4 minutes 59 seconds'],
  ])('says %i seconds as "%s"', (seconds, words) => {
    expect(spokenDuration(seconds)).toBe(words);
  });
});

describe('thresholdCrossed', () => {
  const thresholds = [300, 120];

  it.each([
    [301, 300, '5 minutes remaining.'],
    [121, 120, '2 minutes remaining.'],
    [400, 250, 'Less than 5 minutes remaining.'],
  ])('politely announces going from %i to %i', (before, after, message) => {
    expect(thresholdCrossed(before, after, thresholds)).toEqual({ message, assertive: false });
  });

  it('announces only the lowest threshold when one tick skips past several', () => {
    expect(thresholdCrossed(400, 30, thresholds)).toEqual({ message: 'Less than 2 minutes remaining.', assertive: false });
  });

  it('says "1 minute" for a one-minute threshold', () => {
    expect(thresholdCrossed(61, 60, [60])).toEqual({ message: '1 minute remaining.', assertive: false });
  });

  it.each([
    [1, 0],
    [400, 0],
    [5, -3],
  ])('assertively announces that time is up going from %i to %i', (before, after) => {
    expect(thresholdCrossed(before, after, thresholds)).toEqual({ message: 'Time is up. The session has ended.', assertive: true });
  });

  it.each([
    [302, 301],
    [300, 299],
    [300, 300],
    [120, 121],
    [61, 60],
    [0, 0],
    [0, 300],
  ])('stays quiet going from %i to %i', (before, after) => {
    expect(thresholdCrossed(before, after, thresholds)).toBeNull();
  });

  it('ignores thresholds of zero or less, since reaching zero has its own message', () => {
    expect(thresholdCrossed(10, 5, [0, -1])).toBeNull();
  });
});

describe('SessionTimer', () => {
  it('shows the clock first, then "remaining", on one line', async () => {
    await render(<SessionTimer remainingSeconds={299} />);
    expect(screen.getByText('04:59 remaining')).toBeVisible();
    expect(screen.queryByText(/Time left/)).toBeNull();
  });

  it('is a timer named with the time in words, in the same order as the clock', async () => {
    await render(<SessionTimer remainingSeconds={299} />);
    expect(screen.getByRole('timer')).toHaveAccessibleName('4 minutes 59 seconds remaining');
  });

  it('names a whole minute in the singular', async () => {
    await render(<SessionTimer remainingSeconds={60} />);
    expect(screen.getByRole('timer')).toHaveAccessibleName('1 minute remaining');
  });

  it('does not read out every tick', async () => {
    await render(<SessionTimer remainingSeconds={299} />);
    expect(screen.getByText('04:59')).not.toHaveProp('accessibilityLiveRegion', 'polite');
    expect(screen.getByRole('timer')).not.toHaveProp('accessibilityLiveRegion', 'polite');
  });

  it('stays quiet when it first appears, even below a threshold', async () => {
    const announce = spyOnAnnouncements();
    await render(<SessionTimer remainingSeconds={45} />);
    expect(announce).not.toHaveBeenCalled();
  });

  it('by default announces politely at 5 minutes and 2 minutes, and assertively at zero, once each', async () => {
    const announce = spyOnAnnouncements();
    const { rerender } = await render(<SessionTimer remainingSeconds={302} />);
    for (const seconds of [301, 300, 299, 121, 120, 119, 61, 60, 59, 1, 0, 0]) {
      await rerender(<SessionTimer remainingSeconds={seconds} />);
    }
    expect(announce.mock.calls).toEqual([
      ['5 minutes remaining.', { queue: true, priority: 'default' }],
      ['2 minutes remaining.', { queue: true, priority: 'default' }],
      ['Time is up. The session has ended.', { queue: false, priority: 'high' }],
    ]);
  });

  it('uses the thresholds it is given', async () => {
    const announce = spyOnAnnouncements();
    const { rerender } = await render(<SessionTimer remainingSeconds={181} announceAt={[180]} />);
    await rerender(<SessionTimer remainingSeconds={180} announceAt={[180]} />);
    await rerender(<SessionTimer remainingSeconds={120} announceAt={[180]} />);
    expect(announce.mock.calls).toEqual([['3 minutes remaining.', { queue: true, priority: 'default' }]]);
  });

  it('stays quiet when time is added', async () => {
    const announce = spyOnAnnouncements();
    const { rerender } = await render(<SessionTimer remainingSeconds={59} />);
    await rerender(<SessionTimer remainingSeconds={600} />);
    expect(announce).not.toHaveBeenCalled();
    expect(screen.getByText('10:00 remaining')).toBeVisible();
  });

  it('shows zero rather than a negative or broken time', async () => {
    const { rerender } = await render(<SessionTimer remainingSeconds={-4} />);
    expect(screen.getByText('00:00 remaining')).toBeVisible();
    await rerender(<SessionTimer remainingSeconds={Number.NaN} />);
    expect(screen.getByText('00:00 remaining')).toBeVisible();
  });
});

describe('SessionTimer holding its warnings (#43, while the client speaks)', () => {
  const timer = (seconds: number, hold: boolean) => <SessionTimer remainingSeconds={seconds} holdAnnouncements={hold} />;

  it('keeps a polite warning while held, still updating the clock, and says it once on release', async () => {
    const announce = spyOnAnnouncements();
    const { rerender } = await render(timer(301, true));
    await rerender(timer(300, true));
    expect(screen.getByText('05:00 remaining')).toBeVisible();
    expect(screen.getByRole('timer')).toHaveAccessibleName('5 minutes remaining');
    expect(announce).not.toHaveBeenCalled();
    await rerender(timer(299, true));
    expect(announce).not.toHaveBeenCalled();
    await rerender(timer(298, false));
    expect(announce.mock.calls).toEqual([['5 minutes remaining.', { queue: true, priority: 'default' }]]);
    await rerender(timer(297, true));
    await rerender(timer(296, false));
    expect(announce).toHaveBeenCalledTimes(1);
  });

  it('says only the latest held warning when both pass while held', async () => {
    const announce = spyOnAnnouncements();
    const { rerender } = await render(timer(301, true));
    await rerender(timer(300, true));
    await rerender(timer(120, true));
    await rerender(timer(119, false));
    expect(announce.mock.calls).toEqual([['2 minutes remaining.', { queue: true, priority: 'default' }]]);
  });

  it('never holds "Time is up", and drops a held warning it replaces', async () => {
    const announce = spyOnAnnouncements();
    const { rerender } = await render(timer(121, true));
    await rerender(timer(120, true));
    await rerender(timer(0, true));
    expect(announce.mock.calls).toEqual([['Time is up. The session has ended.', { queue: false, priority: 'high' }]]);
    await rerender(timer(0, false));
    expect(announce).toHaveBeenCalledTimes(1);
  });

  it('announces as before when not held', async () => {
    const announce = spyOnAnnouncements();
    const { rerender } = await render(timer(301, false));
    await rerender(timer(300, false));
    expect(announce.mock.calls).toEqual([['5 minutes remaining.', { queue: true, priority: 'default' }]]);
  });
});
