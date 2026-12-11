// Whether the device can reach the internet. `unknown` means it hasn't been found out yet, or this
// platform can't tell; starting stays closed until it is known to be online.
export type Online = boolean | 'unknown';

// Why a session can't start yet, or null when it can. `offline` comes first: the student fixes the
// connection before the opt-in matters.
export type StartGate = 'offline' | 'opt-in' | null;

type GateInputs = {
  online: Online;
  requiresOptIn: boolean;
  optedIn: boolean;
};

// The one rule every start control follows (R5). A closed gate disables every start (SES-2, SES-3);
// the server still checks the opt-in when the session starts.
export function startGate({ online, requiresOptIn, optedIn }: GateInputs): StartGate {
  if (online !== true) return 'offline';
  if (requiresOptIn && !optedIn) return 'opt-in';
  return null;
}
