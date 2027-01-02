import { useFocusEffect } from 'expo-router';
import { useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, ActivityIndicator, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { documentTitle } from '../access/copy';
import { session } from '../auth/runtime';
import { ArrivalFocus } from '../components/arrivalFocus';
import { Banner } from '../components/Banner';
import { Button } from '../components/Button';
import { pressedFrom, readerStayed, type PressedFrom } from '../components/focusAfterWork';
import { Checkbox } from '../components/Checkbox';
import { focusableFromCode } from '../components/foundation';
import { ClientAvatar, type AvatarTone } from '../components/icons/ClientAvatar';
import { colors, moveFocus, StatusText, styles as pageStyles, type FocusTarget } from '../components/Page';
import { Notice } from '../components/presentation/Notice';
import { PageHeader } from '../components/presentation/PageHeader';
import { useDocumentTitle } from '../components/useDocumentTitle';
import { loadScenarios, scenarioIds, type LibraryLoad, type LibraryScenario, type ScenarioId } from '../library/scenarios';
import { clearStartRequest } from '../session/startRequest';
import { layout, useLayoutMode, type LayoutMode } from '../theme/layout';
import { palette } from '../theme/palette';
import { radii } from '../theme/radii';
import { spacing } from '../theme/spacing';
import { typeFor, typography } from '../theme/typography';
import { BackLink } from './BackLink';
import { useConnectivity } from './connectivity';
import { preparationCopy as copy, preparationHeading, sessionLength } from './copy';
import { StartButtons } from './StartButtons';
import { startGate } from './startGate';

type PreparationScreenProps = {
  // The `scenario` route parameter as sent by the library (#28). Anything else shows "not available".
  scenarioId: string | undefined;
};

// The crisis opt-in, for the scenario it was given on, so it never carries over to another one.
type OptIn = { scenarioId: ScenarioId; ticked: boolean };

type PreparationView =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'unavailable' }
  | { kind: 'loaded'; scenario: LibraryScenario };

const tones: Record<ScenarioId, AvatarTone> = {
  routine_intake: 'sage',
  resistant_client: 'lavender',
  crisis_risk: 'amber',
};

const isScenarioId = (value: string | undefined): value is ScenarioId =>
  value !== undefined && (scenarioIds as readonly string[]).includes(value);

// What a load shows for `id`, or nothing when the sign-in or access screens are taking over. The
// scenario only ever comes from the released list, never from the URL (R1).
function viewFor(load: LibraryLoad, id: ScenarioId): PreparationView | undefined {
  if (load.kind === 'left') return undefined;
  if (load.kind === 'failed') return { kind: 'error' };
  const scenario = load.scenarios.find((released) => released.id === id);
  return scenario ? { kind: 'loaded', scenario } : { kind: 'unavailable' };
}

function headingFor(view: PreparationView) {
  if (view.kind === 'loaded') return preparationHeading(view.scenario.clientName);
  if (view.kind === 'unavailable') return copy.unavailable.title;
  return copy.title;
}

// Read out when the scenario can't be shown, since no live region carries that heading.
function announceSettled(view: PreparationView) {
  if (view.kind === 'unavailable') AccessibilityInfo.announceForAccessibility(copy.unavailable.title);
}

// The preparation screen (Fig. 4): what the practice involves, before it can start (AC1). The
// crisis opt-in lives only in this screen's state, so it starts unticked on every visit (R4).
export function PreparationScreen({ scenarioId }: PreparationScreenProps) {
  const known = isScenarioId(scenarioId) ? scenarioId : undefined;
  const mode = useLayoutMode();
  const takeArrivalFocus = useContext(ArrivalFocus);
  const heading = useRef<FocusTarget>(null);
  const mounted = useRef(false);
  // Set when a retry takes its button away, so focus goes to the heading unless the reader has moved on.
  // A button that stays keeps its focus.
  const toHeading = useRef<PressedFrom>(null);
  const [view, setView] = useState<PreparationView>(known ? { kind: 'loading' } : { kind: 'unavailable' });
  const [busy, setBusy] = useState(false);
  // Changes when a retry ends where it started, so the alert is read out again.
  const [repeats, setRepeats] = useState(0);
  // Never stored anywhere: unticked on every visit (R4, matrix row 03).
  const [optIn, setOptIn] = useState<OptIn>();
  const { online } = useConnectivity();
  useDocumentTitle(documentTitle(headingFor(view)));

  useEffect(() => {
    if (takeArrivalFocus()) moveFocus(heading.current);
  }, [takeArrivalFocus]);

  // Every arrival here is a new visit, including a system back from the session screen, which finds
  // this screen still mounted underneath: an earlier start is spent and the opt-in is unticked again,
  // so a new start needs a new opt-in (R4, matrix row 03).
  useFocusEffect(
    useCallback(() => {
      clearStartRequest();
      setOptIn(undefined);
    }, []),
  );

  // Loading never moves focus; the status line reports it.
  useEffect(() => {
    mounted.current = true;
    if (known) {
      void loadScenarios(session).then((load) => {
        const next = viewFor(load, known);
        if (!mounted.current || !next) return;
        setView(next);
        announceSettled(next);
      });
    }
    return () => {
      mounted.current = false;
    };
  }, [known]);

  useEffect(() => {
    const from = toHeading.current;
    if (busy || !from) return;
    toHeading.current = null;
    if (readerStayed(from)) moveFocus(heading.current);
  }, [busy]);

  async function retry(id: ScenarioId) {
    const from = pressedFrom();
    setBusy(true);
    const next = viewFor(await loadScenarios(session), id);
    if (!mounted.current) return;
    if (next) {
      if (next.kind !== 'error') toHeading.current = from;
      else setRepeats((count) => count + 1);
      setView(next);
      announceSettled(next);
    }
    setBusy(false);
  }

  const loaded = view.kind === 'loaded' ? view.scenario : undefined;
  const optedIn = loaded !== undefined && optIn?.scenarioId === loaded.id && optIn.ticked;
  // The one gate every start follows (R5). The starts end the setup panel on every screen, after
  // the content notice and any opt-in, so the notice is always passed before a start (SES-1, RC-13).
  const starts = loaded ? (
    <StartButtons
      scenario={loaded}
      avatarTone={tones[loaded.id]}
      gate={startGate({ online, requiresOptIn: loaded.requiresOptIn, optedIn })}
      optedIn={optedIn}
      mode={mode}
    />
  ) : null;

  return (
    <SafeAreaView role="main" style={pageStyles.safeArea} edges={['top', 'left', 'right', 'bottom']}>
      <ScrollView contentContainerStyle={pageStyles.scroll}>
        <View style={styles.content}>
          {view.kind === 'unavailable' ? null : <BackLink />}
          <View style={[styles.columns, mode === 'wide' && loaded && styles.columnsWide]}>
            <View style={[styles.column, mode === 'wide' && loaded && styles.mainColumn]}>
              <PageHeader
                eyebrow={loaded?.title}
                title={headingFor(view)}
                intro={view.kind === 'unavailable' ? copy.unavailable.body : undefined}
                size="feature"
                headingRef={heading}
              />
              {view.kind === 'unavailable' ? <BackLink /> : null}
              {view.kind === 'loading' ? (
                <View style={styles.loading}>
                  <ActivityIndicator
                    color={colors.accent}
                    aria-hidden
                    accessibilityElementsHidden
                    importantForAccessibility="no-hide-descendants"
                  />
                  <StatusText announcement={copy.loading}>{copy.loading}</StatusText>
                </View>
              ) : null}
              {view.kind === 'error' && known ? (
                <>
                  <Banner key={repeats} tone="error" title={copy.error.title}>
                    {copy.error.body}
                  </Banner>
                  <View style={pageStyles.actions}>
                    <Button
                      label={busy ? copy.error.busy : copy.error.action}
                      busy={busy}
                      announceLabel
                      onPress={() => void retry(known)}
                    />
                  </View>
                </>
              ) : null}
              {loaded ? <ObjectiveCard scenario={loaded} mode={mode} /> : null}
            </View>
            {loaded ? (
              <View style={mode === 'wide' ? styles.sideColumn : undefined}>
                <SetupPanel
                  key={loaded.id}
                  scenario={loaded}
                  mode={mode}
                  optedIn={optedIn}
                  onOptIn={(ticked) => setOptIn({ scenarioId: loaded.id, ticked })}
                >
                  {starts}
                </SetupPanel>
              </View>
            ) : null}
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function ObjectiveCard({ scenario, mode }: { scenario: LibraryScenario; mode: LayoutMode }) {
  const wide = mode === 'wide';
  return (
    <View testID="objective-card" style={[styles.objectiveCard, wide && styles.objectiveCardWide]}>
      {/* The client is named in the heading above, so the portrait is decorative (D-19). */}
      <ClientAvatar tone={tones[scenario.id]} size={wide ? 170 : 120} />
      <View style={[styles.objectiveWords, wide && styles.objectiveWordsWide]}>
        <Text role="heading" aria-level={2} style={styles.objectiveLabel}>{copy.objective}</Text>
        <Text style={[typeFor('cardTitle', mode), styles.objective]}>{scenario.learningObjective}</Text>
      </View>
    </View>
  );
}

type SetupPanelProps = {
  scenario: LibraryScenario;
  mode: LayoutMode;
  optedIn: boolean;
  onOptIn(ticked: boolean): void;
  // The start buttons, which end the panel on every screen.
  children?: ReactNode;
};

// "Session setup": the offline banner, the setup rows, the content notice and the crisis opt-in,
// then the start buttons.
function SetupPanel({ scenario, mode, optedIn, onOptIn, children }: SetupPanelProps) {
  const { online, recheck } = useConnectivity();
  const heading = useRef<FocusTarget>(null);
  // Set by Retry connection, so focus has somewhere to go when the banner and its button go away.
  const retried = useRef(false);

  useEffect(() => {
    if (online !== true || !retried.current) return;
    retried.current = false;
    moveFocus(heading.current);
  }, [online]);

  function retryConnection() {
    retried.current = true;
    recheck();
  }

  return (
    <View testID="setup-panel" style={styles.panel}>
      <Text
        ref={heading}
        role="heading"
        aria-level={2}
        {...focusableFromCode}
        style={[typeFor('cardTitle', mode), styles.panelTitle]}
      >
        {copy.setup}
      </Text>
      {online === false ? <OfflineBanner onRetry={retryConnection} /> : null}
      <View>
        <SetupRow label={copy.rows.format} value={scenario.sessionFormat} />
        <SetupRow label={copy.rows.length} value={sessionLength(scenario.timeLimitMinutes)} />
        <SetupRow label={copy.rows.feedback} value={scenario.feedbackTiming} />
      </View>
      <Notice kind={scenario.crisis ? 'content' : 'neutral'} title={copy.contentNotice}>
        {scenario.contentNotice}
      </Notice>
      {scenario.requiresOptIn && scenario.optInStatement ? (
        <Checkbox label={scenario.optInStatement} checked={optedIn} onChange={onOptIn} />
      ) : null}
      {children}
    </View>
  );
}

function SetupRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue}>{value}</Text>
    </View>
  );
}

const offlineAnnouncement = `${copy.offline.title} ${copy.offline.body}`;

// "You're offline." (matrix row 07), shown only while the device is known to be offline. Going back
// online clears it, with or without Retry. A retry that finds the device still offline reads the
// alert out again and leaves focus on the button.
function OfflineBanner({ onRetry }: { onRetry(): void }) {
  const [repeats, setRepeats] = useState(0);
  // A web alert is read out as it appears. A native live region that is there from the start is
  // not, so iOS and Android are told each time the banner appears or is shown again.
  useEffect(() => {
    if (Platform.OS !== 'web') AccessibilityInfo.announceForAccessibility(offlineAnnouncement);
  }, [repeats]);
  return (
    <View testID="offline-banner" style={styles.offline}>
      <Banner key={repeats} tone="warning" title={copy.offline.title}>
        {copy.offline.body}
      </Banner>
      <Button
        tone="quiet"
        label={copy.offline.action}
        fullWidth
        onPress={() => {
          setRepeats((count) => count + 1);
          onRetry();
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  content: { width: '100%', maxWidth: layout.pageMaxWidth, alignSelf: 'center', gap: spacing[6], paddingVertical: spacing[4] },
  columns: { gap: spacing[6] },
  columnsWide: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing[10] },
  column: { gap: spacing[6] },
  mainColumn: { flex: 3 },
  sideColumn: { flex: 2 },
  loading: { flexDirection: 'row', alignItems: 'center', gap: spacing[3] },
  objectiveCard: {
    backgroundColor: palette.sage,
    borderRadius: radii.hero,
    padding: spacing[6],
    gap: spacing[4],
    alignItems: 'center',
  },
  objectiveCardWide: { flexDirection: 'row', padding: spacing[8], gap: spacing[6] },
  objectiveWords: { gap: spacing[2], alignSelf: 'stretch' },
  objectiveWordsWide: { flex: 1, alignSelf: 'center' },
  objectiveLabel: { ...typography.meta, color: palette.ink },
  objective: { color: palette.ink },
  panel: {
    backgroundColor: palette.white,
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: radii.card,
    padding: spacing[6],
    gap: spacing[5],
  },
  panelTitle: { color: palette.ink },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: spacing[3],
    paddingVertical: spacing[3],
    borderBottomWidth: 1,
    borderBottomColor: palette.border,
  },
  rowLabel: { ...typography.body, color: palette.muted },
  rowValue: { ...typography.label, color: palette.ink, flexShrink: 1, textAlign: 'right' },
  offline: { gap: spacing[3] },
});
