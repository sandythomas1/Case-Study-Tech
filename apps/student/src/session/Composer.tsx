import { useEffect, useRef, useState, type Ref } from 'react';
import {
  AccessibilityInfo,
  Platform,
  StyleSheet,
  Text,
  View,
  type TextInputKeyPressEvent,
} from 'react-native';
import { Button } from '../components/Button';
import { TextField, linesInContent, type TextFieldInput } from '../components/TextField';
import { palette } from '../theme/palette';
import { spacing } from '../theme/spacing';
import { typography } from '../theme/typography';
import { MAX_MESSAGE_CHARACTERS } from './conversation';
import { COUNTER_FROM, sessionCopy as copy } from './copy';

type ComposerProps = {
  clientName: string;
  // What the box shows. Empty while a message is on its way.
  value: string;
  // The box takes typing. It is read-only while a message is on its way, and keeps focus.
  editable: boolean;
  // A message is on its way: Send reports busy.
  sending: boolean;
  // There is a message to send and it can go now.
  sendable: boolean;
  // The server refused the last message (400).
  rejected: boolean;
  onChange(text: string): void;
  onSend(): void;
  inputRef: Ref<TextFieldInput>;
};

// Characters as the server counts them: code points of the text that will be sent.
const charactersIn = (text: string) => Array.from(text.trim()).length;

// The box grows with its message from 2 to 5 lines, then scrolls.
export const COMPOSER_LINES = { min: 2, max: 5 } as const;
const clampLines = (lines: number) => Math.min(COMPOSER_LINES.max, Math.max(COMPOSER_LINES.min, lines));

// The web build reports the modifier keys too.
type WebModifiers = { ctrlKey?: boolean; metaKey?: boolean };

// The message box and Send (row 17). Enter starts a new line; on the web Ctrl+Enter or Cmd+Enter
// sends, because a half-finished message can't be taken back. Nothing here counts words or judges
// the message (SES-6): the only number shown is the character count near the limit.
export function Composer({ clientName, value, editable, sending, sendable, rejected, onChange, onSend, inputRef }: ComposerProps) {
  const characters = charactersIn(value);
  const tooLong = characters > MAX_MESSAGE_CHARACTERS;
  const error = tooLong
    ? copy.composer.tooLong(characters - MAX_MESSAGE_CHARACTERS)
    : rejected
      ? copy.composer.rejected
      : undefined;
  const [lines, setLines] = useState<number>(COMPOSER_LINES.min);

  // An empty box goes back to 2 lines once nothing is on its way. While a message is on its way the
  // box keeps its size, so a message that comes back after a failed turn shows whole again.
  useEffect(() => {
    if (value === '' && !sending) setLines(COMPOSER_LINES.min);
  }, [value, sending]);

  function sendFromKeyboard(event: TextInputKeyPressEvent) {
    const { key } = event.nativeEvent;
    const { ctrlKey, metaKey } = event.nativeEvent as WebModifiers;
    if (Platform.OS !== 'web' || key !== 'Enter' || !(ctrlKey || metaKey)) return;
    event.preventDefault();
    if (sendable) onSend();
  }

  return (
    <View style={styles.composer}>
      <View style={styles.row}>
        <View style={styles.field}>
          <TextField
            ref={inputRef}
            label={copy.composer.label}
            placeholder={sending ? copy.composer.placeholderWaiting(clientName) : copy.composer.placeholder(clientName)}
            value={value}
            onChangeText={onChange}
            editable={editable}
            multiline
            visibleLines={lines}
            onContentSizeChange={(event) => setLines(clampLines(linesInContent(event.nativeEvent.contentSize.height)))}
            error={error}
            onKeyPress={sendFromKeyboard}
          />
        </View>
        <Button
          label={copy.composer.send}
          accessibilityLabel={copy.composer.sendName}
          icon="send"
          iconPosition="trailing"
          disabled={!sendable}
          busy={sending}
          onPress={onSend}
        />
      </View>
      <CharacterCount characters={characters} />
    </View>
  );
}

// "1,850 of 2,000 characters", from 1,800 on. The count itself is never live; crossing 1,800 is
// said once, politely, on each crossing.
function CharacterCount({ characters }: { characters: number }) {
  const near = characters >= COUNTER_FROM;
  const before = useRef(characters);
  const [said, setSaid] = useState<{ key: number; message: string }>();

  useEffect(() => {
    const crossed = before.current < COUNTER_FROM && near && characters <= MAX_MESSAGE_CHARACTERS;
    before.current = characters;
    if (!crossed) return;
    const message = copy.composer.charactersLeft(MAX_MESSAGE_CHARACTERS - characters);
    if (Platform.OS === 'web') setSaid((last) => ({ key: (last?.key ?? 0) + 1, message }));
    else AccessibilityInfo.announceForAccessibilityWithOptions(message, { queue: true });
  }, [characters, near]);

  return (
    <>
      {near ? <Text style={styles.count}>{copy.composer.counter(characters)}</Text> : null}
      {Platform.OS === 'web' ? (
        <View accessibilityLiveRegion="polite" style={styles.visuallyHidden}>
          {said ? <Text key={said.key}>{said.message}</Text> : null}
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  composer: { gap: spacing[2] },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing[3] },
  field: { flex: 1 },
  count: { ...typography.body, color: palette.muted },
  // Present for screen readers, invisible on screen.
  visuallyHidden: { position: 'absolute', width: 1, height: 1, margin: -1, overflow: 'hidden', opacity: 0 },
});
