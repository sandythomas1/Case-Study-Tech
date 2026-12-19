import { render, screen } from '@testing-library/react-native';
import { evidenceLine } from '../../src/report/sections';
import type { Turn } from '../../src/session/conversation';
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
