import type { ReactNode, Ref } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { focusableFromCode, type FocusTarget } from '../components/foundation';
import { Icon } from '../components/icons/Icon';
import { styles as pageStyles } from '../components/Page';
import { useLayoutMode } from '../theme/layout';
import { palette, withAlpha } from '../theme/palette';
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
  // amber: a recovery card, voice interrupted or the attempt lost (captures *-12, *-13). plain:
  // everything else.
  tone?: 'plain' | 'amber';
  // The recovery card's icon: the connection (12, 13) or the microphone (09). Amber cards only.
  icon?: 'wifi' | 'mic';
  // The heading and body are an error the student needs to hear at once.
  alert?: boolean;
  headingRef?: Ref<FocusTarget>;
  // The card's buttons.
  children: ReactNode;
};

// The card that takes the conversation's place when there is none: before it starts, when it
// can't start, after it ends or when it is lost. It never shows a score, a rating or a hint (SES-6).
// A recovery card is centred under an icon tile (connection or microphone) with full-width actions,
// like the report's recovery cards (#60 F-8).
export function SessionCard({ eyebrow, title, level, body, tone = 'plain', icon = 'wifi', alert = false, headingRef, children }: SessionCardProps) {
  const mode = useLayoutMode();
  const recovery = tone === 'amber';
  return (
    <View testID="session-card" style={[styles.card, recovery && styles.amber]}>
      <View role={alert ? 'alert' : undefined} style={[styles.words, recovery && styles.centredWords]}>
        {recovery ? (
          <View testID="session-card-icon" style={styles.iconTile}>
            <Icon name={icon} size={24} color={palette.amberInk} />
          </View>
        ) : null}
        {eyebrow ? <Text style={[styles.eyebrow, recovery && styles.amberEyebrow]}>{eyebrow}</Text> : null}
        <Text
          ref={headingRef}
          role="heading"
          aria-level={level}
          {...focusableFromCode}
          style={[typeFor(level === 1 ? 'pageTitle' : 'cardTitle', mode), styles.title, recovery && styles.recoveryText]}
        >
          {title}
        </Text>
        {body.map((paragraph) => (
          <Text key={paragraph} style={[styles.body, recovery && styles.recoveryBody]}>{paragraph}</Text>
        ))}
      </View>
      <View testID="session-card-actions" style={[pageStyles.actions, recovery && styles.fullWidthActions]}>{children}</View>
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
  amber: { backgroundColor: palette.amber, borderColor: palette.amber, maxWidth: 520, padding: spacing[8] },
  words: { gap: spacing[3] },
  centredWords: { alignItems: 'center' },
  iconTile: {
    width: 56,
    height: 56,
    borderRadius: radii.notice,
    backgroundColor: withAlpha(palette.white, 0.7),
    alignItems: 'center',
    justifyContent: 'center',
  },
  eyebrow: { ...typography.eyebrow, color: palette.teal },
  amberEyebrow: { color: palette.amberInk, textAlign: 'center' },
  title: { color: palette.ink },
  recoveryText: { color: palette.amberInk, textAlign: 'center' },
  body: { ...typography.lead, color: palette.ink },
  recoveryBody: { ...typography.body, color: palette.amberInk, textAlign: 'center' },
  fullWidthActions: { alignItems: 'stretch' },
});
