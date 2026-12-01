import { useEffect, useState } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, Text, View } from 'react-native';
import { palette } from '../theme/palette';
import { radii } from '../theme/radii';
import { spacing } from '../theme/spacing';
import { typography } from '../theme/typography';

export type TimerAnnouncement = { message: string; assertive: boolean };

type SessionTimerProps = {
  remainingSeconds: number;
  // Seconds left at which to say how much time remains. Reaching zero is always announced.
  announceAt?: readonly number[];
};

// Provisional defaults: 5 minutes for pacing and 2 minutes to leave room to close the session.
// #32 owns the final thresholds (D-17); the anchor spec scores closing with a summary and next step.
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
// When one update skips past several thresholds, only the current time left is announced.
export function thresholdCrossed(
  before: number,
  after: number,
  announceAt: readonly number[],
): TimerAnnouncement | null {
  const from = wholeSeconds(before);
  const to = wholeSeconds(after);
  if (to >= from) return null;
  if (to === 0) return { message: 'Time is up. The session has ended.', assertive: true };
  const crossed = announceAt.some((threshold) => threshold > 0 && from > threshold && to <= threshold);
  return crossed ? { message: `${spokenDuration(to)} remaining.`, assertive: false } : null;
}

// Shows the time left in a session. The clock is never a live region, so screen readers are not
// interrupted every second; they hear only the thresholds and the end.
export function SessionTimer({ remainingSeconds, announceAt = defaultThresholds }: SessionTimerProps) {
  const seconds = wholeSeconds(remainingSeconds);
  const [previous, setPrevious] = useState(seconds);
  const [announcement, setAnnouncement] = useState<TimerAnnouncement | null>(null);

  // Compare with the last rendered value during render, so each crossing is found exactly once.
  if (seconds !== previous) {
    setPrevious(seconds);
    const crossed = thresholdCrossed(previous, seconds, announceAt);
    if (crossed) setAnnouncement(crossed);
  }

  useEffect(() => {
    // On web the live regions below speak; announceForAccessibility does nothing there.
    if (!announcement || Platform.OS === 'web') return;
    AccessibilityInfo.announceForAccessibilityWithOptions(announcement.message, {
      queue: !announcement.assertive,
      priority: announcement.assertive ? 'high' : 'default',
    });
  }, [announcement]);

  return (
    <View>
      <View role="timer" accessible aria-label={`${spokenDuration(seconds)} remaining`} style={styles.pill}>
        <Text style={styles.label}>
          <Text style={styles.clock}>{formatClock(seconds)}</Text> remaining
        </Text>
      </View>
      {Platform.OS === 'web' ? (
        <>
          <Text accessibilityLiveRegion="polite" style={styles.visuallyHidden}>
            {announcement && !announcement.assertive ? announcement.message : ''}
          </Text>
          <Text accessibilityLiveRegion="assertive" style={styles.visuallyHidden}>
            {announcement?.assertive ? announcement.message : ''}
          </Text>
        </>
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
