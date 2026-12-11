import { StyleSheet, Text, View } from 'react-native';
import { useLayoutMode } from '../../theme/layout';
import { palette } from '../../theme/palette';
import { radii } from '../../theme/radii';
import { spacing } from '../../theme/spacing';
import { typeFor, typography } from '../../theme/typography';
import { ScoreRing } from './ScoreRing';
import type { PrimaryOverall, ReportScale } from './types';

type ScoredProps = {
  // The words above the score, supplied by the report screen (D-30 leaves them open).
  label: string;
  // Only a primary overall leads a report. A secondary overall (safety_not_demonstrated) does
  // not compile here; that layout belongs to the report screen (#38).
  overall: PrimaryOverall;
  scale: Pick<ReportScale, 'max'>;
  // An optional line under the score. The contract has none yet, so the screen decides (D-30).
  summary?: string;
  // How a screen reader says the score, such as "3.6 out of 5". Without it, the score is read as
  // shown.
  spokenScore?: string;
  // Makes the label the section's level-2 heading, as on the report screen (#38).
  labelIsHeading?: boolean;
  // The ring's caption under the score, such as "of 5". The ring stays hidden from screen readers.
  ringCaption?: string;
};

type UnavailableProps = {
  label?: string;
  // A plain sentence saying there is no overall score and why. No number is shown (D-35).
  unavailableMessage: string;
};

export type ScoreHeroProps = ScoredProps | UnavailableProps;

// The block at the top of a report. A scored report shows the grader's rounded overall over the
// scale's maximum and a ring; any other report shows a sentence in the same place.
export function ScoreHero(props: ScoreHeroProps) {
  const mode = useLayoutMode();
  if ('unavailableMessage' in props) {
    return (
      <View testID="score-hero" style={styles.hero}>
        <View style={styles.words}>
          {props.label ? <HeroLabel label={props.label} /> : null}
          <Text style={styles.message}>{props.unavailableMessage}</Text>
        </View>
      </View>
    );
  }
  const { label, overall, scale, summary, spokenScore, ringCaption, labelIsHeading = false } = props;
  return (
    <View testID="score-hero" style={[styles.hero, mode === 'wide' && styles.heroWide]}>
      <View style={styles.words}>
        <HeroLabel label={label} heading={labelIsHeading} />
        <Text aria-label={spokenScore} style={styles.scoreLine}>
          <Text style={[typeFor('score', mode), styles.score]}>{overall.display}</Text>
          <Text style={styles.max}>{`/${scale.max}`}</Text>
        </Text>
        {summary ? <Text style={styles.summary}>{summary}</Text> : null}
      </View>
      <ScoreRing value={overall.value} max={scale.max} display={overall.display} caption={ringCaption} size={mode === 'wide' ? 148 : 112} />
    </View>
  );
}

// A plain eyebrow above the score, as in the reference (capture *-20), or the section's heading.
function HeroLabel({ label, heading = false }: { label: string; heading?: boolean }) {
  return heading ? (
    <Text role="heading" aria-level={2} style={styles.label}>{label}</Text>
  ) : (
    <Text style={styles.label}>{label}</Text>
  );
}

const styles = StyleSheet.create({
  hero: {
    backgroundColor: palette.sage,
    borderRadius: radii.hero,
    padding: spacing[6],
    gap: spacing[5],
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  heroWide: { padding: spacing[8] },
  words: { gap: spacing[3], flexShrink: 1, flexGrow: 1, flexBasis: 200 },
  label: { ...typography.eyebrow, color: palette.teal },
  scoreLine: { color: palette.ink },
  score: { color: palette.ink },
  max: { ...typography.h2, color: palette.muted },
  summary: { ...typography.body, color: palette.ink },
  message: { ...typography.lead, color: palette.ink },
});
