import { useId, useState } from 'react';
import { StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { palette } from '../theme/palette';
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
  field: { gap: 8, alignSelf: 'stretch' },
  label: { color: palette.ink, fontSize: 18, fontWeight: '600' },
  hint: { color: palette.muted, fontSize: 16, lineHeight: 24 },
  input: {
    minHeight: 48,
    borderWidth: 2,
    borderColor: palette.inputBorder,
    borderRadius: 8,
    backgroundColor: palette.white,
    color: palette.ink,
    fontSize: 18,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  inputError: { borderColor: palette.red },
  error: { fontSize: 16, lineHeight: 24 },
});
