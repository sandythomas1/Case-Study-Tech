import { useRouter } from 'expo-router';
import { useContext, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { documentTitle } from '../access/copy';
import { session } from '../auth/runtime';
import { ArrivalFocus } from '../components/arrivalFocus';
import { Banner } from '../components/Banner';
import { Button } from '../components/Button';
import type { AvatarTone } from '../components/icons/ClientAvatar';
import { colors, moveFocus, StatusText, styles as pageStyles, type FocusTarget } from '../components/Page';
import { Notice } from '../components/presentation/Notice';
import { PageHeader } from '../components/presentation/PageHeader';
import { ScenarioCard } from '../components/presentation/ScenarioCard';
import { useDocumentTitle } from '../components/useDocumentTitle';
import { layout, useLayoutMode } from '../theme/layout';
import { spacing } from '../theme/spacing';
import { libraryCopy, libraryIntro, libraryTitle, readyAnnouncement, viewScenarioName } from './copy';
import { loadScenarios, type LibraryLoad, type LibraryScenario, type ScenarioId } from './scenarios';

type LibraryView =
  | { kind: 'loading' }
  | { kind: 'loaded'; scenarios: LibraryScenario[] }
  | { kind: 'error' }
  | { kind: 'empty' };

const tones: Record<ScenarioId, AvatarTone> = {
  routine_intake: 'sage',
  resistant_client: 'lavender',
  crisis_risk: 'amber',
};

// What a load shows, or nothing when the sign-in or access screens are taking over.
function viewFor(load: LibraryLoad): LibraryView | undefined {
  if (load.kind === 'left') return undefined;
  if (load.kind === 'failed') return { kind: 'error' };
  return load.scenarios.length === 0 ? { kind: 'empty' } : { kind: 'loaded', scenarios: load.scenarios };
}

function announceReady(view: LibraryView) {
  const ready = view.kind === 'loaded' ? readyAnnouncement(view.scenarios.length) : undefined;
  if (ready) AccessibilityInfo.announceForAccessibility(ready);
}

// The released scenarios as cards (Fig. 3). Read-only: there is nothing here to create, edit,
// delete or reorder a scenario with (AG-6).
export function LibraryScreen() {
  const router = useRouter();
  const mode = useLayoutMode();
  const takeArrivalFocus = useContext(ArrivalFocus);
  const heading = useRef<FocusTarget>(null);
  const retryButton = useRef<FocusTarget>(null);
  const mounted = useRef(false);
  // Where focus goes once a retry settles: the button again (web only, where a busy button loses
  // focus), or the heading when the button went away (everywhere).
  const refocus = useRef<{ target: 'button' | 'heading' } | null>(null);
  const [view, setView] = useState<LibraryView>({ kind: 'loading' });
  const [busy, setBusy] = useState(false);
  // Changes when a retry ends where it started, so the banner or notice is read out again.
  const [repeats, setRepeats] = useState(0);
  const title = libraryTitle(Platform.OS);
  useDocumentTitle(documentTitle(title));

  useEffect(() => {
    if (takeArrivalFocus()) moveFocus(heading.current);
  }, [takeArrivalFocus]);

  // Loading never moves focus; the status line and the "ready" announcement report it.
  useEffect(() => {
    mounted.current = true;
    void loadScenarios(session).then((load) => {
      const next = viewFor(load);
      if (!mounted.current || !next) return;
      setView(next);
      announceReady(next);
    });
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (busy || !refocus.current) return;
    const { target } = refocus.current;
    refocus.current = null;
    if (target === 'heading') moveFocus(heading.current);
    else if (Platform.OS === 'web') moveFocus(retryButton.current);
  }, [busy]);

  async function retry(from: 'error' | 'empty') {
    setBusy(true);
    const next = viewFor(await loadScenarios(session));
    if (!mounted.current) return;
    if (next) {
      refocus.current = { target: next.kind === from ? 'button' : 'heading' };
      if (next.kind === from) setRepeats((count) => count + 1);
      setView(next);
      announceReady(next);
    }
    setBusy(false);
  }

  const wide = mode === 'wide';

  return (
    <SafeAreaView role="main" style={pageStyles.safeArea} edges={['top', 'left', 'right', 'bottom']}>
      <ScrollView contentContainerStyle={pageStyles.scroll}>
        <View style={styles.content}>
          <PageHeader
            eyebrow={libraryCopy.eyebrow}
            title={title}
            intro={libraryIntro(view.kind === 'loaded' ? view.scenarios.length : undefined)}
            headingRef={heading}
          />
          {view.kind === 'loading' ? (
            <View style={styles.loading}>
              <ActivityIndicator
                color={colors.accent}
                aria-hidden
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
              />
              <StatusText announcement={libraryCopy.loading}>{libraryCopy.loading}</StatusText>
            </View>
          ) : null}
          {view.kind === 'error' ? (
            <>
              <Banner key={repeats} tone="error" title={libraryCopy.error.title}>
                {libraryCopy.error.body}
              </Banner>
              <View style={pageStyles.actions}>
                <Button
                  ref={retryButton}
                  label={busy ? libraryCopy.error.busy : libraryCopy.error.action}
                  busy={busy}
                  announceLabel
                  onPress={() => void retry('error')}
                />
              </View>
            </>
          ) : null}
          {view.kind === 'empty' ? (
            <>
              <Notice key={repeats} kind="neutral" title={libraryCopy.empty.title}>
                {libraryCopy.empty.body}
              </Notice>
              <View style={pageStyles.actions}>
                <Button
                  ref={retryButton}
                  tone="secondary"
                  label={busy ? libraryCopy.empty.busy : libraryCopy.empty.action}
                  busy={busy}
                  announceLabel
                  onPress={() => void retry('empty')}
                />
              </View>
            </>
          ) : null}
          {view.kind === 'loaded' ? (
            <View style={[styles.cards, wide && styles.cardsWide]}>
              {view.scenarios.map((scenario) => (
                <View key={scenario.id} style={wide ? styles.cardWide : undefined}>
                  <ScenarioCard
                    tone={tones[scenario.id]}
                    eyebrow={scenario.title}
                    clientName={scenario.clientName}
                    objective={scenario.learningObjective}
                    badge={scenario.summary}
                    actionLabel={libraryCopy.viewScenario}
                    actionAccessibilityLabel={viewScenarioName(scenario)}
                    onAction={() => router.push({ pathname: '/library/preparation', params: { scenario: scenario.id } })}
                  />
                </View>
              ))}
            </View>
          ) : null}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  content: { width: '100%', maxWidth: layout.pageMaxWidth, alignSelf: 'center', gap: spacing[6], paddingVertical: spacing[4] },
  loading: { flexDirection: 'row', alignItems: 'center', gap: spacing[3] },
  cards: { gap: spacing[5] },
  cardsWide: { flexDirection: 'row', alignItems: 'stretch' },
  cardWide: { flex: 1 },
});
