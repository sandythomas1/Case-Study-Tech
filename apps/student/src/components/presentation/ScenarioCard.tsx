import { StyleSheet, Text, View } from 'react-native';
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
  onAction(): void;
};

// One scenario in the library. All the words come from the screen; the card adds none of its own.
export function ScenarioCard({ tone, eyebrow, clientName, objective, badge, actionLabel, onAction }: ScenarioCardProps) {
  return (
    <View testID="scenario-card" style={[styles.card, cardTones[tone]]}>
      <View style={styles.top}>
        <ClientAvatar tone={tone} size={72} badge={false} />
        {badge ? (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{badge}</Text>
          </View>
        ) : null}
      </View>
      <View style={styles.words}>
        <Text style={[styles.eyebrow, { color: eyebrowColours[tone] }]}>{eyebrow}</Text>
        <Text role="heading" aria-level={2} style={styles.name}>{clientName}</Text>
        <Text style={styles.objective}>{objective}</Text>
      </View>
      <View>
        <Button tone="quiet" label={actionLabel} icon="chevron" iconPosition="trailing" fullWidth onPress={onAction} />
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
  card: { borderRadius: radii.card, padding: spacing[6], gap: spacing[4] },
  top: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing[3] },
  badge: {
    backgroundColor: palette.white,
    borderRadius: radii.pill,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[1],
  },
  badgeText: { ...typography.meta, color: palette.ink },
  words: { gap: spacing[2] },
  eyebrow: typography.eyebrow,
  name: { ...typography.cardTitle, color: palette.ink },
  objective: { ...typography.body, color: palette.ink },
});
