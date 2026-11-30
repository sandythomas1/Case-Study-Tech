import { Tabs } from 'expo-router';
import { colors } from '../../components/Page';
import { TabButton } from '../../components/TabButton';
import { TabBarLabel } from '../../components/presentation/Navigation';
import { palette } from '../../theme/palette';

export default function StudentLayout() {
  return (
    <Tabs screenOptions={{
      headerShown: false,
      tabBarActiveTintColor: palette.tealDark,
      tabBarInactiveTintColor: colors.body,
      tabBarActiveBackgroundColor: colors.noticeBackground,
      tabBarButton: (props) => <TabButton {...props} />,
      tabBarIconStyle: { display: 'none' },
      tabBarItemStyle: { minHeight: 56 },
      tabBarStyle: { height: 'auto', minHeight: 64 },
      tabBarLabel: ({ children, focused, color }) => <TabBarLabel focused={focused} color={color}>{children}</TabBarLabel>,
    }}>
      <Tabs.Screen name="library" options={{ title: 'Library', tabBarAccessibilityLabel: 'Library' }} />
      <Tabs.Screen name="history" options={{ title: 'Score history', tabBarAccessibilityLabel: 'Score history' }} />
      <Tabs.Screen name="account" options={{ title: 'Account', tabBarAccessibilityLabel: 'Account' }} />
    </Tabs>
  );
}
