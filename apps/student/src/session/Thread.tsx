import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { AccessibilityInfo, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { focusStyles } from '../components/foundation';
import { Notice } from '../components/presentation/Notice';
import { palette } from '../theme/palette';
import { radii } from '../theme/radii';
import { spacing } from '../theme/spacing';
import { typography } from '../theme/typography';
import type { Turn } from './conversation';
import { sessionCopy as copy } from './copy';

type ThreadProps = {
  clientName: string;
  turns: readonly Turn[];
  // The student's message on its way, shown at once as their next bubble.
  pending: string | undefined;
  // The client is answering the pending message.
  replying: boolean;
  // This session replaced a lost attempt.
  afterLostAttempt: boolean;
  // The conversation began by voice and carries on here (#43, R4).
  continuedFromVoice?: boolean;
};

// Focusable on the web so the keyboard can scroll it (WCAG 2.1.1). React Native's ScrollView props
// omit tabIndex, but the web build passes it through.
const scrollableByKeyboard: object = Platform.OS === 'web' ? { tabIndex: 0 } : {};

// The log never gets shorter than this on the web, so at 400% zoom (320 x 256 CSS px) the conversation
// stays readable and the screen scrolls instead (WCAG 1.4.10, #45). Phones keep the plain fill: their
// screen doesn't scroll, so the message box must stay in view above the keyboard.
const LOG_MIN_HEIGHT = 160;

type Labelled = Turn & { label: string };

// "You · turn 2" and "Alex · turn 2": each side's turns are counted on their own, so a student turn
// and the reply to it share a number.
function labelled(turns: readonly Turn[], clientName: string): Labelled[] {
  let student = 0;
  let client = 0;
  return turns.map((turn) =>
    turn.role === 'student'
      ? { ...turn, label: copy.thread.student(++student) }
      : { ...turn, label: copy.thread.client(clientName, ++client) },
  );
}

// The conversation (row 17). A log region named "Practice conversation" that never speaks itself:
// only new client turns are read out, by the announcer beside it (D-18).
export function Thread({ clientName, turns, pending, replying, afterLostAttempt, continuedFromVoice = false }: ThreadProps) {
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const shown = labelled(turns, clientName);
  const contentSize = useRef('');
  // Always to the newest turn, and never animated, so reduced motion is respected. The thread is out
  // of sight, with no height, while an end is on its way; coming back the same keeps its place.
  function toNewestTurn(width: number, height: number) {
    const size = `${width}x${height}`;
    if (height === 0 || size === contentSize.current) return;
    contentSize.current = size;
    scroll.current?.scrollToEnd({ animated: false });
  }
  const studentTurns = turns.filter((turn) => turn.role === 'student').length;
  // The keyboard focus ring, drawn inside: the log is flush with its card's edges, which clip.
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.frame}>
      <ScrollView
        ref={scroll}
        role="log"
        aria-label={copy.thread.name}
        accessibilityLiveRegion="none"
        {...scrollableByKeyboard}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={[styles.scroll, focused && focusStyles.insetRing]}
        contentContainerStyle={styles.content}
        onContentSizeChange={toNewestTurn}
      >
        {afterLostAttempt ? <Notice kind="neutral" title={copy.newAttempt.title}>{copy.newAttempt.body}</Notice> : null}
        {continuedFromVoice ? (
          <Notice kind="neutral" title={copy.voice.continued.title}>{copy.voice.continued.body}</Notice>
        ) : null}
        {shown.length === 0 && pending === undefined ? (
          <Text style={styles.ready}>{copy.thread.ready(clientName)}</Text>
        ) : null}
        {shown.map((turn, index) => (
          <Bubble key={index} role={turn.role} label={turn.label} text={turn.text} />
        ))}
        {pending !== undefined ? (
          <Bubble role="student" label={copy.thread.student(studentTurns + 1)} text={pending} />
        ) : null}
        {replying ? <Text style={styles.replying}>{copy.thread.replying(clientName)}</Text> : null}
      </ScrollView>
      <ClientTurnAnnouncer clientName={clientName} turns={turns} />
    </View>
  );
}

function Bubble({ role, label, text }: Labelled) {
  const client = role === 'client';
  return (
    <View testID={`${role}-bubble`} style={[styles.bubble, client ? styles.clientBubble : styles.studentBubble]}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.text}>{text}</Text>
    </View>
  );
}

// Reads each new client turn out once, politely: "Alex: …". On the web a hidden live region that is
// there from the start says it; on iOS and Android the screen reader is asked to, in turn.
function ClientTurnAnnouncer({ clientName, turns }: { clientName: string; turns: readonly Turn[] }) {
  const clientTurns = turns.filter((turn) => turn.role === 'client');
  const count = clientTurns.length;
  const latest = clientTurns.at(-1)?.text;
  const heard = useRef(count);
  const [said, setSaid] = useState<{ key: number; message: string }>();

  useEffect(() => {
    // A new conversation starts again from nothing.
    if (count <= heard.current || latest === undefined) {
      heard.current = count;
      return;
    }
    heard.current = count;
    const message = copy.thread.announce(clientName, latest);
    if (Platform.OS === 'web') setSaid({ key: count, message });
    else AccessibilityInfo.announceForAccessibilityWithOptions(message, { queue: true });
  }, [count, latest, clientName]);

  if (Platform.OS !== 'web') return null;
  return (
    <View accessibilityLiveRegion="polite" style={styles.visuallyHidden}>
      {said ? <Text key={said.key}>{said.message}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // Fills the space under the header, from a fixed 0 px basis: a percentage basis would size the log
  // to the whole conversation inside the scrolling screen, so it would stop scrolling on its own.
  frame: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minHeight: Platform.OS === 'web' ? LOG_MIN_HEIGHT : 0 },
  scroll: { flex: 1 },
  content: { gap: spacing[4], padding: spacing[4], flexGrow: 1 },
  ready: { ...typography.body, color: palette.muted, textAlign: 'center' },
  replying: { ...typography.body, color: palette.muted },
  bubble: { maxWidth: '85%', borderRadius: radii.card, paddingHorizontal: spacing[4], paddingVertical: spacing[3], gap: spacing[1] },
  clientBubble: { alignSelf: 'flex-start', backgroundColor: palette.sage },
  studentBubble: { alignSelf: 'flex-end', backgroundColor: palette.lavender },
  label: { ...typography.meta, color: palette.ink },
  text: { ...typography.body, color: palette.ink },
  // Present for screen readers, invisible on screen.
  visuallyHidden: { position: 'absolute', width: 1, height: 1, margin: -1, overflow: 'hidden', opacity: 0 },
});
