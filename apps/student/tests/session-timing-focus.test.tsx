import { AccessibilityInfo } from 'react-native';
import { render } from '@testing-library/react-native';
import { SessionTimer, thresholdCrossed } from '../src/components/SessionTimer';

// QA O2: the clock ticks once a second, but a busy or backgrounded device can deliver a late tick
// that jumps past 5:00 or 2:00. The warning must still come, once, and never twice.

function spyOnAnnouncements() {
  // The React Native jest setup already mocks this, and spyOn reuses that mock, so clear earlier calls.
  return jest.spyOn(AccessibilityInfo, 'announceForAccessibilityWithOptions').mockClear().mockImplementation(() => undefined);
}

const polite = (message: string) => [message, { queue: true, priority: 'default' }];

async function tickThrough(start: number, ticks: number[]) {
  const announce = spyOnAnnouncements();
  const { rerender } = await render(<SessionTimer remainingSeconds={start} />);
  for (const seconds of ticks) await rerender(<SessionTimer remainingSeconds={seconds} />);
  return announce.mock.calls;
}

afterEach(() => jest.restoreAllMocks());

describe('a late tick past a warning (QA O2)', () => {
  it.each([
    [301, 298, 'Less than 5 minutes remaining.'],
    [121, 118, 'Less than 2 minutes remaining.'],
    [310, 299, 'Less than 5 minutes remaining.'],
  ])('going from %i to %i still says "%s"', (before, after, message) => {
    expect(thresholdCrossed(before, after, [300, 120])).toEqual({ message, assertive: false });
  });

  it('says only the lowest threshold when one tick passes both, never both', () => {
    expect(thresholdCrossed(301, 100, [300, 120])).toEqual({ message: 'Less than 2 minutes remaining.', assertive: false });
  });

  it('keeps the exact wording for a tick that lands on the threshold', () => {
    expect(thresholdCrossed(301, 300, [300, 120])).toEqual({ message: '5 minutes remaining.', assertive: false });
  });

  it('warns once, on the first tick below the threshold, and not on the ticks after it', async () => {
    expect(await tickThrough(305, [302, 297, 296, 295, 122, 117, 116])).toEqual([
      polite('Less than 5 minutes remaining.'),
      polite('Less than 2 minutes remaining.'),
    ]);
  });

  it('says one warning when a tick skips past both thresholds, and not the higher one later', async () => {
    expect(await tickThrough(305, [100, 99, 98])).toEqual([polite('Less than 2 minutes remaining.')]);
  });

  it('never repeats a warning when the time left goes back up and down past it again', async () => {
    expect(await tickThrough(305, [298, 320, 299, 290])).toEqual([polite('Less than 5 minutes remaining.')]);
  });

  it('never warns about a threshold already passed when the session started', async () => {
    expect(await tickThrough(200, [199, 330, 290, 119])).toEqual([polite('Less than 2 minutes remaining.')]);
  });

  it('treats a session that starts exactly on a threshold as past it', async () => {
    expect(await tickThrough(300, [299, 298])).toEqual([]);
  });

  it('still says time is up, assertively, when a tick jumps straight to zero', async () => {
    expect(await tickThrough(305, [0])).toEqual([['Time is up. The session has ended.', { queue: false, priority: 'high' }]]);
  });
});
