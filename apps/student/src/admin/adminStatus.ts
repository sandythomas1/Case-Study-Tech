import { useEffect, useSyncExternalStore } from 'react';
import type { Session } from '../auth/session';
import {
  decideAccess,
  listAccessRequests,
  type Decision,
  type DecisionOutcome,
  type ListOutcome,
  type QueueFilter,
} from './api';

export type AdminKnown = 'admin' | 'notAdmin' | 'unknown';

type StatusSession = Pick<Session, 'adminRequest' | 'state' | 'subscribe'>;

// Whether the signed-in account is the admin (#76 R1, R7). Known only from an admin list that
// answered 200 (admin) or 403 `not_authorized` (not the admin). Held in memory for one sign-in,
// never stored, and forgotten on sign-out, on an account change and on any `not_authorized`.
// It keeps no request data: names and emails go straight to the caller.
export class AdminStatus {
  private known?: { account: number; admin: boolean };
  // Counts this account's `not_authorized` answers. A list sent before the latest one can't undo it.
  private refusals = 0;
  private checking?: { account: number; promise: Promise<AdminKnown> };
  private listeners = new Set<() => void>();

  constructor(private session: StatusSession) {
    session.subscribe(() => {
      if (this.known && this.known.account !== this.account()) this.set(undefined);
    });
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  current = (): AdminKnown => {
    const account = this.account();
    if (!this.known || account === undefined || this.known.account !== account) return 'unknown';
    return this.known.admin ? 'admin' : 'notAdmin';
  };

  // Asks the server once per sign-in, with the smallest pending list; the body is discarded.
  // A failed check stays unknown, so the next one asks again.
  check(): Promise<AdminKnown> {
    const account = this.account();
    if (account === undefined) return Promise.resolve('unknown');
    const known = this.current();
    if (known !== 'unknown') return Promise.resolve(known);
    if (this.checking?.account === account) return this.checking.promise;
    const promise = this.list('pending', { limit: 1 })
      .then(() => this.current())
      .finally(() => {
        if (this.checking?.promise === promise) this.checking = undefined;
      });
    this.checking = { account, promise };
    return promise;
  }

  // Lists a page, and records what the answer says about the admin.
  async list(filter: QueueFilter, options?: { cursor?: string; limit?: number }): Promise<ListOutcome> {
    const account = this.account();
    const refusals = this.refusals;
    const outcome = await listAccessRequests(this.session, filter, options);
    if (outcome.kind === 'loaded' && refusals === this.refusals) this.record(account, true);
    if (outcome.kind === 'notAdmin') this.record(account, false);
    return outcome;
  }

  // Sends one decision, and forgets the admin at once on `not_authorized`.
  async decide(decision: Decision): Promise<DecisionOutcome> {
    const account = this.account();
    const outcome = await decideAccess(this.session, decision);
    if (outcome.kind === 'notAdmin') this.record(account, false);
    return outcome;
  }

  private account() {
    const state = this.session.state;
    return state.status === 'authenticated' ? state.account : undefined;
  }

  // Applies an answer only if it belongs to the account still signed in.
  private record(account: number | undefined, admin: boolean) {
    if (account === undefined || account !== this.account()) return;
    if (!admin) this.refusals++;
    if (this.known?.account === account && this.known.admin === admin) return;
    this.set({ account, admin });
  }

  private set(known: AdminStatus['known']) {
    this.known = known;
    this.listeners.forEach((listener) => listener());
  }
}

// What the admin entry and screen know right now, kept current.
export function useAdminKnown(status: AdminStatus): AdminKnown {
  return useSyncExternalStore(status.subscribe, status.current, status.current);
}

// Shows the admin entry only after the server said so: checks once when the entry's screen opens.
export function useIsAdmin(status: AdminStatus): boolean {
  const known = useAdminKnown(status);
  useEffect(() => {
    if (known === 'unknown') void status.check();
  }, [known, status]);
  return known === 'admin';
}
