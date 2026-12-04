import { fireEvent, render, screen } from '@testing-library/react-native';
import { Checkbox } from '../../src/components/Checkbox';
import { palette } from '../../src/theme/palette';

// The box and tick are hidden from assistive tech; the checkbox role and state carry the meaning.
const decorative = { includeHiddenElements: true };

describe('Checkbox', () => {
  it('is a checkbox named by its visible label', async () => {
    await render(<Checkbox label="Show captions" checked={false} onChange={jest.fn()} />);
    expect(screen.getByText('Show captions')).toBeVisible();
    expect(screen.getByRole('checkbox', { name: 'Show captions' })).not.toBeChecked();
  });

  it('reports the checked state', async () => {
    await render(<Checkbox label="Show captions" checked onChange={jest.fn()} />);
    expect(screen.getByRole('checkbox', { name: 'Show captions' })).toBeChecked();
  });

  it.each([
    [false, true],
    [true, false],
  ])('asks to change from %s to %s when pressed', async (checked, next) => {
    const onChange = jest.fn();
    await render(<Checkbox label="Show captions" checked={checked} onChange={onChange} />);
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Show captions' }));
    expect(onChange).toHaveBeenCalledWith(next);
  });

  it('is controlled: pressing does not change the state its owner gave it', async () => {
    await render(<Checkbox label="Show captions" checked={false} onChange={jest.fn()} />);
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Show captions' }));
    expect(screen.getByRole('checkbox', { name: 'Show captions' })).not.toBeChecked();
  });

  it('ignores presses while unavailable and reports it', async () => {
    const onChange = jest.fn();
    await render(<Checkbox label="Show captions" checked={false} disabled onChange={onChange} />);
    const box = screen.getByRole('checkbox', { name: 'Show captions' });
    expect(box).toBeDisabled();
    await fireEvent.press(box);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('gives a touch target at least 48 high', async () => {
    await render(<Checkbox label="Show captions" checked={false} onChange={jest.fn()} />);
    expect(screen.getByRole('checkbox', { name: 'Show captions' })).toHaveStyle({ minHeight: 48 });
  });

  it('draws an empty box with the input border edge when unchecked', async () => {
    await render(<Checkbox label="Show captions" checked={false} onChange={jest.fn()} />);
    expect(screen.getByTestId('checkbox-box', decorative)).toHaveStyle({ borderColor: palette.inputBorder, backgroundColor: palette.white });
    expect(screen.queryByTestId('checkbox-mark', decorative)).toBeNull();
  });

  it('shows a check mark and a teal fill when checked, so state never depends on colour alone', async () => {
    await render(<Checkbox label="Show captions" checked onChange={jest.fn()} />);
    expect(screen.getByTestId('checkbox-box', decorative)).toHaveStyle({ borderColor: palette.teal, backgroundColor: palette.teal });
    expect(screen.getByTestId('checkbox-mark', decorative)).toHaveStyle({ borderColor: palette.white });
  });

  it('shows the focus ring while focused', async () => {
    await render(<Checkbox label="Show captions" checked={false} onChange={jest.fn()} />);
    const box = screen.getByRole('checkbox', { name: 'Show captions' });
    await fireEvent(box, 'focus');
    expect(box).toHaveStyle({ outlineColor: palette.teal, outlineWidth: 3, outlineStyle: 'solid', outlineOffset: 3 });
    await fireEvent(box, 'blur');
    expect(box).not.toHaveStyle({ outlineWidth: 3 });
  });
});
