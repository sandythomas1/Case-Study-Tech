# Plan: #68 live grading

Source: architect consult and security threat model (2026-12-11, read-only, recorded in build-log.md) plus the
owner's decisions. File:line references are to `dev` at 707124d.

## Data flow
1. App → gateway → session `POST /v1/sessions/end {state}`.
2. `Sessions.end` (services/session/cst_session/lifecycle.py ~307-337): verify MAC state → expiry → empty →
   `validate_handoff` → **if live grading is configured**: `records.claim(session_id, expires_at)`.
   - Claim exists → `Ended(unscored, reason="already_ended")`. Claim error → `grading_failed` (fail closed).
   - **Not configured** (R10) → today's `UnavailableGrader` path, unchanged ("feedback not available yet").
3. `HttpGrader.grade(session)`: POST `encode_handoff(session)` bytes to `{CST_GRADING_URL}/v1/grade`,
   `Authorization: Bearer <ID token, audience = CST_GRADING_URL>`, timeout `CST_GRADING_TIMEOUT_SECONDS` (130).
   One retry on connect errors only, within the same deadline. httpx client with `follow_redirects=False`,
   `trust_env=False`. Response streamed with a 256 KB cap; must be a JSON object with `contract == "cst.report"`,
   major 2, `synthetic is False`, scenario id and version matching. Any miss, timeout or non-200 → `grading_failed`.
   Never `str()` an httpx error (it carries the URL); raise `GradingUnavailable from None`.
4. Grading `POST /v1/grade` (services/grading/cst_grading/main.py; new caller.py): RequestLimits copy (body cap
   before reading, no query string), verify ID token with cached Google certs (issuer accounts.google.com,
   aud == own URL from `CST_GRADING_AUDIENCE`, and `sub` == `CST_SESSION_INVOKER_ID` (the session SA unique id) or
   email == `CST_SESSION_INVOKER` with email_verified), fixed 401/403 codes. Run `GradingApplication.grade` with
   `AgentPlatformGrader` (provider.py ~106) and the #36 validator seam (ports.py `EvidenceValidator`; none injected
   → citation-only per #36). Crisis None, receipt None (#40). 200 with the report (including `failed`), 422
   `handoff_rejected` with a fixed code, no echo, `hide_input_in_errors`.
5. Session returns `{outcome:"report", ended_by, report}` as an opaque JSONResponse (not a pydantic response_model).
6. Conduct ending in `Sessions.turn` (lifecycle.py ~253-255): `records.close(session_id, expires_at)` with a bounded
   retry (2 attempts inside the conduct budget; ALREADY_EXISTS = success) before returning `ConductEnded`. If both
   attempts fail: still `ConductEnded` (SAF-1) and log `grading_record_failed` (accepted risk, POLICY §10).
   On ALREADY_EXISTS from a prior /end (race, R9): still `ConductEnded`, log `conduct_after_end`.

## Session API contract (`/v1/sessions/end`)
- `{outcome:"report", ended_by, report: <cst.report 2.x>}`
- `{outcome:"unscored", ended_by, reason: empty_session | not_gradable | already_ended | grading_failed | grading_unavailable}`
  (`grading_unavailable` remains only for the not-configured mode, R10.)
- `GraderPort.grade(session) -> Mapping` (raises `GradingUnavailable`). New `GradingRecords` port:
  `claim(id, expires_at) -> bool`, `close(id, expires_at)`. #66 and #59 unchanged.

## Grading record (owner D1/D2)
- Named Firestore database `grading-records` (us-central1, delete protection, TTL policy on `expires_at`, explicit
  deny-all rules ruleset). Document id = session_id; fields `{created_at (server), expires_at}` only. No uid, no
  reason, no turn data.
- `expires_at = started_at_ms (from the verified state) + scenario limit + END_GRACE_MS + FUTURE_START_TOLERANCE_MS
  + 1 h`. Never from the writer's clock alone; never hard-coded.
- IAM: custom role with `datastore.entities.create` only, conditional binding on
  `resource.name == "projects/<p>/databases/grading-records"` for `cst-session`. Existing project-wide get stays.
- Data-audit guards: only `grading_record.py` may write, `create()` only, fixed field names.

## Startup modes (R10)
- `CST_GRADING_RECORDS_DATABASE` is the switch (Lead, 2026-12-11: the deployed env already sets `CST_GRADING_URL`
  alone, so a partial-config refusal would crash the session as soon as the #68 image rolls).
- Absent → today's behaviour (`UnavailableGrader`, no record writes, any `CST_GRADING_URL` ignored); startup logs
  `live_grading_enabled:false`.
- Present → `CST_GRADING_URL` and `CST_GRADING_AUDIENCE` required, equal, and matching the deterministic
  `https://<service>-<digits>.<region>.run.app` form (T4); otherwise refuse to start. Records live at
  `claims/{session_id}` (TTL on `claims.expires_at`).
- Terraform gates all three session settings behind `live_grading_enabled` (default false).
- Grading `app_factory` refuses to start without provider config; `/ready` reports `live_grading_enabled`.
- Per-instance `asyncio.Semaphore` on grader calls sized to grading capacity (default 10); when full, fail fast to
  `grading_failed` (T5, accepted residual per-student risk).

## Client
- `endSession` timeout 200 000 ms (> gateway 190 s); never auto-retry /end; `already_ended` and `grading_failed`
  map to unscored states, not `lost`.
- `canEnd` is false while a turn is sending (R9).
- On `outcome:"report"`: clear the conversation, put `{document, scenario}` into a read-once in-memory holder
  (`src/report/handoff.ts`, mirroring session/startRequest.ts ~22-38), `router.replace('/library/report')`. Never
  in router params, URL or storage. Holder cleared on first read, sign-out/account change and abandon.
- Report route takes the handed document first and runs `readReport` (allowSynthetic=false in deploy builds);
  refusal → `refusedView`. Transport `grading_failed` → `gradingFailedView`, equal to `failureView` of the
  grader's own `failure_report` (existing copy only, no new wording).

## Logging (content-free helper only)
`grading_requested`, `grading_completed` / `grading_failed` (duration_ms, status_code), `grading_already_ended`,
`grading_record_failed`, `conduct_after_end`. Never the request or response body.

## Docs (Lead)
ARCHITECTURE §3 (grading, Firestore rows), §6/§7 (new record class), AD-2 (race rule); POLICY DAT-2 (record),
§10 (amend the AD-2 row; two new accepted risks: marker-write failure window, per-student grading capacity);
grading and session READMEs; `docs/runbooks/session-grading-deploy.md`.

## Accepted / deferred
- Claim before grading: a lost or timed-out response cannot be re-graded (`already_ended`), consistent with
  `failure_report` actions `['new_practice']`.
- Grading ingress ALL (IAM-gated) is pre-existing; noted in the PR.
- Grading CI build and roll: follow-up Issue.
