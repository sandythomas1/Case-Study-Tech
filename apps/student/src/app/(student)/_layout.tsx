import { Tabs } from 'expo-router';
import { Text } from 'react-native';
import { colors } from '../../components/Page';
import { TabButton } from '../../components/TabButton';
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
      tabBarLabel: ({ children, focused, color }) => (
        <Text style={{ color, fontSize: 14, padding: 8, textAlign: 'center', fontWeight: focused ? '700' : '400', textDecorationLine: focused ? 'underline' : 'none' }}>{children}</Text>
      ),
    }}>
      <Tabs.Screen name="library" options={{ title: 'Library', tabBarAccessibilityLabel: 'Library' }} />
      <Tabs.Screen name="history" options={{ title: 'Score history', tabBarAccessibilityLabel: 'Score history' }} />
      <Tabs.Screen name="account" options={{ title: 'Account', tabBarAccessibilityLabel: 'Account' }} />
    </Tabs>
  );
}
