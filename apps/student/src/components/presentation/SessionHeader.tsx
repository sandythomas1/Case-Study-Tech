import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { layout, useLayoutMode } from '../../theme/layout';
import { palette } from '../../theme/palette';
import { spacing } from '../../theme/spacing';
import { typography } from '../../theme/typography';
import { ClientAvatar, type AvatarTone } from '../icons/ClientAvatar';

type SessionHeaderProps = {
  // The client's name. It is the session screen's heading.
  title: string;
  subtitle?: string;
  // The client's colourway. The avatar is decorative because the name is beside it (D-19).
  avatarTone?: AvatarTone;
  // Usually a SessionTimer.
  timer?: ReactNode;
  // Usually an "End session" Button. Leave it out, or pass a disabled Button, once the attempt
  // has ended or lost content, so it can never be graded (D-5). The screen decides which.
  endAction?: ReactNode;
};

// The bar across the top of a practice session: who the client is, the time left and the way out.
export function SessionHeader({ title, subtitle, avatarTone, timer, endAction }: SessionHeaderProps) {
  const mode = useLayoutMode();
  return (
    <View testID="session-header" style={[styles.bar, { minHeight: layout.header.session[mode] }]}>
      <View style={styles.client}>
        {avatarTone ? <ClientAvatar tone={avatarTone} size={40} badge={false} /> : null}
        <View style={styles.names}>
          <Text role="heading" aria-level={1} style={styles.title}>{title}</Text>
          {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
        </View>
      </View>
      {timer || endAction ? (
        <View style={styles.controls}>
          {timer}
          {endAction}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing[3],
    backgroundColor: palette.white,
    borderBottomWidth: 1,
    borderBottomColor: palette.border,
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[2],
  },
  client: { flexDirection: 'row', alignItems: 'center', gap: spacing[3], flexShrink: 1 },
  names: { flexShrink: 1 },
  title: { ...typography.h2, color: palette.ink },
  subtitle: { ...typography.meta, fontWeight: '400', color: palette.muted },
  controls: { flexDirection: 'row', alignItems: 'center', gap: spacing[3] },
});
