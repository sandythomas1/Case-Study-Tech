import { useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { productName } from '../access/copy';
import { ArrivalFocus } from '../components/arrivalFocus';
import { Banner } from '../components/Banner';
import { focusableFromCode, moveFocus, type FocusTarget } from '../components/foundation';
import { NoticeText } from '../components/Page';
import { Brand } from '../components/presentation/Brand';
import { PreviewNotice } from '../components/PreviewScreen';
import { elevation } from '../theme/elevation';
import { layout, useLayoutMode } from '../theme/layout';
import { palette } from '../theme/palette';
import { radii } from '../theme/radii';
import { spacing } from '../theme/spacing';
import { typography } from '../theme/typography';
import { educationalBoundary, signInCopy } from './copy';
import { GoogleButton } from './GoogleButton';
import type { GoogleProblem } from './googleButtonProps';
import { session } from './runtime';

export { EDUCATIONAL_BOUNDARY } from './copy';

type SignInError = { title: string; body?: string };

const googleErrors: Record<GoogleProblem, SignInError> = {
  unreachable: signInCopy.googleUnreachable,
  unavailable: signInCopy.googleUnavailable,
};

const signInFailedWhole = `${signInCopy.signInFailed.title} ${signInCopy.signInFailed.body}`;

// A refused sign-in from the session. The usual message splits into a bold title and a body; any
// other message stays whole, as the title.
function refusal(message: string): SignInError {
  return message === signInFailedWhole ? signInCopy.signInFailed : { title: message };
}

// Welcome and Sign in share one focused card (issue 164): the brand, a heading that names the product,
// the intro, one Google button, and short lines on how sign-in works. Messages, the busy state and
// errors all show in the card, just above the button. The educational boundary sits below the card.
// Welcome also discloses what the preview build can do.
export function SignInPanel({ showPreviewNotice = false }: { showPreviewNotice?: boolean }) {
  const state = useSyncExternalStore(session.subscribe, () => session.state, () => session.state);
  const wide = useLayoutMode() === 'wide';
  const [googleProblem, setGoogleProblem] = useState<GoogleProblem>();
  const heading = useRef<FocusTarget>(null);
  const errorBox = useRef<FocusTarget>(null);
  const wasBusy = useRef(false);
  const takeArrivalFocus = useContext(ArrivalFocus);
  useEffect(() => {
    if (takeArrivalFocus()) moveFocus(heading.current);
  }, [takeArrivalFocus]);
  const onCredential = useCallback((credential: string, nonce?: string) => {
    // A double click can bring a second credential, which must not replace the sign-in in progress.
    if (session.state.status === 'loading') return;
    setGoogleProblem(undefined);
    void session.signIn(credential, nonce);
  }, []);
  const onGoogleError = useCallback((problem: GoogleProblem) => setGoogleProblem(problem), []);
  // Try again goes away once pressed, so focus moves to the heading rather than dropping to the top
  // of the page, and on to the banner if Google fails to load again.
  const retried = useRef(false);
  const onGoogleRetry = useCallback(() => {
    retried.current = true;
    moveFocus(heading.current);
    setGoogleProblem(undefined);
  }, []);
  useEffect(() => {
    if (!retried.current || !googleProblem) return;
    retried.current = false;
    moveFocus(errorBox.current);
  }, [googleProblem]);
  const busy = state.status === 'loading';
  // A Google failure is always newer than a refused sign-in still on show, so it takes the one slot.
  const error: SignInError | undefined = googleProblem
    ? googleErrors[googleProblem]
    : state.status === 'error' && state.error
      ? refusal(state.error)
      : undefined;
  const showsError = error !== undefined;
  // On the web the busy button goes away when signing in fails, which would drop keyboard focus to
  // the top of the page, so focus moves to the error instead.
  useEffect(() => {
    if (wasBusy.current && !busy && showsError && Platform.OS === 'web') moveFocus(errorBox.current);
    wasBusy.current = busy;
  }, [busy, showsError]);
  return (
    <SafeAreaView role="main" style={[styles.safeArea, wide ? styles.pageWide : styles.pageStacked]} edges={['top', 'left', 'right', 'bottom']}>
      <ScrollView contentContainerStyle={wide ? styles.scrollWide : styles.scrollStacked}>
        <View testID="sign-in-card" style={wide ? styles.cardWide : styles.cardStacked}>
          <View style={styles.brand}>
            <Brand name={productName} />
          </View>
          <View style={styles.header}>
            <Text ref={heading} accessibilityRole="header" {...focusableFromCode} style={styles.heading}>
              {signInCopy.heading}
            </Text>
            <Text style={styles.intro}>{signInCopy.intro}</Text>
          </View>
          {showPreviewNotice ? <PreviewNotice /> : null}
          {state.status === 'anonymous' && state.notice ? <NoticeText key={state.notice}>{state.notice}</NoticeText> : null}
          {error ? (
            <View ref={errorBox} {...focusableFromCode}>
              <Banner tone="error" title={error.title}>{error.body}</Banner>
            </View>
          ) : null}
          <GoogleButton busy={busy} onCredential={onCredential} onError={onGoogleError} onRetry={onGoogleRetry} />
          <View style={styles.notes}>
            <Text style={styles.note}>{signInCopy.trust}</Text>
            <Text style={styles.note}>{signInCopy.helper}</Text>
          </View>
          {Platform.OS === 'web' ? (
            // Present from the start, so the web reads out "Signing in…" when it appears. iOS and
            // Android read the busy button's own label as it changes.
            <Text testID="sign-in-status" accessibilityLiveRegion="polite" style={styles.visuallyHidden}>
              {busy ? signInCopy.busy : ''}
            </Text>
          ) : null}
        </View>
        <Text style={[styles.boundary, wide ? styles.boundaryWide : styles.boundaryStacked]}>
          <Text style={styles.boundaryLead}>{educationalBoundary.lead}</Text> {educationalBoundary.rest}
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const cardContent = { gap: spacing[6] } as const;

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  // Web at the wide layout: one card centred on the sage page. Phones and narrow web: the card's
  // content fills the white page, with the boundary at the foot of the screen.
  pageWide: { backgroundColor: palette.sage },
  pageStacked: { backgroundColor: palette.white },
  scrollWide: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing[8],
    paddingVertical: layout.pagePadding.wide.top,
    paddingHorizontal: layout.pagePadding.wide.sides,
  },
  scrollStacked: {
    flexGrow: 1,
    justifyContent: 'space-between',
    gap: spacing[8],
    paddingTop: layout.pagePadding.stacked.top,
    paddingBottom: spacing[6],
    paddingHorizontal: layout.pagePadding.stacked.sides,
  },
  cardWide: {
    ...cardContent,
    width: '100%',
    maxWidth: layout.focusCard.maxWidth,
    backgroundColor: palette.white,
    borderRadius: radii.hero,
    padding: spacing[10],
    ...elevation.card,
  },
  cardStacked: { ...cardContent, flexGrow: 1, justifyContent: 'center' },
  brand: { alignItems: 'center' },
  header: { gap: spacing[3] },
  heading: { ...typography.h1, color: palette.ink, textAlign: 'center' },
  intro: { ...typography.body, color: palette.muted, textAlign: 'center' },
  notes: { gap: spacing[2] },
  note: { ...typography.small, color: palette.muted, textAlign: 'center' },
  boundary: { ...typography.small, color: palette.muted, textAlign: 'center' },
  boundaryWide: { maxWidth: layout.focusCard.noteMaxWidth },
  boundaryStacked: { alignSelf: 'stretch', borderTopWidth: 1, borderTopColor: palette.border, paddingTop: spacing[5] },
  boundaryLead: { fontWeight: '700', color: palette.ink },
  // Present for screen readers, invisible on screen.
  visuallyHidden: { position: 'absolute', width: 1, height: 1, margin: -1, overflow: 'hidden', opacity: 0 },
});
