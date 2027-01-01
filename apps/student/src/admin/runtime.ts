import { session } from '../auth/runtime';
import { AdminStatus } from './adminStatus';

// The app's one admin check, tied to the app's one session.
export const adminStatus = new AdminStatus(session);
