import { fireEvent, render, screen } from '@testing-library/react-native';
import { TextField } from '../../src/components/TextField';
import { palette } from '../../src/theme/palette';

// The shared focus ring: 3px teal drawn 3px outside the control, so the page shows as a gap.
const ring = { outlineColor: palette.teal, outlineWidth: 3, outlineStyle: 'solid' as const, outlineOffset: 3 };

describe('TextField', () => {
  it('shows its label and is named by it', async () => {
    await render(<TextField label="Session notes" value="" onChangeText={jest.fn()} />);
    expect(screen.getByText('Session notes')).toBeVisible();
    expect(screen.getByLabelText('Session notes')).toHaveDisplayValue('');
  });

  it('passes typed text to its owner', async () => {
    const onChangeText = jest.fn();
    await render(<TextField label="Session notes" value="" onChangeText={onChangeText} />);
    await fireEvent.changeText(screen.getByLabelText('Session notes'), 'Client seemed calmer');
    expect(onChangeText).toHaveBeenCalledWith('Client seemed calmer');
  });

  it('ties the label to the input by id', async () => {
    await render(<TextField label="Session notes" value="" onChangeText={jest.fn()} />);
    const input = screen.getByLabelText('Session notes');
    const labelId = screen.getByText('Session notes').props.nativeID as string;
    expect(labelId).toEqual(expect.any(String));
    expect(input).toHaveProp('aria-labelledby', labelId);
  });

  it('shows an optional hint and links it to the input', async () => {
    await render(<TextField label="Session notes" hint="Only you can see these." value="" onChangeText={jest.fn()} />);
    const hint = screen.getByText('Only you can see these.');
    const input = screen.getByLabelText('Session notes');
    expect(input).toHaveProp('aria-describedby', hint.props.nativeID);
    expect(input).toHaveProp('accessibilityHint', 'Only you can see these.');
  });

  it('has no description and is valid when it has no hint or error', async () => {
    await render(<TextField label="Session notes" value="" onChangeText={jest.fn()} />);
    const input = screen.getByLabelText('Session notes');
    expect(input).not.toHaveProp('aria-describedby');
    expect(input).toHaveProp('aria-invalid', false);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows an error as an assertive alert, links it, and marks the input invalid', async () => {
    await render(
      <TextField label="Session notes" hint="Only you can see these." error="Notes can't be empty." value="" onChangeText={jest.fn()} />,
    );
    const error = screen.getByRole('alert');
    expect(error).toHaveTextContent("Notes can't be empty.");
    expect(error).toHaveProp('accessibilityLiveRegion', 'assertive');
    const input = screen.getByLabelText('Session notes');
    const hintId = screen.getByText('Only you can see these.').props.nativeID as string;
    expect(input).toHaveProp('aria-describedby', `${hintId} ${error.props.nativeID as string}`);
    expect(input).toHaveProp('aria-invalid', true);
    expect(input).toHaveProp('accessibilityHint', "Notes can't be empty. Only you can see these.");
  });

  it('gives each field its own ids', async () => {
    await render(<>
      <TextField label="First" hint="One" value="" onChangeText={jest.fn()} />
      <TextField label="Second" hint="Two" value="" onChangeText={jest.fn()} />
    </>);
    expect(screen.getByText('One').props.nativeID).not.toEqual(screen.getByText('Two').props.nativeID);
  });

  it('draws its edge in the input border colour, and red when in error', async () => {
    const { rerender } = await render(<TextField label="Notes" value="" onChangeText={jest.fn()} />);
    expect(screen.getByLabelText('Notes')).toHaveStyle({ borderColor: palette.inputBorder, minHeight: 48 });
    await rerender(<TextField label="Notes" error="Too long." value="" onChangeText={jest.fn()} />);
    expect(screen.getByLabelText('Notes')).toHaveStyle({ borderColor: palette.red });
  });

  it('shows the focus ring while focused', async () => {
    const onFocus = jest.fn();
    await render(<TextField label="Notes" value="" onChangeText={jest.fn()} onFocus={onFocus} />);
    const input = screen.getByLabelText('Notes');
    await fireEvent(input, 'focus');
    expect(input).toHaveStyle(ring);
    expect(onFocus).toHaveBeenCalledTimes(1);
    await fireEvent(input, 'blur');
    expect(input).not.toHaveStyle({ outlineWidth: 3 });
  });

  it('keeps its edge while focused, with the ring outside it', async () => {
    await render(<TextField label="Notes" value="" onChangeText={jest.fn()} />);
    const input = screen.getByLabelText('Notes');
    await fireEvent(input, 'focus');
    expect(input).toHaveStyle({ borderColor: palette.inputBorder });
  });

  it('shows placeholder text in the muted colour, which is readable on the field', async () => {
    await render(<TextField label="Notes" placeholder="Type your notes" value="" onChangeText={jest.fn()} />);
    expect(screen.getByLabelText('Notes')).toHaveProp('placeholderTextColor', palette.muted);
  });

  it('can be made read-only', async () => {
    await render(<TextField label="Notes" value="Saved" editable={false} onChangeText={jest.fn()} />);
    expect(screen.getByLabelText('Notes')).not.toBeEnabled();
  });
});
