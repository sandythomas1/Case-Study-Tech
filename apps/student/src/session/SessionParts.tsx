import type { RefObject } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Banner } from '../components/Banner';
import { Button } from '../components/Button';
import type { FocusTarget } from '../components/foundation';
import { palette } from '../theme/palette';
import { spacing } from '../theme/spacing';
import { typography } from '../theme/typography';
import { sessionCopy as copy } from './copy';

// Pieces both the voice and the text views of a practice session show (#32, #43).

// Covers the conversation while the app is out of sight, so the picture iOS and Android keep for the
// app switcher shows none of it (DAT-1). It is only on screen while the app is out of sight, so it is
// kept from screen readers rather than moving their focus.
export function PrivacyCover() {
  return (
    <View
      testID="privacy-cover"
      style={styles.cover}
      aria-hidden
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    >
      <Text style={styles.coverTitle}>{copy.hidden.title}</Text>
      <Text style={styles.coverBody}>{copy.hidden.body}</Text>
    </View>
  );
}

// The end didn't go through; the conversation is still here and the end can be tried again.
export function EndFailed({ button, onTryAgain }: { button: RefObject<FocusTarget | null>; onTryAgain(): void }) {
  return (
    <View style={partStyles.problem}>
      <Banner tone="error" title={copy.endFailed.title}>{copy.endFailed.body}</Banner>
      <Button ref={button} tone="quiet" label={copy.endFailed.action} onPress={onTryAgain} />
    </View>
  );
}

// A problem banner with its action under it.
export const partStyles = StyleSheet.create({
  problem: { gap: spacing[2], alignItems: 'flex-start' },
});

const styles = StyleSheet.create({
  cover: {
    ...StyleSheet.absoluteFill,
    zIndex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    padding: 24,
    backgroundColor: palette.ivory,
  },
  coverTitle: { ...typography.label, color: palette.ink, textAlign: 'center' },
  coverBody: { ...typography.body, color: palette.ink, textAlign: 'center' },
});
