import { createRef } from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { Button } from '../../src/components/Button';
import { ActionButton, type FocusTarget } from '../../src/components/Page';
import { palette } from '../../src/theme/palette';

// The shared focus ring: 3px teal drawn 3px outside the control, so the page shows as a gap.
const ring = { outlineColor: palette.teal, outlineWidth: 3, outlineStyle: 'solid' as const, outlineOffset: 3 };

describe('Button', () => {
  it('is a button named by its visible label', async () => {
    await render(<Button label="Save notes" onPress={jest.fn()} />);
    expect(screen.getByRole('button', { name: 'Save notes' })).toBeEnabled();
  });

  it('can take a fuller accessible name while showing the short label', async () => {
    await render(<Button label="View scenario" accessibilityLabel="View scenario: Jordan, Routine intake" onPress={jest.fn()} />);
    expect(screen.getByRole('button', { name: 'View scenario: Jordan, Routine intake' })).toHaveTextContent('View scenario');
    expect(screen.queryByRole('button', { name: 'View scenario' })).toBeNull();
  });

  it('runs its action when pressed', async () => {
    const onPress = jest.fn();
    await render(<Button label="Save notes" onPress={onPress} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Save notes' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('exposes the disabled state and ignores presses', async () => {
    const onPress = jest.fn();
    await render(<Button label="Save notes" disabled onPress={onPress} />);
    const button = screen.getByRole('button', { name: 'Save notes' });
    expect(button).toBeDisabled();
    await fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('exposes the busy state, is unavailable while busy, and ignores presses', async () => {
    const onPress = jest.fn();
    await render(<Button label="Saving…" busy onPress={onPress} />);
    const button = screen.getByRole('button', { name: 'Saving…' });
    expect(button).toBeBusy();
    expect(button).toBeDisabled();
    await fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('is not busy by default', async () => {
    await render(<Button label="Save notes" onPress={jest.fn()} />);
    expect(screen.getByRole('button', { name: 'Save notes' })).not.toBeBusy();
  });

  it('gives a touch target at least 48 high', async () => {
    await render(<Button label="Save notes" onPress={jest.fn()} />);
    expect(screen.getByRole('button', { name: 'Save notes' })).toHaveStyle({ minHeight: 48 });
  });

  it('shows a white focus ring instead on a dark surface (the report\'s ink card, #38)', async () => {
    await render(<Button label="Leave report" tone="quiet" onDark onPress={jest.fn()} />);
    const button = screen.getByRole('button', { name: 'Leave report' });
    await fireEvent(button, 'focus');
    expect(button).toHaveStyle({ ...ring, outlineColor: palette.white });
  });

  it('shows the teal focus ring on an ivory gap while focused', async () => {
    await render(<Button label="Save notes" onPress={jest.fn()} />);
    const button = screen.getByRole('button', { name: 'Save notes' });
    expect(button).not.toHaveStyle({ outlineWidth: 3 });
    await fireEvent(button, 'focus');
    expect(button).toHaveStyle(ring);
    await fireEvent(button, 'blur');
    expect(button).not.toHaveStyle({ outlineWidth: 3 });
  });

  it.each(['secondary', 'quiet'] as const)(
    'keeps the %s edge while focused and draws the ring outside it, so focus looks clearly different',
    async (tone) => {
      await render(<Button label="Go" tone={tone} onPress={jest.fn()} />);
      const button = screen.getByRole('button', { name: 'Go' });
      await fireEvent(button, 'focus');
      expect(button).toHaveStyle({ ...ring, borderColor: palette.teal });
    },
  );

  it.each(['primary', 'danger'] as const)('keeps the %s fill under its edge while focused', async (tone) => {
    await render(<Button label="Go" tone={tone} onPress={jest.fn()} />);
    const button = screen.getByRole('button', { name: 'Go' });
    await fireEvent(button, 'focus');
    expect(button).toHaveStyle({ ...ring, borderColor: 'transparent' });
  });

  it.each([
    ['primary', palette.teal, palette.white],
    ['secondary', palette.sage, palette.tealDark],
    ['danger', palette.red, palette.white],
    ['quiet', palette.white, palette.teal],
  ] as const)('draws the %s tone with palette colours', async (tone, fill, text) => {
    await render(<Button label="Go" tone={tone} onPress={jest.fn()} />);
    expect(screen.getByRole('button', { name: 'Go' })).toHaveStyle({ backgroundColor: fill });
    expect(screen.getByText('Go')).toHaveStyle({ color: text });
  });

  it.each([
    ['secondary', palette.teal],
    ['quiet', palette.teal],
  ] as const)('gives the %s tone a visible edge', async (tone, edge) => {
    await render(<Button label="Go" tone={tone} onPress={jest.fn()} />);
    expect(screen.getByRole('button', { name: 'Go' })).toHaveStyle({ borderColor: edge });
  });

  it.each([
    ['primary', palette.tealDark],
    ['secondary', palette.border],
    ['danger', palette.ink],
    ['quiet', palette.sage],
  ] as const)('darkens the %s tone while pressed', async (tone, pressed) => {
    await render(<Button label="Go" tone={tone} onPress={jest.fn()} />);
    const button = screen.getByRole('button', { name: 'Go' });
    await fireEvent(button, 'pressIn');
    expect(button).toHaveStyle({ backgroundColor: pressed });
    await fireEvent(button, 'pressOut');
    expect(button).not.toHaveStyle({ backgroundColor: pressed });
  });

  it.each(['primary', 'secondary', 'danger', 'quiet'] as const)(
    'draws an unavailable %s button in the readable disabled colours',
    async (tone) => {
      await render(<Button label="Go" tone={tone} disabled onPress={jest.fn()} />);
      expect(screen.getByRole('button', { name: 'Go' })).toHaveStyle({ backgroundColor: palette.disabled });
      expect(screen.getByText('Go')).toHaveStyle({ color: palette.muted });
    },
  );

  it('reads label changes aloud only when asked to', async () => {
    await render(<>
      <Button label="Requesting…" announceLabel onPress={jest.fn()} />
      <Button label="Cancel" onPress={jest.fn()} />
    </>);
    expect(screen.getByText('Requesting…')).toHaveProp('accessibilityLiveRegion', 'polite');
    expect(screen.getByText('Cancel')).not.toHaveProp('accessibilityLiveRegion', 'polite');
  });

  it('fills its container and keeps the label centred when asked to', async () => {
    await render(<Button label="Go" fill onPress={jest.fn()} />);
    expect(screen.getByRole('button', { name: 'Go' })).toHaveStyle({ alignSelf: 'stretch', flexGrow: 1, justifyContent: 'center' });
  });

  it('keeps its own size by default', async () => {
    await render(<Button label="Go" onPress={jest.fn()} />);
    expect(screen.getByRole('button', { name: 'Go' })).not.toHaveStyle({ flexGrow: 1 });
  });

  it('is described by nearby words: the hint on iOS and Android, the id on the web', async () => {
    await render(<Button label="Go" description={{ id: 'go-hint', text: 'Tick the box first.' }} onPress={jest.fn()} />);
    const button = screen.getByRole('button', { name: 'Go' });
    expect(button).toHaveProp('accessibilityHint', 'Tick the box first.');
    expect(button).toHaveProp('aria-describedby', 'go-hint');
  });

  it('has no description unless given one', async () => {
    await render(<Button label="Go" onPress={jest.fn()} />);
    const button = screen.getByRole('button', { name: 'Go' });
    expect(button.props.accessibilityHint).toBeUndefined();
    expect(button.props['aria-describedby']).toBeUndefined();
  });

  it('gives callers a ref so focus can be moved to it', async () => {
    const ref = createRef<FocusTarget>();
    await render(<Button ref={ref} label="Go" onPress={jest.fn()} />);
    expect(ref.current).not.toBeNull();
  });

  it('is the same component Page.tsx exports as ActionButton', () => {
    expect(ActionButton).toBe(Button);
  });
});
