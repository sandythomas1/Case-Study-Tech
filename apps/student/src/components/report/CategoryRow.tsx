import { StyleSheet, Text, View } from 'react-native';
import { palette } from '../../theme/palette';
import { radii } from '../../theme/radii';
import { spacing } from '../../theme/spacing';
import { typography } from '../../theme/typography';
import type { ReportCategory, ReportScale } from './types';

type CategoryRowProps = {
  // The row's letter badge, such as "A". Decorative: the category's name follows it.
  letter: string;
  category: ReportCategory;
  scale: Pick<ReportScale, 'max'>;
  // What an abstained category shows instead of a level, supplied by the report screen.
  unratedLabel: string;
  // An optional plain-language reason for an abstained category. The screen turns the contract's
  // reason code into words; this component never shows the code.
  reasonText?: string;
  // Whether a rated category shows its level and level label. The report screen passes false
  // where the contract says levels are not shown (decision D-2, for example insufficient_evidence
  // or safety_not_demonstrated without an average). The category's name and weight still show.
  showLevel?: boolean;
  // The weight as the screen words it, such as "20% weight" (F-20). Without it, the percent alone.
  weightText?: string;
  // Makes the row one element for screen readers, read as this, such as "Empathic engagement, 20%
  // weight, level 4 of 5, Consistent". Without it, each text is read in turn.
  spokenLabel?: string;
};

// One rubric category in a report: its name and weight, then its level out of the scale's maximum
// and the level's label, or the unrated wording when the grader abstained.
export function CategoryRow({ letter, category, scale, unratedLabel, reasonText, showLevel = true, weightText, spokenLabel }: CategoryRowProps) {
  return (
    <View
      testID={`category-${category.id}`}
      style={styles.row}
      accessible={spokenLabel ? true : undefined}
      aria-label={spokenLabel}
    >
      <View style={styles.badge} aria-hidden accessible={false} importantForAccessibility="no-hide-descendants">
        <Text style={styles.letter}>{letter}</Text>
      </View>
      <View style={styles.what}>
        <Text style={styles.name}>{category.name}</Text>
        <Text style={styles.weight}>{weightText ?? `${category.weight_percent}%`}</Text>
      </View>
      {category.outcome === 'rated' ? (
        showLevel ? (
          <View style={styles.result}>
            <Text style={styles.level}>{`${category.level} / ${scale.max}`}</Text>
            <Text style={styles.levelLabel}>{category.label}</Text>
          </View>
        ) : null
      ) : (
        <View style={styles.result}>
          <Text style={styles.unrated}>{unratedLabel}</Text>
          {reasonText ? <Text style={styles.reason}>{reasonText}</Text> : null}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  // One row of a divided list, as in the reference (captures *-20 to *-22): a rule under each row,
  // no card of its own.
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing[3],
    borderBottomWidth: 1,
    borderBottomColor: palette.border,
    paddingVertical: spacing[3],
  },
  badge: {
    width: 32,
    height: 32,
    borderRadius: radii.badge,
    backgroundColor: palette.sage,
    alignItems: 'center',
    justifyContent: 'center',
  },
  letter: { ...typography.label, color: palette.tealDark, fontWeight: '700' },
  what: { flexGrow: 1, flexShrink: 1, flexBasis: 160, gap: spacing[1] },
  name: { ...typography.label, color: palette.ink },
  weight: { ...typography.meta, fontWeight: '400', color: palette.muted },
  result: { alignItems: 'flex-end', gap: spacing[1] },
  level: { ...typography.label, color: palette.ink, fontWeight: '700', fontVariant: ['tabular-nums'] },
  levelLabel: { ...typography.meta, fontWeight: '400', color: palette.muted },
  unrated: { ...typography.label, color: palette.muted },
  reason: { ...typography.meta, fontWeight: '400', color: palette.muted },
});
