import { renderRouter, screen, waitFor, within } from 'expo-router/testing-library';
import { Platform } from 'react-native';
import { ApiError } from '../src/auth/transport';
import { callsTo, resetSession, signInForTest, testApi, respond } from './support/auth';

jest.mock('../src/auth/runtime', () => ({ session: jest.requireActual('./support/auth').testSession }));
jest.mock('@react-native-google-signin/google-signin', () => jest.requireActual('./support/auth').googleSignInMock);

// AC1 on Android: the native project renders as iOS, so this file switches the platform the
// library reads its heading from. The same three cards must show, under the web and Android
// heading (Fig. 3), with nothing to create or edit (AC2).
const heading = 'What would you like to practice?';
const actionNames = [
  'View scenario: Jordan, Routine intake',
  'View scenario: Alex, Resistant client',
  'View scenario: Riley, Crisis-risk scenario. Sensitive content, explicit opt-in.',
];
const errorAlert = "We couldn't load the scenarios. Please try again. If it keeps happening, check your internet connection.";

const cards = () => screen.queryAllByTestId('scenario-card');

async function openLibrary() {
  await signInForTest('approved');
  await renderRouter('./src/app', { initialUrl: '/library' });
  await waitFor(() => expect(screen.getByRole('heading', { name: heading })).toBeVisible());
}

beforeEach(async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = 'test-web-client-id';
  await resetSession();
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('the scenario library on Android (AC1, AC2, R6)', () => {
  it('shows exactly the three released scenarios under the Android heading', async () => {
    await openLibrary();
    await waitFor(() => expect(cards()).toHaveLength(3));
    expect(screen.queryByRole('heading', { name: 'Choose a practice' })).toBeNull();
    expect(screen.getByText('Three guided scenarios, designed for rehearsal. Scenarios cannot be created or edited.')).toBeVisible();
    // The screen's heading, then one per card: the client names.
    expect(screen.getAllByRole('heading').map((node) => node.props.children)).toEqual([heading, 'Jordan', 'Alex', 'Riley']);
    cards().forEach((card, index) => {
      expect(within(card).getAllByRole('button')).toHaveLength(1);
      expect(within(card).getByRole('button', { name: actionNames[index] })).toHaveTextContent('View scenario');
    });
    // The three card actions and the three tabs, nothing else.
    expect(screen.getAllByRole('button')).toHaveLength(6);
    expect(screen.queryByRole('button', { name: /create|new|add|edit|delete|remove|reorder|move/i })).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(callsTo('/v1/scenarios', 'GET')).toHaveLength(1);
  });

  it('shows the error with Try again on Android', async () => {
    testApi.mockImplementation(async (path) => {
      if (path === '/v1/scenarios') throw new ApiError(503);
      return respond(path);
    });
    await openLibrary();
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(errorAlert));
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();
    expect(cards()).toHaveLength(0);
  });
});
