# Spec: #76 admin access-request queue screen

Issue: https://github.com/sandythomas1/Case-Study-Tech/issues/76 (source of truth for scope). Satisfies RC-02, RC-11.
Constrained by POLICY §1 (Admin role), ACC-6, ACC-7; plan PA-8, PA-12; AG-6, AG-7, AG-8.

## Outcome
The owner opens a fixed admin page in the app, sees access requests, filters them, and approves, denies,
revokes or re-approves each one. Only the admin sees the page. It shows access requests only.

## Requirements
- R1. Fixed authenticated route `/admin/access-requests`. The route and its menu entry appear only when the
  server says the caller is the admin. The server (#73) enforces access; hiding is a convenience.
- R2. Filters Pending (default), Approved, Denied, All. Each row: name, Google email, request time, state as text.
- R3. Actions: Approve and Deny on pending; Revoke on approved; Approve again on denied. Deny and Revoke ask
  for inline confirmation that names the account.
- R4. Each action sends the record version. Conflict (409) shows "This request changed. Refresh to see its
  current status." and reloads. An uncertain outcome (network, timeout, 5xx) never claims success or
  failure; it reloads and never resends on its own (#73 review finding 6).
- R5. Only the row being changed is disabled while its action runs.
- R6. Empty states: "No access requests to review." and "No requests match this filter."
- R7. If the caller stops being the admin mid-session (403), the queue closes; no stale rows stay visible.
- R8. The confirmation is a labelled group that takes focus; Cancel returns focus. Tables keep headers on
  narrow screens.
- R9. Names and emails are never logged, stored on the device, or put in a URL. Rendered as text only.

## Acceptance criteria (from the Issue)
- AC1. Rendered tests: a non-admin never sees the route or menu entry; a direct visit shows the not-authorized state.
- AC2. Rendered tests for each action, including the Deny and Revoke confirmations.
- AC3. Rendered tests for conflict, uncertain outcome, empty queue and empty filter.
- AC4. Accessibility checks pass (labels, focus, keyboard-only use).
- AC5. Screenshots use mocked responses and synthetic names and emails only.

## Contract used (no change)
`GET /v1/admin/access-requests?state=&limit=&cursor=` and `POST /v1/admin/access-decisions {uid, action, version}`
from #73 (`services/accounts/README.md`, `specs/73-admin-access-decisions/plan.md`). Lead decision: "the server
says the caller is the admin" = the list endpoint answers 200; 403 `not_authorized` means not the admin.
No new endpoint.

## Non-goals
Any student data beyond the access request. Instructor, cohort or reporting tools. Backend changes.
The request email (#74). Recording the screen in the #57 inventory is in scope (docs).