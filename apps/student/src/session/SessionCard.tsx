import type { ReactNode, Ref } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { focusableFromCode, type FocusTarget } from '../components/foundation';
import { styles as pageStyles } from '../components/Page';
import { useLayoutMode } from '../theme/layout';
import { palette } from '../theme/palette';
import { radii } from '../theme/radii';
import { spacing } from '../theme/spacing';
import { typeFor, typography } from '../theme/typography';

type SessionCardProps = {
  // A short label above the heading, such as "Attempt interrupted".
  eyebrow?: string;
  title: string;
  // 1 when the card is the whole screen; 2 under the client's name in the session header.
  level: 1 | 2;
  body: readonly string[];
  // amber: the interrupted attempt (capture *-13). plain: everything else.
  tone?: 'plain' | 'amber';
  // The heading and body are an error the student needs to hear at once.
  alert?: boolean;
  headingRef?: Ref<FocusTarget>;
  // The card's buttons.
  children: ReactNode;
};

// The card that takes the conversation's place when there is none: before it starts, when it
// can't start, after it ends or when it is lost. It never shows a score, a rating or a hint (SES-6).
export function SessionCard({ eyebrow, title, level, body, tone = 'plain', alert = false, headingRef, children }: SessionCardProps) {
  const mode = useLayoutMode();
  return (
    <View testID="session-card" style={[styles.card, tone === 'amber' && styles.amber]}>
      <View role={alert ? 'alert' : undefined} style={styles.words}>
        {eyebrow ? <Text style={[styles.eyebrow, tone === 'amber' && styles.amberEyebrow]}>{eyebrow}</Text> : null}
        <Text
          ref={headingRef}
          role="heading"
          aria-level={level}
          {...focusableFromCode}
          style={[typeFor(level === 1 ? 'pageTitle' : 'cardTitle', mode), styles.title]}
        >
          {title}
        </Text>
        {body.map((paragraph) => (
          <Text key={paragraph} style={styles.body}>{paragraph}</Text>
        ))}
      </View>
      <View style={pageStyles.actions}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    width: '100%',
    maxWidth: 680,
    alignSelf: 'center',
    backgroundColor: palette.white,
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: radii.card,
    padding: spacing[6],
    gap: spacing[6],
  },
  amber: { backgroundColor: palette.amber, borderColor: palette.amberInk },
  words: { gap: spacing[3] },
  eyebrow: { ...typography.eyebrow, color: palette.teal },
  amberEyebrow: { color: palette.amberInk },
  title: { color: palette.ink },
  body: { ...typography.lead, color: palette.ink },
});
