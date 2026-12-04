import { useMemo, useSyncExternalStore, type ReactNode } from 'react';
import type { Online } from '../../src/preparation/startGate';

// A device connection the tests control, in place of the browser's or the phone's. Use it with
//   jest.mock('../src/preparation/connectivity', () => jest.requireActual('./support/connectivity').mockedConnectivity());
// The context comes from the real module, so the screens read this fake through it.
const { ConnectivityContext } = jest.requireActual('../../src/preparation/connectivity') as typeof import('../../src/preparation/connectivity');

let current: Online = true;
const listeners = new Set<() => void>();

// Called by "Retry connection". A test can make it change the connection.
export const recheck = jest.fn<void, []>();

export function setOnline(next: Online) {
  current = next;
  listeners.forEach((listener) => listener());
}

export function resetConnectivity(online: Online = true) {
  current = online;
  recheck.mockReset();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function FakeConnectivity({ children }: { children: ReactNode }) {
  const online = useSyncExternalStore(subscribe, () => current);
  const value = useMemo(() => ({ online, recheck: () => recheck() }), [online]);
  return <ConnectivityContext.Provider value={value}>{children}</ConnectivityContext.Provider>;
}

// The connectivity module with the device connection replaced by the fake above.
export function mockedConnectivity() {
  return {
    ...jest.requireActual('../../src/preparation/connectivity'),
    DeviceConnectivity: FakeConnectivity,
  };
}
