import { Tabs, useSegments } from 'expo-router';
import { BottomTabBar, type BottomTabBarProps } from 'expo-router/tabs';
import type { ComponentType } from 'react';
import { Platform } from 'react-native';
import { productName } from '../../access/copy';
import { colors } from '../../components/Page';
import { TabButton } from '../../components/TabButton';
import { Icon, type IconName } from '../../components/icons/Icon';
import { TabBarLabel } from '../../components/presentation/Navigation';
import { WebHeader } from '../../components/presentation/WebHeader';
import { useLayoutMode } from '../../theme/layout';
import { palette } from '../../theme/palette';

// The tab bar's own look, and none at all during a practice session or on a feedback report: a tab
// press there would drop the conversation (#32, R5) or the written feedback (#38, REP-2) without asking.
const tabBar = { height: 'auto', minHeight: 64 } as const;
const noTabBar = { display: 'none' } as const;
const activeTint = palette.tealDark;
const inactiveTint = colors.body;

// The landmark name of the web header's section links.
const sectionsLabel = 'Main';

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

// A tab's decorative icon, beside its visible label, on the narrow web layout (#60 F-3). The native
// tab bar keeps labels only.
const tabIcon = (name: IconName) =>
  Platform.OS === 'web'
    ? ({ focused }: { focused: boolean }) => <Icon name={name} size={22} color={focused ? activeTint : inactiveTint} />
    : undefined;

// The wide web layout's header in place of the bottom tabs (#60 F-3). A press does what a tab press
// does: it tells the navigator first, then opens the section unless it is already open.
function SectionHeader({ state, descriptors, emitter, navigateToTab }: BottomTabBarProps) {
  const items = state.routes.map((route, index) => ({
    key: route.key,
    label: descriptors[route.key].options.title ?? route.name,
    // The group folder isn't part of the address, so a section's route name is its path.
    href: `/${route.name}`,
    current: index === state.index,
    onPress: () => {
      const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
      if (index !== state.index && !event.defaultPrevented) navigateToTab(route.key);
    },
  }));
  return <WebHeader brand={productName} label={sectionsLabel} items={items} />;
}

function StudentTabs() {
  const last = useSegments().at(-1);
  const inSession = last === 'session' || last === 'report';
  const wide = useLayoutMode() === 'wide';
  return (
    <Tabs
      tabBar={(props) => {
        if (!wide) return <BottomTabBar {...props} />;
        return inSession ? null : <SectionHeader {...props} />;
      }}
      screenOptions={{
        headerShown: false,
        tabBarPosition: wide ? 'top' : 'bottom',
        tabBarActiveTintColor: activeTint,
        tabBarInactiveTintColor: inactiveTint,
        tabBarActiveBackgroundColor: colors.noticeBackground,
        tabBarButton: (props) => <TabButton {...props} />,
        tabBarIconStyle: Platform.OS === 'web' ? undefined : { display: 'none' },
        tabBarItemStyle: { minHeight: 56 },
        tabBarStyle: inSession ? noTabBar : tabBar,
        tabBarLabel: ({ children, focused, color }) => <TabBarLabel focused={focused} color={color}>{children}</TabBarLabel>,
      }}
    >
      <Tabs.Screen name="library" options={{ title: 'Library', tabBarAccessibilityLabel: 'Library', tabBarIcon: tabIcon('library') }} />
      <Tabs.Screen
        name="history"
        options={{ title: 'Score history', tabBarAccessibilityLabel: 'Score history', tabBarIcon: tabIcon('history') }}
      />
      <Tabs.Screen name="account" options={{ title: 'Account', tabBarAccessibilityLabel: 'Account', tabBarIcon: tabIcon('account') }} />
    </Tabs>
  );
}
