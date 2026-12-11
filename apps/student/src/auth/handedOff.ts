import { isAccessRefused, isDeletionPending, isUnauthorized } from './errors';
import { AccessUnavailable, type Session } from './session';

// What a screen's API client needs from the session: the one way to call an approved-only route.
export type ProtectedSession = Pick<Session, 'protectedRequest' | 'state'>;

const stillApproved = (session: ProtectedSession) =>
  session.state.status === 'authenticated' && session.state.access === 'approved';

// A failure the session has already acted on: it signed the student out or left the student screens.
export const handedOff = (error: unknown, session: ProtectedSession) =>
  error instanceof AccessUnavailable ||
  isUnauthorized(error) ||
  isDeletionPending(error) ||
  isAccessRefused(error) ||
  !stillApproved(session);
