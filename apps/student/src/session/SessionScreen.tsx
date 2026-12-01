import { useNavigation, usePreventRemove, useRouter, type NavigationAction } from 'expo-router';
import { useCallback, useEffect, useReducer, useRef, useState, type RefObject } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { documentTitle } from '../access/copy';
import { session } from '../auth/runtime';
import { Banner } from '../components/Banner';
import { Button } from '../components/Button';
import { Dialog } from '../components/Dialog';
import { BodyText, moveFocus, StatusText, styles as pageStyles, type FocusTarget } from '../components/Page';
import { SessionHeader } from '../components/presentation/SessionHeader';
import { SessionTimer } from '../components/SessionTimer';
import type { TextFieldInput } from '../components/TextField';
import { useDocumentTitle } from '../components/useDocumentTitle';
import type { ScenarioId } from '../library/scenarios';
import { useConnectivity } from '../preparation/connectivity';
import { palette } from '../theme/palette';
import { useLayoutMode } from '../theme/layout';
import { radii } from '../theme/radii';
import { spacing } from '../theme/spacing';
import { typography } from '../theme/typography';
import { Composer } from './Composer';
import {
  canEdit,
  canSend,
  conversationReducer,
  initialConversation,
  mustEndNow,
  prepareMessage,
  remainingMsAt,
  type Conversation,
  type Phase,
} from './conversation';
import { sessionCopy as copy } from './copy';
import { SessionCard } from './SessionCard';
import { endSession, sendTurn, startSession } from './sessionApi';
import type { StartRequest } from './startRequest';
import { Thread } from './Thread';
import { useAppAway } from './useAppAway';
import { useNow } from './useNow';
import { usePageHide } from './usePageHide';

type SessionScreenProps = {
  // What the preparation screen handed over, read once when the route opened. Undefined after a
  // reload or a deep link, which can't pick a conversation up again (R5, R7).
  request: StartRequest | undefined;
};

// The text practice session (#32, Fig. 5, ui.md). The conversation and its signed state live only
// in this screen's memory: nothing said here reaches storage, the URL, logs or analytics (R5, DAT-1),
// and nothing here uses audio or the microphone (R9).
export function SessionScreen({ request }: SessionScreenProps) {
  if (!request) return <NoSession />;
  if (request.format === 'voice') return <VoiceNotYet scenarioId={request.scenarioId} />;
  return <TextSession request={request} />;
}

// A whole-screen message with one way out: no start was handed over, or voice was chosen.
function Message({ title, body, action }: { title: string; body: string; action: { label: string; onPress(): void } }) {
  const heading = useRef<FocusTarget>(null);
  useDocumentTitle(documentTitle(title));
  useEffect(() => moveFocus(heading.current), []);
  return (
    <SafeAreaView style={pageStyles.safeArea} edges={['top', 'left', 'right', 'bottom']}>
      <ScrollView contentContainerStyle={pageStyles.scroll}>
        <SessionCard title={title} level={1} body={[body]} headingRef={heading}>
          <Button label={action.label} onPress={action.onPress} />
        </SessionCard>
      </ScrollView>
    </SafeAreaView>
  );
}

function NoSession() {
  const router = useRouter();
  return (
    <Message
      title={copy.noSession.title}
      body={copy.noSession.body}
      action={{ label: copy.backToLibrary, onPress: () => router.dismissTo('/library') }}
    />
  );
}

function VoiceNotYet({ scenarioId }: { scenarioId: ScenarioId }) {
  const router = useRouter();
  return (
    <Message
      title={copy.voice.title}
      body={copy.voice.body}
      action={{ label: copy.backToPreparation, onPress: () => router.dismissTo(preparationFor(scenarioId)) }}
    />
  );
}

const preparationFor = (scenario: ScenarioId) => ({ pathname: '/library/preparation', params: { scenario } }) as const;

const named = (conversation: Conversation, ...names: Phase['name'][]) => names.includes(conversation.phase.name);

// The conversation is held, so leaving would drop it: the leave dialog guards it.
const holdsConversation = (conversation: Conversation) =>
  named(conversation, 'active', 'sending', 'retry', 'turn-limit', 'time-up', 'ending');

// The time ran out, so the clock shows 00:00 until the ended card replaces it.
const outOfTime = (conversation: Conversation) =>
  named(conversation, 'time-up') || (conversation.phase.name === 'ending' && conversation.phase.resume === 'time-up');

// The clock counts down in these. Starting has no clock yet, and the end replaces it.
const counting = (conversation: Conversation) => holdsConversation(conversation) && !outOfTime(conversation);

function TextSession({ request }: { request: StartRequest }) {
  const { scenarioId, optedIn } = request;
  const name = request.clientName ?? copy.fallbackName;
  const router = useRouter();
  const navigation = useNavigation();
  const mode = useLayoutMode();
  const { online } = useConnectivity();
  const [conversation, dispatch] = useReducer(conversationReducer, initialConversation);
  // A start retried from the failure card keeps that card up, with its button busy, until it settles.
  const [retryingStart, setRetryingStart] = useState(false);
  // Changes with each failed start, so the failure is read out again.
  const [failedStarts, setFailedStarts] = useState(0);
  const [confirmingEnd, setConfirmingEnd] = useState(false);
  const [blockedLeave, setBlockedLeave] = useState<NavigationAction>();
  const [leaving, setLeaving] = useState(false);
  const mounted = useRef(false);
  const startedOnce = useRef(false);
  const heading = useRef<FocusTarget>(null);
  const cardHeading = useRef<FocusTarget>(null);
  const input = useRef<TextFieldInput>(null);
  const endButton = useRef<FocusTarget>(null);
  const startAgainButton = useRef<FocusTarget>(null);
  const endAgainButton = useRef<FocusTarget>(null);
  // While a dialog is open or still closing, focus moves wait for it to close (on web, React Native
  // Web's focus trap would pull them back and its close would undo them).
  const dialogOpen = useRef(false);
  const pendingFocus = useRef<() => void>(undefined);
  const focusWhenFree = useCallback((move: () => void) => {
    if (dialogOpen.current) pendingFocus.current = move;
    else move();
  }, []);
  const dialogClosed = useCallback(() => {
    dialogOpen.current = false;
    const move = pendingFocus.current;
    pendingFocus.current = undefined;
    move?.();
  }, []);
  const { phase } = conversation;

  // While the app is out of sight, the conversation is covered (see PrivacyCover).
  const away = useAppAway();

  const now = useNow(counting(conversation));
  const remainingMs = remainingMsAt(conversation, now);
  const remainingSeconds = outOfTime(conversation) ? 0 : Math.ceil((remainingMs ?? 0) / 1000);

  useDocumentTitle(documentTitle(phase.name === 'ended' ? copy.documentTitle.ended : copy.documentTitle.active(name)));

  // Results that arrive after the student has left are dropped with the screen.
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const begin = useCallback(async () => {
    const result = await startSession(session, { scenarioId, optedIn });
    if (!mounted.current) return;
    if (result.kind === 'failed') setFailedStarts((count) => count + 1);
    setRetryingStart(false);
    dispatch({ type: 'start-result', result, at: Date.now() });
  }, [scenarioId, optedIn]);

  // One start per visit, even when development mode runs effects twice.
  useEffect(() => {
    moveFocus(heading.current);
    if (startedOnce.current) return;
    startedOnce.current = true;
    void begin();
  }, [begin]);

  function startAgain(fromFailure: boolean) {
    setRetryingStart(fromFailure);
    dispatch({ type: 'start' });
    void begin();
  }

  function send() {
    const text = prepareMessage(conversation.draft);
    const token = conversation.token;
    if (!canSend(conversation) || text === undefined || token === undefined) return;
    // Focus stays in the box while the client replies, wherever Send was pressed.
    input.current?.focus();
    dispatch({ type: 'send' });
    void sendTurn(session, token, text).then((result) => {
      if (mounted.current) dispatch({ type: 'turn-result', result, at: Date.now() });
    });
  }

  const finish = useCallback(() => {
    const token = conversation.token;
    if (token === undefined) return;
    dispatch({ type: 'end' });
    void endSession(session, token).then((result) => {
      if (mounted.current) dispatch({ type: 'end-result', result });
    });
  }, [conversation.token]);

  // The time ran out on this device: close the box and any end dialog. The server agrees, since it
  // set the time.
  const timeIsUp = remainingMs === 0 && named(conversation, 'active', 'sending', 'retry', 'turn-limit');
  useEffect(() => {
    if (!timeIsUp) return;
    setConfirmingEnd(false);
    dispatch({ type: 'time-up' });
  }, [timeIsUp]);

  // At the time limit the app ends the session itself, once no turn is in flight.
  const endNow = mustEndNow(conversation);
  useEffect(() => {
    if (endNow) finish();
  }, [endNow, finish]);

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

  // Back, a swipe or the Android back button while a conversation is held asks first (R5). Signing
  // out or losing access still leaves at once.
  usePreventRemove(holdsConversation(conversation) && !leaving, ({ data }) => {
    dialogOpen.current = true;
    setBlockedLeave(data.action);
  });
  useEffect(() => {
    if (leaving && blockedLeave) navigation.dispatch(blockedLeave);
  }, [leaving, blockedLeave, navigation]);

  // On the web, leaving the page for another site drops the conversation and its state first, so a
  // page the browser keeps for Back holds none of it (DAT-1). Coming back shows the lost card.
  usePageHide(() => {
    setConfirmingEnd(false);
    setBlockedLeave(undefined);
    dispatch({ type: 'abandon' });
  });

  const backToLibrary = () => router.dismissTo('/library');
  const backToPreparation = () => router.dismissTo(preparationFor(scenarioId));

  const ending = phase.name === 'ending';
  const showsEnd = holdsConversation(conversation) && !outOfTime(conversation);
  const header = (
    <SessionHeader
      title={name}
      subtitle={copy.subtitle}
      avatarTone={request.avatarTone}
      headingRef={heading}
      timer={holdsConversation(conversation) ? <SessionTimer remainingSeconds={remainingSeconds} /> : undefined}
      endAction={
        showsEnd ? (
          <Button
            ref={endButton}
            tone="quiet"
            label={ending ? copy.end.busy : copy.end.label}
            busy={ending}
            announceLabel
            disabled={phase.name === 'sending'}
            onPress={() => {
              dialogOpen.current = true;
              setConfirmingEnd(true);
            }}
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
          <View style={[styles.conversation, mode === 'wide' && styles.conversationWide]}>
            <Thread
              clientName={name}
              turns={conversation.turns}
              pending={conversation.pending !== undefined && phase.name !== 'retry' ? conversation.pending : undefined}
              replying={phase.name === 'sending'}
              afterLostAttempt={conversation.afterLostAttempt}
            />
            <View style={styles.bottom}>
              {online === false ? (
                <Banner tone="warning" title={copy.offline.title}>{copy.offline.body}</Banner>
              ) : null}
              {phase.name === 'retry' ? (
                <View style={styles.problem}>
                  <Banner tone="error" title={copy.turnFailed.title}>{copy.turnFailed.body}</Banner>
                  <Button tone="quiet" label={copy.turnFailed.action} disabled={!canSend(conversation)} onPress={send} />
                </View>
              ) : null}
              {endFailed ? (
                <View style={styles.problem}>
                  <Banner tone="error" title={copy.endFailed.title}>{copy.endFailed.body}</Banner>
                  <Button ref={endAgainButton} tone="quiet" label={copy.endFailed.action} onPress={finish} />
                </View>
              ) : null}
              <ComposerArea
                conversation={conversation}
                name={name}
                online={online !== false}
                input={input}
                onDraft={(text) => dispatch({ type: 'draft', text })}
                onSend={send}
              />
            </View>
            {away ? <PrivacyCover /> : null}
          </View>
        ) : (
          <ScrollView contentContainerStyle={pageStyles.scroll}>
            <Outside
              conversation={conversation}
              name={name}
              retryingStart={retryingStart}
              failedStarts={failedStarts}
              cardHeading={cardHeading}
              startAgainButton={startAgainButton}
              onStartAgain={startAgain}
              onBackToLibrary={backToLibrary}
              onBackToPreparation={backToPreparation}
            />
          </ScrollView>
        )}
      </KeyboardAvoidingView>
      <Dialog
        visible={confirmingEnd}
        title={copy.confirmEnd.title}
        confirmLabel={copy.confirmEnd.confirm}
        cancelLabel={copy.confirmEnd.cancel}
        onConfirm={() => {
          setConfirmingEnd(false);
          finish();
        }}
        onCancel={() => setConfirmingEnd(false)}
        returnFocusTo={endButton}
        onClosed={dialogClosed}
      >
        <BodyText>{copy.confirmEnd.body}</BodyText>
      </Dialog>
      <Dialog
        visible={blockedLeave !== undefined && !leaving}
        title={copy.leave.title}
        confirmLabel={copy.leave.confirm}
        cancelLabel={copy.leave.cancel}
        onConfirm={() => setLeaving(true)}
        onCancel={() => setBlockedLeave(undefined)}
        onClosed={dialogClosed}
      >
        <BodyText>{copy.leave.body}</BodyText>
      </Dialog>
    </SafeAreaView>
  );
}

// Covers the thread and the message box while the app is out of sight, so the picture iOS and
// Android keep for the app switcher shows no conversation (DAT-1). It is only on screen while the app
// is out of sight, so it is kept from screen readers rather than moving their focus.
function PrivacyCover() {
  return (
    <View
      testID="privacy-cover"
      style={styles.cover}
      aria-hidden
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    >
      <Text style={styles.coverTitle}>{copy.hidden.title}</Text>
      <Text style={styles.coverBody}>{copy.hidden.body}</Text>
    </View>
  );
}

type ComposerAreaProps = {
  conversation: Conversation;
  name: string;
  online: boolean;
  input: RefObject<TextFieldInput | null>;
  onDraft(text: string): void;
  onSend(): void;
};

// The message box, or what replaces it once no more messages can be sent.
function ComposerArea({ conversation, name, online, input, onDraft, onSend }: ComposerAreaProps) {
  const { phase } = conversation;
  if (outOfTime(conversation)) return <Text style={styles.closed}>{copy.timeUpClosed}</Text>;
  if (phase.name === 'turn-limit' || (phase.name === 'ending' && phase.resume === 'turn-limit'))
    return <Banner tone="warning" title={copy.turnLimit.title}>{copy.turnLimit.body}</Banner>;
  const sending = phase.name === 'sending';
  return (
    <Composer
      clientName={name}
      value={sending ? '' : conversation.draft}
      editable={canEdit(conversation)}
      sending={sending}
      sendable={online && canSend(conversation)}
      rejected={conversation.notice === 'not-sent'}
      onChange={onDraft}
      onSend={onSend}
      inputRef={input}
    />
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
  conversation: { flex: 1, width: '100%' },
  // A centred card on wide screens (web-17).
  conversationWide: {
    maxWidth: 820,
    alignSelf: 'center',
    marginVertical: spacing[6],
    backgroundColor: palette.white,
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: radii.card,
    overflow: 'hidden',
  },
  bottom: {
    gap: spacing[3],
    padding: spacing[4],
    borderTopWidth: 1,
    borderTopColor: palette.border,
    backgroundColor: palette.white,
  },
  problem: { gap: spacing[2], alignItems: 'flex-start' },
  cover: {
    ...StyleSheet.absoluteFill,
    zIndex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    padding: 24,
    backgroundColor: palette.ivory,
  },
  coverTitle: { ...typography.label, color: palette.ink, textAlign: 'center' },
  coverBody: { ...typography.body, color: palette.ink, textAlign: 'center' },
  closed: { ...typography.label, color: palette.ink },
  starting: { width: '100%', maxWidth: 680, alignSelf: 'center' },
});
