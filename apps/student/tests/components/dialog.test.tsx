import { createRef } from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { Dialog } from '../../src/components/Dialog';
import type { FocusTarget } from '../../src/components/Page';
import { BodyText } from '../../src/components/Page';
import { focusedLabels, spyOnAccessibility } from '../support/auth';

afterEach(() => {
  jest.restoreAllMocks();
});

type Props = Partial<Parameters<typeof Dialog>[0]>;

function dialog(props: Props = {}) {
  return (
    <Dialog
      visible
      title="Leave this session?"
      confirmLabel="Leave session"
      confirmTone="danger"
      onConfirm={jest.fn()}
      onCancel={jest.fn()}
      {...props}
    >
      <BodyText>Your notes stay on this device.</BodyText>
    </Dialog>
  );
}

function modalOf(element: ReturnType<typeof screen.getByText>) {
  let modal = element.parent;
  while (modal && typeof modal.props.onShow !== 'function') modal = modal.parent;
  if (!modal) throw new Error('The dialog is not inside a Modal.');
  return modal;
}

describe('Dialog', () => {
  it('is a modal dialog named by its visible title', async () => {
    await render(dialog());
    const element = screen.getByLabelText('Leave this session?');
    expect(element).toHaveProp('role', 'dialog');
    expect(element).toHaveProp('aria-modal', true);
    expect(element).toHaveProp('accessibilityViewIsModal', true);
    expect(screen.getByRole('header')).toHaveTextContent('Leave this session?');
    expect(screen.getByText('Your notes stay on this device.')).toBeVisible();
  });

  it('shows nothing while closed', async () => {
    await render(dialog({ visible: false }));
    expect(screen.queryByLabelText('Leave this session?')).toBeNull();
  });

  it('moves focus to Cancel when it opens', async () => {
    const { focus } = spyOnAccessibility();
    await render(dialog());
    await fireEvent(modalOf(screen.getByLabelText('Leave this session?')), 'show');
    expect(focusedLabels(focus)).toEqual(['Cancel']);
  });

  it('confirms and cancels through its buttons', async () => {
    const onConfirm = jest.fn();
    const onCancel = jest.fn();
    await render(dialog({ onConfirm, onCancel, cancelLabel: 'Stay' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Leave session' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Stay' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('cancels on a close request, such as the Android back button', async () => {
    const onCancel = jest.fn();
    await render(dialog({ onCancel }));
    await fireEvent(modalOf(screen.getByLabelText('Leave this session?')), 'requestClose');
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('while busy, reports it, blocks both buttons and ignores close requests', async () => {
    const onConfirm = jest.fn();
    const onCancel = jest.fn();
    await render(dialog({ busy: true, confirmLabel: 'Leaving…', onConfirm, onCancel }));
    const confirm = screen.getByRole('button', { name: 'Leaving…' });
    expect(confirm).toBeBusy();
    expect(confirm).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    await fireEvent.press(confirm);
    await fireEvent(modalOf(confirm), 'requestClose');
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('reads the confirm label aloud when it changes to show progress', async () => {
    await render(dialog());
    expect(screen.getByText('Leave session')).toHaveProp('accessibilityLiveRegion', 'polite');
  });

  it('returns focus to the given control when it closes', async () => {
    const { focus } = spyOnAccessibility();
    const trigger = createRef<FocusTarget>();
    const { rerender } = await render(<>
      <BodyText>Behind</BodyText>
      {dialog({ returnFocusTo: trigger })}
    </>);
    // A stand-in for the opening control, captured from a rendered element.
    (trigger as { current: FocusTarget | null }).current = screen.getByText('Behind') as unknown as FocusTarget;
    await rerender(<>
      <BodyText>Behind</BodyText>
      {dialog({ returnFocusTo: trigger, visible: false })}
    </>);
    expect(focus.mock.calls.filter(([, type]) => type === 'focus').map(([target]) => target)).toEqual([trigger.current]);
  });

  it('moves focus nowhere when it closes without a control to return to', async () => {
    const { focus } = spyOnAccessibility();
    const { rerender } = await render(dialog());
    await rerender(dialog({ visible: false }));
    expect(focus).not.toHaveBeenCalled();
  });

  it('does not move focus on first render while closed', async () => {
    const { focus } = spyOnAccessibility();
    const trigger = createRef<FocusTarget>();
    await render(dialog({ visible: false, returnFocusTo: trigger }));
    expect(focus).not.toHaveBeenCalled();
  });
});
