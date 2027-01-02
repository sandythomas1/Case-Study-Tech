import { useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AccountActions } from '../account/AccountActions';
import { AdminEntry } from '../admin/AdminEntry';
import { session } from '../auth/runtime';
import type { AccessNotice, AccessState } from '../auth/session';
import { Banner } from '../components/Banner';
import { Button } from '../components/Button';
import { pressedFrom, readerStayed, type PressedFrom } from '../components/focusAfterWork';
import { colors, moveFocus, StatusText, styles as pageStyles, type FocusTarget } from '../components/Page';
import { Brand } from '../components/presentation/Brand';
import { Notice } from '../components/presentation/Notice';
import { PageHeader } from '../components/presentation/PageHeader';
import { useDocumentTitle } from '../components/useDocumentTitle';
import { useLayoutMode } from '../theme/layout';
import { palette } from '../theme/palette';
import { spacing } from '../theme/spacing';
import { typeFor } from '../theme/typography';
import { accessCopy, documentTitle, noticeCopy, productName } from './copy';
import { AccessHold } from './hold';

// The access states this screen shows. Approved opens the student screens instead.
type AccessView = Exclude<AccessState, 'approved'>;

const titles: Record<AccessView, string> = {
  checking: accessCopy.checking.title,
  missing: accessCopy.missing.title,
  pending: accessCopy.pending.title,
  denied: accessCopy.denied.title,
  error: accessCopy.error.title,
};

const intros: Partial<Record<AccessView, string>> = {
  missing: accessCopy.missing.intro,
  pending: accessCopy.pending.intro,
  denied: accessCopy.denied.intro,
};

function NoticeSlot({ notice }: { notice: AccessNotice }) {
  const copy = noticeCopy[notice.kind];
  return copy.tone === 'error' ? (
    <Banner tone="error" title={copy.title}>{copy.body}</Banner>
  ) : (
    <Notice kind={copy.tone === 'done' ? 'standard' : 'neutral'} title={copy.title}>{copy.body}</Notice>
  );
}

// What a signed-in student sees until their access is approved: checking, asking for access,
// waiting, not granted, or a check that failed. Sign out and Delete account are always here.
export function AccessScreen() {
  const state = useSyncExternalStore(session.subscribe, () => session.state, () => session.state);
  const setHold = useContext(AccessHold);
  const mode = useLayoutMode();
  const heading = useRef<FocusTarget>(null);
  // Set when Request access goes away on the same screen, so focus goes to the heading unless the
  // reader has moved on.
  const toHeading = useRef<PressedFrom>(null);
  const shown = useRef<AccessView>('checking');
  const signedIn = state.status === 'authenticated' ? state : undefined;
  // Approval held behind an open dialog, or a sign-out on its way, keeps the last screen.
  const view: AccessView = signedIn && signedIn.access !== 'approved' ? signedIn.access : shown.current;
  const [busy, setBusy] = useState<'request' | 'check'>();
  const [focusedView, setFocusedView] = useState<AccessView>();
  const [failedRetries, setFailedRetries] = useState(0);

  useEffect(() => () => setHold(false), [setHold]);
  useDocumentTitle(documentTitle(titles[view]));

  // Every new state moves focus to its heading; the Couldn't check alert renders after that.
  useEffect(() => {
    shown.current = view;
    moveFocus(heading.current);
    setFocusedView(view);
  }, [view]);

  // A button that stays on screen keeps its focus while it works, and a new screen focuses its heading.
  useEffect(() => {
    const from = toHeading.current;
    if (busy || !from) return;
    toHeading.current = null;
    if (readerStayed(from)) moveFocus(heading.current);
  }, [busy]);

  async function requestAccess() {
    const from = pressedFrom();
    setBusy('request');
    await session.requestAccess();
    // An account that can't ask loses the button.
    const now = session.state;
    if (now.status === 'authenticated' && now.access === view && now.requestBlocked) toHeading.current = from;
    setBusy(undefined);
  }

  async function checkAgain() {
    setBusy('check');
    const read = await session.checkAccess(true);
    setBusy(undefined);
    // A failed retry keeps focus on the button and reads the alert out again.
    if (read === 'failed' && view === 'error') setFailedRetries((count) => count + 1);
  }

  const notice = signedIn?.accessNotice;
  const showNotice = notice && view !== 'checking' && view !== 'error';

  return (
    <SafeAreaView role="main" style={pageStyles.safeArea} edges={['top', 'left', 'right', 'bottom']}>
      <ScrollView contentContainerStyle={pageStyles.scroll}>
        <View style={pageStyles.content}>
          <Brand name={productName} />
          <PageHeader title={titles[view]} intro={intros[view]} headingRef={heading} />
          {view === 'checking' ? (
            <View style={styles.checking}>
              <ActivityIndicator
                color={colors.accent}
                aria-hidden
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
              />
              <StatusText announcement={accessCopy.checking.status}>{accessCopy.checking.status}</StatusText>
            </View>
          ) : null}
          {view === 'error' && focusedView === 'error' ? (
            <Banner key={failedRetries} tone="error" title={accessCopy.error.bannerTitle}>
              {accessCopy.error.bannerBody}
            </Banner>
          ) : null}
          {showNotice ? <NoticeSlot key={notice.id} notice={notice} /> : null}
          {view === 'missing' && !signedIn?.requestBlocked ? (
            <View style={pageStyles.actions}>
              <Button
                label={busy === 'request' ? accessCopy.missing.busy : accessCopy.missing.action}
                busy={busy === 'request'}
                announceLabel
                onPress={() => void requestAccess()}
              />
            </View>
          ) : null}
          {view === 'pending' || view === 'error' ? (
            <View style={pageStyles.actions}>
              <Button
                tone={view === 'pending' ? 'secondary' : 'primary'}
                label={busy === 'check' ? accessCopy[view].busy : accessCopy[view].action}
                busy={busy === 'check'}
                announceLabel
                onPress={() => void checkAgain()}
              />
            </View>
          ) : null}
          {/* The admin with no approved record reaches the queue from here (#76, O1). */}
          {view !== 'checking' ? <AdminEntry /> : null}
          <View style={styles.account}>
            <Text role="heading" aria-level={2} style={[typeFor('h2', mode), styles.accountHeading]}>
              {accessCopy.accountHeading}
            </Text>
            <View style={pageStyles.actions}>
              <AccountActions onConfirmingChange={setHold} />
            </View>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  checking: { flexDirection: 'row', alignItems: 'center', gap: spacing[3] },
  account: { gap: spacing[4], paddingTop: spacing[4] },
  accountHeading: { color: palette.ink },
});
