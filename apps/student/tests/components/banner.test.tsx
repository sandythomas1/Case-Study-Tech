import { render, screen } from '@testing-library/react-native';
import { Banner } from '../../src/components/Banner';
import { palette } from '../../src/theme/palette';
import { spyOnAccessibility } from '../support/auth';

afterEach(() => {
  jest.restoreAllMocks();
});

describe('Banner', () => {
  it.each([
    ['info', 'status', 'polite'],
    ['success', 'status', 'polite'],
    ['warning', 'alert', 'assertive'],
    ['error', 'alert', 'assertive'],
  ] as const)('gives the %s tone role %s and a %s live region, led by its bold title', async (tone, role, live) => {
    await render(
      <Banner tone={tone} title="You're offline.">Practice requires an internet connection.</Banner>,
    );
    const message = screen.getByRole(role);
    expect(message).toHaveTextContent("You're offline. Practice requires an internet connection.");
    expect(message).toHaveProp('accessibilityLiveRegion', live);
    expect(screen.getByText("You're offline.")).toHaveStyle({ fontWeight: '700' });
  });

  it.each(['info', 'success', 'warning', 'error'] as const)('adds no category word to a %s message', async (tone) => {
    await render(<Banner tone={tone} title="Saved.">Your notes are on this device.</Banner>);
    expect(screen.getByRole(tone === 'info' || tone === 'success' ? 'status' : 'alert')).toHaveTextContent(
      'Saved. Your notes are on this device.',
    );
    expect(screen.queryByText(/Note:|Done:|Warning:|Error:/)).toBeNull();
  });

  it('can be just the title', async () => {
    await render(<Banner tone="error" title="We couldn't complete Google sign-in." />);
    expect(screen.getByRole('alert')).toHaveTextContent("We couldn't complete Google sign-in.");
  });

  it.each(['info', 'success'] as const)('announces a %s message once, title first, when it appears', async (tone) => {
    const { announce } = spyOnAccessibility();
    const { rerender } = await render(<Banner tone={tone} title="Saved.">Your notes are saved.</Banner>);
    await rerender(<Banner tone={tone} title="Saved.">Your notes are saved.</Banner>);
    expect(announce.mock.calls).toEqual([['Saved. Your notes are saved.']]);
  });

  it('announces a title-only status message as the title', async () => {
    const { announce } = spyOnAccessibility();
    await render(<Banner tone="success" title="Your notes are saved." />);
    expect(announce.mock.calls).toEqual([['Your notes are saved.']]);
  });

  it.each(['warning', 'error'] as const)('leaves a %s message to its assertive alert role instead of a second announcement', async (tone) => {
    const { announce } = spyOnAccessibility();
    await render(<Banner tone={tone} title="Check your connection." />);
    expect(announce).not.toHaveBeenCalled();
  });

  it.each([
    ['info', palette.lavender, palette.purple],
    ['success', palette.sage, palette.teal],
    ['warning', palette.amber, palette.amberInk],
    ['error', palette.rose, palette.red],
  ] as const)('draws the %s tone with palette colours and an ink message', async (tone, fill, accent) => {
    await render(<Banner tone={tone} title="Title.">Message</Banner>);
    const message = screen.getByRole(tone === 'info' || tone === 'success' ? 'status' : 'alert');
    expect(message).toHaveStyle({ color: palette.ink });
    expect(message.parent).toHaveStyle({ backgroundColor: fill, borderLeftColor: accent });
    expect(screen.getByText('Title.')).toHaveStyle({ color: accent });
  });
});
