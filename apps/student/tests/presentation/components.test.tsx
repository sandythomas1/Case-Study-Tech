import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { Banner } from '../../src/components/Banner';
import { Button } from '../../src/components/Button';
import { SessionTimer } from '../../src/components/SessionTimer';
import { Brand } from '../../src/components/presentation/Brand';
import { HeaderTabs, TabBarLabel } from '../../src/components/presentation/Navigation';
import { Notice } from '../../src/components/presentation/Notice';
import { PageHeader } from '../../src/components/presentation/PageHeader';
import { ScenarioCard, eyebrowColours } from '../../src/components/presentation/ScenarioCard';
import { SessionHeader } from '../../src/components/presentation/SessionHeader';
import { layout } from '../../src/theme/layout';
import { contrastPairs, palette, type PaletteToken } from '../../src/theme/palette';
import { radii } from '../../src/theme/radii';
import { typography } from '../../src/theme/typography';
import { spyOnAccessibility } from '../support/auth';

const hiddenToo = { includeHiddenElements: true } as const;
const noop = () => undefined;

afterEach(() => {
  jest.restoreAllMocks();
});

describe('Banner appearance and icon (T4)', () => {
  it('draws a decorative icon per tone', async () => {
    await render(<Banner tone="warning" title="Supplied title." />);
    expect(screen.getByTestId('icon-shield', hiddenToo)).toBeDefined();
    expect(screen.queryByRole('image')).toBeNull();
  });

  it('can look like another tone while keeping its own role', async () => {
    spyOnAccessibility();
    await render(<Banner tone="info" appearance="warning" title="Supplied title." />);
    const message = screen.getByRole('status');
    expect(message.parent).toHaveStyle({ backgroundColor: palette.amber, borderLeftColor: palette.amberInk });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('takes a replacement icon', async () => {
    await render(<Banner tone="error" icon="wifi" title="Supplied title." />);
    expect(screen.getByTestId('icon-wifi', hiddenToo)).toBeDefined();
    expect(screen.queryByTestId('icon-shield', hiddenToo)).toBeNull();
  });

  it('uses the notice radius', async () => {
    await render(<Banner tone="error" title="Supplied title." />);
    expect(screen.getByRole('alert').parent).toHaveStyle({ borderRadius: radii.notice });
  });
});

describe('Button icon (T4)', () => {
  it('hugs its label unless asked to fill its container', async () => {
    const { rerender } = await render(<Button label="Go" onPress={noop} />);
    expect(screen.getByRole('button')).not.toHaveStyle({ alignSelf: 'stretch' });
    await rerender(<Button label="Go" fullWidth onPress={noop} />);
    expect(screen.getByRole('button')).toHaveStyle({ alignSelf: 'stretch', justifyContent: 'space-between' });
  });

  it('draws a decorative icon in the label colour without changing the name', async () => {
    await render(<Button tone="quiet" label="Go" icon="chevron" iconPosition="trailing" onPress={noop} />);
    expect(screen.getByRole('button', { name: 'Go' })).toBeVisible();
    expect(screen.getByTestId('icon-chevron', hiddenToo).props.stroke).toBe(palette.teal);
  });

  it('draws the icon muted when the button is unavailable', async () => {
    await render(<Button label="Go" icon="send" disabled onPress={noop} />);
    expect(screen.getByTestId('icon-send', hiddenToo).props.stroke).toBe(palette.muted);
  });

  it('uses the control radius and DM Sans', async () => {
    await render(<Button label="Go" onPress={noop} />);
    expect(screen.getByRole('button')).toHaveStyle({ borderRadius: radii.control });
    expect(screen.getByText('Go')).toHaveStyle({ fontFamily: typography.button.fontFamily, fontWeight: '600' });
  });
});

describe('SessionTimer pill (T4)', () => {
  it('sits in a sage pill with tabular figures', async () => {
    await render(<SessionTimer remainingSeconds={301} />);
    expect(screen.getByRole('timer')).toHaveStyle({ backgroundColor: palette.sage, borderRadius: radii.pill });
    expect(screen.getByText('05:01')).toHaveStyle({ fontVariant: ['tabular-nums'] });
  });
});

describe('Brand', () => {
  it('shows the supplied name beside a decorative mark, not as a heading', async () => {
    await render(<Brand name="Supplied name" />);
    expect(screen.getByText('Supplied name')).toBeVisible();
    expect(screen.queryByRole('heading')).toBeNull();
    expect(screen.getByTestId('icon-sparkle', hiddenToo)).toBeDefined();
    expect(screen.queryByRole('image')).toBeNull();
  });
});

describe('Notice', () => {
  it.each([
    ['standard', palette.sage, palette.teal],
    ['content', palette.amber, palette.amberInk],
  ] as const)('draws a %s notice and announces it politely', async (kind, background, edge) => {
    const { announce } = spyOnAccessibility();
    await render(<Notice kind={kind} title="Supplied title.">Supplied sentence.</Notice>);
    const message = screen.getByRole('status');
    expect(message).toHaveTextContent('Supplied title. Supplied sentence.');
    expect(message.parent).toHaveStyle({ backgroundColor: background, borderLeftColor: edge });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(announce).toHaveBeenCalledWith('Supplied title. Supplied sentence.');
  });
});

describe('PageHeader', () => {
  it('gives the screen one level-1 heading with an eyebrow and introduction', async () => {
    await render(<PageHeader eyebrow="Supplied eyebrow" title="Supplied title" intro="Supplied introduction." />);
    const heading = screen.getByRole('heading', { name: 'Supplied title' });
    expect(heading).toHaveProp('aria-level', 1);
    expect(screen.getByText('Supplied eyebrow')).toHaveStyle({ textTransform: 'uppercase', color: palette.teal });
    expect(screen.getByText('Supplied introduction.')).toBeVisible();
  });

  it('uses the compact title size on a phone and the larger feature size when asked', async () => {
    const { rerender } = await render(<PageHeader title="Supplied title" />);
    expect(screen.getByRole('heading')).toHaveStyle({ fontSize: 30 });
    await rerender(<PageHeader title="Supplied title" size="feature" />);
    expect(screen.getByRole('heading')).toHaveStyle({ fontSize: 29 });
  });

  it('leaves out the eyebrow and introduction when not given', async () => {
    await render(<PageHeader title="Supplied title" />);
    expect(screen.getAllByText(/./)).toHaveLength(1);
  });
});

describe('SessionHeader', () => {
  it('shows the client as the heading with the timer and end action slots', async () => {
    await render(
      <SessionHeader
        title="Supplied client"
        subtitle="Supplied subtitle"
        avatarTone="lavender"
        timer={<SessionTimer remainingSeconds={600} />}
        endAction={<Button tone="danger" label="Supplied end" onPress={noop} />}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Supplied client' })).toHaveProp('aria-level', 1);
    expect(screen.getByText('Supplied subtitle')).toBeVisible();
    expect(screen.getByRole('timer')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Supplied end' })).toBeVisible();
    expect(screen.queryByRole('image')).toBeNull();
    expect(screen.getByTestId('session-header')).toHaveStyle({ minHeight: layout.header.session.stacked, backgroundColor: palette.white });
  });

  it('can leave the end action out once the attempt has ended (D-5)', async () => {
    await render(<SessionHeader title="Supplied client" timer={<SessionTimer remainingSeconds={60} />} />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('shows the end action unavailable when the screen passes it disabled (D-5)', async () => {
    const onPress = jest.fn();
    await render(<SessionHeader title="Supplied client" endAction={<Button label="Supplied end" disabled onPress={onPress} />} />);
    const end = screen.getByRole('button', { name: 'Supplied end' });
    expect(end).toBeDisabled();
    fireEvent.press(end);
    expect(onPress).not.toHaveBeenCalled();
  });
});

describe('ScenarioCard', () => {
  it.each(['sage', 'lavender', 'amber'] as const)('draws the %s tone with words supplied by the screen', async (tone) => {
    const onAction = jest.fn();
    await render(
      <ScenarioCard
        tone={tone}
        eyebrow="Supplied eyebrow"
        clientName="Supplied client"
        objective="Supplied objective."
        badge="Supplied badge"
        actionLabel="Supplied action"
        onAction={onAction}
      />,
    );
    expect(screen.getByTestId('scenario-card')).toHaveStyle({ backgroundColor: palette[tone], borderRadius: radii.card });
    expect(screen.getByRole('heading', { name: 'Supplied client' })).toHaveProp('aria-level', 2);
    expect(screen.getByText('Supplied eyebrow')).toHaveStyle({ color: eyebrowColours[tone] });
    expect(screen.getByText('Supplied objective.')).toBeVisible();
    expect(screen.getByText('Supplied badge')).toBeVisible();
    expect(screen.queryByRole('image')).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: 'Supplied action' }));
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it('stretches the action across the card with the chevron at the end, as in capture web-03', async () => {
    await render(<ScenarioCard tone="sage" eyebrow="E" clientName="C" objective="O" actionLabel="A" onAction={noop} />);
    expect(screen.getByRole('button', { name: 'A' })).toHaveStyle({ alignSelf: 'stretch', justifyContent: 'space-between' });
    const parts = screen.getByRole('button', { name: 'A' }).children.filter((child) => typeof child !== 'string');
    expect(parts).toHaveLength(2);
    expect(parts[0]).toHaveTextContent('A');
    expect(within(parts[1]).getByTestId('icon-chevron', hiddenToo)).toBeDefined();
  });

  it('passes a fuller accessible name to its action and still shows the short label', async () => {
    const onAction = jest.fn();
    await render(
      <ScenarioCard tone="sage" eyebrow="E" clientName="C" objective="O" actionLabel="A" actionAccessibilityLabel="A: C, E" onAction={onAction} />,
    );
    const action = screen.getByRole('button', { name: 'A: C, E' });
    expect(action).toHaveTextContent('A');
    fireEvent.press(action);
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it('speaks a middle dot in the badge as a comma and shows it as written', async () => {
    await render(<ScenarioCard tone="amber" eyebrow="E" clientName="C" objective="O" badge="First part · second part" actionLabel="A" onAction={noop} />);
    expect(screen.getByText('First part · second part')).toHaveProp('accessibilityLabel', 'First part, second part');
  });

  it('lets a long badge shrink and wrap beside an avatar that keeps its size', async () => {
    await render(
      <ScenarioCard tone="amber" eyebrow="E" clientName="C" objective="O" badge="Sensitive content · explicit opt-in" actionLabel="A" onAction={noop} />,
    );
    expect(screen.getByTestId('scenario-card-badge')).toHaveStyle({ flexShrink: 1, minWidth: 0 });
    expect(screen.getByText('Sensitive content · explicit opt-in')).toHaveStyle({ textAlign: 'center' });
    expect(screen.getByText('Sensitive content · explicit opt-in')).not.toHaveProp('numberOfLines');
    expect(screen.getByTestId('scenario-card-avatar')).toHaveStyle({ flexShrink: 0 });
  });

  it('gives a badge without a middle dot no separate spoken name', async () => {
    await render(<ScenarioCard tone="sage" eyebrow="E" clientName="C" objective="O" badge="Plain badge" actionLabel="A" onAction={noop} />);
    expect(screen.getByText('Plain badge')).not.toHaveProp('accessibilityLabel');
  });

  it('leaves out the badge when none is given', async () => {
    await render(<ScenarioCard tone="sage" eyebrow="E" clientName="C" objective="O" actionLabel="A" onAction={noop} />);
    expect(screen.getAllByText(/./).map((node) => node.props.children)).toEqual(['E', 'C', 'O', 'A']);
  });
});

describe('HeaderTabs and TabBarLabel', () => {
  const items = (onPress = noop) => [
    { key: 'a', label: 'First', href: '/first', current: true, onPress },
    { key: 'b', label: 'Second', href: '/second', current: false, onPress },
  ];

  it('exposes the current tab as selected on iOS and Android, not by colour alone (D-23)', async () => {
    await render(<HeaderTabs label="Supplied landmark" items={items()} />);
    expect(screen.getByRole('button', { name: 'First', selected: true })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Second', selected: false })).toBeVisible();
    expect(screen.getByRole('button', { name: 'First' })).toHaveStyle({ backgroundColor: palette.sage, minHeight: layout.minControl.tab });
  });

  it('runs the tab’s action when pressed', async () => {
    const onPress = jest.fn();
    await render(<HeaderTabs label="Supplied landmark" items={items(onPress)} />);
    fireEvent.press(screen.getByRole('button', { name: 'Second' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('underlines the selected bottom tab label as a cue beyond colour', async () => {
    const { rerender } = await render(<TabBarLabel focused color={palette.tealDark}>Supplied</TabBarLabel>);
    expect(screen.getByText('Supplied')).toHaveStyle({ textDecorationLine: 'underline', fontWeight: '700', color: palette.tealDark });
    await rerender(<TabBarLabel focused={false} color={palette.muted}>Supplied</TabBarLabel>);
    expect(screen.getByText('Supplied')).toHaveStyle({ textDecorationLine: 'none', fontWeight: '400', color: palette.muted });
  });
});

describe('contrast pairs for the presentation components (T7)', () => {
  const has = (foreground: PaletteToken, background: PaletteToken) =>
    contrastPairs.some((pair) => pair.foreground === foreground && pair.background === background);

  it.each([
    ['teal', 'sage'],
    ['purple', 'lavender'],
    ['amberInk', 'amber'],
    ['ink', 'sage'],
    ['ink', 'lavender'],
    ['ink', 'amber'],
    ['muted', 'sage'],
    ['tealDark', 'sage'],
    ['teal', 'white'],
    ['ink', 'white'],
    ['muted', 'white'],
    ['teal', 'lavender'],
    ['teal', 'amber'],
  ] as const)('checks %s on %s', (foreground, background) => {
    expect(has(foreground, background)).toBe(true);
  });
});
