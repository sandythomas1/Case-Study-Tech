import { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { palette } from '../theme/palette';
import { focusStyles } from './foundation';

type CheckboxProps = {
  label: string;
  checked: boolean;
  // Called with the new state. The owner decides whether to apply it.
  onChange(checked: boolean): void;
  disabled?: boolean;
};

type KeyDown = { nativeEvent: { key: string }; preventDefault(): void };

// A labelled on/off choice. The label names it; the whole row is the touch target.
export function Checkbox({ label, checked, onChange, disabled = false }: CheckboxProps) {
  const [focused, setFocused] = useState(false);
  const toggle = () => onChange(!checked);

  // Browsers toggle a checkbox with Space. React Native Web only does that for buttons.
  const onKeyDown = Platform.OS === 'web'
    ? (event: KeyDown) => {
        if (disabled || event.nativeEvent.key !== ' ') return;
        event.preventDefault();
        toggle();
      }
    : undefined;

  return (
    <Pressable
      role="checkbox"
      aria-checked={checked}
      aria-disabled={disabled}
      accessibilityLabel={label}
      disabled={disabled}
      onPress={toggle}
      onKeyDown={onKeyDown}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={[styles.row, focused && focusStyles.ring]}
    >
      <View testID="checkbox-box" aria-hidden style={[styles.box, checked && styles.boxChecked, disabled && styles.boxDisabled]}>
        {checked ? <View testID="checkbox-mark" style={styles.mark} /> : null}
      </View>
      <Text style={styles.label}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 12,
    borderWidth: 3,
    borderColor: 'transparent',
    borderRadius: 8,
    paddingHorizontal: 8,
  },
  box: {
    width: 24,
    height: 24,
    borderWidth: 2,
    borderColor: palette.inputBorder,
    borderRadius: 4,
    backgroundColor: palette.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxChecked: { backgroundColor: palette.teal, borderColor: palette.teal },
  boxDisabled: { borderColor: palette.muted },
  // A tick drawn from two borders of a rotated box, so no font or icon is needed.
  mark: {
    width: 7,
    height: 13,
    marginTop: -3,
    borderColor: palette.white,
    borderRightWidth: 3,
    borderBottomWidth: 3,
    transform: [{ rotate: '45deg' }],
  },
  label: { color: palette.ink, fontSize: 18, lineHeight: 28, flexShrink: 1 },
});
