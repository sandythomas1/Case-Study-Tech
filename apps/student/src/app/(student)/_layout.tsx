import { Tabs, useSegments } from 'expo-router';
import type { ComponentType } from 'react';
import { colors } from '../../components/Page';
import { TabButton } from '../../components/TabButton';
import { TabBarLabel } from '../../components/presentation/Navigation';
import { palette } from '../../theme/palette';

// The tab bar's own look, and none at all during a practice session or on a feedback report: a tab
// press there would drop the conversation (#32, R5) or the written feedback (#38, REP-2) without asking.
const tabBar = { height: 'auto', minHeight: 64 } as const;
const noTabBar = { display: 'none' } as const;

// The speech bench (#20) replaces the tabs only in a build made with EXPO_PUBLIC_SPEECH_BENCH=1. The
// flag is inlined at build time, so without it the require below is dropped and no bench code ships (T12).
const BenchScreen: ComponentType | undefined =
  process.env.EXPO_PUBLIC_SPEECH_BENCH === '1'
    ? // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('../../bench/BenchScreen').BenchScreen
    : undefined;

export default function StudentLayout() {
  return BenchScreen ? <BenchScreen /> : <StudentTabs />;
}

function StudentTabs() {
  const last = useSegments().at(-1);
  const inSession = last === 'session' || last === 'report';
  return (
    <Tabs screenOptions={{
      headerShown: false,
      tabBarActiveTintColor: palette.tealDark,
      tabBarInactiveTintColor: colors.body,
      tabBarActiveBackgroundColor: colors.noticeBackground,
      tabBarButton: (props) => <TabButton {...props} />,
      tabBarIconStyle: { display: 'none' },
      tabBarItemStyle: { minHeight: 56 },
      tabBarStyle: inSession ? noTabBar : tabBar,
      tabBarLabel: ({ children, focused, color }) => <TabBarLabel focused={focused} color={color}>{children}</TabBarLabel>,
    }}>
      <Tabs.Screen name="library" options={{ title: 'Library', tabBarAccessibilityLabel: 'Library' }} />
      <Tabs.Screen name="history" options={{ title: 'Score history', tabBarAccessibilityLabel: 'Score history' }} />
      <Tabs.Screen name="account" options={{ title: 'Account', tabBarAccessibilityLabel: 'Account' }} />
    </Tabs>
  );
}
