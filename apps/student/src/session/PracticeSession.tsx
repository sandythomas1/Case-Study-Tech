import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { AccessibilityInfo, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { documentTitle } from '../access/copy';
import { Banner } from '../components/Banner';
import { Button } from '../components/Button';
import { Dialog } from '../components/Dialog';
import { focusStyles } from '../components/foundation';
import { BodyText, moveFocus, StatusText, styles as pageStyles, type FocusTarget } from '../components/Page';
import { SessionHeader } from '../components/presentation/SessionHeader';
import { SessionTimer } from '../components/SessionTimer';
import type { TextFieldInput } from '../components/TextField';
import { useDocumentTitle } from '../components/useDocumentTitle';
import type { ScenarioId } from '../library/scenarios';
import { reportCopy } from '../report/copy';
import { reportDecisions } from '../report/decisions';
import { SupportResources } from '../report/ReportBody';
import { PendingView, RecoveryCard } from '../report/StateCards';
import { useUnloadGuard } from '../report/useUnloadGuard';
import { layout, useLayoutMode } from '../theme/layout';
import { spacing } from '../theme/spacing';
import type { VoicePort } from '../voice/port';
import { inFlight, type Conversation } from './conversation';
import { sessionCopy as copy } from './copy';
import type { EndReason } from './sessionApi';
import { SessionCard } from './SessionCard';
import type { StartRequest } from './startRequest';
import { TextSession } from './TextSession';
import { canTalk, holdsConversation, outOfTime, useConversation, type ConversationController, type Stage } from './useConversation';
import { VoiceCheck } from './VoiceCheck';
import { VoiceSession } from './VoiceSession';

export const preparationFor = (scenario: ScenarioId) => ({ pathname: '/library/preparation', params: { scenario } }) as const;

const conductWarningAnnouncement = `${copy.conductWarning.title} ${copy.conductWarning.body}`;

type PracticeSessionProps = {
  request: StartRequest;
  // The voice adapter, when the build has one and the student chose voice.
  voice: VoicePort | null;
};

// One practice session (#32, #43): the voice check, then the conversation by voice or in text. They
// are stages of one screen, not routes, so the start request stays in this screen's memory and the
// one conversation outlives a switch from voice to text (R4). The check starts nothing.
export function PracticeSession({ request, voice }: PracticeSessionProps) {
  const [stage, setStage] = useState<Stage>(request.format === 'voice' && voice ? 'check' : 'text');
  const [continuedFromVoice, setContinuedFromVoice] = useState(false);
  const controller = useConversation(request, stage);
  const router = useRouter();
  const name = request.clientName ?? copy.fallbackName;
  const backToPreparation = useCallback(() => router.dismissTo(preparationFor(request.scenarioId)), [router, request.scenarioId]);

  // Capture and playback stop when the page is put away, and when the screen goes.
  useEffect(() => {
    if (!voice) return;
    controller.onAbandon.current = () => voice.release();
    return () => voice.release();
  }, [voice, controller.onAbandon]);

  // The conversation screen turns the microphone off in text, or lets go of one the browser is still
  // asking about: nothing there would show it was on (issue 252).
  const moveToText = (fromVoice: boolean) => {
    setContinuedFromVoice(fromVoice);
    setStage('text');
  };

  if (stage === 'check' && voice) {
    return (
      <VoiceCheck
        name={name}
        voice={voice}
        onBegin={() => setStage('voice')}
        onUseText={() => moveToText(false)}
        onBackToPreparation={backToPreparation}
      />
    );
  }

  return (
    <ConversationScreen
      request={request}
      name={name}
      stage={stage}
      voice={voice}
      controller={controller}
      continuedFromVoice={continuedFromVoice}
      // Out of voice at once, with no confirmation: whatever was being said is dropped, and a turn
      // already sent still lands in the conversation (R4).
      onUseText={() => moveToText(true)}
      // A lost voice attempt starts again in text (REC-2).
      onNewTextSession={() => moveToText(false)}
      onBackToPreparation={backToPreparation}
    />
  );
}

type ConversationScreenProps = {
  request: StartRequest;
  name: string;
  stage: Stage;
  voice: VoicePort | null;
  controller: ConversationController;
  continuedFromVoice: boolean;
  onUseText(): void;
  onNewTextSession(): void;
  onBackToPreparation(): void;
};

// The session header, the voice or text body, the cards shown when no conversation is held, and the
// end and leave dialogs. Switching to text changes only the body: the header, its timer and End
// session stay where they are (R4).
function ConversationScreen(props: ConversationScreenProps) {
  const { request, name, stage, voice, controller, continuedFromVoice } = props;
  const router = useRouter();
  const { conversation, focusWhenFree } = controller;
  const { phase } = conversation;
  const inVoice = stage === 'voice' && voice !== null;
  // The client's voice is playing, so the timer holds its spoken warnings (D-16).
  const [speaking, setSpeaking] = useState(false);
  const heading = useRef<FocusTarget>(null);
  const cardHeading = useRef<FocusTarget>(null);
  const waitingHeading = useRef<FocusTarget>(null);
  const input = useRef<TextFieldInput>(null);
  const endButton = useRef<FocusTarget>(null);
  const startAgainButton = useRef<FocusTarget>(null);
  const endAgainButton = useRef<FocusTarget>(null);
  // Where focus goes back to when the end dialog is cancelled: the End session that opened it.
  const endOpener = useRef<FocusTarget>(null);

  const over = phase.name === 'ended' || phase.name === 'conduct-ended';
  // Ending covers the whole wait for the grader, which can take a minute or two (Issue 228).
  const ending = phase.name === 'ending';
  useDocumentTitle(documentTitle(ending ? reportCopy.W6 : over ? copy.documentTitle.ended : copy.documentTitle.active(name)));
  // Reloading would sign the student out and lose the report on its way, so the browser asks first.
  useUnloadGuard(ending);

  useEffect(() => moveFocus(heading.current), []);

  // Where focus goes when the screen changes state (ui.md, States).
  const shownPhase = phase.name;
  const lastPhase = useRef(shownPhase);
  useEffect(() => {
    const from = lastPhase.current;
    lastPhase.current = shownPhase;
    if (from === shownPhase) return;
    if (shownPhase === 'active' && from === 'starting') input.current?.focus();
    else if (shownPhase === 'ending') focusWhenFree(() => moveFocus(waitingHeading.current));
    else if (shownPhase === 'turn-limit') focusWhenFree(() => moveFocus(endButton.current));
    else if (shownPhase === 'start-failed') moveFocus(Platform.OS === 'web' ? startAgainButton.current : cardHeading.current);
    else if (shownPhase === 'start-refused' || shownPhase === 'lost' || shownPhase === 'ended' || shownPhase === 'conduct-ended')
      focusWhenFree(() => moveFocus(cardHeading.current));
  }, [shownPhase, focusWhenFree]);

  // The microphone and the speaker are used only while a voice conversation can go on. They stop in
  // text, at the message or time limit, behind the waiting screen and behind every card (it couldn't
  // start, was lost, or the safeguards ended it, #33). Running after the voice body has gone, this also
  // ends a listen that began as the student left it.
  const silent = !inVoice || !canTalk(conversation);
  useEffect(() => {
    if (silent) voice?.release();
  }, [silent, voice]);

  // "Time is up" is said here, once, and never by the timer: the timer goes with the wait, and comes
  // back at 00:00 if the end fails (issue 253). iOS and Android are told as it happens.
  const byTime = outOfTime(conversation);
  useEffect(() => {
    if (!byTime || Platform.OS === 'web') return;
    AccessibilityInfo.announceForAccessibilityWithOptions(copy.timeUp, { queue: false, priority: 'high' });
  }, [byTime]);

  // The web has two live regions. While a last turn is in flight, one says the time is up at once.
  // Otherwise the wait begins at once and moves focus, which can cut speech off, so the other says it
  // after that, before the words about the wait. With a dialog open, focus moves only once it closes.
  // Not again if an earlier wait whose end failed said it.
  const lastTurn = byTime && inFlight(conversation);
  const timeUpHeard = useRef(false);
  const [waitingWords, setWaitingWords] = useState('');
  useEffect(() => {
    if (ending) setWaitingWords(byTime && !timeUpHeard.current ? `${copy.timeUp} ${reportCopy.W10}` : reportCopy.W10);
    else setWaitingWords('');
    if (!byTime) timeUpHeard.current = false;
    else if (ending || lastTurn) timeUpHeard.current = true;
  }, [ending, byTime, lastTurn]);

  // The conduct warning strip is an alert, which the web reads out as it appears. A native live
  // region is not read when it mounts, so iOS and Android are told once, when the warning first
  // shows, after the client's reply. A switch to text or a re-render doesn't say it again (#33).
  const warned = holdsConversation(conversation) && conversation.warned;
  const toldWarning = useRef(warned);
  useEffect(() => {
    const told = toldWarning.current;
    toldWarning.current = warned;
    if (!warned || told || Platform.OS === 'web') return;
    AccessibilityInfo.announceForAccessibilityWithOptions(conductWarningAnnouncement, { queue: true });
  }, [warned]);

  // A failed end moves focus to its Try again, because the waiting heading that had it is gone. The
  // web reads the alert out as it appears; iOS and Android don't, so they are told (see above).
  const endFailed = conversation.notice === 'end-failed';
  useEffect(() => {
    if (!endFailed) return;
    focusWhenFree(() => moveFocus(endAgainButton.current));
    if (Platform.OS !== 'web')
      AccessibilityInfo.announceForAccessibilityWithOptions(`${copy.endFailed.title} ${copy.endFailed.body}`, { queue: true });
  }, [endFailed, focusWhenFree]);

  const askToEnd = (opener: RefObject<FocusTarget | null>) => {
    endOpener.current = opener.current;
    controller.endDialog.ask();
  };

  // What the student would lose by leaving changes once the session is over, so the question does too.
  // It keeps its words while it closes: on the web it fades, and the session may have moved on.
  const leaveWords = useRef<{ title: string; body: string; confirm: string; cancel: string }>(copy.leave);
  if (controller.leaveDialog.open) leaveWords.current = ending ? copy.leaveWaiting : copy.leave;
  const leave = leaveWords.current;
  const stay = () => {
    controller.leaveDialog.stay();
    if (ending) focusWhenFree(() => moveFocus(waitingHeading.current));
  };

  const mode = useLayoutMode();
  const showsEnd = holdsConversation(conversation) && !outOfTime(conversation);
  const header = (
    <SessionHeader
      title={name}
      subtitle={copy.subtitle}
      avatarTone={request.avatarTone}
      headingRef={heading}
      timer={
        // Gone while waiting, not only hidden: on iOS and Android it would still say its warnings.
        holdsConversation(conversation) && !ending ? (
          <SessionTimer remainingSeconds={controller.remainingSeconds} holdAnnouncements={inVoice && speaking} />
        ) : undefined
      }
      endAction={
        showsEnd ? (
          <Button
            ref={endButton}
            tone="quiet"
            label={copy.end.label}
            disabled={phase.name === 'sending'}
            onPress={() => askToEnd(endButton)}
          />
        ) : undefined
      }
    />
  );

  return (
    <SafeAreaView role="main" style={pageStyles.safeArea} edges={['top', 'left', 'right', 'bottom']}>
      <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {Platform.OS === 'web' ? (
          // A live region is read only when its text changes, so these are here from the start (D-15).
          <>
            <Text testID="time-up-announcer" accessibilityLiveRegion="assertive" style={styles.visuallyHidden}>
              {lastTurn ? copy.timeUp : ''}
            </Text>
            <Text testID="waiting-announcer" accessibilityLiveRegion="polite" style={styles.visuallyHidden}>
              {waitingWords}
            </Text>
          </>
        ) : null}
        {ending ? <Waiting crisis={request.scenarioId === 'crisis_risk'} headingRef={waitingHeading} /> : null}
        {/* Kept, out of sight, while the session ends: a failed end brings it back as it was. */}
        <View testID="session-body" style={[styles.fill, ending && styles.hidden]}>
          <ScrollsWhenShort>
            {header}
            {warned ? (
              // Above the voice or text body, so a switch to text keeps it without saying it again.
              <View testID="conduct-warning" style={[styles.warning, mode === 'wide' && styles.warningWide]}>
                <Banner tone="warning" title={copy.conductWarning.title}>{copy.conductWarning.body}</Banner>
              </View>
            ) : null}
            {holdsConversation(conversation) ? (
              inVoice ? (
                <VoiceSession
                  request={request}
                  name={name}
                  voice={voice}
                  controller={controller}
                  paused={controller.endDialog.open || controller.leaveDialog.open}
                  endAgainButton={endAgainButton}
                  onSpeakingChange={setSpeaking}
                  onEnd={(opener) => askToEnd(opener)}
                  onUseText={props.onUseText}
                />
              ) : (
                <TextSession
                  controller={controller}
                  name={name}
                  input={input}
                  endAgainButton={endAgainButton}
                  continuedFromVoice={continuedFromVoice}
                />
              )
            ) : (
              <ScrollView contentContainerStyle={pageStyles.scroll}>
                <Outside
                  conversation={conversation}
                  name={name}
                  retryingStart={controller.retryingStart}
                  failedStarts={controller.failedStarts}
                  cardHeading={cardHeading}
                  startAgainButton={startAgainButton}
                  onStartAgain={(fromFailure) => {
                    if (!fromFailure) props.onNewTextSession();
                    controller.startAgain(fromFailure);
                  }}
                  onBackToLibrary={() => router.dismissTo('/library')}
                  onBackToPreparation={props.onBackToPreparation}
                />
              </ScrollView>
            )}
          </ScrollsWhenShort>
        </View>
      </KeyboardAvoidingView>
      <Dialog
        visible={controller.endDialog.open}
        title={copy.confirmEnd.title}
        confirmLabel={copy.confirmEnd.confirm}
        cancelLabel={copy.confirmEnd.cancel}
        onConfirm={() => {
          // Capture and playback stop before the session ends.
          if (inVoice) voice.release();
          controller.endDialog.confirm();
        }}
        onCancel={controller.endDialog.cancel}
        returnFocusTo={endOpener}
        onClosed={controller.endDialog.closed}
      >
        <BodyText>{inVoice ? copy.voice.confirmEndBody : copy.confirmEnd.body}</BodyText>
      </Dialog>
      <Dialog
        visible={controller.leaveDialog.open}
        title={leave.title}
        confirmLabel={leave.confirm}
        cancelLabel={leave.cancel}
        onConfirm={controller.leaveDialog.leave}
        onCancel={stay}
        onClosed={controller.leaveDialog.closed}
      >
        <BodyText>{leave.body}</BodyText>
      </Dialog>
    </SafeAreaView>
  );
}

// At 400% zoom the waiting screen doesn't fit, and it holds no control a keyboard could reach to scroll
// it, so on the web the area itself takes focus (WCAG 2.1.1, #45). React Native's ScrollView props omit
// tabIndex, but the web build passes it through.
const waitingScrollsByKeyboard: object = Platform.OS === 'web' ? { tabIndex: 0, role: 'region', 'aria-label': reportCopy.W6 } : {};

// The whole screen while the session is graded (Figma state 18, Issue 228): no header, timer or
// actions. A crisis attempt keeps the 988 resources, as the report's own waiting state does.
function Waiting({ crisis, headingRef }: { crisis: boolean; headingRef: RefObject<FocusTarget | null> }) {
  const [focused, setFocused] = useState(false);
  return (
    <ScrollView
      testID="session-waiting"
      {...waitingScrollsByKeyboard}
      // The heading inside takes focus first, and its focus event arrives here too: no ring for that.
      onFocus={(event) => setFocused(event.target === event.currentTarget)}
      onBlur={() => setFocused(false)}
      style={focused && focusStyles.insetRing}
      contentContainerStyle={pageStyles.scroll}
    >
      <View style={styles.waiting}>
        <PendingView headingRef={headingRef} />
        {crisis && reportDecisions.crisisResourcesOnCards ? <SupportResources /> : null}
      </View>
    </ScrollView>
  );
}

// On the web the whole screen scrolls when the header, the conversation and the message box don't
// fit, as at 400% zoom (320 x 256 CSS px), so nothing is cut off and the conversation keeps its
// minimum height (WCAG 1.4.10, #45). When they fit, it fills the screen exactly as before. Phones keep
// the fixed layout: keyboard avoidance there needs the message box pinned above the keyboard.
function ScrollsWhenShort({ children }: { children: ReactNode }) {
  if (Platform.OS !== 'web') return children;
  return (
    <ScrollView style={styles.fill} contentContainerStyle={styles.screen}>
      {children}
    </ScrollView>
  );
}

type OutsideProps = {
  conversation: Conversation;
  name: string;
  retryingStart: boolean;
  failedStarts: number;
  cardHeading: RefObject<FocusTarget | null>;
  startAgainButton: RefObject<FocusTarget | null>;
  onStartAgain(fromFailure: boolean): void;
  onBackToLibrary(): void;
  onBackToPreparation(): void;
};

// Everything shown when no conversation is held: starting, a refused or failed start, the lost
// attempt and the ended session. None of it shows a score, a rating or a hint (SES-7).
function Outside(props: OutsideProps) {
  const { conversation, name, retryingStart, failedStarts, cardHeading, startAgainButton } = props;
  const { phase } = conversation;

  if (phase.name === 'start-failed' || (phase.name === 'starting' && retryingStart)) {
    return (
      <SessionCard
        key={failedStarts}
        title={copy.startFailed.title}
        level={2}
        body={[copy.startFailed.body]}
        alert
        headingRef={cardHeading}
      >
        <Button
          ref={startAgainButton}
          label={retryingStart ? copy.startFailed.busy : copy.startFailed.action}
          busy={retryingStart}
          announceLabel
          onPress={() => props.onStartAgain(true)}
        />
        <Button tone="quiet" label={copy.backToPreparation} onPress={props.onBackToPreparation} />
      </SessionCard>
    );
  }
  switch (phase.name) {
    case 'starting':
      return (
        <View style={styles.starting}>
          <StatusText announcement={copy.starting(name)}>{copy.starting(name)}</StatusText>
        </View>
      );
    case 'start-refused':
      return phase.reason === 'unavailable' ? (
        <SessionCard title={copy.unavailable.title} level={2} body={[copy.unavailable.body]} headingRef={cardHeading}>
          <Button label={copy.backToLibrary} onPress={props.onBackToLibrary} />
        </SessionCard>
      ) : (
        <SessionCard title={copy.optIn.title} level={2} body={[copy.optIn.body]} headingRef={cardHeading}>
          <Button label={copy.backToPreparation} onPress={props.onBackToPreparation} />
        </SessionCard>
      );
    case 'lost':
      return (
        <SessionCard
          eyebrow={copy.lost.eyebrow}
          title={copy.lost.title}
          level={2}
          body={[copy.lost.body]}
          tone="amber"
          headingRef={cardHeading}
        >
          <Button label={copy.lost.restart} onPress={() => props.onStartAgain(false)} />
          <Button tone="quiet" label={copy.backToLibrary} onPress={props.onBackToLibrary} />
        </SessionCard>
      );
    case 'conduct-ended':
      // No End session, no timer and nothing to grade: the only way on is back to the library (D-5).
      return (
        <RecoveryCard
          testID="conduct-ended"
          eyebrow={copy.conductEnded.eyebrow}
          title={copy.conductEnded.title}
          body={[copy.conductEnded.body]}
          tone="rose"
          level={2}
          actions={[{ key: 'library', label: copy.conductEnded.action, onPress: props.onBackToLibrary }]}
          headingRef={cardHeading}
        />
      );
    case 'ended': {
      const byTime = phase.endedBy === 'time_limit';
      const ended = byTime ? copy.ended.timeLimit : copy.ended.student;
      return (
        <SessionCard
          title={ended.title}
          level={2}
          body={[ended.body(name), unscoredSentence(phase.reason)]}
          headingRef={cardHeading}
        >
          <Button label={copy.backToLibrary} onPress={props.onBackToLibrary} />
          <Button tone="quiet" label={copy.ended.again} onPress={props.onBackToPreparation} />
        </SessionCard>
      );
    }
    default:
      // The sign-in or access screens are taking over.
      return null;
  }
}

// Why the ended session wasn't scored, in existing words only: a session that had already ended
// can't be scored, so it says so as not_gradable does (#68).
function unscoredSentence(reason: EndReason): string {
  const shown = reason === 'already_ended' ? 'not_gradable' : reason;
  return shown === 'grading_failed' ? copy.ended.unscored.unknown : (copy.ended.unscored[shown] ?? copy.ended.unscored.unknown);
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  hidden: { display: 'none' },
  visuallyHidden: { position: 'absolute', width: 1, height: 1, margin: -1, overflow: 'hidden', opacity: 0 },
  waiting: { flexGrow: 1, justifyContent: 'center', width: '100%', maxWidth: layout.pageMaxWidth, alignSelf: 'center', gap: spacing[6] },
  screen: { flexGrow: 1 },
  starting: { width: '100%', maxWidth: 680, alignSelf: 'center' },
  warning: { width: '100%', maxWidth: 820, alignSelf: 'center', paddingHorizontal: spacing[4], paddingTop: spacing[3] },
  // Flush with the 820 px conversation card on wide screens (web-17).
  warningWide: { paddingHorizontal: 0 },
});
