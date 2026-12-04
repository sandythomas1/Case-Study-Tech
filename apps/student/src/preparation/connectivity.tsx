import { addNetworkStateListener, getNetworkStateAsync, type NetworkState } from 'expo-network';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';
import type { Online } from './startGate';

export type Connectivity = {
  online: Online;
  // Looks at the connection again now, for the "Retry connection" button.
  recheck(): void;
};

const notKnown: Connectivity = { online: 'unknown', recheck: () => undefined };

// What the screens read. Without a provider the connection is unknown, so starting stays closed.
// Tests provide their own value to put the device on or off line.
export const ConnectivityContext = createContext<Connectivity>(notKnown);

export const useConnectivity = () => useContext(ConnectivityContext);

function browserOnline(): Online {
  const online = window.navigator?.onLine;
  return typeof online === 'boolean' ? online : 'unknown';
}

// The browser's own online state, kept up to date by its online and offline events (R8, web).
function BrowserConnectivity({ children }: { children: ReactNode }) {
  const [online, setOnline] = useState<Online>(browserOnline);
  const recheck = useCallback(() => setOnline(browserOnline()), []);
  useEffect(() => {
    window.addEventListener('online', recheck);
    window.addEventListener('offline', recheck);
    // The state may have changed between the first render and listening.
    recheck();
    return () => {
      window.removeEventListener('online', recheck);
      window.removeEventListener('offline', recheck);
    };
  }, [recheck]);
  const value = useMemo(() => ({ online, recheck }), [online, recheck]);
  return <ConnectivityContext.Provider value={value}>{children}</ConnectivityContext.Provider>;
}

// What the phone's network state means for starting (R8). No connection, or a connection that
// can't reach the internet, is offline. A connection whose reach isn't known yet counts as online,
// as the session service still has to answer the start. Until the phone says, it is unknown, which
// keeps starting closed without claiming the device is offline.
export function onlineFrom(state: NetworkState | undefined): Online {
  if (state?.isConnected === false || state?.isInternetReachable === false) return false;
  if (state?.isConnected === true) return true;
  return 'unknown';
}

// The phone's network state from expo-network, kept up to date by its change events (R8, iOS and
// Android, owner decision C-1).
function PhoneConnectivity({ children }: { children: ReactNode }) {
  const [online, setOnline] = useState<Online>('unknown');
  // Counts each change the phone reports and each read started, so a read that finishes late never
  // replaces newer news.
  const latest = useRef(0);
  const recheck = useCallback(() => {
    const read = ++latest.current;
    getNetworkStateAsync().then(
      (state) => {
        if (latest.current === read) setOnline(onlineFrom(state));
      },
      // The phone couldn't say. Keep what was known; while that is 'unknown', starting stays closed.
      () => undefined,
    );
  }, []);
  useEffect(() => {
    const subscription = addNetworkStateListener((state) => {
      latest.current += 1;
      setOnline(onlineFrom(state));
    });
    recheck();
    return () => {
      // Any read still out is no longer wanted.
      latest.current += 1;
      subscription.remove();
    };
  }, [recheck]);
  const value = useMemo(() => ({ online, recheck }), [online, recheck]);
  return <ConnectivityContext.Provider value={value}>{children}</ConnectivityContext.Provider>;
}

// The device's connection for the screens inside it.
export function DeviceConnectivity({ children }: { children: ReactNode }) {
  if (Platform.OS === 'web') return <BrowserConnectivity>{children}</BrowserConnectivity>;
  return <PhoneConnectivity>{children}</PhoneConnectivity>;
}
