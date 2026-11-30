import { useId, useState } from 'react';
import { StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { palette } from '../theme/palette';
import { radii } from '../theme/radii';
import { spacing } from '../theme/spacing';
import { typography } from '../theme/typography';
import { focusStyles } from './foundation';
import { AlertText } from './Page';

type TextFieldProps = Omit<
  TextInputProps,
  'style' | 'placeholderTextColor' | 'accessibilityLabel' | 'accessibilityHint' | 'aria-label' | 'aria-labelledby' | 'aria-describedby' | 'aria-invalid'
> & {
  label: string;
  value: string;
  onChangeText(text: string): void;
  // Guidance shown under the label before anything goes wrong.
  hint?: string;
  // What is wrong with the value. Shown under the field and read out at once.
  error?: string;
};

// A text input with a visible label. The label names the input, and the hint and error describe
// it: by id on web (aria-labelledby, aria-describedby) and by label and hint on iOS and Android.
export function TextField({ label, hint, error, onFocus, onBlur, ...inputProps }: TextFieldProps) {
  const id = useId();
  const labelId = `${id}-label`;
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;
  const spokenHint = [error, hint].filter(Boolean).join(' ') || undefined;
  const [focused, setFocused] = useState(false);

  return (
    <View style={styles.field}>
      <Text nativeID={labelId} style={styles.label}>{label}</Text>
      {hint ? <Text nativeID={hintId} style={styles.hint}>{hint}</Text> : null}
      <TextInput
        {...inputProps}
        placeholderTextColor={palette.muted}
        accessibilityLabel={label}
        accessibilityHint={spokenHint}
        aria-labelledby={labelId}
        aria-describedby={describedBy}
        aria-invalid={Boolean(error)}
        onFocus={(event) => {
          setFocused(true);
          onFocus?.(event);
        }}
        onBlur={(event) => {
          setFocused(false);
          onBlur?.(event);
        }}
        style={[styles.input, error ? styles.inputError : null, focused && focusStyles.ring]}
      />
      {error ? <AlertText nativeID={errorId} style={styles.error}>{error}</AlertText> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: spacing[2], alignSelf: 'stretch' },
  label: { ...typography.label, color: palette.ink },
  hint: { ...typography.body, color: palette.muted },
  input: {
    ...typography.body,
    minHeight: 48,
    borderWidth: 2,
    borderColor: palette.inputBorder,
    borderRadius: radii.control,
    backgroundColor: palette.white,
    color: palette.ink,
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[3],
  },
  inputError: { borderColor: palette.red },
  error: { ...typography.body, fontWeight: '600' },
});
