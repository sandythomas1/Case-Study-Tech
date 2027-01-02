import { render, screen, within } from '@testing-library/react-native';
import { Text } from 'react-native';
import { SessionCard } from '../src/session/SessionCard';
import { palette } from '../src/theme/palette';

// #60 F-8: the session's recovery cards (voice interrupted *-12, conversation lost *-13) follow the
// same centred pattern as the report's recovery cards: an icon tile, centred words and full-width
// actions. Every other session card keeps its plain layout.
const hidden = { includeHiddenElements: true } as const;

function renderCard(tone: 'plain' | 'amber') {
  return render(
    <SessionCard eyebrow="Supplied eyebrow" title="Supplied title" level={2} body={['Supplied body.']} tone={tone}>
      <Text>Supplied action</Text>
    </SessionCard>,
  );
}

describe('SessionCard', () => {
  it('centres an amber recovery card under a decorative connection tile, with full-width actions', async () => {
    await renderCard('amber');
    const card = screen.getByTestId('session-card');
    expect(card).toHaveStyle({ backgroundColor: palette.amber });
    const tile = screen.getByTestId('session-card-icon', hidden);
    expect(within(tile).getByTestId('icon-wifi', hidden)).toBeDefined();
    expect(screen.getByRole('heading', { name: 'Supplied title' })).toHaveStyle({ textAlign: 'center', color: palette.amberInk });
    expect(screen.getByText('Supplied body.')).toHaveStyle({ textAlign: 'center' });
    expect(screen.getByTestId('session-card-actions')).toHaveStyle({ alignItems: 'stretch' });
  });

  it('shows a microphone tile when the card is about the microphone (*-09)', async () => {
    await render(
      <SessionCard icon="mic" title="Supplied title" level={1} body={['Supplied body.']} tone="amber">
        <Text>Supplied action</Text>
      </SessionCard>,
    );
    const tile = screen.getByTestId('session-card-icon', hidden);
    expect(within(tile).getByTestId('icon-mic', hidden)).toBeDefined();
    expect(within(tile).queryByTestId('icon-wifi', hidden)).toBeNull();
  });

  it('keeps a plain card left-aligned with no icon tile', async () => {
    await renderCard('plain');
    expect(screen.queryByTestId('session-card-icon', hidden)).toBeNull();
    expect(screen.getByRole('heading', { name: 'Supplied title' })).not.toHaveStyle({ textAlign: 'center' });
    expect(screen.getByTestId('session-card-actions')).toHaveStyle({ alignItems: 'flex-start' });
  });
});
