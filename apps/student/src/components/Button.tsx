import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { Platform, Pressable, StyleSheet, Text } from 'react-native';
import { palette } from '../theme/palette';
import { radii } from '../theme/radii';
import { spacing } from '../theme/spacing';
import { typography } from '../theme/typography';
import { colors, focusStyles, type FocusTarget } from './foundation';
import { Icon, type IconName } from './icons/Icon';

export type ButtonTone = 'primary' | 'secondary' | 'danger' | 'quiet';

// Enter held down presses a web button again and again, so one that keeps its focus would resend a failing
// request until the key comes up. Only the first press counts. React Native's Pressable props omit
// onKeyDown, but the web build passes it through.
const heldEnterPressesOnce: object =
  Platform.OS === 'web'
    ? {
        onKeyDown: (event: { nativeEvent: KeyboardEvent; preventDefault(): void }) => {
          if (event.nativeEvent.repeat && event.nativeEvent.key === 'Enter') event.preventDefault();
        },
      }
    : {};

type ButtonProps = {
  label: string;
  onPress(): void;
  disabled?: boolean;
  // The action is running. The button is unavailable and reports itself as busy.
  busy?: boolean;
  tone?: ButtonTone;
  // Reads label changes aloud, for buttons whose label shows progress.
  announceLabel?: boolean;
  // A decorative icon beside the label, drawn in the label's colour. The label stays the name.
  icon?: IconName;
  iconPosition?: 'leading' | 'trailing';
  // Fills the width of its container, with the label at the start and a trailing icon at the end.
  fullWidth?: boolean;
  // Fills its container's width and height, with the label centred, so buttons side by side match.
  fill?: boolean;
  // Words shown near the button that explain it, drawn by the caller in a Text whose nativeID is
  // `id`. Read with the button: aria-describedby on web, the accessibility hint on iOS and Android.
  description?: { id: string; text: string };
  // A fuller name for screen readers when the label alone is ambiguous, such as several "View
  // scenario" buttons. It must start with the label, so voice control still finds the button by
  // what it shows (WCAG 2.5.3).
  accessibilityLabel?: string;
  // The button sits on a dark (ink) surface, so its focus ring is white instead of teal.
  onDark?: boolean;
  ref?: Ref<FocusTarget>;
};

export function Button({
  label,
  onPress,
  disabled = false,
  busy = false,
  tone = 'primary',
  announceLabel = false,
  icon,
  iconPosition = 'leading',
  fullWidth = false,
  fill = false,
  description,
  accessibilityLabel,
  onDark = false,
  ref,
}: ButtonProps) {
  const [focused, setFocused] = useState(false);
  const [pressed, setPressed] = useState(false);
  const unavailable = disabled || busy;
  // A web browser drops focus from a button that becomes disabled, and the student loses their place. So
  // while a button works it stays focusable there, says it is unavailable, and ignores presses (issue 241).
  const keepsFocus = Platform.OS === 'web' && busy && !disabled;
  const inert = unavailable && !keepsFocus;
  const control = useRef<FocusTarget>(null);
  useImperativeHandle(ref, () => control.current as FocusTarget, []);
  useEffect(() => {
    if (!keepsFocus) return;
    // Set by hand: React Native Web turns an aria-disabled prop into a disabled button.
    const element = control.current as unknown as HTMLButtonElement;
    element.setAttribute('aria-disabled', 'true');
    return () => {
      // A button that is disabled by now keeps the attribute, which React has just set.
      if (!element.disabled) element.removeAttribute('aria-disabled');
    };
  }, [keepsFocus]);
  // The browser doesn't tell a button that becomes disabled that its focus is gone, so once it is
  // available again the button looks whether it is still the focused element before drawing the ring.
  const focusedElement = useRef<Element | null>(null);
  useEffect(() => {
    if (Platform.OS !== 'web' || inert) return;
    setFocused(focusedElement.current !== null && focusedElement.current === document.activeElement);
  }, [inert]);
  const labelColour = unavailable ? palette.muted : labelColours[tone];
  const iconMark = icon ? <Icon name={icon} size={20} color={labelColour} /> : null;
  return (
    <Pressable
      ref={control}
      accessibilityRole="button"
      aria-label={accessibilityLabel}
      aria-describedby={description?.id}
      accessibilityHint={description?.text}
      aria-disabled={inert}
      aria-busy={busy}
      disabled={inert}
      {...heldEnterPressesOnce}
      onPress={() => {
        if (!unavailable) onPress();
      }}
      onFocus={() => {
        if (Platform.OS === 'web') focusedElement.current = document.activeElement;
        setFocused(true);
      }}
      onBlur={() => setFocused(false)}
      onPressIn={() => setPressed(!unavailable)}
      onPressOut={() => setPressed(false)}
      style={[
        styles.button,
        fullWidth && styles.fullWidth,
        fill && styles.fill,
        toneStyles[tone],
        pressed && pressedStyles[tone],
        unavailable && styles.unavailable,
        focused && !inert && (onDark ? focusStyles.ringOnDark : focusStyles.ring),
      ]}
    >
      {iconPosition === 'leading' ? iconMark : null}
      <Text
        accessibilityLiveRegion={announceLabel ? 'polite' : undefined}
        style={[styles.label, { color: labelColour }]}
      >
        {label}
      </Text>
      {iconPosition === 'trailing' ? iconMark : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 48,
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing[2],
    borderWidth: 3,
    borderColor: 'transparent',
    borderRadius: radii.control,
    paddingHorizontal: spacing[5],
    paddingVertical: spacing[2],
  },
  fullWidth: { alignSelf: 'stretch', justifyContent: 'space-between' },
  fill: { alignSelf: 'stretch', flexGrow: 1 },
  label: { ...typography.button, flexShrink: 1 },
  unavailable: { backgroundColor: palette.disabled, borderColor: palette.disabled },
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

const labelColours: Record<ButtonTone, string> = {
  primary: colors.surface,
  secondary: palette.tealDark,
  danger: colors.surface,
  quiet: colors.accent,
};
