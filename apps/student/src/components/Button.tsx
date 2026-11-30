import { useState, type Ref } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { palette } from '../theme/palette';
import { colors, focusStyles, type FocusTarget } from './foundation';

export type ButtonTone = 'primary' | 'secondary' | 'danger' | 'quiet';

type ButtonProps = {
  label: string;
  onPress(): void;
  disabled?: boolean;
  // The action is running. The button is unavailable and reports itself as busy.
  busy?: boolean;
  tone?: ButtonTone;
  // Reads label changes aloud, for buttons whose label shows progress.
  announceLabel?: boolean;
  ref?: Ref<FocusTarget>;
};

export function Button({
  label,
  onPress,
  disabled = false,
  busy = false,
  tone = 'primary',
  announceLabel = false,
  ref,
}: ButtonProps) {
  const [focused, setFocused] = useState(false);
  const [pressed, setPressed] = useState(false);
  const unavailable = disabled || busy;
  return (
    <Pressable
      ref={ref}
      accessibilityRole="button"
      aria-disabled={unavailable}
      aria-busy={busy}
      disabled={unavailable}
      onPress={onPress}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      style={[
        styles.button,
        toneStyles[tone],
        pressed && pressedStyles[tone],
        unavailable && styles.unavailable,
        focused && focusStyles.ring,
      ]}
    >
      <Text
        accessibilityLiveRegion={announceLabel ? 'polite' : undefined}
        style={[styles.label, labelStyles[tone], unavailable && styles.unavailableLabel]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 48,
    maxWidth: '100%',
    justifyContent: 'center',
    borderWidth: 3,
    borderColor: 'transparent',
    borderRadius: 8,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  label: { fontSize: 17, fontWeight: '600' },
  unavailable: { backgroundColor: palette.disabled, borderColor: palette.disabled },
  unavailableLabel: { color: palette.muted },
});

const toneStyles = StyleSheet.create({
  primary: { backgroundColor: colors.accent },
  secondary: { backgroundColor: palette.sage, borderColor: palette.teal },
  danger: { backgroundColor: colors.danger },
  quiet: { backgroundColor: colors.surface, borderColor: colors.accent },
});

const pressedStyles = StyleSheet.create({
  primary: { backgroundColor: colors.accentPressed },
  secondary: { backgroundColor: palette.border },
  danger: { backgroundColor: colors.dangerPressed },
  quiet: { backgroundColor: colors.noticeBackground },
});

const labelStyles = StyleSheet.create({
  primary: { color: colors.surface },
  secondary: { color: palette.tealDark },
  danger: { color: colors.surface },
  quiet: { color: colors.accent },
});
