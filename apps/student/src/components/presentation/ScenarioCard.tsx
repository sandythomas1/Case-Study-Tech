import { Fragment } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { palette } from '../../theme/palette';
import { radii } from '../../theme/radii';
import { spacing } from '../../theme/spacing';
import { typography } from '../../theme/typography';
import { Button } from '../Button';
import { ClientAvatar, type AvatarTone } from '../icons/ClientAvatar';

type ScenarioCardProps = {
  tone: AvatarTone;
  // The scenario's kind, such as "Routine intake". Shown in capitals by style only.
  eyebrow: string;
  clientName: string;
  objective: string;
  // A short fact such as the session length.
  badge?: string;
  actionLabel: string;
  // The action's fuller name for screen readers, starting with `actionLabel` (see Button).
  actionAccessibilityLabel?: string;
  onAction(): void;
};

const separator = ' · ';

// Some screen readers say a middle dot out loud ("dot"), so a badge such as "Sensitive content ·
// explicit opt-in" is spoken with a comma instead. The visible text stays as written.
function BadgeText({ badge }: { badge: string }) {
  if (!badge.includes(separator)) return <Text style={styles.badgeText}>{badge}</Text>;
  const parts = badge.split(separator);
  if (Platform.OS !== 'web') {
    return <Text accessibilityLabel={parts.join(', ')} style={styles.badgeText}>{badge}</Text>;
  }
  // A web text element can't carry its own accessible name, so the dot is hidden from screen
  // readers and an unseen comma takes its place.
  return (
    <Text style={styles.badgeText}>
      {parts.map((part, index) => (
        <Fragment key={index}>
          {index > 0 ? <><Text aria-hidden>{separator}</Text><Text style={styles.unseen}>, </Text></> : null}
          {part}
        </Fragment>
      ))}
    </Text>
  );
}

// One scenario in the library. All the words come from the screen; the card adds none of its own.
export function ScenarioCard({
  tone,
  eyebrow,
  clientName,
  objective,
  badge,
  actionLabel,
  actionAccessibilityLabel,
  onAction,
}: ScenarioCardProps) {
  return (
    <View testID="scenario-card" style={[styles.card, cardTones[tone]]}>
      <View style={styles.top}>
        <View testID="scenario-card-avatar" style={styles.avatar}>
          <ClientAvatar tone={tone} size={72} badge={false} />
        </View>
        {badge ? (
          <View testID="scenario-card-badge" style={styles.badge}>
            <BadgeText badge={badge} />
          </View>
        ) : null}
      </View>
      <View style={styles.words}>
        <Text style={[styles.eyebrow, { color: eyebrowColours[tone] }]}>{eyebrow}</Text>
        <Text role="heading" aria-level={2} style={styles.name}>{clientName}</Text>
        <Text style={styles.objective}>{objective}</Text>
      </View>
      <View style={styles.action}>
        <Button
          tone="quiet"
          label={actionLabel}
          accessibilityLabel={actionAccessibilityLabel}
          icon="chevron"
          iconPosition="trailing"
          fullWidth
          onPress={onAction}
        />
      </View>
    </View>
  );
}

export const eyebrowColours: Record<AvatarTone, string> = {
  sage: palette.teal,
  lavender: palette.purple,
  amber: palette.amberInk,
};

const cardTones = StyleSheet.create({
  sage: { backgroundColor: palette.sage },
  lavender: { backgroundColor: palette.lavender },
  amber: { backgroundColor: palette.amber },
});

const styles = StyleSheet.create({
  // Cards side by side fill the row's height, with every action at the bottom (web-03).
  card: { flexGrow: 1, borderRadius: radii.card, padding: spacing[6], gap: spacing[4] },
  action: { marginTop: 'auto' },
  top: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing[3] },
  // The avatar keeps its size; a long badge shrinks and wraps beside it instead of running past
  // the card's edge on a narrow screen or with larger text (WCAG 1.4.4, 1.4.10).
  avatar: { flexShrink: 0 },
  badge: {
    backgroundColor: palette.white,
    borderRadius: radii.pill,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[1],
    flexShrink: 1,
    minWidth: 0,
  },
  badgeText: { ...typography.meta, color: palette.ink, textAlign: 'center' },
  unseen: { position: 'absolute', width: 1, height: 1, margin: -1, overflow: 'hidden', opacity: 0 },
  words: { gap: spacing[2] },
  eyebrow: typography.eyebrow,
  name: { ...typography.cardTitle, color: palette.ink },
  objective: { ...typography.body, color: palette.ink },
});
