// The accounts service's stable 403 codes. Nothing else from a response body is ever read.
export const DELETION_PENDING = "account_deletion_pending";
export const ACCESS_NOT_APPROVED = "access_not_approved";
export const ACCESS_DENIED = "access_denied";
export const PROFILE_UNUSABLE = "profile_unusable";

const refusalCodes = [
  ACCESS_NOT_APPROVED,
  ACCESS_DENIED,
  PROFILE_UNUSABLE,
  DELETION_PENDING,
] as const;

export type RefusalCode = (typeof refusalCodes)[number];

// The known code strictly equal to `value`, or undefined for anything else.
export function toRefusalCode(value: unknown): RefusalCode | undefined {
  return refusalCodes.find((code) => code === value);
}

// The session service's stable error codes (#31), listed under the one status that carries each.
// Read only from a session route (transport.ts); any other `detail` is dropped unread.
const sessionCodesByStatus = {
  400: ["invalid_turn", "invalid_request"],
  403: ["opt_in_required"],
  404: ["scenario_unavailable"],
  409: [
    "state_invalid",
    "session_time_limit",
    "session_expired",
    "turn_limit_reached",
  ],
  // A voice turn (Issue 219): `nothing_heard` is silence or noise, `invalid_audio` audio the server
  // refused, and `scenario_unavailable` a scenario with no cleared speech path (CD-6).
  422: ["nothing_heard", "invalid_audio", "scenario_unavailable"],
  // `conduct_unavailable`: the safeguard check failed and nothing changed, so a turn can be resent (#33).
  // `speech_unavailable`: speech was briefly unavailable on a voice turn; nothing changed either.
  // A voice turn's 504 (`speech_timeout`) is read as any 504: retryable, body unread.
  503: ["persona_unavailable", "conduct_unavailable", "speech_unavailable"],
} as const;

type SessionStatus = keyof typeof sessionCodesByStatus;
export type SessionCode = (typeof sessionCodesByStatus)[SessionStatus][number];

// Whether a session route's `status` can carry a code, so the transport reads no other body.
export const carriesSessionCode = (status: number): status is SessionStatus =>
  Object.prototype.hasOwnProperty.call(sessionCodesByStatus, status);

// The session code strictly equal to `value` and allowed for `status`, or undefined.
export function toSessionCode(
  status: number,
  value: unknown,
): SessionCode | undefined {
  if (!carriesSessionCode(status)) return undefined;
  const allowed: readonly SessionCode[] = sessionCodesByStatus[status];
  return allowed.find((code) => code === value);
}

export type ApiErrorCode = RefusalCode | SessionCode;

// An HTTP failure from the accounts or session service. Carries the status and, at most,
// one allowlisted code; never the response body.
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code?: ApiErrorCode,
  ) {
    super(
      status === 401 ? "Sign in again." : "The request could not be completed.",
    );
  }
}

const refusedWith = (error: unknown, code: RefusalCode) =>
  error instanceof ApiError && error.status === 403 && error.code === code;

export const isDeletionPending = (error: unknown) =>
  refusedWith(error, DELETION_PENDING);

export const isUnauthorized = (error: unknown) =>
  error instanceof ApiError && error.status === 401;

// A protected request refused because this account isn't (or is no longer) approved.
export const isAccessRefused = (error: unknown) =>
  refusedWith(error, ACCESS_NOT_APPROVED) || refusedWith(error, ACCESS_DENIED);

export const isAccessDenied = (error: unknown) =>
  refusedWith(error, ACCESS_DENIED);

export const isProfileUnusable = (error: unknown) =>
  refusedWith(error, PROFILE_UNUSABLE);
