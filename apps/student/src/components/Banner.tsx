import { StyleSheet, Text, View } from 'react-native';
import { palette } from '../theme/palette';
import { AlertText, StatusText } from './Page';

export type BannerTone = 'info' | 'success' | 'warning' | 'error';

type BannerProps = {
  tone: BannerTone;
  // A bold lead phrase that names the situation in the student's words, such as "You're offline."
  // It is the banner's text label: colour never carries the meaning on its own.
  title: string;
  // An optional plain sentence after the title.
  children?: string;
};

// A message block. Warnings and errors interrupt (role alert); information and success wait their
// turn (role status) and are announced once when they appear.
export function Banner({ tone, title, children }: BannerProps) {
  const content = (
    <>
      <Text style={[styles.title, titleStyles[tone]]}>{title}</Text>
      {children ? ` ${children}` : null}
    </>
  );
  return (
    <View style={[styles.banner, toneStyles[tone]]}>
      {tone === 'warning' || tone === 'error' ? (
        <AlertText style={styles.message}>{content}</AlertText>
      ) : (
        <StatusText announcement={children ? `${title} ${children}` : title} style={styles.message}>{content}</StatusText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { borderLeftWidth: 4, padding: 20 },
  message: { color: palette.ink, fontSize: 18, lineHeight: 28, fontWeight: '400' },
  title: { fontWeight: '700' },
});

const toneStyles = StyleSheet.create({
  info: { backgroundColor: palette.lavender, borderLeftColor: palette.purple },
  success: { backgroundColor: palette.sage, borderLeftColor: palette.teal },
  warning: { backgroundColor: palette.amber, borderLeftColor: palette.amberInk },
  error: { backgroundColor: palette.rose, borderLeftColor: palette.red },
});

const titleStyles = StyleSheet.create({
  info: { color: palette.purple },
  success: { color: palette.teal },
  warning: { color: palette.amberInk },
  error: { color: palette.red },
});
