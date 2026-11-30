import type { Ref } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { focusableFromCode, type FocusTarget } from '../foundation';
import { useLayoutMode } from '../../theme/layout';
import { palette } from '../../theme/palette';
import { spacing } from '../../theme/spacing';
import { typeFor, typography } from '../../theme/typography';

type PageHeaderProps = {
  // A short label above the title, such as the section name. Shown in capitals by style only, so
  // screen readers read the words as written.
  eyebrow?: string;
  title: string;
  intro?: string;
  // page: the usual screen title. feature: the larger title on a screen built around one thing.
  size?: 'page' | 'feature';
  // Lets the screen move focus to the heading when it opens or its content changes.
  headingRef?: Ref<FocusTarget>;
};

// The top of a screen: the screen's one level-1 heading, with an optional eyebrow and introduction.
export function PageHeader({ eyebrow, title, intro, size = 'page', headingRef }: PageHeaderProps) {
  const mode = useLayoutMode();
  return (
    <View style={styles.header}>
      {eyebrow ? <Text style={styles.eyebrow}>{eyebrow}</Text> : null}
      <Text ref={headingRef} role="heading" aria-level={1} {...focusableFromCode} style={[typeFor(size === 'feature' ? 'featureTitle' : 'pageTitle', mode), styles.title]}>
        {title}
      </Text>
      {intro ? <Text style={[typeFor('intro', mode), styles.intro]}>{intro}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { gap: spacing[2] },
  eyebrow: { ...typography.eyebrow, color: palette.teal },
  title: { color: palette.ink },
  intro: { color: palette.muted },
});
