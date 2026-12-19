import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AccessScreen } from '../access/AccessScreen';
import { PoliteAnnouncement, useApprovalArrival } from '../access/arrival';
import { accessCopy, documentTitle } from '../access/copy';
import { AccessHold } from '../access/hold';
import { useAccessWatch } from '../access/useAccessWatch';
import { session } from '../auth/runtime';
import { ArrivalFocus } from '../components/arrivalFocus';
import { BodyText, colors } from '../components/Page';
import { useBundledFonts } from '../theme/fonts';

function useSessionState() {
  return useSyncExternalStore(session.subscribe, () => session.state, () => session.state);
}

// Waits for a saved sign-in to be checked before any route renders. Guards would
// otherwise send a returning student's deep link to Sign-in and lose it.
function useRestoredSession() {
  const [restoring, setRestoring] = useState(true);
  useEffect(() => {
    let active = true;
    session.restore()
      .catch(() => undefined)
      .finally(() => {
        if (active) setRestoring(false);
      });
    return () => {
      active = false;
    };
  }, []);
  return restoring;
}

function CheckingSignIn() {
  return (
    <View style={styles.checking} accessibilityLiveRegion="polite">
      <ActivityIndicator color={colors.accent} />
      <BodyText>Checking your sign-in…</BodyText>
    </View>
  );
}

// The page colour with nothing on it, shown only while the bundled fonts load. Fonts are local, and
// a failed or slow load opens the app in the system fonts (src/theme/fonts.ts), so it never blocks.
function LoadingFonts() {
  return <View testID="loading-fonts" style={styles.blank} />;
}

export default function RootLayout() {
  const state = useSessionState();
  const restoring = useRestoredSession();
  const fonts = useBundledFonts();
  const [holding, setHolding] = useState(false);
  const [booted, setBooted] = useState(false);
  useAccessWatch(session, state);
  const signedIn = state.status === 'authenticated';
  // Only approved access opens the student screens, and not while the delete confirmation is open.
  const showTabs = signedIn && state.access === 'approved' && !holding;
  // Routes mount once the saved sign-in and its access are known, so a deep link waits for both.
  if (!booted && !restoring && !holding) setBooted(true);
  const { takeArrivalFocus, announcement } = useApprovalArrival(state, showTabs, booted);
  const home = !signedIn ? '/sign-in' : showTabs ? '/library' : '/access';
  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <PoliteAnnouncement text={announcement} />
      <AccessHold value={setHolding}>
        <ArrivalFocus value={takeArrivalFocus}>
          {!booted ? (signedIn ? <AccessScreen /> : <CheckingSignIn />) : fonts === 'loading' ? <LoadingFonts /> : (
            <Stack screenOptions={{ headerShown: false, animation: 'none' }}>
              <Stack.Protected guard={!signedIn} redirectTo={home}>
                <Stack.Screen name="index" options={{ title: 'Welcome' }} />
                <Stack.Screen name="sign-in" options={{ title: 'Sign in' }} />
              </Stack.Protected>
              <Stack.Protected guard={signedIn && !showTabs} redirectTo={home}>
                <Stack.Screen name="access" options={{ title: documentTitle(accessCopy.checking.title) }} />
              </Stack.Protected>
              <Stack.Protected guard={showTabs} redirectTo={home}>
                <Stack.Screen name="(student)" />
              </Stack.Protected>
              {/* The admin queue (#76) needs a sign-in but no approval: the server decides who the admin is,
                  so the title says nothing about the page until it answers. */}
              <Stack.Protected guard={signedIn} redirectTo={home}>
                <Stack.Screen name="admin/access-requests" options={{ title: documentTitle(accessCopy.checking.title) }} />
              </Stack.Protected>
            </Stack>
          )}
        </ArrivalFocus>
      </AccessHold>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  blank: { flex: 1, backgroundColor: colors.background },
  checking: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24, backgroundColor: colors.background },
});
