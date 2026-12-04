import { loadAsync } from 'expo-font';
import { act, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { resetSession } from './support/auth';

jest.mock('../src/auth/runtime', () => ({ session: jest.requireActual('./support/auth').testSession }));
jest.mock('@react-native-google-signin/google-signin', () => jest.requireActual('./support/auth').googleSignInMock);
jest.mock('expo-font', () => ({ ...jest.requireActual('expo-font'), loadAsync: jest.fn() }));

const loadFonts = loadAsync as jest.MockedFunction<typeof loadAsync>;

function pendingFonts() {
  let settle!: { resolve(): void; reject(error: Error): void };
  loadFonts.mockImplementation(() => new Promise<void>((resolve, reject) => {
    settle = { resolve, reject };
  }));
  return () => settle;
}

beforeEach(async () => {
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = 'test-web-client-id';
  loadFonts.mockReset();
  await resetSession();
});

describe('bundled fonts at launch', () => {
  it('shows no screen until the fonts are ready, then opens normally', async () => {
    const fonts = pendingFonts();
    await renderRouter('./src/app', { initialUrl: '/' });
    expect(screen.queryByRole('header')).toBeNull();
    await act(async () => fonts().resolve());
    await waitFor(() => expect(screen.getByRole('header', { name: 'Sign in to CaseStudy Tech' })).toBeVisible());
  });

  it('opens in the system fonts when the bundled fonts fail to load', async () => {
    const fonts = pendingFonts();
    await renderRouter('./src/app', { initialUrl: '/' });
    await act(async () => fonts().reject(new Error('missing font file')));
    await waitFor(() => expect(screen.getByRole('header', { name: 'Sign in to CaseStudy Tech' })).toBeVisible());
  });
});
