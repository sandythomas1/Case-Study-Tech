import { useId, useState, type ComponentRef, type Ref } from 'react';
import { StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { palette } from '../theme/palette';
import { radii } from '../theme/radii';
import { spacing } from '../theme/spacing';
import { typography } from '../theme/typography';
import { focusStyles } from './foundation';
import { AlertText } from './Page';

export type TextFieldInput = ComponentRef<typeof TextInput>;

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
  // Lets the screen move focus to the input.
  ref?: Ref<TextFieldInput>;
  // For a multiline field: how many lines of text it shows. The height is always whole lines, so
  // no line is cut through.
  visibleLines?: number;
};

// The input's vertical padding and border, which sit around the lines of text.
const INPUT_PADDING = spacing[3];
const INPUT_BORDER = 2;
const LINE_HEIGHT = typography.body.lineHeight ?? 23;

// The height of a field that shows exactly this many lines.
export const heightForLines = (lines: number) => lines * LINE_HEIGHT + 2 * (INPUT_PADDING + INPUT_BORDER);

// How many lines of text a multiline field holds, from the content height its input reports
// (onContentSizeChange). Every platform counts the padding in that height, so it is taken off.
export const linesInContent = (contentHeight: number) =>
  Math.max(1, Math.round((contentHeight - 2 * INPUT_PADDING) / LINE_HEIGHT));

// A text input with a visible label. The label names the input, and the hint and error describe
// it: by id on web (aria-labelledby, aria-describedby) and by label and hint on iOS and Android.
// While it can't be edited it has the read-only look: the disabled fill and muted text.
export function TextField({ label, hint, error, onFocus, onBlur, ref, visibleLines, ...inputProps }: TextFieldProps) {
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
        ref={ref}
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
        style={[
          styles.input,
          visibleLines ? { height: heightForLines(visibleLines) } : null,
          inputProps.editable === false ? styles.readOnly : null,
          error ? styles.inputError : null,
          focused && focusStyles.ring,
        ]}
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
    borderWidth: INPUT_BORDER,
    borderColor: palette.inputBorder,
    borderRadius: radii.control,
    backgroundColor: palette.white,
    color: palette.ink,
    paddingHorizontal: spacing[4],
    paddingVertical: INPUT_PADDING,
  },
  readOnly: { backgroundColor: palette.disabled, color: palette.muted },
  inputError: { borderColor: palette.red },
  error: { ...typography.body, fontWeight: '600' },
});
