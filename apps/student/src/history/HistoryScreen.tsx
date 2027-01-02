import { useRouter } from 'expo-router';
import { useContext, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { documentTitle } from '../access/copy';
import { session } from '../auth/runtime';
import { ArrivalFocus } from '../components/arrivalFocus';
import { Banner } from '../components/Banner';
import { Button } from '../components/Button';
import { pressedFrom, readerStayed } from '../components/focusAfterWork';
import { focusStyles } from '../components/foundation';
import { Icon } from '../components/icons/Icon';
import { colors, moveFocus, StatusText, styles as pageStyles, type FocusTarget } from '../components/Page';
import { PageHeader } from '../components/presentation/PageHeader';
import { useDocumentTitle } from '../components/useDocumentTitle';
import { loadScenarios, type ScenarioId } from '../library/scenarios';
import { layout } from '../theme/layout';
import { palette } from '../theme/palette';
import { radii } from '../theme/radii';
import { spacing } from '../theme/spacing';
import { typography } from '../theme/typography';
import { historyCopy as copy, scoreLabel, sessionName } from './copy';
import { historyCategories, loadHistory, type HistoryEntry, type HistoryLoad } from './history';

type HistoryView =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'loaded'; entries: HistoryEntry[] };

type ScenarioNames = Partial<Record<ScenarioId, string>>;

const letters = ['A', 'B', 'C', 'D', 'E', 'F'] as const;

function viewFor(load: HistoryLoad): HistoryView | undefined {
  if (load.kind === 'left') return undefined;
  return load.kind === 'failed' ? { kind: 'error' } : { kind: 'loaded', entries: load.entries };
}

// "Routine intake with Alex", from the released scenarios. Best effort: without them a row shows
// no scenario name, and the scores still show.
async function scenarioNames(): Promise<ScenarioNames> {
  const load = await loadScenarios(session);
  if (load.kind !== 'loaded') return {};
  return Object.fromEntries(load.scenarios.map((scenario) => [scenario.id, copy.scenario(scenario.title, scenario.clientName)]));
}

async function load(): Promise<{ view?: HistoryView; names: ScenarioNames }> {
  const [history, names] = await Promise.all([loadHistory(session), scenarioNames()]);
  return { view: viewFor(history), names };
}

function announce(view: HistoryView) {
  if (view.kind === 'loaded' && view.entries.length > 0) AccessibilityInfo.announceForAccessibility(copy.ready(view.entries.length));
}

// The student's own past scores (US-09, Fig. 8): one row per completed, scored practice, newest
// first and the newest open. Scores only: no transcript, feedback, date or replay (REP-3, REP-5).
export function HistoryScreen() {
  const router = useRouter();
  const takeArrivalFocus = useContext(ArrivalFocus);
  const heading = useRef<FocusTarget>(null);
  const retryButton = useRef<FocusTarget>(null);
  const mounted = useRef(false);
  const [view, setView] = useState<HistoryView>({ kind: 'loading' });
  const [names, setNames] = useState<ScenarioNames>({});
  const [busy, setBusy] = useState(false);
  const [repeats, setRepeats] = useState(0);
  useDocumentTitle(documentTitle(copy.eyebrow));

  useEffect(() => {
    if (takeArrivalFocus()) moveFocus(heading.current);
  }, [takeArrivalFocus]);

  useEffect(() => {
    mounted.current = true;
    void load().then(({ view: next, names: found }) => {
      if (!mounted.current || !next) return;
      setNames(found);
      setView(next);
      announce(next);
    });
    return () => {
      mounted.current = false;
    };
  }, []);

  async function retry() {
    const from = pressedFrom();
    setBusy(true);
    const { view: next, names: found } = await load();
    if (!mounted.current) return;
    if (next) {
      setNames(found);
      setView(next);
      announce(next);
      if (next.kind === 'error') setRepeats((count) => count + 1);
      if (readerStayed(from)) moveFocus(next.kind === 'error' ? retryButton.current : heading.current);
    }
    setBusy(false);
  }

  const toLibrary = () => router.navigate('/library');

  return (
    <SafeAreaView role="main" style={pageStyles.safeArea} edges={['top', 'left', 'right', 'bottom']}>
      <ScrollView contentContainerStyle={pageStyles.scroll}>
        <View style={styles.content}>
          <PageHeader eyebrow={copy.eyebrow} title={copy.title} intro={copy.intro} headingRef={heading} />
          {view.kind === 'loading' ? (
            <View style={styles.loading}>
              <ActivityIndicator color={colors.accent} aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
              <StatusText announcement={copy.loading}>{copy.loading}</StatusText>
            </View>
          ) : null}
          {view.kind === 'error' ? (
            <>
              <Banner key={repeats} tone="error" title={copy.error.title}>
                {copy.error.body}
              </Banner>
              <View style={pageStyles.actions}>
                <Button ref={retryButton} label={busy ? copy.error.busy : copy.error.action} busy={busy} announceLabel onPress={() => void retry()} />
              </View>
            </>
          ) : null}
          {view.kind === 'loaded' && view.entries.length === 0 ? <EmptyHistory onBrowse={toLibrary} /> : null}
          {view.kind === 'loaded' && view.entries.length > 0 ? (
            <>
              <View style={styles.list} testID="history-list">
                {view.entries.map((entry, index) => (
                  <SessionRow
                    key={entry.recordId}
                    entry={entry}
                    number={view.entries.length - index}
                    scenario={names[entry.scenarioId]}
                    initiallyOpen={index === 0}
                  />
                ))}
              </View>
              <View style={styles.kept}>
                <Icon name="shield" size={18} color={palette.muted} />
                <Text style={styles.keptText}>{copy.kept}</Text>
              </View>
              <View style={pageStyles.actions}>
                <Button label={copy.newPractice} tone="secondary" onPress={toLibrary} />
              </View>
            </>
          ) : null}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

type SessionRowProps = { entry: HistoryEntry; number: number; scenario?: string; initiallyOpen: boolean };

// One practice: its number, scenario and overall score, then its six category levels when open.
// A crisis practice shows its safety result before any number (REP-4).
function SessionRow({ entry, number, scenario, initiallyOpen }: SessionRowProps) {
  const [open, setOpen] = useState(initiallyOpen);
  const safety = entry.safetyResult ? copy.safety[entry.safetyResult] : undefined;
  const failed = entry.safetyResult === 'not_demonstrated';
  const label = scoreLabel(entry.safetyResult);
  // The keyboard focus ring, drawn inside: the row's rounded card clips anything outside it.
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.row} testID={`history-entry-${entry.recordId}`}>
      <Pressable
        accessibilityRole="button"
        aria-expanded={open}
        aria-label={sessionName(number, scenario, entry.sample === true, safety, label, entry.overall)}
        onPress={() => setOpen((was) => !was)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={({ pressed }) => [styles.rowHeader, pressed && styles.pressed, focused && focusStyles.insetRing]}
      >
        <View style={styles.number} aria-hidden accessible={false} importantForAccessibility="no-hide-descendants">
          <Text style={styles.numberText}>{number}</Text>
        </View>
        <View style={styles.rowTitle}>
          <Text style={styles.sessionTitle}>{copy.session(number)}</Text>
          {scenario ? <Text style={styles.meta}>{scenario}</Text> : null}
          {entry.sample ? (
            <View style={[styles.safety, styles.sample]} testID="history-sample">
              <Text style={[styles.safetyText, styles.sampleText]}>{copy.sample}</Text>
            </View>
          ) : null}
          {safety ? (
            <View style={[styles.safety, failed ? styles.safetyFailed : styles.safetyMet]} testID="history-safety">
              <Text style={[styles.safetyText, failed ? styles.safetyFailedText : styles.safetyMetText]}>{safety}</Text>
            </View>
          ) : null}
          <Text style={styles.meta}>{label}</Text>
        </View>
        <Text style={styles.score}>{copy.outOfFive(entry.overall)}</Text>
        <View style={open ? styles.chevronOpen : undefined}>
          <Icon name="chevron" size={20} color={palette.ink} />
        </View>
      </Pressable>
      {open ? (
        <View role="list" style={styles.categories} testID="history-categories">
          {historyCategories.map((category, index) => (
            // A list item may carry the spoken name; a plain container may not (#45).
            <View
              key={category.id}
              role="listitem"
              style={[styles.category, index > 0 && styles.categoryDivider]}
              accessible
              aria-label={`${category.name}, ${copy.outOfFiveSpoken(entry.levels[index])}`}
            >
              <Text style={styles.letter}>{letters[index]}</Text>
              <Text style={styles.categoryName}>{category.name}</Text>
              <Text style={styles.level}>{copy.outOfFive(entry.levels[index])}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

// Shown only when the student has no scores yet (D-2, RISK-05).
function EmptyHistory({ onBrowse }: { onBrowse(): void }) {
  return (
    <View style={styles.empty} testID="history-empty">
      <View style={styles.emptyArt}>
        <Icon name="history" size={40} color={palette.purple} />
      </View>
      <View style={styles.emptyText}>
        <Text style={styles.emptyEyebrow}>{copy.empty.eyebrow}</Text>
        <Text role="heading" aria-level={2} style={styles.emptyTitle}>
          {copy.empty.title}
        </Text>
        <Text style={styles.emptyBody}>{copy.empty.body}</Text>
        <View style={styles.emptyAction}>
          <Button label={copy.empty.action} tone="secondary" onPress={onBrowse} />
        </View>
      </View>
    </View>
  );
}

const READING_WIDTH = 770;

const styles = StyleSheet.create({
  content: { width: '100%', maxWidth: Math.min(layout.pageMaxWidth, READING_WIDTH), alignSelf: 'center', gap: spacing[5], paddingVertical: spacing[4] },
  loading: { flexDirection: 'row', alignItems: 'center', gap: spacing[3] },
  list: { gap: spacing[3] },
  row: { backgroundColor: palette.white, borderRadius: radii.notice, borderWidth: 1, borderColor: palette.border, overflow: 'hidden' },
  rowHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing[3], padding: spacing[4], minHeight: layout.minControl.option },
  pressed: { backgroundColor: palette.ivory },
  number: { width: 42, height: 42, borderRadius: radii.badge, backgroundColor: palette.sage, alignItems: 'center', justifyContent: 'center' },
  numberText: { ...typography.label, color: palette.ink },
  rowTitle: { flex: 1, gap: 2 },
  sessionTitle: { ...typography.label, color: palette.ink },
  meta: { ...typography.small, color: palette.muted },
  safety: { alignSelf: 'flex-start', borderRadius: radii.pill, paddingHorizontal: spacing[2], paddingVertical: 2, marginVertical: 2 },
  safetyMet: { backgroundColor: palette.sage },
  safetyFailed: { backgroundColor: palette.rose },
  safetyText: { ...typography.meta },
  safetyMetText: { color: palette.tealDark },
  safetyFailedText: { color: palette.red },
  sample: { backgroundColor: palette.amber },
  sampleText: { color: palette.amberInk },
  score: { ...typography.label, fontSize: 18, color: palette.ink },
  chevronOpen: { transform: [{ rotate: '90deg' }] },
  categories: { backgroundColor: palette.ivory, paddingHorizontal: spacing[4], paddingBottom: spacing[3] },
  category: { flexDirection: 'row', alignItems: 'center', gap: spacing[3], paddingVertical: spacing[2] },
  categoryDivider: { borderTopWidth: 1, borderTopColor: palette.border },
  letter: { ...typography.meta, color: palette.ink, width: 16 },
  categoryName: { ...typography.small, color: palette.ink, flex: 1 },
  level: { ...typography.meta, color: palette.ink },
  kept: { flexDirection: 'row', alignItems: 'center', gap: spacing[2] },
  keptText: { ...typography.small, color: palette.muted },
  empty: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing[5],
    padding: spacing[5],
    borderRadius: radii.card,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: palette.border,
  },
  emptyArt: { width: 96, height: 96, borderRadius: 48, backgroundColor: palette.lavender, alignItems: 'center', justifyContent: 'center' },
  emptyText: { flexGrow: 1, flexShrink: 1, flexBasis: 240, gap: spacing[2] },
  emptyEyebrow: { ...typography.eyebrow, color: palette.teal },
  emptyTitle: { ...typography.lead, fontWeight: '600', color: palette.ink },
  emptyBody: { ...typography.body, color: palette.muted },
  emptyAction: { alignItems: 'flex-start', marginTop: spacing[2] },
});
