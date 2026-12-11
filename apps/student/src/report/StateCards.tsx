import type { RefObject } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Rect } from 'react-native-svg';
import { Button } from '../components/Button';
import { focusableFromCode, type FocusTarget } from '../components/foundation';
import { Graphic } from '../components/icons/Graphic';
import { Icon } from '../components/icons/Icon';
import { StatusText } from '../components/Page';
import { useLayoutMode } from '../theme/layout';
import { palette, withAlpha } from '../theme/palette';
import { radii } from '../theme/radii';
import { spacing } from '../theme/spacing';
import { typeFor, typography } from '../theme/typography';
import { reportCopy as copy } from './copy';
import type { FailureAction, FailureView } from './failure';

// Three rounded bars, the reference's mark for a report being prepared (*-18). Decorative.
function PreparingMark() {
  return (
    <Graphic size={56}>
      <Svg width={56} height={56} viewBox="0 0 56 56" testID="report-preparing-mark">
        <Rect x={9} y={24} width={10} height={24} rx={5} fill={palette.teal} />
        <Rect x={23} y={8} width={10} height={40} rx={5} fill={palette.teal} />
        <Rect x={37} y={16} width={10} height={32} rx={5} fill={palette.teal} />
      </Svg>
    </Graphic>
  );
}

// Pending (*-18): no card and no actions, centred on the page, with one polite status line (W10).
export function PendingView({ headingRef }: { headingRef: RefObject<FocusTarget | null> }) {
  const mode = useLayoutMode();
  return (
    <View testID="report-pending" style={styles.pending}>
      <PreparingMark />
      <Text style={styles.eyebrow}>{copy.W5}</Text>
      <Text ref={headingRef} role="heading" aria-level={1} {...focusableFromCode} style={[typeFor('cardTitle', mode), styles.ink, styles.centre]}>
        {copy.W6}
      </Text>
      <Text style={[styles.body, styles.muted]}>{copy.W7}</Text>
      <StatusText announcement={copy.W10} style={[styles.body, styles.muted]}>{copy.W10}</StatusText>
    </View>
  );
}

const tones = {
  amber: { card: palette.amber, ink: palette.amberInk, body: palette.amberInk },
  rose: { card: palette.rose, ink: palette.red, body: palette.ink },
} as const;

const actionLabels: Record<FailureAction, string> = {
  retry_grading: copy.W72.label,
  new_text_session: copy.W81,
  new_practice: copy.W63,
};

type FailureCardProps = {
  view: FailureView;
  headingRef: RefObject<FocusTarget | null>;
  onAction(action: FailureAction): void;
};

// A report that can't be shown (*-19): a centred amber card (rose when conduct ended the session) with
// a shield, read out at once, and the report's own ways forward as full-width buttons.
export function FailureCard({ view, headingRef, onAction }: FailureCardProps) {
  const mode = useLayoutMode();
  const tone = tones[view.tone];
  return (
    <View testID="report-failure" style={[styles.failure, { backgroundColor: tone.card }]}>
      <View role="alert" style={styles.failureWords}>
        <View style={styles.iconBadge}>
          <Icon name="shield" size={24} color={tone.ink} />
        </View>
        <Text style={[styles.eyebrow, { color: tone.ink }]}>{view.eyebrow}</Text>
        <Text ref={headingRef} role="heading" aria-level={1} {...focusableFromCode} style={[typeFor('cardTitle', mode), styles.centre, { color: tone.ink }]}>
          {view.title}
        </Text>
        {view.body.map((line) => (
          <Text key={line} style={[styles.body, { color: tone.body }]}>{line}</Text>
        ))}
      </View>
      <View style={styles.failureActions}>
        {view.actions.map((action, index) => (
          <Button
            key={action}
            fill
            tone={index === 0 ? 'primary' : 'quiet'}
            label={actionLabels[action]}
            accessibilityLabel={action === 'retry_grading' ? copy.W72.name : undefined}
            onPress={() => onAction(action)}
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  ink: { color: palette.ink },
  muted: { color: palette.muted },
  centre: { textAlign: 'center' },
  eyebrow: { ...typography.eyebrow, color: palette.teal, textAlign: 'center' },
  body: { ...typography.body, textAlign: 'center' },
  pending: { alignItems: 'center', gap: spacing[3], maxWidth: 560, alignSelf: 'center', paddingVertical: spacing[8] },
  failure: {
    width: '100%',
    maxWidth: 520,
    alignSelf: 'center',
    borderRadius: radii.card,
    padding: spacing[8],
    gap: spacing[6],
  },
  failureWords: { alignItems: 'center', gap: spacing[3] },
  iconBadge: {
    width: 56,
    height: 56,
    borderRadius: radii.notice,
    backgroundColor: withAlpha(palette.white, 0.7),
    alignItems: 'center',
    justifyContent: 'center',
  },
  failureActions: { gap: spacing[3], alignItems: 'stretch' },
});
