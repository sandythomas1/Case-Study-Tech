import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, Text } from 'react-native';
import type { SessionState } from '../auth/session';
import { accessCopy } from './copy';

// After a student waited on the access screen and is now approved: says so, and lets the first
// student screen move focus to its heading. A plain sign-in that is already approved says nothing.
// On the web, a session that ends lets the sign-in screen move focus to its heading too, because the
// control the student was on is gone (issue 241).
// On iOS and Android the screen reader announces it; on the web `announcement` fills a live region,
// because announceForAccessibility does nothing there.
export function useApprovalArrival(state: SessionState, showTabs: boolean, booted: boolean) {
  const waited = useRef<number | undefined>(undefined);
  const arrival = useRef(false);
  const wasSignedIn = useRef(false);
  const [announcement, setAnnouncement] = useState('');
  // A layout effect, so the flag is set before the arriving screen's own effects run.
  useLayoutEffect(() => {
    const signedOut = wasSignedIn.current && state.status !== 'authenticated';
    wasSignedIn.current = state.status === 'authenticated';
    if (signedOut) arrival.current = Platform.OS === 'web';
    if (state.status !== 'authenticated') {
      waited.current = undefined;
      setAnnouncement('');
      return;
    }
    if (!showTabs) {
      if (booted && state.access !== 'checking' && state.access !== 'approved') {
        waited.current = state.account;
        // Emptied while waiting, so the next approval is a change the live region reads out.
        setAnnouncement('');
      }
      return;
    }
    if (waited.current === state.account) {
      arrival.current = true;
      if (Platform.OS === 'web') setAnnouncement(accessCopy.approved);
      else AccessibilityInfo.announceForAccessibility(accessCopy.approved);
    }
    waited.current = undefined;
  }, [state, showTabs, booted]);
  const takeArrivalFocus = useCallback(() => {
    const arrived = arrival.current;
    arrival.current = false;
    return arrived;
  }, []);
  return { takeArrivalFocus, announcement };
}

// A polite live region for the web, present from the start so a change to `text` is read out.
// Nothing on iOS and Android, which announce directly.
export function PoliteAnnouncement({ text }: { text: string }) {
  if (Platform.OS !== 'web') return null;
  return (
    <Text accessibilityLiveRegion="polite" style={styles.visuallyHidden}>
      {text}
    </Text>
  );
}

const styles = StyleSheet.create({
  // Present for screen readers, invisible on screen.
  visuallyHidden: { position: 'absolute', width: 1, height: 1, margin: -1, overflow: 'hidden', opacity: 0 },
});
