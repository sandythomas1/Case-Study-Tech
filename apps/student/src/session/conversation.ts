import type { EndedBy, EndReason, EndResult, SessionStart, TurnResult } from './sessionApi';

// The in-memory model of one text practice session (#32): a pure reducer, so the screen holds the
// conversation in component state only (R5, DAT-1). This module never touches storage, the URL,
// logs, analytics or a clock: every time it needs comes in on an action.

// The handoff's MAX_TURN_CHARACTERS. The server counts characters as code points, as here.
export const MAX_MESSAGE_CHARACTERS = 2000;

export type Turn = Readonly<{ role: 'student' | 'client'; text: string }>;

// The server's time left and the local time it arrived, so the screen can count down between turns.
export type TimerSync = Readonly<{ remainingMs: number; receivedAt: number }>;

// Where a failed end goes back to.
type Resumable = 'active' | 'retry' | 'turn-limit' | 'time-up';

export type Phase =
  | { name: 'starting' }
  | { name: 'start-refused'; reason: 'unavailable' | 'opt-in' }
  | { name: 'start-failed' }
  // The message box is open.
  | { name: 'active' }
  // One turn is in flight: `pending` holds its text, or `voiceTurn` says it was spoken.
  | { name: 'sending' }
  // The last turn didn't reach the client; `pending` and the draft are kept to send again.
  | { name: 'retry' }
  // The server allows no more turns; End session stays.
  | { name: 'turn-limit' }
  // The time ran out; the box is closed and the app ends the session (see `mustEndNow`).
  | { name: 'time-up' }
  | { name: 'ending'; resume: Resumable }
  | { name: 'ended'; endedBy: EndedBy; reason: EndReason }
  // The session was graded (#68). Everything said is dropped; the report, as it arrived, waits only
  // until the screen hands it to the report screen (R5, REP-1).
  | { name: 'reported'; document: unknown }
  // The session was sent for grading and no report came back, so the report screen says so (R7).
  | { name: 'grading-failed' }
  // The attempt can't continue and is unscored.
  | { name: 'lost' }
  // The safeguards ended the session for conduct (#33, SAF-1, SAF-2). Nothing is held, so it can't
  // be ended or graded, and no score was generated.
  | { name: 'conduct-ended' }
  // The sign-in or access screens took over.
  | { name: 'left' };

// A one-off message: the server refused the message, or the end didn't go through.
export type Notice = 'not-sent' | 'end-failed';

export type Conversation = Readonly<{
  phase: Phase;
  turns: readonly Turn[];
  // The signed session state, sent back on every turn and on the end.
  token: string | undefined;
  clock: TimerSync | undefined;
  // The trimmed text of the turn in flight, or of the one to send again.
  pending: string | undefined;
  // A spoken turn is in flight (#43). Its words are known only when the reply arrives, with them.
  voiceTurn: boolean;
  // What is in the message box, as typed.
  draft: string;
  notice: Notice | undefined;
  // This session replaced an attempt that was lost, so the screen says the new one is separate.
  afterLostAttempt: boolean;
  // A turn drew the conduct warning, so the screen shows it for the rest of the session (#33, SAF-2).
  warned: boolean;
}>;

export type ConversationAction =
  | { type: 'start' }
  | { type: 'start-result'; result: SessionStart; at: number }
  | { type: 'draft'; text: string }
  | { type: 'send' }
  // The voice adapter has sent what the student said (#43).
  | { type: 'voice-sent' }
  // Voice or transcription dropped while the conversation is still intact (#44).
  | { type: 'voice-interrupted' }
  // `heard`: what the student was heard to say, for a spoken turn.
  | { type: 'turn-result'; result: TurnResult; at: number; heard?: string }
  | { type: 'time-up' }
  | { type: 'end' }
  | { type: 'end-result'; result: EndResult }
  // The web page was put away to go somewhere else, so whatever is held is dropped.
  | { type: 'abandon' };

const empty = {
  turns: [],
  token: undefined,
  clock: undefined,
  pending: undefined,
  voiceTurn: false,
  draft: '',
  notice: undefined,
  warned: false,
} as const;

export const initialConversation: Conversation = { phase: { name: 'starting' }, ...empty, afterLostAttempt: false };

// Characters that show nothing on their own: whitespace, control and format characters.
const visible = /[^\p{White_Space}\p{Cc}\p{Cf}]/u;

// The message as it will be sent: trimmed, 1 to 2,000 characters, with something visible in it.
// Undefined when it can't be sent. The server stays the authority and may still refuse it.
export function prepareMessage(text: string): string | undefined {
  const trimmed = text.trim();
  const characters = Array.from(trimmed).length;
  if (characters === 0 || characters > MAX_MESSAGE_CHARACTERS || !visible.test(trimmed)) return undefined;
  return trimmed;
}

const is = (conversation: Conversation, ...names: Phase['name'][]) => names.includes(conversation.phase.name);

export const canEdit = (conversation: Conversation) => is(conversation, 'active', 'retry');

export const canSend = (conversation: Conversation) =>
  canEdit(conversation) && prepareMessage(conversation.draft) !== undefined;

// A typed or spoken turn is on its way to the client.
export const inFlight = (conversation: Conversation) => conversation.pending !== undefined || conversation.voiceTurn;

// Never while a turn is on its way, even once the time ran out, so an end can't race a turn the
// safeguards might end for conduct (#68, owner decision R9). `retry` holds its text but sends nothing.
export const canEnd = (conversation: Conversation) =>
  is(conversation, 'active', 'retry', 'turn-limit') || (is(conversation, 'time-up') && !inFlight(conversation));

// The time ran out and no turn is still in flight, so the app should end the session now. Not after
// a failed end: the student tries again from the screen, so a failing end never repeats on its own.
export const mustEndNow = (conversation: Conversation) =>
  is(conversation, 'time-up') && !inFlight(conversation) && conversation.notice !== 'end-failed';

// Milliseconds left at local time `now`, or undefined when no session is running.
export function remainingMsAt(conversation: Conversation, now: number): number | undefined {
  const { clock } = conversation;
  if (!clock) return undefined;
  return Math.max(0, clock.remainingMs - Math.max(0, now - clock.receivedAt));
}

// Everything said and the state are dropped; only the phase and the lost-attempt flag remain.
const cleared = (conversation: Conversation, phase: Phase): Conversation => ({ ...conversation, ...empty, phase });

function start(conversation: Conversation): Conversation {
  if (!is(conversation, 'start-failed', 'lost')) return conversation;
  const afterLostAttempt = is(conversation, 'lost') || conversation.afterLostAttempt;
  return { ...cleared(conversation, { name: 'starting' }), afterLostAttempt };
}

function started(conversation: Conversation, result: SessionStart, at: number): Conversation {
  if (result.kind === 'left') return cleared(conversation, { name: 'left' });
  if (!is(conversation, 'starting')) return conversation;
  switch (result.kind) {
    case 'started':
      return {
        ...cleared(conversation, { name: 'active' }),
        token: result.state,
        clock: { remainingMs: result.remainingMs, receivedAt: at },
      };
    case 'unavailable':
    case 'opt-in':
      return cleared(conversation, { name: 'start-refused', reason: result.kind });
    case 'failed':
      return cleared(conversation, { name: 'start-failed' });
  }
}

function edit(conversation: Conversation, text: string): Conversation {
  if (!canEdit(conversation)) return conversation;
  // Rewriting a message that didn't go through drops the retry: the new text is sent instead.
  return { ...conversation, phase: { name: 'active' }, draft: text, pending: undefined, notice: undefined };
}

function send(conversation: Conversation): Conversation {
  const text = prepareMessage(conversation.draft);
  if (!canEdit(conversation) || text === undefined) return conversation;
  return { ...conversation, phase: { name: 'sending' }, pending: text, notice: undefined };
}

// The voice adapter sent a spoken turn. Its words come back with the reply (`heard`).
function voiceSent(conversation: Conversation): Conversation {
  if (!canEdit(conversation)) return conversation;
  return { ...conversation, phase: { name: 'sending' }, pending: undefined, voiceTurn: true, notice: undefined };
}

// A spoken turn was interrupted before completing; return to active with the held conversation intact.
function voiceInterrupted(conversation: Conversation): Conversation {
  if (!is(conversation, 'sending') || !conversation.voiceTurn) return conversation;
  return { ...conversation, phase: { name: 'active' }, voiceTurn: false };
}

// The student's side of a turn that reached the client: what was heard, or what was typed.
const studentTurn = (conversation: Conversation, heard: string | undefined): Turn => ({
  role: 'student',
  text: heard ?? conversation.pending ?? '',
});

type Reply = Extract<TurnResult, { kind: 'reply' }>;

const withReply = (conversation: Conversation, heard: string | undefined, { reply, state, remainingMs, warning }: Reply, at: number) => ({
  turns: [...conversation.turns, studentTurn(conversation, heard), { role: 'client', text: reply }] as const,
  token: state,
  clock: { remainingMs, receivedAt: at },
  pending: undefined,
  voiceTurn: false,
  draft: '',
  notice: undefined,
  warned: conversation.warned || warning,
});

function turned(conversation: Conversation, result: TurnResult, at: number, heard: string | undefined): Conversation {
  if (result.kind === 'left') return cleared(conversation, { name: 'left' });
  if (result.kind === 'lost' && is(conversation, 'active', 'sending', 'retry', 'time-up'))
    return cleared(conversation, { name: 'lost' });
  // The server ended the session, so nothing held can be used again: everything is dropped, even
  // while an end is on its way, and a later end result finds nothing to update.
  if (result.kind === 'conduct-ended' && is(conversation, 'active', 'sending', 'retry', 'time-up', 'ending'))
    return cleared(conversation, { name: 'conduct-ended' });
  if (is(conversation, 'time-up') && inFlight(conversation)) return lateTurn(conversation, result, heard);
  if (!is(conversation, 'sending')) return conversation;
  const settled = { ...conversation, voiceTurn: false };
  const closed = { ...settled, pending: undefined, draft: '', notice: undefined };
  switch (result.kind) {
    case 'reply':
      return { ...conversation, ...withReply(conversation, heard, result, at), phase: { name: 'active' } };
    case 'time-up':
      return { ...closed, phase: { name: 'time-up' } };
    case 'turn-limit':
      return { ...closed, phase: { name: 'turn-limit' } };
    case 'lost':
      return cleared(conversation, { name: 'lost' });
    case 'conduct-ended':
      return cleared(conversation, { name: 'conduct-ended' });
    case 'rejected':
    case 'retryable':
      // Spoken words can't be sent again: the student just speaks again.
      if (conversation.voiceTurn) return { ...closed, phase: { name: 'active' } };
      return result.kind === 'rejected'
        ? { ...conversation, phase: { name: 'active' }, pending: undefined, notice: 'not-sent' }
        : { ...conversation, phase: { name: 'retry' } };
  }
}

// A turn that was in flight when the time ran out. The student's message stays where it was shown,
// and its state is kept so the end includes it, but the reply comes after the time and is never shown.
function lateTurn(conversation: Conversation, result: TurnResult, heard: string | undefined): Conversation {
  if (result.kind === 'lost') return cleared(conversation, { name: 'lost' });
  if (result.kind === 'reply')
    return {
      ...conversation,
      turns: [...conversation.turns, studentTurn(conversation, heard)],
      token: result.state,
      pending: undefined,
      voiceTurn: false,
      warned: conversation.warned || result.warning,
    };
  return { ...conversation, pending: undefined, voiceTurn: false };
}

function timeUp(conversation: Conversation): Conversation {
  if (is(conversation, 'sending')) return { ...conversation, phase: { name: 'time-up' }, draft: '', notice: undefined };
  if (!is(conversation, 'active', 'retry', 'turn-limit')) return conversation;
  return { ...conversation, phase: { name: 'time-up' }, pending: undefined, voiceTurn: false, draft: '', notice: undefined };
}

// No turn is in flight (see canEnd). If the end fails, a message that didn't go through is still
// there to send again.
function end(conversation: Conversation): Conversation {
  if (!canEnd(conversation)) return conversation;
  const resume = conversation.phase.name as Resumable;
  return { ...conversation, phase: { name: 'ending', resume }, notice: undefined };
}

function ended(conversation: Conversation, result: EndResult): Conversation {
  if (result.kind === 'left') return cleared(conversation, { name: 'left' });
  if (conversation.phase.name !== 'ending') return conversation;
  switch (result.kind) {
    case 'reported':
      return cleared(conversation, { name: 'reported', document: result.document });
    case 'ended':
      if (result.reason === 'grading_failed') return cleared(conversation, { name: 'grading-failed' });
      return cleared(conversation, { name: 'ended', endedBy: result.endedBy, reason: result.reason });
    case 'lost':
      return cleared(conversation, { name: 'lost' });
    case 'failed':
      return { ...conversation, phase: { name: conversation.phase.resume }, notice: 'end-failed' };
  }
}

// The attempt in progress can't continue: everything said and the state are dropped, and it ends
// lost and unscored, as when the state is lost. Results still on their way find nothing to update.
// Nothing else holds anything, so the other phases stay as they are.
function abandon(conversation: Conversation): Conversation {
  if (!is(conversation, 'active', 'sending', 'retry', 'turn-limit', 'time-up', 'ending')) return conversation;
  return cleared(conversation, { name: 'lost' });
}

export function conversationReducer(conversation: Conversation, action: ConversationAction): Conversation {
  switch (action.type) {
    case 'start':
      return start(conversation);
    case 'start-result':
      return started(conversation, action.result, action.at);
    case 'draft':
      return edit(conversation, action.text);
    case 'send':
      return send(conversation);
    case 'voice-sent':
      return voiceSent(conversation);
    case 'voice-interrupted':
      return voiceInterrupted(conversation);
    case 'turn-result':
      return turned(conversation, action.result, action.at, action.heard);
    case 'time-up':
      return timeUp(conversation);
    case 'end':
      return end(conversation);
    case 'end-result':
      return ended(conversation, action.result);
    case 'abandon':
      return abandon(conversation);
  }
}
