# Threat model: 075 access-state screens (client)

Mode: design-time threat model · Author: security-reviewer · Date: 2026-11-30 · Scope: `apps/student` only
(no server change). Inputs: spec.md R1–R8 / AC1–AC6, `apps/student/src/auth/*`, `src/app/_layout.tsx`,
`src/app/(student)/*`, `services/accounts/cst_accounts/api.py`, specs/072 spec, POLICY ACC-4..9 and DAT-*,
ARCHITECTURE §7.

## Framing

- The server is the security boundary (ACC-7). `approved` guards every data route and is read per request
  with no cache, so a tampered or buggy client still gets no protected data. The device is untrusted.
- The client gate is what enforces ACC-4's "reaches nothing but its access state, sign-out and deletion"
  in the UI. It covers bundled screens and content, and it keeps the app from firing protected requests. A
  client bug here doesn't leak server data. It does break ACC-4, AC2 and AC3, mount screens for the wrong
  account on a shared device, and can loop requests against the gateway.
- The client never has to prove approval to anyone. It only has to avoid **claiming** approval without a
  fresh, exact `approved` from the server for the current account.

## Assets

A1 the ID token (memory, headers only) and the refresh token (SecureStore or web memory), per ARCH §7.
A2 the access decision shown to the student (missing, pending, approved, denied). A3 protected screens and
bundled content: library, preparation (crisis notice), session, report and history. A4 the access record's
name and email, which the server creates on `POST /v1/access/request` and which triggers the owner email
(#74). A5 the student's ability to sign out and to delete their account (DAT-3).

## Trust boundaries and entry points

- App to accounts API over HTTPS (`transport.ts`): `/v1/auth/google`, `/v1/auth/refresh`, `GET /v1/access`,
  `POST /v1/access/request`, `POST /v1/account/deletion`, and the protected routes (`/v1/me`, `/v1/scores`, later #28/#31).
- Response bodies and 403 `detail` codes are untrusted input to the state machine.
- OS lifecycle: AppState on native, `visibilitychange` on web. These drive the foreground re-check and the poll.
- Navigation input: deep links (`casestudytech://…`), web URLs, and `initialUrl`. All are untrusted route requests.
- Shared device: account A signs out and account B signs in on the same app instance.

## Server facts the design relies on (verified in api.py)

- `GET /v1/access` and `POST /v1/access/request` need only a signed-in token. `GET /v1/me` now needs approval
  (403 `access_not_approved`). `/v1/auth/google` and `/v1/auth/refresh` already verify the new ID token and
  the deletion marker server-side (`validated_tokens`).
- 403 codes: `access_not_approved` (any protected route, missing, pending or denied), `access_denied` (only
  `POST /v1/access/request` for a denied account), `profile_unusable` (only `POST /v1/access/request`: no
  verified email or unusable name), `account_deletion_pending` (sign-in, refresh, access, request, protected).
  503 means a store or provider outage. 401 means a bad or expired token.
- `POST /v1/account/deletion` uses `token_owner` and works in every access state, including a pending deletion.

## Threats (ranked by likelihood × impact)

**T1 [HIGH] Tampering/EoP: the client reaches `approved` without an exact server `approved`.** Sign-in and
restore currently call gated `/v1/me` inside `accept()`. A quick fix ("treat 403 as signed in", a truthy check,
a default branch, or an `approved` initial value) lets error, timeout or malformed paths mount the tabs.
The test fixture `respond()` returns a token bundle for any unknown path, which hides this.
- C1.1 The parser accepts only an own `state` property that is a string, strictly equal to one of
  `missing|pending|approved|denied`. Everything else maps to `error`: 5xx, 401, unknown 403, timeout or
  abort, network `TypeError`, non-JSON, `{}`, `{state:"APPROVED"}`, `{state:true}`, `{state:["approved"]}`,
  and a token-shaped body. Test: a table-driven unit test over all of those asserts nothing yields `approved`.
- C1.2 Exactly one code path assigns `approved`: a validated `GET /v1/access` or `POST /v1/access/request`
  response for the current generation and check sequence (T3). The initial and reset value is `checking`.
- C1.3 `accept()` no longer calls `/v1/me`. Sign-in, restore and refresh get access from `GET /v1/access`,
  sent with the **new** ID token, after token validation and before `status` leaves `loading`. The root
  layout keeps rendering the checking screen until access is known. That covers restore, not only `restoring`.
- C1.4 Identity: don't decode the JWT client-side to get a UID, name or email. Recommended: drop `uid` from
  `SessionState` and use `generation` as the account key. The UID isn't used anywhere in `src/`. If a UID is
  needed later, read `/v1/me` only after `approved`.
- C1.5 A failed or erroring access check (503, timeout) after a successful token exchange or refresh moves to
  the `error` access state (retry and sign out). It doesn't sign out, and it isn't `approved`. 401 and
  `account_deletion_pending` still end the session through the existing `end()` and `endedBy()` path.

**T2 [HIGH] Spoofing/info disclosure: stale access across sign-out or account switch.** A's `approved` (or
an in-flight check for A) lands after B signs in, so B sees A's tabs and B's token fires protected calls.
The same happens if access lives in separate React state that lags one render behind `session.state`.
- C2.1 Access state lives in the **same** `Session` snapshot as `status` and updates atomically. Every
  generation bump (`signIn`, `signOut`, `restore`, `end`) resets it to `checking`, or clears it, in the
  same `update()` before any `await`.
- C2.2 Every access-related async (initial check, retry, request, poll tick, foreground re-check, revoke
  re-check) captures `generation` before its first `await` and discards its result unless it still
  matches. Test (AC3): sign in A, hold A's `/v1/access` open, sign out, sign in B (pending), resolve A's
  response with `approved`. B stays on pending, and no protected route or request happens.
- C2.3 The route guard reads only that snapshot. Test: no render frame mounts `(student)` for B.

**T3 [MEDIUM] Tampering: out-of-order responses for the same account.** A poll or foreground check issued
before a revoke returns `approved` after a newer check returned `denied`, or the reverse.
- C3.1 A monotonic per-session `accessCheck` sequence: only the newest-issued check may apply its result.
  Older ones are aborted or ignored. Test: issue checks 1 and 2, resolve 2=`denied` then 1=`approved`.
  The state stays `denied`.
- C3.2 At most one access check in flight per generation. New triggers join it or supersede it. They never stack.

**T4 [MEDIUM] Tampering: approval cached or persisted, so revoke and deny are ignored in the UI (R4).**
- C4.1 `approved` is never written to SecureStore, AsyncStorage, web storage, cookies, the URL or route
  params, or any module-level variable that outlives `Session`. The token store keeps only the refresh
  token. Test: after `approved`, the store's write calls contain only the refresh token, and a fresh
  `Session` plus `restore()` starts at `checking` and calls `GET /v1/access` before any protected path.
- C4.2 Every token refresh (`accessToken()` → `accept()`) and every foreground transition re-reads access.
  A non-approved answer unmounts the protected tree (R7 path).
- C4.3 Decision for the Lead (L1, recommended): a re-check that **errors** while `approved` keeps the current
  screen for this generation. The server still enforces every request, and this avoids killing a live
  session (REC-2). It never upgrades a non-approved state. Record the choice in the plan.

**T5 [MEDIUM] DoS/Repudiation: a revoke while approved becomes an error loop or a request storm (R7).**
- C5.1 One wrapper does every protected request. On 403 `access_not_approved` or `access_denied` it
  signals `session.accessRevoked(generation)` and doesn't retry the call. That signal sets `checking` and
  runs one deduplicated `GET /v1/access` (C3.2). The screen then shows the precise state.
- C5.2 N parallel protected calls failing at once cause exactly one re-check. A 403 from a previous
  generation's request is ignored (C2.2). Test: three concurrent 403s give one `/v1/access` call and land on `pending`.
- C5.3 Protected data held outside the guarded components (any cache or store) is cleared when access leaves
  `approved`. Results of protected calls issued before the transition are dropped. Test: a late `/v1/scores`
  result after revoke renders nothing.

**T6 [MEDIUM] DoS/cost: the pending poll or foreground re-check floods the gateway and Firestore.**
- C6.1 The poll runs only while state=`pending`, the app is foreground, the user is signed in, and the
  generation is unchanged. Backoff grows (for example 15 s → doubling → capped at 5 min). Total time or
  attempts are capped, then the poll stops and leaves a manual "Check again". Use one timer and clear it
  on any state change, background, sign-out, generation change or unmount. Tests use fake timers to assert
  the schedule, the stop on background, the stop on sign-out, and that no timer survives unmount.
- C6.2 The foreground re-check is throttled (for example at most once per 30 s) and uses C3.2. A Google
  sign-in sheet or biometric prompt that bounces AppState doesn't burst requests. The poll doesn't run in
  `missing`, `denied`, `error` or `checking`.
- C6.3 Retry and Request buttons are disabled while their request is in flight.
- C6.4 Each poll tick gets its token from `session.accessToken()`. It never holds a token in a timer
  closure, and never puts one in a URL or query (the server rejects query params). A 401 or
  `account_deletion_pending` ends the session and the poll. The poll never retries them.

**T7 [MEDIUM] Privacy: the access request is created without an explicit student action.** That request
stores name and email (DAT-2) and triggers the owner email (ACC-5, #74).
- C7.1 `POST /v1/access/request` is sent only from the explicit "Request access" press. It's never sent
  automatically on `missing`, on retry, on poll, on foreground or after sign-in. The error-state Retry sends
  `GET /v1/access` only. Test: rendering `missing` and pressing Retry makes zero POST calls. One press
  makes exactly one.
- C7.2 The POST body is empty, as the server requires (`AccessRequest` forbids fields). The client sends no
  name, email, UID or state.

**T8 [MEDIUM] Info disclosure/Tampering: widening the 403 body parse in `transport.ts`.**
- C8.1 `refusalCode` returns a member of a closed union of exactly the four codes, by strict equality with
  constants in `errors.ts`, or `undefined`. `ApiError` keeps carrying only `status` and that code, never
  body text. Unknown or non-string `detail`, or a non-JSON body, gives `undefined`. A body is parsed only
  for 403s. Test: each code maps, and `"access_not_approved "`, `{detail:{…}}` and HTML map to `undefined`.
- C8.2 UI copy comes only from client constants keyed by code. Server `detail` strings, `error.message`
  from arbitrary errors, and fetch error text are never rendered.

**T9 [MEDIUM] DoS of rights (DAT-3, R3): sign-out or deletion unreachable from some state.** `account.tsx`
sits inside `(student)`, which won't mount for unapproved users.
- C9.1 Sign-out and delete-account (with the existing explicit confirmation dialog) are reachable from
  `checking` (after sign-in), `missing`, `pending`, `denied` and `error`. Test: AC4 plus error and missing.
- C9.2 One shared hook or component implements sign-out (`session.signOut()` then `signOutGoogle()`) and
  deletion (`session.deleteAccount(true)` then `signOutGoogle()`) for both Account and the access screens.
  There's no second copy that might skip the Google sign-out (shared-device re-select) or the confirmation.
- C9.3 `accessToken()` and `deleteAccount()` work in every signed-in access state. A new status value must
  not make `accessToken()` throw "Signed out" for unapproved users. Test: delete from `pending` and from
  `denied` sends the POST with a bearer token.
- C9.4 Sign-out works with no network and clears local tokens before any request. The confirmation dialog
  closes on a generation change.

**T10 [MEDIUM] EoP: a deep link or URL reaches a protected route while not approved.**
- C10.1 The routing has three exclusive groups: anonymous → welcome and sign-in; signed in and not
  `approved` → access screen(s); `approved` → `(student)`. The `(student)` guard is `approved`, not
  `signedIn`. Redirects can't loop. Today an unapproved user would go `/sign-in` → `/library` → `/sign-in`.
- C10.2 Test (AC2): `initialUrl` set to each of `/library`, `/library/session`, `/library/preparation`,
  `/library/report`, `/history` and `/account`, in each non-approved state, renders the access screen, no
  protected header, and zero calls to any path other than auth, `/v1/access` and deletion.
- C10.3 No protected route or layout module makes a request or reads a token at module scope or in a
  layout outside the guard. Expo Router imports every route file eagerly.

**T11 [MEDIUM] Info disclosure: tokens, emails, names or UIDs in logs, UI or demo artifacts (DAT-7, ARCH §7).**
- C11.1 There are no `console.*` calls in `src/auth` or the access screens. Access screens show no email, name
  or UID. Showing "signed in as …" would need a JWT decode or a new field, and it's an L2 policy question (DAT-7).
- C11.2 Tests, screenshots and the PR demo GIF use synthetic tokens and accounts and mocked responses (AC6,
  DAT-6). No Playwright trace or HAR (it records `Authorization` headers) is committed or uploaded to `pr-media`.

**T12 [MEDIUM] DoS/UX trap: `profile_unusable` and `account_deletion_pending` handled as retryable errors.**
- C12.1 `account_deletion_pending` from any call (sign-in, refresh, access, request, protected) ends the
  session through `endedBy()` and shows the existing `beingDeleted` copy. It's never retried or polled.
- C12.2 `profile_unusable` (from the request only) stays in `missing`. It shows a fixed, non-retryable alert
  that names no claim, email or name. Request access is disabled for this generation, and sign-out and
  delete remain. There's no automatic retry. Test: one POST, then zero further POSTs.
- C12.3 `access_denied` from the request moves to `denied`, with no re-request action (ACC-6). Test.

## LOW (one line each)

- L1 A tampered client renders protected UI locally. Accepted: the server gate (ACC-7) and Firestore rules
  deny the data, and the device is untrusted.
- L2 Web loses its in-memory refresh token on reload, so the student signs in again. Intended (ARCH §7).
  Don't add web storage to "fix" it.
- L3 A denied student can delete their account and request again. This is an accepted risk (POLICY §10).
  Don't fix it in the client.
- L4 Live-region announcements of state changes (R6) carry only fixed copy, never server text.
- L5 The 15 s transport timeout on a slow network leaves the screen at `checking`. Sign-out stays reachable (C9.1).

## Decisions for the Lead

- D1 (L1) Drop `uid` from `SessionState`, or read `/v1/me` only after `approved` (C1.4). Recommended: drop it.
- D2 (L1) Re-check error while approved keeps the current screen (C4.3). Recommended, with the server as authority.
- D3 (L2 if UX asks) Any display of the signed-in email or name on access screens (C11.1, DAT-7).
