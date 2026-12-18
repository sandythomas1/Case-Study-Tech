import {
  ApiError,
  carriesAdminCode,
  carriesSessionCode,
  toAdminCode,
  toRefusalCode,
  toSessionCode,
  type ApiErrorCode,
} from "./errors";
import type { Transport } from "./session";
export { ApiError } from "./errors";

export const DEFAULT_TIMEOUT_MS = 15000;

// The session service's start, turn and end routes. Only their error bodies may carry a session code.
const isSessionRoute = (path: string) =>
  path === "/v1/sessions" || path.startsWith("/v1/sessions/");

// The accounts service's admin routes (#73). Only their error bodies may carry an admin code.
export const isAdminRoute = (path: string) => path.startsWith("/v1/admin/");

// The own `detail` of an error body, or undefined. Nothing else in the body is ever read.
async function detail(response: Response): Promise<unknown> {
  try {
    const body: unknown = await response.json();
    if (
      !body ||
      typeof body !== "object" ||
      Array.isArray(body) ||
      !Object.prototype.hasOwnProperty.call(body, "detail")
    )
      return undefined;
    return (body as { detail: unknown }).detail;
  } catch {
    return undefined;
  }
}

// The one allowlisted code in a failed response, if any. A 403 body is read for the accounts
// refusal codes on every route, as before. A session route's 400, 403, 404, 409 or 503 body is
// read only for that status's session codes, and an admin route's 403, 404 or 409 body only for
// that status's admin codes. No other failure body is read at all.
async function errorCode(
  response: Response,
  path: string,
): Promise<ApiErrorCode | undefined> {
  const { status } = response;
  const sessionRoute = isSessionRoute(path);
  const adminRoute = isAdminRoute(path);
  if (
    status !== 403 &&
    !(sessionRoute && carriesSessionCode(status)) &&
    !(adminRoute && carriesAdminCode(status))
  )
    return undefined;
  const value = await detail(response);
  const refusal = status === 403 ? toRefusalCode(value) : undefined;
  if (refusal) return refusal;
  if (sessionRoute) return toSessionCode(status, value);
  return adminRoute ? toAdminCode(status, value) : undefined;
}

export function createTransport(base: string, allowLocal = false): Transport {
  const url = new URL(base);
  if (
    (url.protocol !== "https:" &&
      !(
        allowLocal &&
        url.protocol === "http:" &&
        ["localhost", "127.0.0.1"].includes(url.hostname)
      )) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new Error("A secure API address is required.");
  return async (path, method, body, token, options) => {
    const response = await fetch(
      `${url.toString().replace(/\/$/, "")}${path}`,
      {
        method,
        credentials: "omit",
        cache: "no-store",
        signal: AbortSignal.timeout(options?.timeoutMs ?? DEFAULT_TIMEOUT_MS),
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
    );
    if (!response.ok)
      throw new ApiError(response.status, await errorCode(response, path));
    return response.json() as Promise<unknown>;
  };
}
