import { act, useRef, useState } from 'react';
import { Button } from '../../src/components/Button';
import { Checkbox } from '../../src/components/Checkbox';
import { Dialog } from '../../src/components/Dialog';
import { BodyText, type FocusTarget } from '../../src/components/Page';
import { SessionTimer } from '../../src/components/SessionTimer';
import { TextField } from '../../src/components/TextField';
import { buttonNamed, cleanupWeb, dropFocusWhenDisabled, finishModalAnimations, focusedName, press, renderWeb, ringedNames, tab } from './support/dom';

afterEach(cleanupWeb);

const noop = () => undefined;

describe('a button that waits (#241)', () => {
  let stop: () => void = noop;
  beforeEach(() => {
    stop = dropFocusWhenDisabled();
  });
  afterEach(() => stop());

  it('keeps the focus and the ring while it works and afterwards, and says it is busy', async () => {
    const { rerender } = await renderWeb(<Button label="Save notes" onPress={noop} />);
    await tab();
    const button = buttonNamed('Save notes');
    await rerender(<Button label="Save notes" busy onPress={noop} />);
    expect(document.activeElement).toBe(button);
    expect(ringedNames()).toEqual(['Save notes']);
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(button.getAttribute('aria-disabled')).toBe('true');
    await rerender(<Button label="Save notes" onPress={noop} />);
    expect(document.activeElement).toBe(button);
    expect(ringedNames()).toEqual(['Save notes']);
    expect(button.getAttribute('aria-disabled')).not.toBe('true');
  });

  it('ignores Enter, Space and clicks while it works', async () => {
    const onPress = jest.fn();
    const { rerender } = await renderWeb(<Button label="Save notes" busy onPress={onPress} />);
    await tab();
    expect(focusedName()).toBe('Save notes');
    await press('Enter');
    await press(' ');
    await act(async () => buttonNamed('Save notes').click());
    expect(onPress).not.toHaveBeenCalled();
    await rerender(<Button label="Save notes" onPress={onPress} />);
    await press('Enter');
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('is pressed once by a key that is held down, so a failing request is not sent over and over', async () => {
    const onPress = jest.fn();
    await renderWeb(<Button label="Save notes" onPress={onPress} />);
    await tab();
    await press('Enter');
    await press('Enter', { repeat: true });
    await press('Enter', { repeat: true });
    expect(onPress).toHaveBeenCalledTimes(1);
    await press('Enter');
    expect(onPress).toHaveBeenCalledTimes(2);
  });

  it('still lets a held arrow key scroll the page', async () => {
    await renderWeb(<Button label="Save notes" onPress={noop} />);
    await tab();
    const held = new KeyboardEvent('keydown', { key: 'ArrowDown', repeat: true, bubbles: true, cancelable: true });
    await act(async () => document.activeElement?.dispatchEvent(held));
    expect(held.defaultPrevented).toBe(false);
  });

  it('is out of reach, with no ring, when it is disabled as well', async () => {
    const { rerender } = await renderWeb(<Button label="Save notes" busy onPress={noop} />);
    await tab();
    await rerender(<Button label="Save notes" busy disabled onPress={noop} />);
    const button = buttonNamed('Save notes') as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(document.body);
    expect(ringedNames()).toEqual([]);
  });
});

describe('the focus ring of a button that was disabled for a while (#76)', () => {
  it('stays off afterwards when the browser dropped its focus', async () => {
    const stop = dropFocusWhenDisabled();
    const { rerender } = await renderWeb(<Button label="Save notes" onPress={noop} />);
    await tab();
    expect(ringedNames()).toEqual(['Save notes']);
    await rerender(<Button label="Save notes" disabled onPress={noop} />);
    expect(document.activeElement).toBe(document.body);
    expect(ringedNames()).toEqual([]);
    await rerender(<Button label="Save notes" onPress={noop} />);
    expect(ringedNames()).toEqual([]);
    await tab();
    expect(ringedNames()).toEqual(['Save notes']);
    stop();
  });

  it('comes back when the browser kept the focus on the button', async () => {
    const { rerender } = await renderWeb(<Button label="Save notes" onPress={noop} />);
    await tab();
    await rerender(<Button label="Save notes" disabled onPress={noop} />);
    expect(ringedNames()).toEqual([]);
    expect(focusedName()).toBe('Save notes');
    await rerender(<Button label="Save notes" onPress={noop} />);
    expect(ringedNames()).toEqual(['Save notes']);
  });
});

function CheckboxHarness({ disabled = false, onChange = noop }: { disabled?: boolean; onChange?(checked: boolean): void }) {
  const [checked, setChecked] = useState(false);
  return (
    <Checkbox
      label="Show captions"
      checked={checked}
      disabled={disabled}
      onChange={(next) => {
        onChange(next);
        setChecked(next);
      }}
    />
  );
}

function DialogHarness({ busy = false, onConfirm = noop }: { busy?: boolean; onConfirm?(): void }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<FocusTarget>(null);
  return (
    <>
      <Button ref={trigger} label="Leave" onPress={() => setOpen(true)} />
      <Dialog
        visible={open}
        title="Leave this session?"
        confirmLabel="Leave session"
        busy={busy}
        onConfirm={onConfirm}
        onCancel={() => setOpen(false)}
        returnFocusTo={trigger}
      >
        <BodyText>Your notes stay on this device.</BodyText>
      </Dialog>
    </>
  );
}

function checkbox() {
  const element = document.querySelector<HTMLElement>('[role="checkbox"]');
  if (!element) throw new Error('No checkbox on the page.');
  return element;
}

async function openDialog() {
  await tab();
  expect(focusedName()).toBe('Leave');
  await press('Enter');
  await finishModalAnimations();
}

describe('keyboard use on the web build', () => {
  it('moves through the controls with Tab and back with Shift+Tab, skipping unavailable ones', async () => {
    await renderWeb(<>
      <Button label="First" onPress={noop} />
      <TextField label="Session notes" value="" onChangeText={noop} />
      <Button label="Unavailable" disabled onPress={noop} />
      <Checkbox label="Show captions" checked={false} onChange={noop} />
      <Button label="Last" busy onPress={noop} />
    </>);
    const order: (string | null)[] = [];
    for (let step = 0; step < 3; step += 1) {
      await tab();
      order.push(focusedName());
    }
    expect(order).toEqual(['First', 'Session notes', 'Show captions']);
    await tab({ shift: true });
    expect(focusedName()).toBe('Session notes');
    await tab({ shift: true });
    expect(focusedName()).toBe('First');
  });

  it('renders buttons as native buttons, with unavailable ones disabled', async () => {
    await renderWeb(<>
      <Button label="Save" onPress={noop} />
      <Button label="Saving…" busy onPress={noop} />
    </>);
    expect(buttonNamed('Save').tagName).toBe('BUTTON');
    const busy = buttonNamed('Saving…');
    expect(busy.getAttribute('aria-busy')).toBe('true');
    expect(busy.getAttribute('aria-disabled')).toBe('true');
  });

  it.each([
    ['Enter', 'Enter'],
    ['Space', ' '],
  ])('activates a Button with %s', async (_name, key) => {
    const onPress = jest.fn();
    await renderWeb(<Button label="Save" onPress={onPress} />);
    await tab();
    await press(key);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('does not activate an unavailable Button from the keyboard', async () => {
    const onPress = jest.fn();
    await renderWeb(<Button label="Save" disabled onPress={onPress} />);
    buttonNamed('Save').focus();
    await press('Enter');
    await press(' ');
    expect(onPress).not.toHaveBeenCalled();
  });

  it('shows the focus ring when a Button gets keyboard focus', async () => {
    await renderWeb(<Button label="Save" onPress={noop} />);
    const before = buttonNamed('Save').className;
    await tab();
    expect(buttonNamed('Save').className).not.toBe(before);
  });

  it('toggles a Checkbox with Space, and keeps the page from scrolling', async () => {
    const onChange = jest.fn();
    await renderWeb(<CheckboxHarness onChange={onChange} />);
    await tab();
    expect(checkbox().getAttribute('aria-checked')).toBe('false');
    const event = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
    await press(' ');
    expect(checkbox().getAttribute('aria-checked')).toBe('true');
    await press(' ');
    expect(checkbox().getAttribute('aria-checked')).toBe('false');
    expect(onChange.mock.calls).toEqual([[true], [false]]);
    checkbox().dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it('ignores other keys on a Checkbox', async () => {
    const onChange = jest.fn();
    await renderWeb(<CheckboxHarness onChange={onChange} />);
    await tab();
    await press('a');
    await press('Tab');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('does not toggle an unavailable Checkbox with Space', async () => {
    const onChange = jest.fn();
    await renderWeb(<CheckboxHarness disabled onChange={onChange} />);
    checkbox().focus();
    await press(' ');
    expect(onChange).not.toHaveBeenCalled();
    expect(checkbox().getAttribute('aria-checked')).toBe('false');
  });

  it('opens a Dialog with focus on Cancel and keeps Tab and Shift+Tab inside it', async () => {
    await renderWeb(<DialogHarness />);
    await openDialog();
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog?.getAttribute('aria-label')).toBe('Leave this session?');
    expect(dialog?.getAttribute('aria-modal')).toBe('true');
    expect(focusedName()).toBe('Cancel');
    await tab();
    expect(focusedName()).toBe('Leave session');
    expect(dialog?.contains(document.activeElement)).toBe(true);
    await tab({ shift: true });
    expect(focusedName()).toBe('Cancel');
    await tab({ shift: true });
    expect(focusedName()).toBe('Leave session');
    await tab({ shift: true });
    expect(focusedName()).toBe('Cancel');
  });

  it('closes a Dialog with Escape and returns focus to the control that opened it', async () => {
    await renderWeb(<DialogHarness />);
    await openDialog();
    await press('Escape');
    await finishModalAnimations();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(focusedName()).toBe('Leave');
  });

  it('closes a Dialog with Cancel and returns focus the same way', async () => {
    await renderWeb(<DialogHarness />);
    await openDialog();
    await press('Enter');
    await finishModalAnimations();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(focusedName()).toBe('Leave');
  });

  it('confirms a Dialog from the keyboard', async () => {
    const onConfirm = jest.fn();
    await renderWeb(<DialogHarness onConfirm={onConfirm} />);
    await openDialog();
    await tab();
    await press(' ');
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('keeps a busy Dialog open on Escape', async () => {
    await renderWeb(<DialogHarness busy />);
    await openDialog();
    await press('Escape');
    await finishModalAnimations();
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
  });

  it('speaks timer thresholds through live regions on web, never every tick', async () => {
    const { rerender } = await renderWeb(<SessionTimer remainingSeconds={302} />);
    const polite = () => document.querySelector('[aria-live="polite"]')?.textContent;
    const assertive = () => document.querySelector('[aria-live="assertive"]')?.textContent;
    expect(document.querySelector('[role="timer"]')?.getAttribute('aria-live')).not.toBe('polite');
    await rerender(<SessionTimer remainingSeconds={301} />);
    expect([polite(), assertive()]).toEqual(['', '']);
    await rerender(<SessionTimer remainingSeconds={300} />);
    expect([polite(), assertive()]).toEqual(['5 minutes remaining.', '']);
    await rerender(<SessionTimer remainingSeconds={0} />);
    expect([polite(), assertive()]).toEqual(['', 'Time is up. The session has ended.']);
  });
});
