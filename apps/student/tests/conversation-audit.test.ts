import { conversationReducer, initialConversation, type Conversation, type ConversationAction } from '../src/session/conversation';
import { MARKERS, leaks } from './support/auditMarkers';

// Session-data audit (#39, T7, R3, S15): every way a session finishes drops what was said. Thousands
// of seeded random action sequences, carrying markers in the draft, the reply and the state, run
// through the conversation reducer. Whenever the phase is one the student can't continue from, the
// conversation holds no turn, no state, no message in flight and no draft, and no marker at all.

// Phases with no conversation: ended, lost, left, ended for conduct, and a start that never began one.
const FINAL = ['ended', 'lost', 'left', 'start-refused', 'start-failed', 'conduct-ended'];

let at = 0;
const actions: (() => ConversationAction)[] = [
  () => ({ type: 'start' }),
  () => ({ type: 'start-result', result: { kind: 'started', state: `${MARKERS.state}-0`, timeLimitMs: 600000, remainingMs: 600000 }, at: (at += 1) }),
  () => ({ type: 'start-result', result: { kind: 'unavailable' }, at: (at += 1) }),
  () => ({ type: 'start-result', result: { kind: 'opt-in' }, at: (at += 1) }),
  () => ({ type: 'start-result', result: { kind: 'failed' }, at: (at += 1) }),
  () => ({ type: 'start-result', result: { kind: 'left' }, at: (at += 1) }),
  () => ({ type: 'draft', text: `${MARKERS.draft} and ${MARKERS.turn}` }),
  () => ({ type: 'draft', text: '' }),
  () => ({ type: 'send' }),
  () => ({ type: 'turn-result', result: { kind: 'reply', reply: MARKERS.reply, state: `${MARKERS.state}-1`, remainingMs: 1000, warning: false }, at: (at += 1) }),
  () => ({ type: 'turn-result', result: { kind: 'reply', reply: MARKERS.reply, state: `${MARKERS.state}-2`, remainingMs: 1000, warning: true }, at: (at += 1) }),
  () => ({ type: 'turn-result', result: { kind: 'conduct-ended' }, at: (at += 1) }),
  () => ({ type: 'turn-result', result: { kind: 'time-up' }, at: (at += 1) }),
  () => ({ type: 'turn-result', result: { kind: 'lost' }, at: (at += 1) }),
  () => ({ type: 'turn-result', result: { kind: 'turn-limit' }, at: (at += 1) }),
  () => ({ type: 'turn-result', result: { kind: 'rejected' }, at: (at += 1) }),
  () => ({ type: 'turn-result', result: { kind: 'retryable' }, at: (at += 1) }),
  () => ({ type: 'turn-result', result: { kind: 'left' }, at: (at += 1) }),
  () => ({ type: 'time-up' }),
  () => ({ type: 'end' }),
  () => ({ type: 'end-result', result: { kind: 'ended', endedBy: 'student', reason: 'grading_unavailable' } }),
  () => ({ type: 'end-result', result: { kind: 'ended', endedBy: 'time_limit', reason: 'empty_session' } }),
  () => ({ type: 'end-result', result: { kind: 'lost' } }),
  () => ({ type: 'end-result', result: { kind: 'failed' } }),
  () => ({ type: 'end-result', result: { kind: 'left' } }),
  () => ({ type: 'abandon' }),
];

// A small seeded generator (mulberry32), so a failure names a sequence that can be replayed.
function random(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

function holdsNothing(conversation: Conversation) {
  return {
    turns: conversation.turns,
    token: conversation.token,
    pending: conversation.pending,
    draft: conversation.draft,
    leaks: leaks({ conversation }),
  };
}

const nothing = { turns: [], token: undefined, pending: undefined, draft: '', leaks: [] };

describe('every final state of a session holds no turn text (T7, R3)', () => {
  it('after 2,000 random sessions of up to 40 actions each', () => {
    const phasesSeen = new Set<string>();
    let markersHeld = 0;
    for (let seed = 1; seed <= 2000; seed += 1) {
      const next = random(seed);
      let conversation = initialConversation;
      const steps: string[] = [];
      for (let step = 0; step < 40; step += 1) {
        const action = actions[Math.floor(next() * actions.length)]();
        steps.push(action.type);
        conversation = conversationReducer(conversation, action);
        phasesSeen.add(conversation.phase.name);
        if (leaks({ conversation }).length > 0) markersHeld += 1;
        if (FINAL.includes(conversation.phase.name))
          expect({ seed, steps: steps.join(' '), ...holdsNothing(conversation) }).toEqual({ seed, steps: steps.join(' '), ...nothing });
      }
    }
    // The walk reached every final phase, and live phases did hold markers, so the checks bite.
    FINAL.forEach((phase) => expect(phasesSeen).toContain(phase));
    expect(markersHeld).toBeGreaterThan(0);
  });

  it.each([
    ['ended', [{ type: 'end' }, { type: 'end-result', result: { kind: 'ended', endedBy: 'student', reason: 'grading_unavailable' } }]],
    ['lost', [{ type: 'send' }, { type: 'turn-result', result: { kind: 'lost' }, at: 3 }]],
    ['left', [{ type: 'turn-result', result: { kind: 'left' }, at: 3 }]],
    ['ended for conduct', [{ type: 'send' }, { type: 'turn-result', result: { kind: 'conduct-ended' }, at: 3 }]],
    ['abandoned', [{ type: 'abandon' }]],
    ['time-up and ended', [{ type: 'time-up' }, { type: 'end' }, { type: 'end-result', result: { kind: 'ended', endedBy: 'time_limit', reason: 'grading_unavailable' } }]],
  ] as [string, ConversationAction[]][])('drops a held conversation once %s', (_, finish) => {
    const held = [
      actions[1](),
      { type: 'draft', text: MARKERS.turn },
      { type: 'send' },
      actions[9](),
      { type: 'draft', text: MARKERS.draft },
    ] as ConversationAction[];
    const before = held.reduce(conversationReducer, initialConversation);
    expect(leaks({ before })).toEqual(['before']);
    const after = [...held, ...finish].reduce(conversationReducer, initialConversation);
    expect(holdsNothing(after)).toEqual(nothing);
  });
});
