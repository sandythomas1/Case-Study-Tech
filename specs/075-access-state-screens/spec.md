# 075 Access-state screens

Issue: #75 (PA-12; US-01, RC-02, RC-11, RC-12; POLICY ACC-4, ACC-6, ACC-7; AG-6, AG-7, AG-8) · Review depth:
Standard · Branch: `feature/75-access-state-screens`, stacked on `feature/58-figma-visual-tokens` (PR #148).
Owner chose "#58 then #75" on 2026-11-30.

## Outcome

After a Google sign-in, an unapproved student always knows where they stand and what they can do. No
library, session, report or history screen, and no protected data request, exists before the server says
the account is approved.

## Context

#72 gated `GET /v1/me` and every data route behind approval. The client still calls `/v1/me` while signing in, so
today an unapproved account cannot finish signing in at all. The server already offers:
- `GET /v1/access` (signed in, any state) → `{state: missing|pending|approved|denied}`
- `POST /v1/access/request` (empty body) → `{state}`
- `POST /v1/account/deletion` (any signed-in owner of the token)
403 codes: `access_not_approved`, `access_denied`, `profile_unusable`, `account_deletion_pending`. 503 on store failure.

## Requirements

- R1. After sign-in, restore or refresh, the app reads `GET /v1/access` before it mounts any protected
  route or starts any data request. Only `approved` mounts the student tabs.
- R2. States, built from #58's components, with plain-language copy (final wording from UX review):
  checking; missing (one "Request access" action, no free text); pending ("waiting for approval");
  denied (no re-request action); error (retry and sign out; never falls back to approved).
- R3. Sign-out and account deletion (#46 flow) are reachable from every access state.
- R4. Access is never cached as approved, in memory across launches or on disk. It is re-read when the app
  returns to the foreground and polled on a bounded schedule while pending.
- R5. Switching accounts (sign-out, new sign-in) clears the previous account's access state; a late
  response for a previous account never changes the current screen.
- R6. State changes are announced politely; errors as alerts. State is never shown by colour alone.
- R7. A revoke while approved (a protected request answered `access_not_approved`/`access_denied`) takes the
  student back to the access screens, not to an error loop.
- R8. The new states are recorded in the #57 inventory (`docs/design/figma-reference/screen-state-matrix.md`).

## Acceptance criteria (Issue #75)

- AC1. Rendered tests for each state: checking, missing, pending, denied, error and approved.
- AC2. Rendered test: no protected screen or data request happens before an approved response.
- AC3. Rendered test: a late response for a previous account does not change the current account's screen.
- AC4. Rendered test: sign-out and deletion are reachable from pending and denied.
- AC5. Accessibility checks pass for the new screens (labels, focus order, live regions).
- AC6. Screenshots use mocked responses and synthetic accounts only.

## Non-goals

Admin queue (#76), owner email (#74, OD-3), any server change, the library screen itself (#28).
