import { useRouter } from 'expo-router';
import { useState, useSyncExternalStore } from 'react';
import { Platform, Pressable, StyleSheet, Text, View, type GestureResponderEvent } from 'react-native';
import { session } from '../auth/runtime';
import { focusStyles } from '../components/foundation';
import { Icon } from '../components/icons/Icon';
import { layout } from '../theme/layout';
import { palette } from '../theme/palette';
import { radii } from '../theme/radii';
import { spacing } from '../theme/spacing';
import { typography } from '../theme/typography';
import { queueFilters, type QueueFilter } from './api';
import { adminCopy as copy } from './copy';

// "Back": to the previous screen when there is one, otherwise to the app's home for this account
// (the library when approved, the access screen otherwise). The root stack has no header.
// On the web it is a real link to that home, because only a link with an address follows Enter. The
// press is always handled here: letting the browser follow it would reload the app and sign out.
export function AdminBackLink() {
  const router = useRouter();
  const [focused, setFocused] = useState(false);
  const [pressed, setPressed] = useState(false);
  const state = useSyncExternalStore(session.subscribe, () => session.state, () => session.state);
  const home = state.status === 'authenticated' && state.access === 'approved' ? '/library' : '/access';
  const goBack = (event: GestureResponderEvent) => {
    if (Platform.OS === 'web') event.preventDefault();
    if (router.canGoBack()) router.back();
    else router.replace(home);
  };
  // React Native's props omit href, but the web build passes it through.
  const address: object = Platform.OS === 'web' ? { href: home } : {};
  return (
    <Pressable
      accessibilityRole="link"
      {...address}
      onPress={goBack}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      style={[styles.back, focused && focusStyles.ring, pressed && styles.backPressed]}
    >
      <Icon name="back" size={20} color={palette.teal} />
      <Text style={styles.backLabel}>{copy.back}</Text>
    </Pressable>
  );
}

type FilterGroupProps = {
  current: QueueFilter;
  onChange(filter: QueueFilter): void;
};

// "Show requests": four toggle buttons. The current one is exposed (pressed on web, selected on
// iOS and Android) and underlined, so colour is never the only cue.
export function FilterGroup({ current, onChange }: FilterGroupProps) {
  return (
    <View role="group" aria-label={copy.filters.label} style={styles.filters}>
      {queueFilters.map((filter) => (
        <FilterButton key={filter} filter={filter} current={filter === current} onPress={() => onChange(filter)} />
      ))}
    </View>
  );
}

function FilterButton({ filter, current, onPress }: { filter: QueueFilter; current: boolean; onPress(): void }) {
  const [focused, setFocused] = useState(false);
  const web = Platform.OS === 'web';
  // React Native's props omit aria-pressed, but the web build passes it through.
  const pressedState: object = web ? { 'aria-pressed': current } : {};
  return (
    <Pressable
      accessibilityRole="button"
      {...pressedState}
      accessibilityState={web ? undefined : { selected: current }}
      testID={`admin-filter-${filter}`}
      onPress={onPress}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={[styles.filter, current && styles.filterCurrent, focused && focusStyles.ring]}
    >
      <Text style={[styles.filterLabel, current ? styles.filterLabelCurrent : styles.filterLabelOther]}>{copy.filters[filter]}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  back: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: spacing[2],
    borderWidth: 3,
    borderColor: 'transparent',
    borderRadius: radii.control,
    paddingRight: spacing[2],
  },
  backPressed: { backgroundColor: palette.sage },
  backLabel: { ...typography.label, color: palette.teal },
  filters: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing[2] },
  // The HeaderTabs look: a pill, with the current one in sage.
  filter: {
    minHeight: layout.minControl.tab,
    justifyContent: 'center',
    borderRadius: radii.pill,
    paddingHorizontal: spacing[4],
  },
  filterCurrent: { backgroundColor: palette.sage },
  filterLabel: typography.label,
  filterLabelCurrent: { color: palette.tealDark, fontWeight: '700', textDecorationLine: 'underline' },
  filterLabelOther: { color: palette.muted },
});
