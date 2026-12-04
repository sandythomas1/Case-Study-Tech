import type { AvatarTone } from '../components/icons/ClientAvatar';
import type { ScenarioId } from '../library/scenarios';

export type PracticeFormat = 'voice' | 'text';

// What the preparation screen hands to the session screen when a start button is pressed (R7).
export type StartRequest = Readonly<{
  scenarioId: ScenarioId;
  format: PracticeFormat;
  optedIn: boolean;
  // Who the student is about to meet, from the scenario the preparation screen loaded. The session
  // service doesn't send the name, so the session screen shows these, or "Your client" without them.
  clientName?: string;
  avatarTone?: AvatarTone;
  // The scenario's configuration for the voice session's side card on wide web (#43). Never anything
  // said; the card is hidden without them.
  scenarioTitle?: string;
  timeLimitMinutes?: number;
  feedbackTiming?: string;
}>;

// Held in app memory only, never in the URL, so a deep link to the session can't skip the
// preparation screen or its opt-in. It is lost when the app reloads, which sends the student back
// through preparation. The session service still checks the opt-in when the session starts (SES-2).
let pending: StartRequest | undefined;

export function setStartRequest(request: StartRequest) {
  pending = Object.freeze({ ...request });
}

export function readStartRequest(): StartRequest | undefined {
  return pending;
}

// For the session screen once it has started the session (#32), and for tests.
export function clearStartRequest() {
  pending = undefined;
}
