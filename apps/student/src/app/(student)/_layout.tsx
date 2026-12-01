import { Tabs, useSegments } from 'expo-router';
import { colors } from '../../components/Page';
import { TabButton } from '../../components/TabButton';
import { TabBarLabel } from '../../components/presentation/Navigation';
import { palette } from '../../theme/palette';

// The tab bar's own look, and none at all during a practice session: a tab press there would drop
// the conversation without asking (#32, R5).
const tabBar = { height: 'auto', minHeight: 64 } as const;
const noTabBar = { display: 'none' } as const;

export default function StudentLayout() {
  const inSession = useSegments().at(-1) === 'session';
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
