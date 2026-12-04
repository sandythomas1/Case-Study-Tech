import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { NetworkState } from 'expo-network';
import { Pressable, Text } from 'react-native';
import { DeviceConnectivity, onlineFrom, useConnectivity } from '../src/preparation/connectivity';
import {
  connected,
  disconnected,
  emitNetworkState,
  getNetworkStateAsync,
  networkListeners,
  resetNetwork,
  undetermined,
  unreachable,
} from './support/expoNetwork';

jest.mock('expo-network', () => jest.requireActual('./support/expoNetwork'));

function Probe() {
  const { online, recheck } = useConnectivity();
  return (
    <>
      <Text testID="online">{String(online)}</Text>
      <Pressable accessibilityRole="button" onPress={recheck}>
        <Text>Check</Text>
      </Pressable>
    </>
  );
}

const shown = () => screen.getByTestId('online');

// Lets the network reads the provider started finish.
const settle = () => act(async () => undefined);

async function open() {
  const view = await render(
    <DeviceConnectivity>
      <Probe />
    </DeviceConnectivity>,
  );
  await settle();
  return view;
}

beforeEach(() => resetNetwork(connected));

describe('what the network state means for starting (R8)', () => {
  it.each([
    ['connected and reachable', connected, true],
    ['connected, reachability not known yet', { isConnected: true }, true],
    ['disconnected', disconnected, false],
    ['disconnected, reachability not known', { isConnected: false }, false],
    ['connected but the internet is unreachable', unreachable, false],
    ['unreachable, connection not reported', { isInternetReachable: false }, false],
    ['not determined yet', undetermined, 'unknown'],
    ['no answer at all', undefined, 'unknown'],
  ] as const)('%s', (_label, state, expected) => {
    expect(onlineFrom(state)).toBe(expected);
  });
});

describe('the device connection on iOS and Android (R8)', () => {
  it.each([
    ['connected', connected, 'true'],
    ['disconnected', disconnected, 'false'],
    ['unreachable', unreachable, 'false'],
    ['undetermined', undetermined, 'unknown'],
  ] as const)('starts from what the phone reports when %s', async (_label, state, expected) => {
    getNetworkStateAsync.mockResolvedValue(state);
    await open();
    expect(shown()).toHaveTextContent(expected);
  });

  it('is unknown until the phone answers, so starting stays closed', async () => {
    getNetworkStateAsync.mockReturnValue(new Promise(() => undefined));
    await open();
    expect(shown()).toHaveTextContent('unknown');
  });

  it('stays unknown when the phone cannot say', async () => {
    getNetworkStateAsync.mockRejectedValue(new Error('unavailable'));
    await open();
    expect(shown()).toHaveTextContent('unknown');
  });

  it('follows the phone as the network changes', async () => {
    await open();
    await act(async () => emitNetworkState(disconnected));
    expect(shown()).toHaveTextContent('false');
    await act(async () => emitNetworkState(unreachable));
    expect(shown()).toHaveTextContent('false');
    await act(async () => emitNetworkState(connected));
    expect(shown()).toHaveTextContent('true');
  });

  it('keeps a change the phone reports while a read is still out', async () => {
    let answer: (state: NetworkState) => void = () => undefined;
    getNetworkStateAsync.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await open();
    await act(async () => emitNetworkState(disconnected));
    await act(async () => answer(connected));
    expect(shown()).toHaveTextContent('false');
  });

  it('asks the phone again on recheck', async () => {
    getNetworkStateAsync.mockResolvedValue(disconnected);
    await open();
    expect(shown()).toHaveTextContent('false');
    getNetworkStateAsync.mockResolvedValue(connected);
    await fireEvent.press(screen.getByRole('button', { name: 'Check' }));
    await settle();
    expect(getNetworkStateAsync).toHaveBeenCalledTimes(2);
    expect(shown()).toHaveTextContent('true');
  });

  it('keeps what it knew when a recheck fails', async () => {
    getNetworkStateAsync.mockResolvedValue(disconnected);
    await open();
    getNetworkStateAsync.mockRejectedValue(new Error('unavailable'));
    await fireEvent.press(screen.getByRole('button', { name: 'Check' }));
    await settle();
    expect(shown()).toHaveTextContent('false');
  });

  it('stops listening once closed', async () => {
    const view = await open();
    expect(networkListeners()).toBe(1);
    await view.unmount();
    expect(networkListeners()).toBe(0);
  });

  it('is unknown with no provider at all', async () => {
    await render(<Probe />);
    expect(shown()).toHaveTextContent('unknown');
  });
});
