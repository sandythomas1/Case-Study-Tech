import { useNavigation, usePreventRemove, useRouter, type NavigationAction } from 'expo-router';
import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
import { session } from '../auth/runtime';
import { clearReport, handReport } from '../report/handoff';
import type { VoicePort, VoiceTurnResult } from '../voice/port';
import {
  canEnd,
  canSend,
  conversationReducer,
  initialConversation,
  mustEndNow,
  prepareMessage,
  remainingMsAt,
  type Conversation,
  type Phase,
} from './conversation';
import { endSession, sendTurn, startSession } from './sessionApi';
import type { StartRequest } from './startRequest';
import { useAppAway } from './useAppAway';
import { useNow } from './useNow';
import { usePageHide } from './usePageHide';

// Where the practice screen is: the voice check (#43), or the conversation by voice or in text.
export type Stage = 'check' | 'voice' | 'text';

const named = (conversation: Conversation, ...names: Phase['name'][]) => names.includes(conversation.phase.name);

// The conversation is held, so leaving would drop it: the leave dialog guards it.
export const holdsConversation = (conversation: Conversation) =>
  named(conversation, 'active', 'sending', 'retry', 'turn-limit', 'time-up', 'ending');

// The conversation is starting, or the student can still take a turn or is waiting on one.
export const canTalk = (conversation: Conversation) => named(conversation, 'starting', 'active', 'sending', 'retry');

// The time ran out, so the clock shows 00:00 until the ended card replaces it.
export const outOfTime = (conversation: Conversation) =>
  named(conversation, 'time-up') || (conversation.phase.name === 'ending' && conversation.phase.resume === 'time-up');

// The clock counts down in these. Starting has no clock yet, and the end replaces it.
const counting = (conversation: Conversation) => holdsConversation(conversation) && !outOfTime(conversation);

// What happened to a spoken turn, for the voice view: the result, unless it was stopped before
// anything was sent.
export type VoiceTurnOutcome = Exclude<VoiceTurnResult, { kind: 'cancelled' }>;

// One practice conversation (#32, #43): the started session, its turns, its signed state, its timer,
// its end and the guards around it. The voice and text views are two renderings of it, so switching
// from voice to text keeps every turn (R4). Everything stays in this hook's memory: nothing said
// reaches storage, the URL, logs or analytics (R5, DAT-1).
export function useConversation(request: StartRequest, stage: Stage) {
  const { scenarioId, optedIn, scenarioTitle, clientName } = request;
  const navigation = useNavigation();
  const router = useRouter();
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
  // Set as the time runs out, in step with the reducer, so a turn still on its way knows it is late.
  const timeRanOut = useRef(false);
  // While a dialog is open or still closing, focus moves wait for it to close (on web, React Native
  // Web's focus trap would pull them back and its close would undo them). Both dialogs can be up at
  // once, so each is counted until it has closed.
  const dialogsUp = useRef(new Set<'end' | 'leave'>());
  const pendingFocus = useRef<() => void>(undefined);
  const focusWhenFree = useCallback((move: () => void) => {
    if (dialogsUp.current.size > 0) pendingFocus.current = move;
    else move();
  }, []);
  const dialogClosed = useCallback((dialog: 'end' | 'leave') => {
    dialogsUp.current.delete(dialog);
    if (dialogsUp.current.size > 0) return;
    const move = pendingFocus.current;
    pendingFocus.current = undefined;
    move?.();
  }, []);

  // While the app is out of sight, the conversation is covered (see PrivacyCover).
  const away = useAppAway();

  const now = useNow(counting(conversation));
  const remainingMs = remainingMsAt(conversation, now);
  const remainingSeconds = outOfTime(conversation) ? 0 : Math.ceil((remainingMs ?? 0) / 1000);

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

  // One start per visit, even when development mode runs effects twice. The voice check starts
  // nothing: the session starts when the student leaves it.
  const checking = stage === 'check';
  useEffect(() => {
    if (checking || startedOnce.current) return;
    startedOnce.current = true;
    void begin();
  }, [begin, checking]);

  const startAgain = useCallback(
    (fromFailure: boolean) => {
      setRetryingStart(fromFailure);
      timeRanOut.current = false;
      dispatch({ type: 'start' });
      void begin();
    },
    [begin],
  );

  const setDraft = useCallback((text: string) => dispatch({ type: 'draft', text }), []);

  // Sends the typed message. False when there is nothing to send.
  function sendText(): boolean {
    const text = prepareMessage(conversation.draft);
    const token = conversation.token;
    if (!canSend(conversation) || text === undefined || token === undefined) return false;
    dispatch({ type: 'send' });
    void sendTurn(session, token, text).then((result) => {
      if (mounted.current) dispatch({ type: 'turn-result', result, at: Date.now() });
    });
    return true;
  }

  // Listens for one spoken turn through `voice` and sends it. The result is kept here, not in the
  // voice view, so a reply that lands after a switch to text still joins the conversation (R4).
  // `onOutcome` hears the result first, in the same update, so the view never shows a moment
  // between the reply arriving and the reply playing. It hears nothing once the time is up, because a
  // reply that lands after that is never shown or played (issue 255).
  const token = conversation.token;
  const takeVoiceTurn = useCallback(
    async (voice: VoicePort, signal: AbortSignal, onOutcome: (outcome: VoiceTurnOutcome) => void) => {
      if (token === undefined) return;
      const tell = (outcome: VoiceTurnOutcome) => {
        if (!timeRanOut.current) onOutcome(outcome);
      };
      let sent = false;
      let result: VoiceTurnResult;
      try {
        result = await voice.takeTurn(token, {
          signal,
          onSent: () => {
            sent = true;
            if (mounted.current) dispatch({ type: 'voice-sent' });
          },
        });
      } catch {
        if (!mounted.current) return;
        if (sent || !signal.aborted) {
          dispatch({ type: 'voice-interrupted' });
          tell({ kind: 'interrupted' });
        }
        return;
      }
      if (!mounted.current) return;
      if (result.kind === 'cancelled') {
        if (sent) dispatch({ type: 'voice-interrupted' });
        return;
      }
      tell(result);
      if (result.kind === 'interrupted') {
        dispatch({ type: 'voice-interrupted' });
        return;
      }
      if (result.kind === 'reply') {
        const { heard, reply, state, remainingMs: left, warning } = result;
        dispatch({ type: 'turn-result', heard, result: { kind: 'reply', reply, state, remainingMs: left, warning }, at: Date.now() });
      } else dispatch({ type: 'turn-result', result, at: Date.now() });
    },
    [token],
  );

  // Ends the session once: never while a turn is on its way (R9), and never again on its own.
  const endable = canEnd(conversation);
  const finish = useCallback(() => {
    const held = conversation.token;
    if (held === undefined || !endable) return;
    dispatch({ type: 'end' });
    void endSession(session, held).then((result) => {
      if (mounted.current) dispatch({ type: 'end-result', result });
    });
  }, [conversation.token, endable]);

  // A graded session opens its report, or the grading failure, on the report screen (#68, R5, R7).
  // The report goes over in app memory, read once, never in the route or the URL (REP-1); the
  // conversation is already dropped, so nothing guards the way out.
  const { phase } = conversation;
  const handedFor = useRef<Phase>(undefined);
  useEffect(() => {
    if (handedFor.current === phase) return;
    handedFor.current = phase;
    if (phase.name === 'reported') {
      const scenario = scenarioTitle && clientName ? { title: scenarioTitle, clientName } : undefined;
      handReport({ kind: 'report', document: phase.document, scenario });
    } else if (phase.name === 'grading-failed') handReport({ kind: 'grading-failed', scenarioId });
    else return;
    router.replace('/library/report');
  }, [phase, scenarioId, scenarioTitle, clientName, router]);

  // The time ran out on this device: close the box and any end dialog. The server agrees, since it
  // set the time.
  const timeIsUp = remainingMs === 0 && named(conversation, 'active', 'sending', 'retry', 'turn-limit');
  useEffect(() => {
    if (!timeIsUp) return;
    setConfirmingEnd(false);
    timeRanOut.current = true;
    dispatch({ type: 'time-up' });
  }, [timeIsUp]);

  // At the time limit the app ends the session itself, once no turn is in flight.
  const endNow = mustEndNow(conversation);
  useEffect(() => {
    if (endNow) finish();
  }, [endNow, finish]);

  const holding = holdsConversation(conversation);
  // Back, a swipe or the Android back button while a conversation is held asks first (R5). Signing
  // out or losing access still leaves at once.
  usePreventRemove(holding && !leaving, ({ data }) => setBlockedLeave(data.action));
  useEffect(() => {
    if (leaving && blockedLeave) navigation.dispatch(blockedLeave);
  }, [leaving, blockedLeave, navigation]);
  // Nothing is left to lose once the session is over, so a question still open then closes itself.
  useEffect(() => {
    if (!holding) setBlockedLeave(undefined);
  }, [holding, blockedLeave]);
  const askingToLeave = blockedLeave !== undefined && !leaving && holding;

  // Counted as they are shown, not when they are asked for: a question the session overtook is never
  // shown, so it never closes. Layout effects run before the effects that move focus.
  useLayoutEffect(() => {
    if (confirmingEnd) dialogsUp.current.add('end');
  }, [confirmingEnd]);
  useLayoutEffect(() => {
    if (askingToLeave) dialogsUp.current.add('leave');
  }, [askingToLeave]);

  // On the web, leaving the page for another site drops the conversation and its state first, so a
  // page the browser keeps for Back holds none of it (DAT-1). Coming back shows the lost card.
  const onAbandon = useRef<() => void>(undefined);
  usePageHide(() => {
    setConfirmingEnd(false);
    setBlockedLeave(undefined);
    dispatch({ type: 'abandon' });
    clearReport();
    onAbandon.current?.();
  });

  return {
    conversation,
    away,
    remainingSeconds,
    retryingStart,
    failedStarts,
    startAgain,
    setDraft,
    sendText,
    takeVoiceTurn,
    finish,
    focusWhenFree,
    // Runs when the page is put away, after everything held is dropped.
    onAbandon,
    endDialog: {
      open: confirmingEnd,
      ask: () => setConfirmingEnd(true),
      cancel: () => setConfirmingEnd(false),
      confirm: () => {
        setConfirmingEnd(false);
        finish();
      },
      closed: () => dialogClosed('end'),
    },
    leaveDialog: {
      open: askingToLeave,
      stay: () => setBlockedLeave(undefined),
      leave: () => setLeaving(true),
      closed: () => dialogClosed('leave'),
    },
  };
}

export type ConversationController = ReturnType<typeof useConversation>;
