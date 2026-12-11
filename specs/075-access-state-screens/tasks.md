# Tasks: 075 access-state screens

Status: done · Inputs: `spec.md` (R1–R8, AC1–AC6), `threat-model.md` (controls C1–C12), `ui.md` (copy, focus,
announcements; owner decisions folded in). Base: `feature/58-figma-visual-tokens`. Every task ships with tests
(test-first). App root: `apps/student`.

Lead decisions (L1): drop `uid` from `SessionState` (C1.4); a re-check that errors while `approved` keeps the
current screen (C4.3); no email/name/UID shown anywhere (C11.1); `profile_unusable` stays on Request access with a
fixed alert (C12.2, ui.md).

## Batch 1: session and transport (@implementer)

- [x] T1 `errors.ts` / `transport.ts`: closed union of the four 403 codes by strict equality; `ApiError` carries only
  status + code; body parsed only for 403 (C8.1, C8.2). Tests for each code and the malformed cases. (R7)
- [x] T2 `session.ts`: `accept()` no longer calls `/v1/me`. Signed-in states carry an `access` field in the same
  snapshot: `checking | missing | pending | approved | denied | error` (plus a transient notice key). Strict
  parse of `GET /v1/access` `state`; anything else → `error`, never `approved` (C1.1–C1.5, C2.1). Drop `uid`.
  `accessToken()` and `deleteAccount()` work in every signed-in access state (C9.3). (R1, R2, R4)
- [x] T3 Session access operations, each generation-checked and sequence-numbered with one check in flight
  (C2.2, C3.1, C3.2): `checkAccess()` (GET), `requestAccess()` (POST, empty body, only from the button; on
  network/503 failure re-read GET before reporting failure; `access_denied` → denied; `profile_unusable` →
  missing + disabled request), `accessRevoked(generation)` (one deduplicated re-check, "access changed"
  notice; C5.1, C5.2). Every refresh re-reads access (C4.2). `account_deletion_pending` anywhere ends the
  session via `endedBy()` (C12.1). (R1, R5, R6, R7)
- [x] T4 Pending poll and foreground re-check (C6.1–C6.4): poll only while pending + foreground + same
  generation; backoff 15 s doubling to a 5 min cap, stop after a total cap (~30 min) and leave "Check again";
  one timer cleared on every exit; foreground (AppState `active`, web `visibilitychange`) re-check throttled to
  once per 30 s; fresh token per tick. Fake-timer tests for schedule, stop on background, sign-out, unmount.
  (R5)
- [x] T5 Protected-request wrapper used by every protected call (today: none outside auth, so add the seam and
  route `/v1/me`-style calls through it): on 403 `access_not_approved`/`access_denied` → `accessRevoked`, no
  retry; drop results issued before the transition (C5.3). (R7)

## Batch 2: routing and screens (@implementer)

- [x] T6 `_layout.tsx`: three exclusive guarded groups — anonymous (welcome, sign-in), signed in and not
  approved (one `/access` route), approved (`(student)`). No redirect loops; protected modules do no work at
  module scope (C10.1, C10.3). (R1)
- [x] T7 Access screen per `ui.md`: Checking, Request access, Waiting (with "Check again"), Access not granted
  (with the instructor line), Couldn't check; notices; thin shell with `Brand` + `PageHeader` (no PageFrame);
  focus to h1 on each state change; polite vs alert per ui.md; web document title. (R2, R6)
- [x] T8 Extract sign-out and delete-account (dialog wording unchanged) into one shared hook/component used by
  Account and the access screen (C9.1, C9.2, C9.4). (R3)
- [x] T9 `docs/design/figma-reference/screen-state-matrix.md`: rows for the five states, notices and revoke. (R8)

## Tests mapped to acceptance criteria (@implementer writes, @qa verifies)

- AC1 each state renders its screen and only approved mounts the tabs; error never shows approved.
- AC2 deep links (`/library`, `/library/session`, `/library/preparation`, `/library/report`, `/history`,
  `/account`) in every non-approved state render the access screen and call nothing protected (C10.2).
- AC3 account switch: A's late `/v1/access` result never lands on B (C2.2, C2.3).
- AC4 sign-out and deletion from checking, missing, pending, denied and error (C9.1, C9.3).
- AC5 revoke while approved: three concurrent 403s → one re-check → access screen with notice (C5.2).
- C7.1 rendering missing + Retry/Check again sends zero POSTs; one press sends exactly one.
- C4.1 the token store only ever receives the refresh token; a fresh Session starts at checking.
- Test helper (`tests/support/auth.ts`): mock `/v1/access` explicitly; unmocked or token-shaped bodies → error.

## Verification (@qa)

- [x] Q1 Suite, lint, typecheck, `npx expo install --check`.
- [x] Q2 `verification.md` proving AC1–AC6 with evidence; screenshots of all five states, the "saved",
  "still waiting" and "access changed" notices, at 390 px and desktop, mocked responses and synthetic accounts
  only (AC6, C11.2). No traces or HARs saved.
- [x] Q3 Demo GIF per `pr-demo` into `specs/075-access-state-screens/demo/`.
