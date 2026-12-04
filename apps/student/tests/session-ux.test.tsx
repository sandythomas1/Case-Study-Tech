import { createRef } from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { Platform, Text } from 'react-native';
import { SessionHeader } from '../src/components/presentation/SessionHeader';
import { heightForLines, type TextFieldInput } from '../src/components/TextField';
import { Composer } from '../src/session/Composer';
import { sessionCopy } from '../src/session/copy';
import { palette } from '../src/theme/palette';
import { typography } from '../src/theme/typography';

const name = 'Jordan';

type ComposerState = { value?: string; editable?: boolean; sending?: boolean };

function composer({ value = '', editable = true, sending = false }: ComposerState = {}) {
  return (
    <Composer
      clientName={name}
      value={value}
      editable={editable}
      sending={sending}
      sendable={!sending && value.trim() !== ''}
      rejected={false}
      onChange={jest.fn()}
      onSend={jest.fn()}
      inputRef={createRef<TextFieldInput>()}
    />
  );
}

const box = () => screen.getByLabelText(sessionCopy.composer.label);
// The content height an input reports for this many lines of text, padding included.
const contentFor = (lines: number) => lines * (typography.body.lineHeight ?? 23) + 24;
const growTo = (lines: number) =>
  fireEvent(box(), 'contentSizeChange', { nativeEvent: { contentSize: { width: 300, height: contentFor(lines) } } });

describe('the message box while the client replies (SHOULD-FIX 1)', () => {
  it('looks read-only and says when the student can write again', async () => {
    await render(composer({ editable: false, sending: true }));
    expect(box()).toHaveProp('editable', false);
    expect(box()).toHaveProp('placeholder', `You can write again when ${name} replies.`);
    expect(box()).toHaveStyle({ backgroundColor: palette.disabled, color: palette.muted });
  });

  it('looks writable and invites a response otherwise', async () => {
    await render(composer());
    expect(box()).toHaveProp('placeholder', sessionCopy.composer.placeholder(name));
    expect(box()).toHaveStyle({ backgroundColor: palette.white, color: palette.ink });
  });

  it('shows a message that comes back after a failed turn, at the size it had', async () => {
    const view = await render(composer({ value: 'A long message' }));
    await growTo(4);
    await view.rerender(composer({ editable: false, sending: true }));
    expect(box()).toHaveStyle({ height: heightForLines(4) });
    await view.rerender(composer({ value: 'A long message' }));
    expect(box()).toHaveDisplayValue('A long message');
    expect(box()).toHaveProp('editable', true);
    expect(box()).toHaveStyle({ height: heightForLines(4) });
  });
});

describe('the message box size (SHOULD-FIX 3)', () => {
  it('starts at 2 whole lines', async () => {
    await render(composer());
    expect(box()).toHaveStyle({ height: heightForLines(2) });
    expect(heightForLines(2)).toBe(2 * 23 + 2 * (12 + 2));
  });

  it('grows with the message, line by line, up to 5 lines and then scrolls', async () => {
    await render(composer({ value: 'text' }));
    await growTo(1);
    expect(box()).toHaveStyle({ height: heightForLines(2) });
    await growTo(3);
    expect(box()).toHaveStyle({ height: heightForLines(3) });
    await growTo(9);
    expect(box()).toHaveStyle({ height: heightForLines(5) });
  });

  it('goes back to 2 lines once the message is sent', async () => {
    const view = await render(composer({ value: 'text' }));
    await growTo(5);
    await view.rerender(composer({ editable: false, sending: true }));
    await view.rerender(composer());
    expect(box()).toHaveStyle({ height: heightForLines(2) });
  });
});

describe('the over-limit error (NIT 5)', () => {
  it('says how far over the limit the message is', () => {
    expect(sessionCopy.composer.tooLong(1)).toBe('Your message is 1 character over the 2,000-character limit. Shorten it to send.');
    expect(sessionCopy.composer.tooLong(1250)).toBe(
      'Your message is 1,250 characters over the 2,000-character limit. Shorten it to send.',
    );
  });

  it('counts the characters past 2,000 in the box', async () => {
    await render(composer({ value: 'a'.repeat(2015) }));
    expect(screen.getByText('Your message is 15 characters over the 2,000-character limit. Shorten it to send.')).toBeVisible();
  });
});

describe('the session copy (SHOULD-FIX 2, NIT 4, NIT 8)', () => {
  it('warns in the end dialog that an unsent message is cleared', () => {
    expect(sessionCopy.confirmEnd.body).toBe(
      "You won't be able to continue this conversation, and anything you haven't sent will be cleared.",
    );
  });

  it('says on the lost card that something went wrong, without a cause', () => {
    expect(sessionCopy.lost.body).toBe(
      'Something went wrong and the conversation was lost. Nothing from it was scored or saved. You can start again with a new conversation.',
    );
  });

  it('says offline that sending comes back with the connection', () => {
    expect(sessionCopy.offline.body).toBe(
      "Practice requires an internet connection. Your conversation is still here, and the time keeps running. You can send again when you're back online.",
    );
  });
});

describe('the session header on a phone (NIT 6)', () => {
  const timer = <Text testID="timer">9:58</Text>;
  const end = <Text testID="end">End session</Text>;
  const controls = () => screen.getByTestId('session-header-controls');

  it('puts the timer at the left and End session at the right of a row of their own', async () => {
    await render(<SessionHeader title={name} timer={timer} endAction={end} />);
    expect(controls()).toHaveStyle({ width: '100%', justifyContent: 'space-between' });
    expect(controls().children.map((child) => (typeof child === 'string' ? child : child.props.testID))).toEqual(['timer', 'end']);
  });

  it('keeps the timer in that row once End session is gone', async () => {
    await render(<SessionHeader title={name} timer={timer} />);
    expect(controls()).toHaveStyle({ width: '100%', justifyContent: 'space-between' });
    expect(screen.getByTestId('timer')).toBeVisible();
  });

  it('keeps the controls beside the client on the wide web layout', async () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    try {
      await render(<SessionHeader title={name} timer={timer} endAction={end} />);
      expect(controls()).not.toHaveStyle({ width: '100%' });
    } finally {
      jest.restoreAllMocks();
    }
  });
});
