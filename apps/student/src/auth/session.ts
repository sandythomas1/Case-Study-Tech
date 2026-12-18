import {
  isAccessDenied,
  isAccessRefused,
  isDeletionPending,
  isProfileUnusable,
  isUnauthorized,
} from "./errors";
import { clearReport } from "../report/handoff";
import { clearStartRequest } from "../session/startRequest";

export type TokenStore = {
  read(): Promise<string | null>;
  write(value: string): Promise<void>;
  clear(): Promise<void>;
};
// Per-request settings. Only a session turn waits longer than the default 15 seconds.
export type RequestOptions = Readonly<{ timeoutMs?: number }>;
export type Transport = (
  path: string,
  method: "GET" | "POST",
  body?: unknown,
  token?: string,
  options?: RequestOptions,
) => Promise<unknown>;

// The four states the accounts service reports for an account's access.
const serverAccessStates = ["missing", "pending", "approved", "denied"] as const;
export type ServerAccessState = (typeof serverAccessStates)[number];
// What the app knows about access: the server's answer, or still checking, or couldn't tell.
export type AccessState = ServerAccessState | "checking" | "error";
export type AccessNoticeKind =
  | "saved"
  | "stillWaiting"
  | "changed"
  | "requestFailed"
  | "checkFailed"
  | "profileUnusable";
// A one-off message for the access screen. A new `id` means a new announcement.
export type AccessNotice = { kind: AccessNoticeKind; id: number };
export type SignedInState = {
  status: "authenticated";
  // Identifies this sign-in; changes on every sign-in, restore and sign-out.
  account: number;
  access: AccessState;
  accessNotice?: AccessNotice;
  // The service said this account can't ask for access; stays until the sign-in ends.
  requestBlocked?: true;
};
export type SessionState =
  | {
      status: "anonymous" | "loading" | "error";
      error?: string;
      notice?: string;
    }
  | SignedInState;
// The outcome of one access read: a server state, a failed read, or an answer that no longer applies.
export type AccessRead = ServerAccessState | "failed" | "stale";

const messages = {
  signInFailed: "We couldn't sign you in. Please try again in a moment.",
  beingDeleted: "This account is being deleted, so you can't sign in to it.",
  expired: "Your sign-in expired. Please sign in again.",
  notDeleted:
    "Your sign-in expired, so your account was not deleted. Sign in again to request deletion.",
  unconfirmed:
    "We couldn't confirm your deletion request because your sign-in ended. If you can still sign in, please request deletion again.",
  deletionReceived:
    "We received your request to delete your account. Your account and saved scores will be permanently deleted within 30 days.",
};

// The access state in `body`, read strictly: an own `state` property that exactly matches a known value.
export function parseAccessState(body: unknown): ServerAccessState | undefined {
  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    !Object.prototype.hasOwnProperty.call(body, "state")
  )
    return undefined;
  const state: unknown = (body as { state: unknown }).state;
  return serverAccessStates.find((known) => known === state);
}

// What the student sees after a session ends without them signing out.
function endedBy(error: unknown, notice: string): SessionState {
  return isDeletionPending(error)
    ? { status: "error", error: messages.beingDeleted }
    : { status: "anonymous", notice };
}

// A failure that means the sign-in itself is over, wherever it came from.
const endsSession = (error: unknown) =>
  isDeletionPending(error) || isUnauthorized(error);

// A refresh failure that signed the student out; `generation` is the signed-out one.
class SessionExpired extends Error {
  constructor(readonly generation: number) {
    super("Sign in again.");
  }
}

// A protected request was not sent, or its result was dropped, because access isn't approved now.
export class AccessUnavailable extends Error {
  constructor() {
    super("Access is not available.");
  }
}

// An admin request was not sent, or its result was dropped, because the sign-in ended or changed.
export class SignInChanged extends Error {
  constructor() {
    super("The sign-in changed.");
  }
}

// The admin routes (#73). `adminRequest` sends to nothing else, so student routes keep the approval check.
const isAdminPath = (path: string) => path.startsWith("/v1/admin/");

function signal() {
  let fire = () => {};
  const fired = new Promise<void>((resolve) => {
    fire = resolve;
  });
  return { fired, fire };
}

export class Session {
  private snapshot: SessionState = { status: "anonymous" };
  private generation = 0;
  private bundle?: { id: string; refresh: string; expires: number };
  private listeners = new Set<() => void>();
  private persistence = Promise.resolve();
  private refreshing?: Promise<string>;
  // Fires when the current generation ends, so waits tied to it can stop.
  private generationEnded = signal();
  // Orders access reads and requests; only the newest one may change the state.
  private accessSeq = 0;
  // The sequence number of the newest read whose server answer was applied.
  private landedSeq = 0;
  private inflight?: { seq: number; promise: Promise<AccessRead> };
  private requesting?: Promise<void>;
  // Changes whenever access stops being approved, so results issued before that are dropped.
  private approvalEpoch = 0;
  private noticeId = 0;
  private ending?: Promise<number>;
  constructor(
    private api: Transport,
    private store: TokenStore,
  ) {}
  get state() {
    return this.snapshot;
  }
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  private update(state: SessionState) {
    const was = this.snapshot;
    if (
      was.status === "authenticated" &&
      was.access === "approved" &&
      !(
        state.status === "authenticated" &&
        state.access === "approved" &&
        state.account === was.account
      )
    ) {
      this.approvalEpoch++;
      // A report handed to the report screen belongs to this approved student only (REP-1).
      clearReport();
    }
    this.snapshot = state;
    this.listeners.forEach((listener) => listener());
  }
  private nextGeneration() {
    this.generation++;
    this.generationEnded.fire();
    this.generationEnded = signal();
    this.inflight = undefined;
    this.requesting = undefined;
    return this.generation;
  }
  private persist(action: () => Promise<void>) {
    this.persistence = this.persistence.catch(() => undefined).then(action);
    return this.persistence;
  }
  // The signed-in state, if `generation` is still the current sign-in.
  private signedIn(generation: number): SignedInState | undefined {
    const state = this.snapshot;
    return generation === this.generation && state.status === "authenticated"
      ? state
      : undefined;
  }
  private notice(kind: AccessNoticeKind): AccessNotice {
    return { kind, id: ++this.noticeId };
  }
  private setAccess(
    current: SignedInState,
    access: AccessState,
    extras: { accessNotice?: AccessNotice; requestBlocked?: boolean } = {},
  ) {
    this.update({
      status: "authenticated",
      account: current.account,
      access,
      ...(extras.accessNotice ? { accessNotice: extras.accessNotice } : {}),
      ...(extras.requestBlocked ? { requestBlocked: true as const } : {}),
    });
  }
  // Signs out, then explains why, unless a newer sign-in started meanwhile.
  private end(reason: SessionState) {
    const ended = this.generation + 1;
    const ending = this.signOut().then(() => {
      if (ended === this.generation) this.update(reason);
      if (this.ending === ending) this.ending = undefined;
      return ended;
    });
    this.ending = ending;
    return ending;
  }
  private async accept(
    value: unknown,
    generation: number,
    mode: "start" | "refresh",
  ) {
    if (generation !== this.generation) return;
    if (!value || typeof value !== "object") throw new Error("Invalid session");
    const t = value as Record<string, unknown>;
    if (
      typeof t.id_token !== "string" ||
      !t.id_token ||
      typeof t.refresh_token !== "string" ||
      !t.refresh_token ||
      typeof t.expires_in !== "number" ||
      t.expires_in <= 0 ||
      t.expires_in > 3600
    )
      throw new Error("Invalid session");
    const id = t.id_token;
    const refresh = t.refresh_token;
    await this.persist(async () => {
      if (generation === this.generation) await this.store.write(refresh);
    });
    if (generation !== this.generation) return;
    this.bundle = { id, refresh, expires: Date.now() + t.expires_in * 1000 };
    if (mode === "refresh") {
      void this.runCheck(generation, id);
      return;
    }
    const ended = this.generationEnded.fired;
    this.update({ status: "authenticated", account: generation, access: "checking" });
    await Promise.race([this.runCheck(generation, id, true), ended]);
    // If the check itself ended the sign-in, finish explaining why before returning.
    await this.ending;
  }
  // Reads access once for `generation`, joining a read already in flight unless `fresh`.
  private runCheck(
    generation: number,
    token?: string,
    fresh = false,
  ): Promise<AccessRead> {
    if (!fresh && this.inflight?.seq === this.accessSeq)
      return this.inflight.promise;
    const seq = ++this.accessSeq;
    const promise = this.readAccess(generation, seq, token).finally(() => {
      if (this.inflight?.seq === seq) this.inflight = undefined;
    });
    this.inflight = { seq, promise };
    return promise;
  }
  private isCurrent(generation: number, seq: number) {
    return generation === this.generation && seq === this.accessSeq;
  }
  private async readAccess(
    generation: number,
    seq: number,
    token?: string,
  ): Promise<AccessRead> {
    let read: AccessRead;
    try {
      const body = await this.api(
        "/v1/access",
        "GET",
        undefined,
        token ?? (await this.accessToken()),
      );
      read = parseAccessState(body) ?? "failed";
    } catch (error) {
      if (!this.isCurrent(generation, seq)) return "stale";
      if (endsSession(error)) {
        await this.end(endedBy(error, messages.expired));
        return "stale";
      }
      read = "failed";
    }
    if (!this.isCurrent(generation, seq)) return "stale";
    if (read !== "failed") this.landedSeq = seq;
    this.applyRead(generation, read);
    return read;
  }
  // A failed read never grants anything: it shows the error state only if nothing was known yet.
  private applyRead(generation: number, read: AccessRead) {
    const current = this.signedIn(generation);
    if (!current || read === "stale") return;
    if (read === "failed") {
      if (current.access === "checking") this.setAccess(current, "error");
      return;
    }
    if (read === current.access) return;
    this.setAccess(current, read, {
      accessNotice:
        current.access === "approved"
          ? this.notice("changed")
          : current.access === "checking"
            ? current.accessNotice
            : undefined,
      requestBlocked: read === "missing" && current.requestBlocked,
    });
  }
  // Re-reads access. A manual check while waiting always says what it found.
  async checkAccess(manual = false): Promise<AccessRead> {
    const state = this.snapshot;
    if (state.status !== "authenticated") return "stale";
    const generation = this.generation;
    if (this.requesting) {
      await this.requesting;
      return "stale";
    }
    const read = await this.runCheck(generation);
    const now = this.signedIn(generation);
    if (
      manual &&
      state.access === "pending" &&
      now?.access === "pending" &&
      (read === "pending" || read === "failed")
    )
      this.setAccess(now, "pending", {
        accessNotice: this.notice(
          read === "pending" ? "stillWaiting" : "checkFailed",
        ),
      });
    return read;
  }
  // Asks for access. Only ever called from the student's press; one request at a time.
  requestAccess(): Promise<void> {
    const state = this.snapshot;
    if (this.requesting) return this.requesting;
    if (
      state.status !== "authenticated" ||
      state.access !== "missing" ||
      state.requestBlocked
    )
      return Promise.resolve();
    const generation = this.generation;
    const request = this.sendRequest(generation).finally(
      () => {
        if (this.requesting === request) this.requesting = undefined;
      },
    );
    this.requesting = request;
    return request;
  }
  private async sendRequest(generation: number) {
    let outcome: ServerAccessState | "failed" | "blocked";
    const sentAfter = this.accessSeq;
    try {
      const token = await this.accessToken();
      if (generation !== this.generation) return;
      outcome =
        parseAccessState(
          await this.api("/v1/access/request", "POST", undefined, token),
        ) ?? "failed";
    } catch (error) {
      if (generation !== this.generation) return;
      if (endsSession(error)) {
        await this.end(endedBy(error, messages.expired));
        return;
      }
      outcome = isAccessDenied(error)
        ? "denied"
        : isProfileUnusable(error)
          ? "blocked"
          : "failed";
    }
    if (generation !== this.generation) return;
    // A read sent after the request already answered: its state is at least as new as this one.
    if (this.landedSeq > sentAfter) return;
    // The request's answer is newer than any read sent before it, so those reads no longer apply.
    this.accessSeq++;
    if (outcome === "failed") {
      // The request may have landed even though its answer didn't arrive: ask before saying it failed.
      const read = await this.runCheck(generation, undefined, true);
      if (read === "stale") return;
      outcome = read;
    }
    const current = this.signedIn(generation);
    if (!current) return;
    if (outcome === "pending")
      this.setAccess(current, "pending", { accessNotice: this.notice("saved") });
    else if (outcome === "blocked")
      this.setAccess(current, "missing", {
        accessNotice: this.notice("profileUnusable"),
        requestBlocked: true,
      });
    else if (outcome === "missing" || outcome === "failed")
      this.setAccess(current, "missing", {
        accessNotice: this.notice("requestFailed"),
        requestBlocked: current.requestBlocked,
      });
    else this.setAccess(current, outcome);
  }
  // A protected request was refused for access: leave the protected screens and re-read, once.
  accessRevoked(account: number) {
    const current = this.signedIn(account);
    if (!current || current.access !== "approved") return;
    this.setAccess(current, "checking", { accessNotice: this.notice("changed") });
    void this.runCheck(account, undefined, true);
  }
  // The one way to call a route that needs approved access.
  async protectedRequest(
    path: string,
    method: "GET" | "POST" = "GET",
    body?: unknown,
    options?: RequestOptions,
  ): Promise<unknown> {
    const state = this.snapshot;
    if (state.status !== "authenticated" || state.access !== "approved")
      throw new AccessUnavailable();
    const account = state.account;
    const epoch = this.approvalEpoch;
    const stillApproved = () =>
      this.signedIn(account)?.access === "approved" &&
      this.approvalEpoch === epoch;
    const token = await this.accessToken();
    if (!stillApproved()) throw new AccessUnavailable();
    let result: unknown;
    try {
      // Options are passed only when given, so every other request is sent exactly as before.
      result = await (options
        ? this.api(path, method, body, token, options)
        : this.api(path, method, body, token));
    } catch (error) {
      if (account === this.generation) {
        if (endsSession(error))
          await this.end(endedBy(error, messages.expired));
        else if (isAccessRefused(error) && this.approvalEpoch === epoch)
          this.accessRevoked(account);
      }
      throw error;
    }
    if (!stillApproved()) throw new AccessUnavailable();
    return result;
  }
  // The one way to call an admin route (#73). The server decides who the admin is, and the admin
  // needs no access record, so this sends in any signed-in access state. It never retries, and a
  // refusal never changes the student's access: only an ended sign-in is acted on here.
  async adminRequest(
    path: string,
    method: "GET" | "POST" = "GET",
    body?: unknown,
  ): Promise<unknown> {
    if (!isAdminPath(path)) throw new Error("Not an admin route");
    const state = this.snapshot;
    if (state.status !== "authenticated") throw new SignInChanged();
    const account = state.account;
    const current = () => this.signedIn(account) !== undefined;
    let token: string;
    try {
      token = await this.accessToken();
    } catch (error) {
      if (!current()) throw new SignInChanged();
      throw error;
    }
    if (!current()) throw new SignInChanged();
    let result: unknown;
    try {
      result = await this.api(path, method, body, token);
    } catch (error) {
      if (account === this.generation && endsSession(error))
        await this.end(endedBy(error, messages.expired));
      throw error;
    }
    if (!current()) throw new SignInChanged();
    return result;
  }
  async signIn(credential: string) {
    const generation = this.nextGeneration();
    this.bundle = undefined;
    this.update({ status: "loading" });
    try {
      await this.accept(
        await this.api("/v1/auth/google", "POST", { credential }),
        generation,
        "start",
      );
    } catch (error) {
      if (generation === this.generation) {
        await this.persist(() => this.store.clear());
        if (generation === this.generation)
          this.update({
            status: "error",
            error: isDeletionPending(error)
              ? messages.beingDeleted
              : messages.signInFailed,
          });
      }
    }
  }
  async signOut() {
    this.nextGeneration();
    // A start handed to the session screen, or a report handed to the report screen, belongs to
    // this student, so it ends with the sign-in.
    clearStartRequest();
    clearReport();
    this.bundle = undefined;
    this.refreshing = undefined;
    this.update({ status: "anonymous" });
    await this.persist(() => this.store.clear());
  }
  // Works in every signed-in access state, so the student can always delete their account.
  async accessToken(): Promise<string> {
    if (this.state.status !== "authenticated" || !this.bundle)
      throw new Error("Signed out");
    if (this.bundle.expires > Date.now() + 60000) return this.bundle.id;
    if (!this.refreshing) {
      const generation = this.generation;
      const refresh = this.bundle.refresh;
      this.refreshing = (async () => {
        try {
          await this.accept(
            await this.api("/v1/auth/refresh", "POST", {
              refresh_token: refresh,
            }),
            generation,
            "refresh",
          );
          if (generation !== this.generation || !this.bundle)
            throw new Error("Session ended");
          return this.bundle.id;
        } catch (error) {
          if (generation === this.generation) {
            const ended = await this.end(endedBy(error, messages.expired));
            if (!isDeletionPending(error)) throw new SessionExpired(ended);
          }
          throw new Error("Sign in again.", { cause: error });
        } finally {
          if (generation === this.generation) this.refreshing = undefined;
        }
      })();
    }
    return this.refreshing;
  }
  async deleteAccount(confirmed: boolean) {
    if (!confirmed) throw new Error("Confirmation required");
    const generation = this.generation;
    let token: string;
    try {
      token = await this.accessToken();
    } catch (error) {
      // The request was never sent, so nothing was deleted.
      if (
        error instanceof SessionExpired &&
        error.generation === this.generation
      )
        this.update({ status: "anonymous", notice: messages.notDeleted });
      throw error;
    }
    if (generation !== this.generation) throw new Error("Session ended");
    let result: unknown;
    try {
      result = await this.api(
        "/v1/account/deletion",
        "POST",
        { confirmation: "DELETE" },
        token,
      );
    } catch (error) {
      // An accepted request disables and revokes the account, so a 401 here
      // can follow a request whose 202 was lost. Say only what is known.
      if (isUnauthorized(error) && generation === this.generation)
        await this.end({ status: "anonymous", notice: messages.unconfirmed });
      throw error;
    }
    if (
      !result ||
      typeof result !== "object" ||
      !("accepted" in result) ||
      result.accepted !== true
    )
      throw new Error("Deletion was not accepted");
    if (generation !== this.generation) return;
    await this.end({ status: "anonymous", notice: messages.deletionReceived });
  }
  async restore() {
    const generation = this.nextGeneration();
    let saved = false;
    try {
      const refresh = await this.store.read();
      if (!refresh || generation !== this.generation) return;
      saved = true;
      this.update({ status: "loading" });
      await this.accept(
        await this.api("/v1/auth/refresh", "POST", { refresh_token: refresh }),
        generation,
        "start",
      );
    } catch (error) {
      if (generation !== this.generation) return;
      if (saved) await this.end(endedBy(error, messages.expired));
      else await this.signOut();
    }
  }
}
