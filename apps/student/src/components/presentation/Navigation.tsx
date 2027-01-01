import { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View, type ColorValue, type GestureResponderEvent } from 'react-native';
import { layout } from '../../theme/layout';
import { palette } from '../../theme/palette';
import { radii } from '../../theme/radii';
import { spacing } from '../../theme/spacing';
import { typography } from '../../theme/typography';
import { focusStyles } from '../foundation';

export type HeaderTab = {
  key: string;
  label: string;
  // The page's address. A browser follows Enter only on a link that has one.
  href: string;
  // This tab's page is the one showing.
  current: boolean;
  onPress(): void;
};

type HeaderTabsProps = {
  // Names the navigation landmark.
  label: string;
  items: readonly HeaderTab[];
};

// The web header's section links. The current page is exposed, not just coloured (D-23): web reads
// it as the current page, iOS and Android as the selected item.
export function HeaderTabs({ label, items }: HeaderTabsProps) {
  return (
    <View role="navigation" aria-label={label} style={styles.tabs}>
      {items.map(({ key, ...item }) => <HeaderTabLink key={key} {...item} />)}
    </View>
  );
}

function HeaderTabLink({ label, href, current, onPress }: Omit<HeaderTab, 'key'>) {
  const [focused, setFocused] = useState(false);
  const web = Platform.OS === 'web';
  // React Native's props omit href, but the web build passes it through. The press is always handled
  // here: letting the browser follow the address would reload the app and sign out.
  const address: object = web ? { href } : {};
  const open = (event: GestureResponderEvent) => {
    if (web) event.preventDefault();
    onPress();
  };
  return (
    <Pressable
      accessibilityRole={web ? 'link' : 'button'}
      {...address}
      aria-current={web && current ? 'page' : undefined}
      accessibilityState={web ? undefined : { selected: current }}
      onPress={open}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={[styles.tab, current && styles.currentTab, focused && focusStyles.ring]}
    >
      <Text style={[styles.label, current ? styles.currentLabel : styles.otherLabel]}>{label}</Text>
    </Pressable>
  );
}

type TabBarLabelProps = { children: string; focused: boolean; color: ColorValue };

// The label inside an iOS or Android bottom tab. React Navigation already marks the tab as selected
// and colours it; the underline is a second cue that does not rely on colour.
export function TabBarLabel({ children, focused, color }: TabBarLabelProps) {
  return <Text style={[styles.barLabel, { color }, focused ? styles.barLabelCurrent : styles.barLabelOther]}>{children}</Text>;
}

const styles = StyleSheet.create({
  tabs: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing[2] },
  tab: {
    minHeight: layout.minControl.tab,
    justifyContent: 'center',
    borderRadius: radii.pill,
    paddingHorizontal: spacing[4],
  },
  currentTab: { backgroundColor: palette.sage },
  label: typography.label,
  currentLabel: { color: palette.tealDark, fontWeight: '700' },
  otherLabel: { color: palette.muted },
  barLabel: { ...typography.label, fontSize: 14, lineHeight: 20, fontWeight: '400', padding: spacing[2], textAlign: 'center' },
  barLabelOther: { textDecorationLine: 'none' },
  barLabelCurrent: { fontWeight: '700', textDecorationLine: 'underline' },
});
