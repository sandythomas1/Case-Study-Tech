import { useEffect, useState } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, Text, View } from 'react-native';
import { palette } from '../theme/palette';
import { radii } from '../theme/radii';
import { spacing } from '../theme/spacing';
import { typography } from '../theme/typography';

type SessionTimerProps = {
  remainingSeconds: number;
  // Seconds left at which to say how much time remains. Reaching zero is the screen's to say.
  announceAt?: readonly number[];
  // While true, a warning waits and is said once this turns false, so it never talks over the
  // client's voice (#43). The clock still updates at once.
  holdAnnouncements?: boolean;
};

// 5 minutes for pacing and 2 minutes to leave room to close the session, as #32 settled (D-17);
// the anchor spec scores closing with a summary and next step.
const defaultThresholds = [300, 120] as const;

function wholeSeconds(seconds: number) {
  return Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
}

export function formatClock(seconds: number) {
  const total = wholeSeconds(seconds);
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
}

export function spokenDuration(seconds: number) {
  const total = wholeSeconds(seconds);
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  const plural = (count: number, unit: string) => `${count} ${unit}${count === 1 ? '' : 's'}`;
  if (minutes === 0) return plural(rest, 'second');
  return rest === 0 ? plural(minutes, 'minute') : `${plural(minutes, 'minute')} ${plural(rest, 'second')}`;
}

// What to announce when the time left goes from `before` to `after`, or null to stay quiet.
// A tick that lands on a threshold says it ("5 minutes remaining."). A late tick that skips past one
// still warns, on the first tick below it ("Less than 5 minutes remaining."). When one update
// passes several thresholds, only the lowest is announced, so the student hears one warning. Zero is
// quiet: the screen says the time is up, because this timer can be gone when it happens (issue 253).
export function thresholdCrossed(
  before: number,
  after: number,
  announceAt: readonly number[],
): string | null {
  const from = wholeSeconds(before);
  const to = wholeSeconds(after);
  if (to >= from || to === 0) return null;
  const crossed = announceAt.filter((threshold) => threshold > 0 && from > threshold && to <= threshold);
  if (crossed.length === 0) return null;
  const lowest = Math.min(...crossed);
  return to === lowest ? `${spokenDuration(to)} remaining.` : `Less than ${spokenDuration(lowest)} remaining.`;
}

// Thresholds the time left has already reached or started below, which are never announced again.
const reached = (thresholds: readonly number[], seconds: number) => thresholds.filter((threshold) => threshold >= seconds);

// Shows the time left in a session. The clock is never a live region, so screen readers are not
// interrupted every second; they hear only the thresholds.
export function SessionTimer({ remainingSeconds, announceAt = defaultThresholds, holdAnnouncements = false }: SessionTimerProps) {
  const seconds = wholeSeconds(remainingSeconds);
  const [previous, setPrevious] = useState(seconds);
  // The last announcement said, and a warning waiting for the hold to end.
  const [announcement, setAnnouncement] = useState<string | null>(null);
  const [held, setHeld] = useState<string | null>(null);
  // A threshold already passed when the timer appears is never announced, and none is announced
  // twice, even if the time left goes back up (a server correction) and down past it again.
  const [spent, setSpent] = useState(() => reached(announceAt, seconds));

  // Compare with the last rendered value during render, so each crossing is found exactly once.
  if (seconds !== previous) {
    setPrevious(seconds);
    const unspent = announceAt.filter((threshold) => !spent.includes(threshold));
    const crossed = thresholdCrossed(previous, seconds, unspent);
    if (crossed && holdAnnouncements) setHeld(crossed);
    else if (crossed || seconds === 0) {
      // At zero no warning is left to say, not even a held one.
      setAnnouncement(crossed);
      setHeld(null);
    }
    const nowReached = reached(unspent, seconds);
    if (nowReached.length > 0) setSpent([...spent, ...nowReached]);
  } else if (held && !holdAnnouncements) {
    setAnnouncement(held);
    setHeld(null);
  }

  useEffect(() => {
    // On web the live region below speaks; announceForAccessibility does nothing there.
    if (!announcement || Platform.OS === 'web') return;
    AccessibilityInfo.announceForAccessibilityWithOptions(announcement, { queue: true, priority: 'default' });
  }, [announcement]);

  return (
    <View>
      <View role="timer" accessible aria-label={`${spokenDuration(seconds)} remaining`} style={styles.pill}>
        <Text style={styles.label}>
          <Text style={styles.clock}>{formatClock(seconds)}</Text> remaining
        </Text>
      </View>
      {Platform.OS === 'web' ? (
        <Text accessibilityLiveRegion="polite" style={styles.visuallyHidden}>
          {announcement ?? ''}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // The reference timer: a sage pill with tabular figures, so the width holds still as it counts.
  pill: {
    alignSelf: 'flex-start',
    backgroundColor: palette.sage,
    borderRadius: radii.pill,
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[2],
  },
  label: { ...typography.label, color: palette.muted },
  clock: { ...typography.label, color: palette.ink, fontWeight: '700', fontVariant: ['tabular-nums'] },
  // Present for screen readers, invisible on screen.
  visuallyHidden: { position: 'absolute', width: 1, height: 1, margin: -1, overflow: 'hidden', opacity: 0 },
});
