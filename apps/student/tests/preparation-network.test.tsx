import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { resetSession, signInForTest } from './support/auth';
import { connected, disconnected, emitNetworkState, getNetworkStateAsync, resetNetwork, unreachable } from './support/expoNetwork';

// The preparation screen on iOS with the real device connection, over a phone network the tests
// control (R8). tests/preparation-screen.test.tsx covers the screen over a fake connection.
jest.mock('../src/auth/runtime', () => ({ session: jest.requireActual('./support/auth').testSession }));
jest.mock('@react-native-google-signin/google-signin', () => jest.requireActual('./support/auth').googleSignInMock);
jest.mock('expo-network', () => jest.requireActual('./support/expoNetwork'));

const offlineAlert = "You're offline. Practice requires an internet connection.";
const starts = () => [
  screen.getByRole('button', { name: 'Start voice practice' }),
  screen.getByRole('button', { name: 'Start in text' }),
];

async function openRoutine() {
  await signInForTest('approved');
  await renderRouter('./src/app', { initialUrl: '/library/preparation?scenario=routine_intake' });
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Prepare to meet Jordan' })).toBeVisible());
}

beforeEach(async () => {
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = 'test-web-client-id';
  resetNetwork(connected);
  await resetSession();
});

describe('the preparation screen on a phone network (R8, AC3)', () => {
  it.each([
    ['disconnected', disconnected],
    ['connected without internet', unreachable],
  ])('says the phone is offline and disables both starts when %s', async (_label, state) => {
    resetNetwork(state);
    await openRoutine();
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(offlineAlert));
    starts().forEach((button) => expect(button).toBeDisabled());
  });

  it('enables both starts when the phone is online', async () => {
    await openRoutine();
    await waitFor(() => starts().forEach((button) => expect(button).toBeEnabled()));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('asks the phone again on Retry connection, and clears once it is back', async () => {
    resetNetwork(disconnected);
    await openRoutine();
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(offlineAlert));
    getNetworkStateAsync.mockResolvedValue(connected);
    await fireEvent.press(screen.getByRole('button', { name: 'Retry connection' }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(getNetworkStateAsync).toHaveBeenCalledTimes(2);
    starts().forEach((button) => expect(button).toBeEnabled());
  });

  it('follows the phone going offline and back while the screen is open', async () => {
    await openRoutine();
    await waitFor(() => starts().forEach((button) => expect(button).toBeEnabled()));
    await act(async () => emitNetworkState(disconnected));
    expect(screen.getByRole('alert')).toHaveTextContent(offlineAlert);
    starts().forEach((button) => expect(button).toBeDisabled());
    await act(async () => emitNetworkState(connected));
    expect(screen.queryByRole('alert')).toBeNull();
    starts().forEach((button) => expect(button).toBeEnabled());
  });
});
