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

// An HTTP failure from the accounts service. Carries the status and, at most,
// one allowlisted code; never the response body.
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code?: RefusalCode,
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
