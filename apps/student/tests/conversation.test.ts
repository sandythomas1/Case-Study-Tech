import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  MAX_MESSAGE_CHARACTERS,
  canEdit,
  canEnd,
  canSend,
  conversationReducer,
  initialConversation,
  mustEndNow,
  prepareMessage,
  remainingMsAt,
  type Conversation,
  type ConversationAction,
} from '../src/session/conversation';

const run = (actions: ConversationAction[], from: Conversation = initialConversation) =>
  actions.reduce(conversationReducer, from);

const startedAt = 1_000;
const begin: ConversationAction[] = [
  { type: 'start-result', at: startedAt, result: { kind: 'started', state: 'state-1', timeLimitMs: 600000, remainingMs: 600000 } },
];
const active = () => run(begin);
const typed = (text: string, from = active()) => run([{ type: 'draft', text }], from);
const sending = (text = 'How are you feeling today?') => run([{ type: 'draft', text }, { type: 'send' }], active());
const replied = (from: Conversation, reply = 'Honestly, kind of tired.', state = 'state-2', at = 5_000, remainingMs = 590000) =>
  run([{ type: 'turn-result', at, result: { kind: 'reply', reply, state, remainingMs, warning: false } }], from);
const turnResult = (from: Conversation, result: Extract<ConversationAction, { type: 'turn-result' }>['result']) =>
  run([{ type: 'turn-result', at: 9_000, result }], from);

// The parts of a conversation that hold what the student or the client said, or the signed state.
const content = (conversation: Conversation) => ({
  turns: conversation.turns,
  token: conversation.token,
  pending: conversation.pending,
  draft: conversation.draft,
  clock: conversation.clock,
});
const cleared = { turns: [], token: undefined, pending: undefined, draft: '', clock: undefined };

describe('prepareMessage', () => {
  it.each([
    ['empty text', ''],
    ['spaces only', '     '],
    ['tabs and new lines only', '\t\n \r\n'],
    ['a zero-width space only', '​'],
    ['a word joiner and spaces only', ' ⁠ '],
    ['a byte-order mark only', '﻿'],
    [`${MAX_MESSAGE_CHARACTERS + 1} characters`, 'a'.repeat(MAX_MESSAGE_CHARACTERS + 1)],
    [`${MAX_MESSAGE_CHARACTERS + 1} emoji`, '😀'.repeat(MAX_MESSAGE_CHARACTERS + 1)],
  ])('refuses %s', (_label, text) => {
    expect(prepareMessage(text)).toBeUndefined();
  });

  it.each([
    ['one character', 'a', 'a'],
    ['one emoji', '😀', '😀'],
    ['text with surrounding space, trimmed', '  I hear you.\n', 'I hear you.'],
    ['text with inner new lines', 'First.\n\nSecond.', 'First.\n\nSecond.'],
    [`exactly ${MAX_MESSAGE_CHARACTERS} characters`, 'a'.repeat(MAX_MESSAGE_CHARACTERS), 'a'.repeat(MAX_MESSAGE_CHARACTERS)],
    [`${MAX_MESSAGE_CHARACTERS} characters inside spaces`, `   ${'b'.repeat(MAX_MESSAGE_CHARACTERS)}   `, 'b'.repeat(MAX_MESSAGE_CHARACTERS)],
    [`exactly ${MAX_MESSAGE_CHARACTERS} emoji, counted as characters`, '😀'.repeat(MAX_MESSAGE_CHARACTERS), '😀'.repeat(MAX_MESSAGE_CHARACTERS)],
    ['a joined emoji', '👩‍🎓', '👩‍🎓'],
    ['text in another script', 'سلام', 'سلام'],
  ])('accepts %s', (_label, text, sent) => {
    expect(prepareMessage(text)).toBe(sent);
  });

  it('has the handoff limit of 2,000 characters', () => {
    expect(MAX_MESSAGE_CHARACTERS).toBe(2000);
  });
});

describe('starting', () => {
  it('begins in the starting state with nothing held', () => {
    expect(initialConversation.phase).toEqual({ name: 'starting' });
    expect(content(initialConversation)).toEqual(cleared);
    expect(initialConversation.afterLostAttempt).toBe(false);
    expect(canEdit(initialConversation)).toBe(false);
    expect(canEnd(initialConversation)).toBe(false);
  });

  it('holds the state and syncs the clock once started', () => {
    const conversation = active();
    expect(conversation.phase).toEqual({ name: 'active' });
    expect(conversation.token).toBe('state-1');
    expect(conversation.clock).toEqual({ remainingMs: 600000, receivedAt: startedAt });
    expect(conversation.turns).toEqual([]);
    expect(canEdit(conversation)).toBe(true);
    expect(canEnd(conversation)).toBe(true);
  });

  it.each([
    ['unavailable', { name: 'start-refused', reason: 'unavailable' }],
    ['opt-in', { name: 'start-refused', reason: 'opt-in' }],
    ['failed', { name: 'start-failed' }],
    ['left', { name: 'left' }],
  ] as const)('shows a %s start', (kind, phase) => {
    const conversation = run([{ type: 'start-result', at: 1, result: { kind } }]);
    expect(conversation.phase).toEqual(phase);
    expect(content(conversation)).toEqual(cleared);
    expect(canEnd(conversation)).toBe(false);
  });

  it('starts again after a failed start', () => {
    const conversation = run([{ type: 'start-result', at: 1, result: { kind: 'failed' } }, { type: 'start' }]);
    expect(conversation.phase).toEqual({ name: 'starting' });
    expect(conversation.afterLostAttempt).toBe(false);
  });

  it('ignores a start while a session is running', () => {
    const conversation = typed('Hello');
    expect(run([{ type: 'start' }], conversation)).toBe(conversation);
  });

  it('ignores a start result that arrives when not starting', () => {
    const conversation = typed('Hello');
    const late = run([{ type: 'start-result', at: 2, result: { kind: 'started', state: 'other', timeLimitMs: 1, remainingMs: 1 } }], conversation);
    expect(late).toBe(conversation);
  });
});

describe('writing and sending', () => {
  it('keeps the draft as typed', () => {
    expect(typed('  Hello  ').draft).toBe('  Hello  ');
  });

  it.each([
    ['blank', '   '],
    ['too long', 'a'.repeat(2001)],
  ])('cannot send a %s message', (_label, text) => {
    const conversation = typed(text);
    expect(canSend(conversation)).toBe(false);
    expect(run([{ type: 'send' }], conversation)).toBe(conversation);
  });

  it('sends the trimmed message and keeps the draft until the reply', () => {
    const conversation = sending('  How are you feeling today?  ');
    expect(conversation.phase).toEqual({ name: 'sending' });
    expect(conversation.pending).toBe('How are you feeling today?');
    expect(conversation.draft).toBe('  How are you feeling today?  ');
    expect(canSend(conversation)).toBe(false);
    expect(canEdit(conversation)).toBe(false);
    // End session waits for the reply (#68, owner decision R9).
    expect(canEnd(conversation)).toBe(false);
  });

  it('allows one turn in flight: a second send and edits wait', () => {
    const conversation = sending();
    expect(run([{ type: 'send' }], conversation)).toBe(conversation);
    expect(run([{ type: 'draft', text: 'changed' }], conversation)).toBe(conversation);
  });

  it('adds both turns, keeps the new state, resyncs the clock and clears the draft on a reply', () => {
    const conversation = replied(sending());
    expect(conversation.phase).toEqual({ name: 'active' });
    expect(conversation.turns).toEqual([
      { role: 'student', text: 'How are you feeling today?' },
      { role: 'client', text: 'Honestly, kind of tired.' },
    ]);
    expect(conversation.token).toBe('state-2');
    expect(conversation.clock).toEqual({ remainingMs: 590000, receivedAt: 5_000 });
    expect(conversation.pending).toBeUndefined();
    expect(conversation.draft).toBe('');
  });

  it('keeps every turn in order across replies', () => {
    const first = replied(sending('One'), 'Reply one', 'state-2');
    const second = replied(run([{ type: 'draft', text: 'Two' }, { type: 'send' }], first), 'Reply two', 'state-3', 8_000, 580000);
    expect(second.turns.map((turn) => turn.text)).toEqual(['One', 'Reply one', 'Two', 'Reply two']);
    expect(second.token).toBe('state-3');
  });

  it('ignores a turn result that arrives when nothing is in flight', () => {
    const conversation = typed('Hello');
    expect(replied(conversation)).toBe(conversation);
  });
});

describe('turn failures', () => {
  it('keeps the conversation and the message for a retry, and sends it again', () => {
    const before = replied(sending('One'));
    const failed = turnResult(run([{ type: 'draft', text: ' Two ' }, { type: 'send' }], before), { kind: 'retryable' });
    expect(failed.phase).toEqual({ name: 'retry' });
    expect(failed.turns).toEqual(before.turns);
    expect(failed.token).toBe('state-2');
    expect(failed.pending).toBe('Two');
    expect(failed.draft).toBe(' Two ');
    expect(canSend(failed)).toBe(true);
    const again = run([{ type: 'send' }], failed);
    expect(again.phase).toEqual({ name: 'sending' });
    expect(again.pending).toBe('Two');
  });

  it('leaves the retry when the student rewrites the message', () => {
    const failed = turnResult(sending('One'), { kind: 'retryable' });
    const rewritten = run([{ type: 'draft', text: 'One, rephrased' }], failed);
    expect(rewritten.phase).toEqual({ name: 'active' });
    expect(rewritten.pending).toBeUndefined();
    expect(rewritten.draft).toBe('One, rephrased');
  });

  it('keeps a refused message editable and says it was not sent', () => {
    const before = replied(sending('One'));
    const refused = turnResult(run([{ type: 'draft', text: 'Two' }, { type: 'send' }], before), { kind: 'rejected' });
    expect(refused.phase).toEqual({ name: 'active' });
    expect(refused.notice).toBe('not-sent');
    expect(refused.draft).toBe('Two');
    expect(refused.pending).toBeUndefined();
    expect(refused.turns).toEqual(before.turns);
    expect(canEdit(refused)).toBe(true);
    expect(run([{ type: 'draft', text: 'Two!' }], refused).notice).toBeUndefined();
  });

  it('closes the message box at the turn limit and keeps End session', () => {
    const closed = turnResult(run([{ type: 'draft', text: 'Two' }, { type: 'send' }], replied(sending('One'))), { kind: 'turn-limit' });
    expect(closed.phase).toEqual({ name: 'turn-limit' });
    expect(closed.token).toBe('state-2');
    expect(closed.turns).toHaveLength(2);
    expect(closed.draft).toBe('');
    expect(closed.pending).toBeUndefined();
    expect(canEdit(closed)).toBe(false);
    expect(canSend(closed)).toBe(false);
    expect(canEnd(closed)).toBe(true);
  });

  it('drops the turns and the state when the attempt is lost', () => {
    const fromSending = turnResult(run([{ type: 'draft', text: 'Two' }, { type: 'send' }], replied(sending('One'))), { kind: 'lost' });
    expect(fromSending.phase).toEqual({ name: 'lost' });
    expect(content(fromSending)).toEqual(cleared);
    expect(canEnd(fromSending)).toBe(false);
    expect(canEdit(fromSending)).toBe(false);
  });

  it('clears everything when the session layer takes over', () => {
    const left = turnResult(run([{ type: 'draft', text: 'Two' }, { type: 'send' }], replied(sending('One'))), { kind: 'left' });
    expect(left.phase).toEqual({ name: 'left' });
    expect(content(left)).toEqual(cleared);
  });

  it('closes the box and ends at the server time limit', () => {
    const timeUp = turnResult(run([{ type: 'draft', text: 'Two' }, { type: 'send' }], replied(sending('One'))), { kind: 'time-up' });
    expect(timeUp.phase).toEqual({ name: 'time-up' });
    expect(timeUp.token).toBe('state-2');
    expect(timeUp.draft).toBe('');
    expect(timeUp.pending).toBeUndefined();
    expect(canEdit(timeUp)).toBe(false);
    expect(mustEndNow(timeUp)).toBe(true);
  });
});

describe('a new session after a lost attempt', () => {
  it('starts fresh and remembers the earlier attempt was lost', () => {
    const lost = turnResult(sending('One'), { kind: 'lost' });
    const restarting = run([{ type: 'start' }], lost);
    expect(restarting.phase).toEqual({ name: 'starting' });
    expect(restarting.afterLostAttempt).toBe(true);
    const restarted = run(begin, restarting);
    expect(restarted.phase).toEqual({ name: 'active' });
    expect(restarted.afterLostAttempt).toBe(true);
  });

  it('still remembers the loss when the new start fails and is tried again', () => {
    const lost = turnResult(sending('One'), { kind: 'lost' });
    const retried = run([{ type: 'start' }, { type: 'start-result', at: 1, result: { kind: 'failed' } }, { type: 'start' }], lost);
    expect(retried.afterLostAttempt).toBe(true);
  });
});

describe('the timer', () => {
  it('counts down from the server time received', () => {
    const conversation = active();
    expect(remainingMsAt(conversation, startedAt)).toBe(600000);
    expect(remainingMsAt(conversation, startedAt + 61_000)).toBe(539000);
    expect(remainingMsAt(conversation, startedAt + 700_000)).toBe(0);
  });

  it('never counts up when the local clock moves back', () => {
    expect(remainingMsAt(active(), startedAt - 5_000)).toBe(600000);
  });

  it('has no time before the session starts or after it ends', () => {
    expect(remainingMsAt(initialConversation, 10)).toBeUndefined();
    const ended = run([{ type: 'end' }, { type: 'end-result', result: { kind: 'ended', endedBy: 'student', reason: 'empty_session' } }], active());
    expect(remainingMsAt(ended, 10)).toBeUndefined();
  });

  it.each([
    ['active', () => typed('Unsent words')],
    ['retry', () => turnResult(sending(), { kind: 'retryable' })],
    ['turn-limit', () => turnResult(sending(), { kind: 'turn-limit' })],
  ])('closes the box from %s when the time runs out', (_label, from) => {
    const timeUp = run([{ type: 'time-up' }], from());
    expect(timeUp.phase).toEqual({ name: 'time-up' });
    expect(timeUp.draft).toBe('');
    expect(timeUp.pending).toBeUndefined();
    expect(timeUp.token).toBe('state-1');
    expect(canSend(timeUp)).toBe(false);
    expect(canEdit(timeUp)).toBe(false);
    expect(mustEndNow(timeUp)).toBe(true);
  });

  it('waits for a turn in flight before ending, and ends with its state without showing its reply', () => {
    const timeUp = run([{ type: 'time-up' }], sending('Last words'));
    expect(timeUp.phase).toEqual({ name: 'time-up' });
    expect(timeUp.pending).toBe('Last words');
    expect(mustEndNow(timeUp)).toBe(false);
    const landed = replied(timeUp, 'Last reply', 'state-2', 9_000, 0);
    expect(landed.phase).toEqual({ name: 'time-up' });
    expect(landed.token).toBe('state-2');
    expect(landed.pending).toBeUndefined();
    expect(landed.turns).toEqual([{ role: 'student', text: 'Last words' }]);
    expect(mustEndNow(landed)).toBe(true);
  });

  it.each(['time-up', 'turn-limit', 'rejected', 'retryable'] as const)(
    'ends with the held state when the turn in flight comes back %s',
    (kind) => {
      const settled = turnResult(run([{ type: 'time-up' }], sending()), { kind });
      expect(settled.phase).toEqual({ name: 'time-up' });
      expect(settled.token).toBe('state-1');
      expect(settled.pending).toBeUndefined();
      expect(mustEndNow(settled)).toBe(true);
    },
  );

  it('loses the attempt when the turn in flight is lost after the time ran out', () => {
    const lost = turnResult(run([{ type: 'time-up' }], sending()), { kind: 'lost' });
    expect(lost.phase).toEqual({ name: 'lost' });
    expect(content(lost)).toEqual(cleared);
  });

  it.each([
    ['starting', () => initialConversation],
    ['ended', () => run([{ type: 'end' }, { type: 'end-result', result: { kind: 'ended', endedBy: 'student', reason: 'empty_session' } }], active())],
  ])('ignores the time running out while %s', (_label, from) => {
    const conversation = from();
    expect(run([{ type: 'time-up' }], conversation)).toBe(conversation);
  });
});

describe('ending', () => {
  it.each([
    ['active', () => typed('Draft'), 'active'],
    ['retry', () => turnResult(sending(), { kind: 'retryable' }), 'retry'],
    ['turn-limit', () => turnResult(sending(), { kind: 'turn-limit' }), 'turn-limit'],
    ['time-up', () => run([{ type: 'time-up' }], active()), 'time-up'],
  ])('ends from %s and disables End session while ending', (_label, from, resume) => {
    const ending = run([{ type: 'end' }], from());
    expect(ending.phase).toEqual({ name: 'ending', resume });
    expect(canEnd(ending)).toBe(false);
    expect(canSend(ending)).toBe(false);
    expect(canEdit(ending)).toBe(false);
    expect(run([{ type: 'end' }], ending)).toBe(ending);
  });

  it('drops the conversation and the state once ended (DAT-1)', () => {
    const conversation = run(
      [{ type: 'draft', text: 'Unsent' }, { type: 'end' }, { type: 'end-result', result: { kind: 'ended', endedBy: 'time_limit', reason: 'grading_unavailable' } }],
      replied(sending('One')),
    );
    expect(conversation.phase).toEqual({ name: 'ended', endedBy: 'time_limit', reason: 'grading_unavailable' });
    expect(content(conversation)).toEqual(cleared);
    expect(canEnd(conversation)).toBe(false);
    expect(canEdit(conversation)).toBe(false);
  });

  it('loses the attempt when the server cannot end it', () => {
    const conversation = run([{ type: 'end' }, { type: 'end-result', result: { kind: 'lost' } }], replied(sending('One')));
    expect(conversation.phase).toEqual({ name: 'lost' });
    expect(content(conversation)).toEqual(cleared);
  });

  it('clears everything when the session layer takes over during the end', () => {
    const conversation = run([{ type: 'end' }, { type: 'end-result', result: { kind: 'left' } }], replied(sending('One')));
    expect(conversation.phase).toEqual({ name: 'left' });
    expect(content(conversation)).toEqual(cleared);
  });

  it('goes back with everything kept when the end fails, so it can be tried again', () => {
    const before = typed('Draft', replied(sending('One')));
    const failed = run([{ type: 'end' }, { type: 'end-result', result: { kind: 'failed' } }], before);
    expect(failed.phase).toEqual({ name: 'active' });
    expect(failed.notice).toBe('end-failed');
    expect(content(failed)).toEqual(content(before));
    expect(canEnd(failed)).toBe(true);
  });

  it('keeps a message that did not go through for a retry when the end fails', () => {
    const retry = turnResult(sending('Still here'), { kind: 'retryable' });
    const failed = run([{ type: 'end' }, { type: 'end-result', result: { kind: 'failed' } }], retry);
    expect(failed.phase).toEqual({ name: 'retry' });
    expect(failed.pending).toBe('Still here');
    expect(failed.notice).toBe('end-failed');
  });

  // Owner decision R9 (#68): an end never races a turn the safeguards might end for conduct.
  it.each([
    ['a typed turn', () => sending()],
    ['a spoken turn', () => run([{ type: 'voice-sent' }], active())],
    ['a turn in flight when the time ran out', () => run([{ type: 'time-up' }], sending())],
    ['a spoken turn in flight when the time ran out', () => run([{ type: 'voice-sent' }, { type: 'time-up' }], active())],
  ])('cannot end while %s is on its way', (_label, from) => {
    const conversation = from();
    expect(canEnd(conversation)).toBe(false);
    expect(mustEndNow(conversation)).toBe(false);
    expect(run([{ type: 'end' }], conversation)).toBe(conversation);
  });

  it('can end again once the turn in flight comes back', () => {
    expect(canEnd(replied(sending()))).toBe(true);
    expect(canEnd(replied(run([{ type: 'time-up' }], sending()), 'Late', 'state-2', 9_000, 0))).toBe(true);
  });

  it('does not end again on its own after a failed end at the time limit', () => {
    const failed = run([{ type: 'time-up' }, { type: 'end' }, { type: 'end-result', result: { kind: 'failed' } }], active());
    expect(failed.phase).toEqual({ name: 'time-up' });
    expect(mustEndNow(failed)).toBe(false);
    expect(canEnd(failed)).toBe(true);
  });

  it('ignores a turn reply that arrives while ending', () => {
    const ending = run([{ type: 'end' }], replied(sending()));
    expect(replied(ending)).toBe(ending);
  });

  describe('graded (#68)', () => {
    const document = { contract: 'cst.report', state: 'scored' };
    const endWith = (result: Extract<ConversationAction, { type: 'end-result' }>['result'], from = typed('Unsent', replied(sending('One')))) =>
      run([{ type: 'end' }, { type: 'end-result', result }], from);

    it('drops the conversation and the state, and holds the report as it arrived for the report screen', () => {
      const conversation = endWith({ kind: 'reported', document });
      expect(conversation.phase).toEqual({ name: 'reported', document });
      expect(conversation.phase.name === 'reported' && conversation.phase.document).toBe(document);
      expect(content(conversation)).toEqual(cleared);
      expect(conversation.notice).toBeUndefined();
      expect(conversation.warned).toBe(false);
      expect(canEnd(conversation)).toBe(false);
      expect(canEdit(conversation)).toBe(false);
      expect(mustEndNow(conversation)).toBe(false);
      expect(remainingMsAt(conversation, 10)).toBeUndefined();
    });

    it('drops everything when grading failed, for the report screen to say so (R7)', () => {
      const conversation = endWith({ kind: 'ended', endedBy: 'student', reason: 'grading_failed' });
      expect(conversation.phase).toEqual({ name: 'grading-failed' });
      expect(content(conversation)).toEqual(cleared);
    });

    it('ends unscored, not lost, when the session had already ended', () => {
      const conversation = endWith({ kind: 'ended', endedBy: 'time_limit', reason: 'already_ended' });
      expect(conversation.phase).toEqual({ name: 'ended', endedBy: 'time_limit', reason: 'already_ended' });
      expect(content(conversation)).toEqual(cleared);
    });

    it('is final: late results, a new end, a start and the time running out change nothing', () => {
      const conversation = endWith({ kind: 'reported', document });
      expect(run([{ type: 'end-result', result: { kind: 'failed' } }], conversation)).toBe(conversation);
      expect(run([{ type: 'end' }], conversation)).toBe(conversation);
      expect(run([{ type: 'start' }], conversation)).toBe(conversation);
      expect(run([{ type: 'time-up' }], conversation)).toBe(conversation);
      expect(replied(conversation)).toBe(conversation);
    });

    it('ignores a report that lands after a conduct ending or after the page was abandoned', () => {
      const ending = run([{ type: 'end' }], replied(sending('One')));
      const conduct = turnResult(ending, { kind: 'conduct-ended' });
      expect(run([{ type: 'end-result', result: { kind: 'reported', document } }], conduct)).toBe(conduct);
      const abandoned = run([{ type: 'abandon' }], ending);
      expect(run([{ type: 'end-result', result: { kind: 'reported', document } }], abandoned)).toBe(abandoned);
    });
  });

  it('ignores an end result that arrives when not ending', () => {
    const conversation = typed('Hello');
    expect(run([{ type: 'end-result', result: { kind: 'lost' } }], conversation)).toBe(conversation);
  });

  it.each([
    ['lost', () => turnResult(sending(), { kind: 'lost' })],
    ['starting', () => initialConversation],
    ['start-failed', () => run([{ type: 'start-result', at: 1, result: { kind: 'failed' } }])],
  ])('cannot end from %s', (_label, from) => {
    const conversation = from();
    expect(run([{ type: 'end' }], conversation)).toBe(conversation);
  });
});

describe('abandoning the page (web pagehide)', () => {
  const withTurn = () => typed('A draft', replied(sending('Said before leaving')));
  it.each([
    ['active, with a turn and a draft', withTurn],
    ['sending', () => sending()],
    ['retry', () => turnResult(sending(), { kind: 'retryable' })],
    ['turn-limit', () => turnResult(sending(), { kind: 'turn-limit' })],
    ['time-up', () => run([{ type: 'time-up' }], withTurn())],
    ['ending', () => run([{ type: 'end' }], withTurn())],
  ])('drops everything held while %s, and loses the attempt', (_label, from) => {
    const conversation = run([{ type: 'abandon' }], from());
    expect(conversation.phase).toEqual({ name: 'lost' });
    expect(content(conversation)).toEqual(cleared);
    expect(conversation.notice).toBeUndefined();
  });

  it('ignores results that arrive after the page was abandoned', () => {
    const abandoned = run([{ type: 'abandon' }], sending());
    expect(replied(abandoned)).toBe(abandoned);
    const endedLate = run([{ type: 'abandon' }, { type: 'end-result', result: { kind: 'ended', endedBy: 'student', reason: 'grading_unavailable' } }], run([{ type: 'end' }], withTurn()));
    expect(endedLate.phase).toEqual({ name: 'lost' });
    expect(content(endedLate)).toEqual(cleared);
  });

  it.each([
    ['starting', () => initialConversation],
    ['start-failed', () => run([{ type: 'start-result', at: 1, result: { kind: 'failed' } }])],
    ['ended', () => run([{ type: 'end' }, { type: 'end-result', result: { kind: 'ended', endedBy: 'student', reason: 'empty_session' } }], active())],
    ['lost', () => turnResult(sending(), { kind: 'lost' })],
  ])('leaves %s as it is, since nothing is held', (_label, from) => {
    const conversation = from();
    expect(run([{ type: 'abandon' }], conversation)).toBe(conversation);
  });
});

describe('the conduct safeguards (#33)', () => {
  const warned = (from: Conversation, reply = 'Okay.', state = 'state-2') =>
    run([{ type: 'turn-result', at: 5_000, result: { kind: 'reply', reply, state, remainingMs: 590000, warning: true } }], from);
  const endedForConduct = (from: Conversation) => turnResult(from, { kind: 'conduct-ended' });

  it('starts a session unwarned', () => {
    expect(initialConversation.warned).toBe(false);
    expect(active().warned).toBe(false);
    expect(replied(sending()).warned).toBe(false);
  });

  it('keeps the reply, the state and the box open on a warning, and remembers the warning', () => {
    const conversation = warned(sending('One'));
    expect(conversation.phase).toEqual({ name: 'active' });
    expect(conversation.warned).toBe(true);
    expect(conversation.token).toBe('state-2');
    expect(conversation.turns).toEqual([
      { role: 'student', text: 'One' },
      { role: 'client', text: 'Okay.' },
    ]);
    expect(canEdit(conversation)).toBe(true);
    expect(canEnd(conversation)).toBe(true);
  });

  it('keeps the warning for the rest of the session, through later replies and turn problems', () => {
    const afterWarning = warned(sending('One'));
    const later = replied(run([{ type: 'draft', text: 'Two' }, { type: 'send' }], afterWarning), 'Fine.', 'state-3');
    expect(later.warned).toBe(true);
    expect(turnResult(run([{ type: 'draft', text: 'Three' }, { type: 'send' }], later), { kind: 'retryable' }).warned).toBe(true);
    expect(run([{ type: 'time-up' }], later).warned).toBe(true);
  });

  it('keeps a warning on a reply that lands after the time ran out', () => {
    const late = run(
      [{ type: 'time-up' }, { type: 'turn-result', at: 9_000, result: { kind: 'reply', reply: 'Late.', state: 'state-9', remainingMs: 0, warning: true } }],
      sending(),
    );
    expect(late.phase).toEqual({ name: 'time-up' });
    expect(late.warned).toBe(true);
  });

  it.each([
    ['a typed turn', () => sending('One')],
    ['a spoken turn', () => run([{ type: 'voice-sent' }], active())],
    ['a turn after a warning', () => run([{ type: 'draft', text: 'Two' }, { type: 'send' }], warned(sending('One')))],
    ['a turn in flight when the time ran out', () => run([{ type: 'time-up' }], sending('Two'))],
  ])('drops everything held, the state included, when %s ends the session', (_label, from) => {
    const conversation = endedForConduct(from());
    expect(conversation.phase).toEqual({ name: 'conduct-ended' });
    expect(content(conversation)).toEqual(cleared);
    expect(conversation.voiceTurn).toBe(false);
    expect(conversation.notice).toBeUndefined();
    expect(conversation.warned).toBe(false);
  });

  it('ends for conduct even while an end is on its way, and ignores that end when it lands', () => {
    const ending = run([{ type: 'end' }], replied(sending('One')));
    const conversation = endedForConduct(ending);
    expect(conversation.phase).toEqual({ name: 'conduct-ended' });
    expect(content(conversation)).toEqual(cleared);
    expect(run([{ type: 'end-result', result: { kind: 'ended', endedBy: 'student', reason: 'grading_unavailable' } }], conversation)).toBe(conversation);
  });

  it('stops the box, the end and the timer once ended for conduct', () => {
    const conversation = endedForConduct(sending());
    expect(canEdit(conversation)).toBe(false);
    expect(canEnd(conversation)).toBe(false);
    expect(mustEndNow(conversation)).toBe(false);
    expect(remainingMsAt(conversation, 10_000)).toBeUndefined();
    expect(run([{ type: 'end' }], conversation)).toBe(conversation);
    expect(run([{ type: 'time-up' }], conversation)).toBe(conversation);
    expect(run([{ type: 'draft', text: 'More' }, { type: 'send' }], conversation)).toBe(conversation);
  });

  it('is final: no new start, no abandon, and late results find nothing to update', () => {
    const conversation = endedForConduct(sending());
    expect(run([{ type: 'start' }], conversation)).toBe(conversation);
    expect(run([{ type: 'abandon' }], conversation)).toBe(conversation);
    expect(replied(conversation)).toBe(conversation);
    expect(turnResult(conversation, { kind: 'lost' })).toBe(conversation);
    expect(endedForConduct(conversation)).toBe(conversation);
  });

  it.each([
    ['starting', () => initialConversation],
    ['ended', () => run([{ type: 'end' }, { type: 'end-result', result: { kind: 'ended', endedBy: 'student', reason: 'empty_session' } }], active())],
    ['lost', () => turnResult(sending(), { kind: 'lost' })],
    ['turn-limit', () => turnResult(sending(), { kind: 'turn-limit' })],
  ])('ignores a conduct ending that arrives while %s', (_label, from) => {
    const conversation = from();
    expect(endedForConduct(conversation)).toBe(conversation);
  });

  it('starts the next session unwarned after a lost attempt', () => {
    const lost = turnResult(run([{ type: 'draft', text: 'Two' }, { type: 'send' }], warned(sending('One'))), { kind: 'lost' });
    const again = run([{ type: 'start' }, ...begin], lost);
    expect(again.phase).toEqual({ name: 'active' });
    expect(again.warned).toBe(false);
  });
});

describe('the conversation module source', () => {
  const source = readFileSync(resolve(__dirname, '../src/session/conversation.ts'), 'utf8').replace(/^\s*\/\/.*$/gm, '');

  it('never touches storage, the URL, the console or analytics (R5)', () => {
    expect(source).not.toMatch(/console\.|localStorage|sessionStorage|indexedDB|AsyncStorage|SecureStore|tokenStore|analytics|Linking|router|location|history\.|fetch\(|Date\.now|performance\./i);
  });

  it('imports nothing but types', () => {
    const imports = source.match(/^import .*$/gm) ?? [];
    expect(imports.every((line) => line.startsWith('import type'))).toBe(true);
  });
});

describe('a spoken turn (#43, R4)', () => {
  const voiceSent: ConversationAction = { type: 'voice-sent' };
  const speaking = (from: Conversation = active()) => run([voiceSent], from);
  const heardReply = (from: Conversation, heard = 'I hear school has been hard.', at = 6_000) =>
    run([{ type: 'turn-result', at, heard, result: { kind: 'reply', reply: 'It really has.', state: 'state-2', remainingMs: 580000, warning: false } }], from);

  it('puts a spoken turn in flight with no words yet, and keeps the message box closed', () => {
    const conversation = speaking();
    expect(conversation.phase).toEqual({ name: 'sending' });
    expect(conversation.voiceTurn).toBe(true);
    expect(conversation.pending).toBeUndefined();
    expect(canEdit(conversation)).toBe(false);
    // End session waits for the reply (#68, owner decision R9).
    expect(canEnd(conversation)).toBe(false);
  });

  it('starts nothing new while a turn is in flight, or before the session starts', () => {
    const inFlight = speaking();
    expect(run([voiceSent], inFlight)).toBe(inFlight);
    expect(run([voiceSent], initialConversation)).toBe(initialConversation);
    const typedTurn = sending();
    expect(run([voiceSent], typedTurn)).toBe(typedTurn);
  });

  it('adds what the student was heard to say and the reply, keeps the state and resyncs the clock', () => {
    const conversation = heardReply(speaking());
    expect(conversation.phase).toEqual({ name: 'active' });
    expect(conversation.turns).toEqual([
      { role: 'student', text: 'I hear school has been hard.' },
      { role: 'client', text: 'It really has.' },
    ]);
    expect(conversation.token).toBe('state-2');
    expect(conversation.clock).toEqual({ remainingMs: 580000, receivedAt: 6_000 });
    expect(conversation.voiceTurn).toBe(false);
  });

  it('keeps spoken and typed turns together in order', () => {
    const spoken = heardReply(speaking(), 'Spoken one');
    const typedAfter = replied(run([{ type: 'draft', text: 'Typed two' }, { type: 'send' }], spoken), 'Reply two', 'state-3', 9_000);
    expect(typedAfter.turns.map((turn) => turn.text)).toEqual(['Spoken one', 'It really has.', 'Typed two', 'Reply two']);
  });

  it.each(['retryable', 'rejected'] as const)('goes back to listening with nothing to send again after a %s spoken turn', (kind) => {
    const failed = turnResult(speaking(), { kind });
    expect(failed.phase).toEqual({ name: 'active' });
    expect(failed.voiceTurn).toBe(false);
    expect(failed.pending).toBeUndefined();
    expect(failed.notice).toBeUndefined();
    expect(failed.turns).toEqual([]);
  });

  it('closes at the turn limit and loses the attempt like a typed turn', () => {
    const limited = turnResult(speaking(), { kind: 'turn-limit' });
    expect(limited.phase).toEqual({ name: 'turn-limit' });
    expect(limited.voiceTurn).toBe(false);
    const lost = turnResult(speaking(), { kind: 'lost' });
    expect(lost.phase).toEqual({ name: 'lost' });
    expect(lost.voiceTurn).toBe(false);
    expect(content(lost)).toEqual(cleared);
  });

  it('waits for a spoken turn in flight when the time runs out', () => {
    const timeUp = run([{ type: 'time-up' }], speaking());
    expect(timeUp.phase).toEqual({ name: 'time-up' });
    expect(timeUp.voiceTurn).toBe(true);
    expect(mustEndNow(timeUp)).toBe(false);
  });

  it('keeps the heard words and the state of a spoken reply that lands after the time, without its reply', () => {
    const landed = heardReply(run([{ type: 'time-up' }], speaking()), 'Last spoken words');
    expect(landed.phase).toEqual({ name: 'time-up' });
    expect(landed.turns).toEqual([{ role: 'student', text: 'Last spoken words' }]);
    expect(landed.token).toBe('state-2');
    expect(landed.voiceTurn).toBe(false);
    expect(mustEndNow(landed)).toBe(true);
  });

  it.each(['time-up', 'turn-limit', 'rejected', 'retryable'] as const)(
    'ends with the held state when a late spoken turn comes back %s',
    (kind) => {
      const settled = turnResult(run([{ type: 'time-up' }], speaking()), { kind });
      expect(settled.token).toBe('state-1');
      expect(settled.voiceTurn).toBe(false);
      expect(mustEndNow(settled)).toBe(true);
    },
  );

  it('cannot end during a spoken turn, so nothing of it is left to send again (R9)', () => {
    const inFlight = speaking();
    expect(run([{ type: 'end' }], inFlight)).toBe(inFlight);
  });

  it('drops a spoken turn in flight when the page is abandoned', () => {
    const abandoned = run([{ type: 'abandon' }], speaking());
    expect(abandoned.phase).toEqual({ name: 'lost' });
    expect(abandoned.voiceTurn).toBe(false);
    expect(heardReply(abandoned)).toBe(abandoned);
  });

  it('holds no spoken turn at the start', () => {
    expect(initialConversation.voiceTurn).toBe(false);
    expect(active().voiceTurn).toBe(false);
  });

  it('drops the conversation when a voice turn reports lost before sending', () => {
    const withTurns = replied(sending('One'), 'Client reply', 'state-2', 500000);
    const lost = turnResult(withTurns, { kind: 'lost' });
    expect(lost.phase).toEqual({ name: 'lost' });
    expect(content(lost)).toEqual(cleared);
  });

  it('returns to active with turns intact when a spoken turn is interrupted after voice-sent', () => {
    const withTurns = replied(sending('One'), 'Client reply', 'state-2', 500000);
    const inFlight = run([{ type: 'voice-sent' }], withTurns);
    expect(inFlight.phase).toEqual({ name: 'sending' });
    expect(inFlight.voiceTurn).toBe(true);
    const recovered = run([{ type: 'voice-interrupted' }], inFlight);
    expect(recovered.phase).toEqual({ name: 'active' });
    expect(recovered.voiceTurn).toBe(false);
    expect(recovered.turns).toEqual(withTurns.turns);
    expect(recovered.token).toBe('state-2');
  });
});
