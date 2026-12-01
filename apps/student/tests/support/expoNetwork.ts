import type { NetworkState } from 'expo-network';

// The phone's network as expo-network reports it, under the tests' control. Use it with
//   jest.mock('expo-network', () => jest.requireActual('./support/expoNetwork'));
// and import the helpers below from this file to change what the phone says.
type Listener = (state: NetworkState) => void;

const listeners = new Set<Listener>();

export const connected: NetworkState = { isConnected: true, isInternetReachable: true };
export const disconnected: NetworkState = { isConnected: false, isInternetReachable: false };
export const unreachable: NetworkState = { isConnected: true, isInternetReachable: false };
export const undetermined: NetworkState = {};

// Online unless a test says otherwise.
export const getNetworkStateAsync = jest.fn<Promise<NetworkState | undefined>, []>(async () => connected);

export const addNetworkStateListener = jest.fn((listener: Listener) => {
  listeners.add(listener);
  return { remove: () => listeners.delete(listener) };
});

// Tells every listener that the network changed.
export function emitNetworkState(state: NetworkState) {
  listeners.forEach((listener) => listener(state));
}

export const networkListeners = () => listeners.size;

// Every read answers `state` until a test says otherwise.
export function resetNetwork(state: NetworkState) {
  listeners.clear();
  getNetworkStateAsync.mockReset();
  getNetworkStateAsync.mockResolvedValue(state);
}
