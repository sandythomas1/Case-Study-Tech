import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native';
import { colors, focusStyles } from '../components/foundation';
import { layout } from '../theme/layout';
import { palette } from '../theme/palette';
import { radii } from '../theme/radii';
import { spacing } from '../theme/spacing';
import { typography } from '../theme/typography';
import { signInCopy } from './copy';
import { GoogleMark } from './GoogleMark';

type Props = {
  onPress(): void;
  // The sign-in is finishing: the button shows a spinner and "Signing in…" and can't be pressed.
  busy: boolean;
  // Reads the label out when it changes to "Signing in…". Off where the button is new when busy
  // (the web), because a live region is silent about what it holds when it appears; the card's own
  // status region speaks there instead.
  announce?: boolean;
};

// Google's neutral sign-in button (its branding guidelines): white, a 1 px grey edge, the G mark
// and "Sign in with Google", as wide as the card. The label is the button's accessible name.
export function GoogleSignInButton({ onPress, busy, announce = true }: Props) {
  const [focused, setFocused] = useState(false);
  const [pressed, setPressed] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      aria-disabled={busy}
      aria-busy={busy}
      disabled={busy}
      onPress={onPress}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      style={[styles.button, pressed && styles.pressed, busy && styles.busy, focused && focusStyles.ring]}
    >
      {busy ? (
        <ActivityIndicator
          testID="google-busy"
          color={colors.accent}
          aria-hidden
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        />
      ) : (
        <GoogleMark />
      )}
      <Text accessibilityLiveRegion={announce ? 'polite' : undefined} style={[styles.label, busy && styles.busyLabel]}>
        {busy ? signInCopy.busy : signInCopy.googleAction}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: layout.minControl.button,
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing[3],
    backgroundColor: palette.white,
    borderWidth: 1,
    borderColor: palette.googleEdge,
    borderRadius: radii.pill,
    paddingHorizontal: spacing[5],
    paddingVertical: spacing[3],
  },
  pressed: { backgroundColor: palette.ivory },
  busy: { backgroundColor: palette.disabled, borderColor: palette.disabled },
  label: { ...typography.button, color: palette.googleInk, flexShrink: 1 },
  busyLabel: { color: palette.muted },
});
