import type { ComponentProps } from 'react';
import { Text } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { DefaultTheme, ThemeProvider } from 'expo-router';
import { renderRouter, screen as routerScreen, fireEvent as routerFireEvent } from 'expo-router/testing-library';
import { TabButton } from '../../src/components/TabButton';
import { palette } from '../../src/theme/palette';
import { resetSession, signInForTest } from '../support/auth';

jest.mock('../../src/auth/runtime', () => ({ session: jest.requireActual('../support/auth').testSession }));
jest.mock('@react-native-google-signin/google-signin', () => jest.requireActual('../support/auth').googleSignInMock);

// The tab bar renders its buttons inside the navigation theme, so the unit tests do too.
function Tab(props: Omit<ComponentProps<typeof TabButton>, 'children'>) {
  return (
    <ThemeProvider value={DefaultTheme}>
      <TabButton {...props}><Text>Library</Text></TabButton>
    </ThemeProvider>
  );
}

const ring = { outlineColor: palette.teal, outlineWidth: 3, outlineStyle: 'solid' as const, outlineOffset: -6 };

afterEach(() => {
  jest.restoreAllMocks();
});

describe('TabButton', () => {
  it('shows the shared focus ring while focused, and only then', async () => {
    await render(<Tab aria-label="Library" role="tab" />);
    const tab = screen.getByLabelText('Library');
    expect(tab).not.toHaveStyle({ outlineWidth: 3 });
    await fireEvent(tab, 'focus');
    expect(tab).toHaveStyle(ring);
    await fireEvent(tab, 'blur');
    expect(tab).not.toHaveStyle({ outlineWidth: 3 });
  });

  it('keeps the tab bar style and passes focus events on', async () => {
    const onFocus = jest.fn();
    const onBlur = jest.fn();
    await render(<Tab aria-label="Library" style={{ minHeight: 56 }} onFocus={onFocus} onBlur={onBlur} />);
    const tab = screen.getByLabelText('Library');
    await fireEvent(tab, 'focus');
    await fireEvent(tab, 'blur');
    expect(tab).toHaveStyle({ minHeight: 56 });
    expect([onFocus.mock.calls.length, onBlur.mock.calls.length]).toEqual([1, 1]);
  });

  it('runs the tab action when pressed', async () => {
    const onPress = jest.fn();
    await render(<Tab aria-label="Library" onPress={onPress} />);
    await fireEvent.press(screen.getByLabelText('Library'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});

describe('student tab bar', () => {
  beforeEach(async () => {
    process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = 'test-web-client-id';
    await resetSession();
    await signInForTest();
  });

  it('gives every tab the shared focus ring', async () => {
    await renderRouter('./src/app', { initialUrl: '/library' });
    for (const name of ['Library', 'Score history', 'Account']) {
      const tab = routerScreen.getByLabelText(name);
      await routerFireEvent(tab, 'focus');
      expect(tab).toHaveStyle(ring);
    }
  });
});
