import { usePreventRemove, useRouter } from 'expo-router';
import { useEffect, useRef, useState, type Ref, type RefObject } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { documentTitle, productName } from '../access/copy';
import { Button } from '../components/Button';
import { Dialog } from '../components/Dialog';
import { focusStyles } from '../components/foundation';
import { Icon } from '../components/icons/Icon';
import { Brand } from '../components/presentation/Brand';
import { BodyText, moveFocus, StatusText, styles as pageStyles, type FocusTarget } from '../components/Page';
import { useDocumentTitle } from '../components/useDocumentTitle';
import type { ScenarioId } from '../library/scenarios';
import { SessionCard } from '../session/SessionCard';
import { iconButtonSize, layout, useLayoutMode } from '../theme/layout';
import { palette } from '../theme/palette';
import { spacing } from '../theme/spacing';
import { typography } from '../theme/typography';
import type { FailedReport, NarrativeReport, ScenarioNames } from './contract';
import { reportCopy as copy } from './copy';
import { reportDecisions } from './decisions';
import { failureView, gradingFailedView, refusedView, type FailureAction } from './failure';
import type { ReportReading } from './readReport';
import { ReportBody, SupportResources } from './ReportBody';
import { FailureCard, PendingView } from './StateCards';
import { useReportExport } from './useReportExport';
import { useUnloadGuard } from './useUnloadGuard';

// Grading failed before any report reached the app (#68, R7). `crisis` says the attempt was in the
// crisis scenario, so the card shows the support resources as a crisis failure report's card does.
export type GradingFailed = { kind: 'grading-failed'; crisis: boolean };

type ReportScreenProps = {
  // What the reader made of the report held in app memory, a grading failure with no report, or
  // undefined when there is none.
  reading: ReportReading | GradingFailed | undefined;
  // The scenario's title and client name, from the session that produced the report.
  scenario?: ScenarioNames;
};

type Shown =
  | { kind: 'none' }
  | { kind: 'refused' }
  | GradingFailed
  | { kind: 'pending'; crisis: boolean }
  | { kind: 'failed'; report: FailedReport }
  | { kind: 'report'; report: NarrativeReport };

function shownFor(reading: ReportScreenProps['reading'], retrying: boolean): Shown {
  if (!reading) return { kind: 'none' };
  if (reading.kind === 'refused') return { kind: 'refused' };
  if (reading.kind === 'grading-failed') return reading;
  const { report } = reading;
  if (report.state === 'pending' || retrying) return { kind: 'pending', crisis: report.scenario.id === 'crisis_risk' };
  if (report.state === 'failed') return { kind: 'failed', report };
  return { kind: 'report', report };
}

const preparationFor = (scenario: ScenarioId) => ({ pathname: '/library/preparation', params: { scenario } }) as const;

type Destination = 'scores' | 'new_practice';

// The feedback report (#38): one screen for every state of report contract v1. It holds the report
// only in this screen's memory and keeps nothing: no storage, cache, log or analytics (FR-7, REP-1).
// Leaving a report with written feedback always asks first, because that feedback is gone after
// (REP-2).
export function ReportScreen({ reading, scenario }: ReportScreenProps) {
  const router = useRouter();
  const heading = useRef<FocusTarget>(null);
  const backButton = useRef<FocusTarget>(null);
  // "Try again" shows the pending state while the report is prepared again (ui.md, failure table).
  const [retrying, setRetrying] = useState(false);
  const shown = shownFor(reading, retrying);
  const narrative = shown.kind === 'report';
  // Where the open leave dialog goes, and the control that opened it.
  const [asking, setAsking] = useState<Destination>();
  const opener = useRef<FocusTarget | null>(null);
  const [leaving, setLeaving] = useState<Destination>();
  const reportExport = useReportExport(shown.kind === 'report' ? shown.report : undefined, scenario);
  // Each failed export from a button shows its notice again, so it is read out again (#42).
  const [exportFailures, setExportFailures] = useState(0);
  const [dialogExportFailures, setDialogExportFailures] = useState(0);

  useDocumentTitle(documentTitle(titleOf(shown)));

  // Focus goes to the heading on arrival and whenever the state changes (D-15).
  useEffect(() => {
    moveFocus(heading.current);
  }, [shown.kind]);

  // Back, a swipe or the Android back button on a report with written feedback asks first (REP-2),
  // and so does closing or reloading the browser tab.
  useUnloadGuard(narrative && leaving === undefined);
  usePreventRemove(narrative && leaving === undefined, () => {
    opener.current = backButton.current;
    setAsking('scores');
  });

  useEffect(() => {
    if (!leaving) return;
    // Out of the report first, so it is unmounted and its feedback dropped, then on to the choice.
    router.dismissTo('/library');
    if (leaving === 'scores') router.navigate('/history');
  }, [leaving, router]);

  function ask(destination: Destination, from: RefObject<FocusTarget | null>) {
    opener.current = from.current;
    setDialogExportFailures(0);
    setAsking(destination);
  }

  async function exportFrom(onFailure: (update: (count: number) => number) => void) {
    if (!(await reportExport.run())) onFailure((count) => count + 1);
  }

  function failureAction(action: FailureAction, report: FailedReport | undefined) {
    if (action === 'retry_grading') setRetrying(true);
    else if (action === 'new_text_session' && report) router.dismissTo(preparationFor(report.scenario.id));
    else router.dismissTo('/library');
  }

  return (
    <SafeAreaView role="main" style={pageStyles.safeArea} edges={['top', 'left', 'right', 'bottom']}>
      {narrative ? <TopBar backButton={backButton} onBack={() => ask('scores', backButton)} /> : null}
      <ScrollView contentContainerStyle={pageStyles.scroll}>
        <View style={[styles.content, !narrative && styles.centred]}>
          {shown.kind === 'none' ? (
            <SessionCard title={copy.noReport.title} level={1} body={[copy.noReport.body]} headingRef={heading}>
              <Button label={copy.backToLibrary} onPress={() => router.dismissTo('/library')} />
            </SessionCard>
          ) : null}
          {shown.kind === 'pending' ? <PendingView headingRef={heading} /> : null}
          {shown.kind === 'refused' ? (
            <FailureCard view={refusedView} headingRef={heading} onAction={(action) => failureAction(action, undefined)} />
          ) : null}
          {shown.kind === 'grading-failed' ? (
            <FailureCard view={gradingFailedView} headingRef={heading} onAction={(action) => failureAction(action, undefined)} />
          ) : null}
          {shown.kind === 'failed' ? (
            <FailureCard
              view={failureView(shown.report)}
              headingRef={heading}
              onAction={(action) => failureAction(action, shown.report)}
            />
          ) : null}
          {cardResources(shown) ? <SupportResources /> : null}
          {shown.kind === 'report' ? (
            <ReportBody
              report={shown.report}
              scenario={scenario}
              headingRef={heading}
              actions={
                <ReportActions
                  exporting={reportExport.exporting}
                  exportFailures={exportFailures}
                  onExport={() => void exportFrom(setExportFailures)}
                  onLeave={(from) => ask('scores', from)}
                  onNewPractice={(from) => ask('new_practice', from)}
                />
              }
            />
          ) : null}
        </View>
      </ScrollView>
      {shown.kind === 'report' ? (
        <LeaveDialog
          destination={asking}
          saved={shown.report.score_record_saved}
          crisis={shown.report.scenario.id === 'crisis_risk'}
          exporting={reportExport.exporting}
          exportFailures={dialogExportFailures}
          onExport={() => void exportFrom(setDialogExportFailures)}
          onLeave={(destination) => {
            setAsking(undefined);
            setLeaving(destination);
          }}
          onStay={() => setAsking(undefined)}
          returnFocusTo={opener}
        />
      ) : null}
    </SafeAreaView>
  );
}

// A crisis attempt's pending and failed cards also show the 988 support resources (policy review,
// decisions.ts). A refused report's scenario can't be trusted, so it never gets them from here.
function cardResources(shown: Shown): boolean {
  if (!reportDecisions.crisisResourcesOnCards) return false;
  if (shown.kind === 'failed') return shown.report.scenario.id === 'crisis_risk';
  return (shown.kind === 'pending' || shown.kind === 'grading-failed') && shown.crisis;
}

function titleOf(shown: Shown): string {
  switch (shown.kind) {
    case 'none':
      return copy.noReport.title;
    case 'pending':
      return copy.W6;
    case 'refused':
      return refusedView.title;
    case 'grading-failed':
      return gradingFailedView.title;
    case 'failed':
      return failureView(shown.report).title;
    case 'report':
      return copy.W2;
  }
}

// iOS shows the product name, Android "Feedback" (W12), centred as in the reference (*-20). The back
// arrow is named "Back", apart from the Leave button, and its hint says it asks first (W13).
// On the wide web layout the bar is the web header instead (#60 F-3): Back, then the brand, and no
// section links, because leaving a report always asks first (REP-2).
function TopBar({ backButton, onBack }: { backButton: RefObject<FocusTarget | null>; onBack(): void }) {
  const [focused, setFocused] = useState(false);
  const wide = useLayoutMode() === 'wide';
  return (
    <View testID="report-top-bar" style={[styles.topBar, wide && styles.webHeader]}>
      <Pressable
        ref={backButton}
        role="button"
        accessibilityLabel={copy.W13.label}
        accessibilityHint={copy.W13.hint}
        onPress={onBack}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={[styles.back, focused && focusStyles.ring]}
      >
        <Icon name="back" size={24} color={palette.ink} />
      </Pressable>
      {wide ? (
        <Brand name={productName} />
      ) : (
        <>
          <Text style={styles.topTitle}>{Platform.OS === 'android' ? copy.W12 : productName}</Text>
          <View style={styles.back} />
        </>
      )}
    </View>
  );
}

type ReportActionsProps = {
  exporting: boolean;
  exportFailures: number;
  onExport(): void;
  onLeave(from: RefObject<FocusTarget | null>): void;
  onNewPractice(from: RefObject<FocusTarget | null>): void;
};

// Export and Leave side by side on the wide layout and stacked full width on a phone, as on the
// reference's ink card (*-20), then "Start a new practice" as a low-emphasis text action (owner
// decision 3). Export makes the PDF on the device (#42); focus stays on it, and a failure says so.
function ReportActions({ exporting, exportFailures, onExport, onLeave, onNewPractice }: ReportActionsProps) {
  const wide = useLayoutMode() === 'wide';
  const leaveButton = useRef<FocusTarget>(null);
  const newPracticeButton = useRef<FocusTarget>(null);
  return (
    <>
      <View style={[styles.mainActions, wide && styles.mainActionsWide]}>
        <Button label={copy.W61} icon="download" onDark fill={!wide} busy={exporting} onPress={onExport} />
        <Button ref={leaveButton} tone="quiet" label={copy.W62} onDark fill={!wide} onPress={() => onLeave(leaveButton)} />
      </View>
      {reportDecisions.newPracticeOnReport ? (
        <TextAction ref={newPracticeButton} label={copy.W63} onPress={() => onNewPractice(newPracticeButton)} />
      ) : null}
      {exportFailures > 0 ? (
        <StatusText key={exportFailures} announcement={copy.exportFailed} style={styles.onInk}>{copy.exportFailed}</StatusText>
      ) : null}
    </>
  );
}

type TextActionProps = { label: string; onPress(): void; ref?: Ref<FocusTarget> };

// A tertiary action on the ink card: white underlined words, a full 48 px target and a white focus ring.
function TextAction({ label, onPress, ref }: TextActionProps) {
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      ref={ref}
      role="button"
      onPress={onPress}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={[styles.textAction, focused && focusStyles.ringOnDark]}
    >
      <Text style={styles.textActionLabel}>{label}</Text>
    </Pressable>
  );
}

type LeaveDialogProps = {
  destination: Destination | undefined;
  saved: boolean;
  crisis: boolean;
  exporting: boolean;
  exportFailures: number;
  onExport(): void;
  onLeave(destination: Destination): void;
  onStay(): void;
  returnFocusTo: RefObject<FocusTarget | null>;
};

// "Leave this report?" (F-24, ui.md §3). Its body follows score_record_saved, so it never says a score
// stays in history when none was saved. Export comes first, before either way out (REP-2, #42 AC3).
function LeaveDialog({ destination, saved, crisis, exporting, exportFailures, onExport, onLeave, onStay, returnFocusTo }: LeaveDialogProps) {
  const body = saved ? (crisis ? copy.leaveDialog.body.savedCrisis : copy.leaveDialog.body.saved) : copy.leaveDialog.body.notSaved;
  const to = destination ?? 'scores';
  return (
    <Dialog
      visible={destination !== undefined}
      title={copy.leaveDialog.title}
      confirmLabel={to === 'new_practice' ? copy.leaveDialog.toNewPractice : copy.leaveDialog.toScores}
      // Export is the one filled button, so the ways out are secondary (#60 F-7, REP-2).
      confirmTone="secondary"
      cancelLabel={copy.leaveDialog.cancel}
      onConfirm={() => onLeave(to)}
      onCancel={onStay}
      returnFocusTo={returnFocusTo}
    >
      <BodyText>{body}</BodyText>
      <View style={styles.dialogExport}>
        <Button icon="download" label={copy.leaveDialog.export} busy={exporting} onPress={onExport} />
        {exportFailures > 0 ? (
          <StatusText key={exportFailures} announcement={copy.exportFailed}>{copy.exportFailed}</StatusText>
        ) : null}
      </View>
      {!reportDecisions.newPracticeOnReport && to === 'scores' ? (
        <Button tone="quiet" label={copy.leaveDialog.toNewPractice} onPress={() => onLeave('new_practice')} />
      ) : null}
    </Dialog>
  );
}

const styles = StyleSheet.create({
  content: { width: '100%', maxWidth: layout.pageMaxWidth, alignSelf: 'center', gap: spacing[6], paddingVertical: spacing[4] },
  centred: { flexGrow: 1, justifyContent: 'center' },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
    minHeight: layout.header.mobileTopBar,
    paddingHorizontal: spacing[3],
    backgroundColor: palette.white,
    borderBottomWidth: 1,
    borderBottomColor: palette.border,
  },
  webHeader: { minHeight: layout.header.web, paddingHorizontal: layout.pagePadding.wide.sides, gap: spacing[3] },
  back: { width: iconButtonSize, height: iconButtonSize, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
  topTitle: { ...typography.brand, color: palette.ink, flex: 1, textAlign: 'center' },
  mainActions: { gap: spacing[3], alignItems: 'stretch' },
  mainActionsWide: { flexDirection: 'row', alignItems: 'center' },
  textAction: { minHeight: layout.minControl.button, justifyContent: 'center', alignSelf: 'center', paddingHorizontal: spacing[3], borderRadius: 8 },
  textActionLabel: { ...typography.button, color: palette.white, textDecorationLine: 'underline' },
  onInk: { color: palette.white },
  dialogExport: { gap: spacing[3], alignItems: 'flex-start' },
});
