import { render, screen } from '@testing-library/react-native';
import { processColor } from 'react-native';
import { ClientAvatar, avatarTones } from '../../src/components/icons/ClientAvatar';
import { Icon, iconNames } from '../../src/components/icons/Icon';
import { avatarColours, palette } from '../../src/theme/palette';

const hiddenToo = { includeHiddenElements: true } as const;

describe('Icon', () => {
  it('has the fourteen reference icons', () => {
    expect([...iconNames].sort()).toEqual([
      'account', 'back', 'check', 'chevron', 'close', 'download', 'history', 'library', 'mic', 'send', 'share',
      'shield', 'sparkle', 'wifi',
    ]);
  });

  it.each(iconNames)('draws %s on a 24 by 24 grid with 1.8 round strokes', async (name) => {
    await render(<Icon name={name} />);
    expect(screen.getByTestId(`icon-${name}`, hiddenToo).props).toMatchObject({
      minX: 0,
      minY: 0,
      vbWidth: 24,
      vbHeight: 24,
      strokeWidth: 1.8,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      fill: 'none',
    });
  });

  it('is hidden from assistive technology by default', async () => {
    await render(<Icon name="check" />);
    const graphic = screen.getByTestId('graphic', hiddenToo);
    expect(screen.queryByRole('image')).toBeNull();
    expect(screen.queryByTestId('icon-check')).toBeNull();
    expect(graphic).toHaveProp('aria-hidden', true);
    expect(graphic).toHaveProp('accessible', false);
    expect(graphic).toHaveProp('importantForAccessibility', 'no-hide-descendants');
  });

  it('becomes one named image when given a label', async () => {
    await render(<Icon name="back" label="Go back" />);
    expect(screen.getByRole('image', { name: 'Go back' })).toBeVisible();
  });

  it('draws in ink unless given a colour, and scales to a size', async () => {
    const { rerender } = await render(<Icon name="mic" />);
    expect(screen.getByTestId('icon-mic', hiddenToo).props.stroke).toBe(palette.ink);
    await rerender(<Icon name="mic" color={palette.teal} size={18} />);
    expect(screen.getByTestId('icon-mic', hiddenToo).props.stroke).toBe(palette.teal);
    expect(screen.getByTestId('graphic', hiddenToo)).toHaveStyle({ width: 18, height: 18 });
  });
});

describe('ClientAvatar', () => {
  it('has a colourway for each scenario card tone', () => {
    expect(avatarTones).toEqual(['sage', 'lavender', 'amber']);
  });

  it.each(avatarTones)('paints the %s colourway on a 220 by 220 grid', async (tone) => {
    await render(<ClientAvatar tone={tone} />);
    expect(screen.getByTestId('client-avatar', hiddenToo).props).toMatchObject({ minX: 0, minY: 0, vbWidth: 220, vbHeight: 220 });
    const paint = (colour: string) => ({ type: 0, payload: processColor(colour) });
    expect(screen.getByTestId('avatar-background', hiddenToo).props.fill).toEqual(paint(avatarColours[tone].background));
    expect(screen.getByTestId('avatar-clothing', hiddenToo).props.fill).toEqual(paint(avatarColours[tone].clothing));
    expect(screen.getByTestId('avatar-hair', hiddenToo).props.fill).toEqual(paint(avatarColours[tone].hair));
  });

  it('is decorative by default, because the client name shows next to it (D-19)', async () => {
    await render(<ClientAvatar tone="sage" />);
    expect(screen.queryByRole('image')).toBeNull();
    expect(screen.getByTestId('graphic', hiddenToo)).toHaveProp('aria-hidden', true);
  });

  it('carries one image name when given a label, never a second one', async () => {
    await render(<ClientAvatar tone="amber" label="Simulated client" />);
    expect(screen.getAllByRole('image')).toHaveLength(1);
    expect(screen.getByRole('image', { name: 'Simulated client' })).toBeVisible();
  });

  it('can leave out the badge for small sizes', async () => {
    const { rerender } = await render(<ClientAvatar tone="sage" size={48} />);
    expect(screen.getByTestId('avatar-badge', hiddenToo)).toBeDefined();
    await rerender(<ClientAvatar tone="sage" size={48} badge={false} />);
    expect(screen.queryByTestId('avatar-badge', hiddenToo)).toBeNull();
  });
});
