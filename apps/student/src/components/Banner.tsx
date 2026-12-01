import { StyleSheet, Text, View } from 'react-native';
import { palette } from '../theme/palette';
import { radii } from '../theme/radii';
import { spacing } from '../theme/spacing';
import { typography } from '../theme/typography';
import { Icon, type IconName } from './icons/Icon';
import { AlertText, StatusText } from './Page';

export type BannerTone = 'info' | 'success' | 'warning' | 'error';

type BannerProps = {
  tone: BannerTone;
  // A bold lead phrase that names the situation in the student's words, such as "You're offline."
  // It is the banner's text label: colour never carries the meaning on its own.
  title: string;
  // An optional plain sentence after the title.
  children?: string;
  // The colours and icon to draw, when they differ from the tone's. Only the look changes: the
  // tone still decides the role and how it is announced. A crisis content notice is information
  // (polite) drawn in amber, for example.
  appearance?: BannerTone;
  // Replaces the tone's icon. The icon is decorative; the title carries the meaning.
  icon?: IconName;
};

// A message block. Warnings and errors interrupt (role alert); information and success wait their
// turn (role status) and are announced once when they appear.
export function Banner({ tone, title, children, appearance = tone, icon }: BannerProps) {
  const content = (
    <>
      <Text style={[styles.title, titleStyles[appearance]]}>{title}</Text>
      {children ? ` ${children}` : null}
    </>
  );
  return (
    <View style={[styles.banner, toneStyles[appearance]]}>
      <Icon name={icon ?? toneIcons[appearance]} size={22} color={titleStyles[appearance].color} />
      {tone === 'warning' || tone === 'error' ? (
        <AlertText style={styles.message}>{content}</AlertText>
      ) : (
        <StatusText announcement={children ? `${title} ${children}` : title} style={styles.message}>{content}</StatusText>
      )}
    </View>
  );
}

const toneIcons: Record<BannerTone, IconName> = {
  info: 'sparkle',
  success: 'check',
  warning: 'shield',
  error: 'shield',
};

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing[3],
    borderLeftWidth: 4,
    borderRadius: radii.notice,
    padding: spacing[5],
  },
  message: { ...typography.lead, color: palette.ink, flex: 1 },
  title: { fontWeight: '700' },
});

const toneStyles = StyleSheet.create({
  info: { backgroundColor: palette.lavender, borderLeftColor: palette.purple },
  success: { backgroundColor: palette.sage, borderLeftColor: palette.teal },
  warning: { backgroundColor: palette.amber, borderLeftColor: palette.amberInk },
  error: { backgroundColor: palette.rose, borderLeftColor: palette.red },
});

const titleStyles = {
  info: { color: palette.purple },
  success: { color: palette.teal },
  warning: { color: palette.amberInk },
  error: { color: palette.red },
} as const;
