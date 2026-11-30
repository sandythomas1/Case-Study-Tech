import { useEffect, useRef, type ReactNode } from 'react';
import { AccessibilityInfo, ScrollView, StyleSheet, Text, View, type StyleProp, type TextStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, focusStyles } from './foundation';

// Page.tsx is the entry point for screens. The shared pieces and the button live in their own
// modules so the primitives can use them; these re-exports keep one implementation of each.
export { colors, moveFocus, type FocusTarget } from './foundation';
export { Button as ActionButton } from './Button';

export function PageFrame({ title, children }: { title: string; children: ReactNode }) {
  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right', 'bottom']}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.content}>
          <Text style={styles.brand}>Case-Study-Tech</Text>
          <Text accessibilityRole="header" style={styles.title}>{title}</Text>
          {children}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

export function BodyText({ children }: { children: ReactNode }) {
  return <Text style={styles.body}>{children}</Text>;
}

type AlertTextProps = {
  children: ReactNode;
  // Lets a field point at the message (aria-describedby on web).
  nativeID?: string;
  style?: StyleProp<TextStyle>;
};

// Errors and warnings: read out at once, interrupting other speech.
export function AlertText({ children, nativeID, style }: AlertTextProps) {
  return (
    <Text nativeID={nativeID} accessibilityRole="alert" accessibilityLiveRegion="assertive" style={[styles.alert, style]}>
      {children}
    </Text>
  );
}

type StatusTextProps = {
  children: ReactNode;
  // What a screen reader says when the message first appears.
  announcement: string;
  style?: StyleProp<TextStyle>;
};

// Polite status messages. NoticeText and the information and success banners use this.
export function StatusText({ children, announcement, style }: StatusTextProps) {
  const message = useRef(announcement);
  useEffect(() => {
    // A live region present at mount is not read out, so announce the first message once.
    AccessibilityInfo.announceForAccessibility(message.current);
  }, []);
  return (
    <Text role="status" accessibilityLiveRegion="polite" style={[styles.noticeText, style]}>{children}</Text>
  );
}

// Neutral information, such as why the student was signed out. Errors use AlertText.
export function NoticeText({ children }: { children: string }) {
  return (
    <View style={styles.notice}>
      <StatusText announcement={children}>{children}</StatusText>
    </View>
  );
}

export const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.background },
  scroll: { flexGrow: 1, padding: 24 },
  content: { width: '100%', maxWidth: 680, alignSelf: 'center', gap: 24, paddingVertical: 16 },
  brand: { color: colors.body, fontSize: 16, fontWeight: '600' },
  title: { color: colors.heading, fontSize: 32, fontWeight: '700' },
  body: { color: colors.body, fontSize: 18, lineHeight: 28 },
  alert: { color: colors.danger, fontSize: 18, lineHeight: 28, fontWeight: '600' },
  notice: { backgroundColor: colors.noticeBackground, borderLeftWidth: 4, borderLeftColor: colors.noticeBorder, padding: 20, gap: 10 },
  noticeTitle: { color: colors.heading, fontSize: 18, fontWeight: '700' },
  noticeText: { color: colors.heading, fontSize: 18, lineHeight: 28 },
  actions: { gap: 16, alignItems: 'flex-start' },
  focused: focusStyles.ring,
});
