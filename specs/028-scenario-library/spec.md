# Spec: #28 Scenario library screen

Issue: https://github.com/sandythomas1/Case-Study-Tech/issues/28 · Review Depth: Standard review ·
Traces: US-02, RC-22, SDD §2.2, §3.1, §6.2, Fig. 3, Fig. 10 · plan line 149 (CD-3)

## Outcome

An approved, signed-in student opens the Library and sees the vetted scenarios the server has
released (today all three), as Fig. 3 cards, and can open one for preparation. No one can create or
edit a scenario from the app.

## Owner decisions (2026-11-30)

- **D1, data source:** "New GET endpoint (Recommended)". `GET /v1/scenarios` on the session service and
  the gateway, behind the same identity and approval guard, returns `Catalogue.library()`.
- **D2, client names:** "Persona names (Recommended)". Each scenario config gets a `client_name` that
  matches the #67 persona: Jordan (routine_intake), Alex (resistant_client), Riley (crisis_risk). The
  card shows it as the Fig. 3 heading.

## Requirements

- R1. Each scenario TOML has a required `client_name` (one trimmed line, same text rules as `title`).
  The strict loader rejects a missing or bad one.
- R2. `GET /v1/scenarios` returns the released scenarios in library order. Each item has `id`,
  `title`, `client_name`, `summary`, `learning_objective`, `session_format`, `time_limit_minutes`,
  `feedback_timing`, `content_notice`, `crisis`, `requires_opt_in` and `opt_in_statement`, so #29 can
  reuse it. It never returns an unreleased scenario or the `released` flag.
- R3. The route uses the `approved` guard: no token or a bad one gets 401, a deletion-pending account
  gets 403 `account_deletion_pending`, an unapproved one gets 403 `access_not_approved`, and an access-store
  failure gets 503. It refuses a query string and ignores any body (capped at 1 MiB like every route). Responses are `no-store`.
- R4. The gateway template routes `GET` and `OPTIONS /v1/scenarios` to the session service the same
  way as `/v1/sessions`, with JWT validation on GET.
- R5. The Library screen (`/library`) fetches the list and shows one `ScenarioCard` per scenario:
  tone by scenario (routine sage, resistant lavender, crisis amber), eyebrow = `title`, heading =
  `client_name`, objective = `learning_objective`, badge = `summary`, and the action "View scenario"
  opens Preparation for that scenario id.
- R6. Header per Fig. 3: eyebrow "Scenario library", the heading "Choose a practice" on iOS and
  "What would you like to practice?" on web and Android, then an intro that says scenarios cannot be
  created or edited.
- R7. The crisis card shows only its summary badge ("Sensitive content · explicit opt-in") as its
  content warning. It shows no opt-in statement, content notice body or crisis material until the
  student opens it.
- R8. Loading, error (with retry) and no-scenarios states. A 403 `access_not_approved` or
  `account_deletion_pending` goes through the app's existing access hold (#75), not the error state.
- R9. No create, edit, delete or reorder control anywhere on the screen.

## Acceptance criteria (from #28)

- AC1. A signed-in student sees exactly three scenarios on web, iOS and Android.
- AC2. There are no create or edit controls.
- AC3. Loading and error states are covered by component tests.

## Non-goals

- The Preparation screen, crisis opt-in and connectivity gate (#29).
- Changing any release flag. `crisis_risk`'s flag is #140's business (see build-log Phase 0).
- Caching the list on the device.
