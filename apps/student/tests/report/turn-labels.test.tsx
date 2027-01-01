import { render, screen } from '@testing-library/react-native';
import { evidenceLine } from '../../src/report/sections';
import {
  conversationReducer,
  initialConversation,
  type ConversationAction,
  type Turn,
} from '../../src/session/conversation';
import { Thread } from '../../src/session/Thread';

// Issue 216: a message keeps the turn label it had in the session when the report quotes it. The
// session counts each side's turns on their own; a citation counts every message of the conversation.

const exchanges = 4;
const conversation: Turn[] = Array.from({ length: exchanges }, (_, index) => [
  { role: 'student' as const, text: `Synthetic question ${index + 1}` },
  { role: 'client' as const, text: `Synthetic answer ${index + 1}` },
]).flat();

describe('turn labels in the report', () => {
  it('are the ones the session screen showed, for every message of a conversation', async () => {
    await render(
      <Thread clientName="Alex" turns={conversation} pending={undefined} replying={false} afterLostAttempt={false} />,
    );
    const onScreen = screen.getAllByText(/ · turn \d+$/).map((node) => node.props.children as string);
    expect(onScreen).toHaveLength(conversation.length);
    const inReport = conversation.map(({ role, text }, index) =>
      evidenceLine({ turn: index + 1, speaker: role, quote: text }, 'Alex'),
    );
    expect(inReport).toEqual(conversation.map(({ text }, index) => `${onScreen[index]}: "${text}"`));
  });

  it('still match after a spoken turn, a reply that failed and was retried, and one that came too late', async () => {
    const reply = (text: string): ConversationAction => ({
      type: 'turn-result',
      at: 0,
      result: { kind: 'reply', reply: text, state: 'synthetic-state', remainingMs: 1000, warning: false },
    });
    const actions: ConversationAction[] = [
      { type: 'start-result', at: 0, result: { kind: 'started', state: 'synthetic-state', timeLimitMs: 1000, remainingMs: 1000 } },
      { type: 'voice-sent' },
      { ...reply('Synthetic answer 1'), heard: 'Synthetic question 1' } as ConversationAction,
      { type: 'draft', text: 'Synthetic question 2' },
      { type: 'send' },
      { type: 'turn-result', at: 0, result: { kind: 'retryable' } },
      { type: 'send' },
      reply('Synthetic answer 2'),
      { type: 'draft', text: 'Synthetic question 3' },
      { type: 'send' },
      { type: 'time-up' },
      reply('Synthetic answer 3'),
    ];
    const { turns } = actions.reduce(conversationReducer, initialConversation);
    // The server graded three pairs. The last reply came after the time, so the screen never showed it.
    const graded = conversation.slice(0, 6);
    expect(turns).toEqual(graded.slice(0, 5));

    await render(<Thread clientName="Alex" turns={turns} pending={undefined} replying={false} afterLostAttempt={false} />);
    const onScreen = screen.getAllByText(/ · turn \d+$/).map((node) => node.props.children as string);
    const inReport = graded.map(({ role, text }, index) =>
      evidenceLine({ turn: index + 1, speaker: role, quote: text }, 'Alex'),
    );
    expect(inReport).toEqual([
      ...turns.map(({ text }, index) => `${onScreen[index]}: "${text}"`),
      'Alex · turn 3: "Synthetic answer 3"',
    ]);
  });

  it.each([
    ['student', 1, 'You · turn 1: "Hello."'],
    ['client', 2, 'Alex · turn 1: "Hello."'],
    ['student', 3, 'You · turn 2: "Hello."'],
    ['client', 4, 'Alex · turn 2: "Hello."'],
    ['student', 499, 'You · turn 250: "Hello."'],
    ['client', 500, 'Alex · turn 250: "Hello."'],
  ] as const)('a %s message cited as %i', (speaker, turn, expected) => {
    expect(evidenceLine({ turn, speaker, quote: 'Hello.' }, 'Alex')).toBe(expected);
  });
});
