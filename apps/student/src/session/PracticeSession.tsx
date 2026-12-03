import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { documentTitle } from '../access/copy';
import { Button } from '../components/Button';
import { Dialog } from '../components/Dialog';
import { BodyText, moveFocus, StatusText, styles as pageStyles, type FocusTarget } from '../components/Page';
import { SessionHeader } from '../components/presentation/SessionHeader';
import { SessionTimer } from '../components/SessionTimer';
import type { TextFieldInput } from '../components/TextField';
import { useDocumentTitle } from '../components/useDocumentTitle';
import type { ScenarioId } from '../library/scenarios';
import type { VoicePort } from '../voice/port';
import type { Conversation } from './conversation';
import { sessionCopy as copy } from './copy';
import { SessionCard } from './SessionCard';
import type { StartRequest } from './startRequest';
import { TextSession } from './TextSession';
import { holdsConversation, outOfTime, useConversation, type ConversationController, type Stage } from './useConversation';
import { VoiceCheck } from './VoiceCheck';
import { VoiceSession } from './VoiceSession';

export const preparationFor = (scenario: ScenarioId) => ({ pathname: '/library/preparation', params: { scenario } }) as const;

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

  if (stage === 'check' && voice) {
    return (
      <VoiceCheck
        name={name}
        voice={voice}
        onBegin={() => setStage('voice')}
        onUseText={() => setStage('text')}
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
      onUseText={() => {
        // Out of voice at once, with no confirmation: whatever was being said is dropped, and a
        // turn already sent still lands in the conversation (R4).
        voice?.release();
        setContinuedFromVoice(true);
        setStage('text');
      }}
      onNewTextSession={() => {
        // A lost voice attempt starts again in text (REC-2).
        voice?.release();
        setContinuedFromVoice(false);
        setStage('text');
      }}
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
  const input = useRef<TextFieldInput>(null);
  const endButton = useRef<FocusTarget>(null);
  const startAgainButton = useRef<FocusTarget>(null);
  const endAgainButton = useRef<FocusTarget>(null);
  // Where focus goes back to when the end dialog is cancelled: the End session that opened it.
  const endOpener = useRef<FocusTarget>(null);

  useDocumentTitle(documentTitle(phase.name === 'ended' ? copy.documentTitle.ended : copy.documentTitle.active(name)));

  useEffect(() => moveFocus(heading.current), []);

  // Where focus goes when the screen changes state (ui.md, States).
  const shownPhase = phase.name;
  const lastPhase = useRef(shownPhase);
  useEffect(() => {
    const from = lastPhase.current;
    lastPhase.current = shownPhase;
    if (from === shownPhase) return;
    if (shownPhase === 'active' && from === 'starting') input.current?.focus();
    else if (shownPhase === 'turn-limit') focusWhenFree(() => moveFocus(endButton.current));
    else if (shownPhase === 'start-failed') moveFocus(Platform.OS === 'web' ? startAgainButton.current : cardHeading.current);
    else if (shownPhase === 'start-refused' || shownPhase === 'lost' || shownPhase === 'ended')
      focusWhenFree(() => moveFocus(cardHeading.current));
  }, [shownPhase, focusWhenFree]);

  // A failed end puts its Try again under the keyboard on the web; screen readers hear the alert.
  const endFailed = conversation.notice === 'end-failed';
  useEffect(() => {
    if (endFailed && Platform.OS === 'web') focusWhenFree(() => moveFocus(endAgainButton.current));
  }, [endFailed, focusWhenFree]);

  const askToEnd = (opener: RefObject<FocusTarget | null>) => {
    endOpener.current = opener.current;
    controller.endDialog.ask();
  };

  const ending = phase.name === 'ending';
  const showsEnd = holdsConversation(conversation) && !outOfTime(conversation);
  const header = (
    <SessionHeader
      title={name}
      subtitle={copy.subtitle}
      avatarTone={request.avatarTone}
      headingRef={heading}
      timer={
        holdsConversation(conversation) ? (
          <SessionTimer remainingSeconds={controller.remainingSeconds} holdAnnouncements={inVoice && speaking} />
        ) : undefined
      }
      endAction={
        showsEnd ? (
          <Button
            ref={endButton}
            tone="quiet"
            label={ending ? copy.end.busy : copy.end.label}
            busy={ending}
            announceLabel
            disabled={phase.name === 'sending'}
            onPress={() => askToEnd(endButton)}
          />
        ) : undefined
      }
    />
  );

  return (
    <SafeAreaView style={pageStyles.safeArea} edges={['top', 'left', 'right', 'bottom']}>
      <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {header}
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
                if (!fromFailure && stage === 'voice') props.onNewTextSession();
                controller.startAgain(fromFailure);
              }}
              onBackToLibrary={() => router.dismissTo('/library')}
              onBackToPreparation={props.onBackToPreparation}
            />
          </ScrollView>
        )}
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
        onClosed={controller.dialogClosed}
      >
        <BodyText>{inVoice ? copy.voice.confirmEndBody : copy.confirmEnd.body}</BodyText>
      </Dialog>
      <Dialog
        visible={controller.leaveDialog.open}
        title={copy.leave.title}
        confirmLabel={copy.leave.confirm}
        cancelLabel={copy.leave.cancel}
        onConfirm={controller.leaveDialog.leave}
        onCancel={controller.leaveDialog.stay}
        onClosed={controller.dialogClosed}
      >
        <BodyText>{copy.leave.body}</BodyText>
      </Dialog>
    </SafeAreaView>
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
    case 'ended': {
      const byTime = phase.endedBy === 'time_limit';
      const ended = byTime ? copy.ended.timeLimit : copy.ended.student;
      return (
        <SessionCard
          title={ended.title}
          level={2}
          body={[ended.body(name), copy.ended.unscored[phase.reason] ?? copy.ended.unscored.unknown]}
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

const styles = StyleSheet.create({
  fill: { flex: 1 },
  starting: { width: '100%', maxWidth: 680, alignSelf: 'center' },
});
