# Tasks: Session-data minimization audit, text mode (#39)

> **Phase:** Tasks · **Status:** done · **Date:** 2026-12-03
> From `spec.md` and `threat-model.md` (S1–S18). Test-first. Unless a task says so, these are tests and
> guards only: a guard that finds a real leak is reported, not silently fixed.
> Each component keeps an explicit `ALLOWED_SESSION_CONTENT_STORES` (empty today, R5) with a comment that a
> retention change (docs/decisions/transcript-storage.md) must name its store there and nowhere else.

| # | Owner | Task | Covers |
|---|---|---|---|
| T1 | @implementer | [x] Shared canary markers and the empty allowed-store list in each component's tests (services/session, services/accounts, apps/student, infra) | R1, R5 |
| T2 | @implementer | [x] Extend the session canary audit (`services/session/tests/test_session_no_content.py` or a new `test_session_data_audit.py`): a different marker in every field, on every path (start, turns, invalid and oversized input, persona failure, 500, time-up, expiry, and the `empty_session` / `not_gradable` / `grading_unavailable` endings). Scan stdout, stderr, captured logs at all levels and every non-200 body | R1, R2, A1 |
| T3 | @implementer | [x] Dependency denylist guard over `apps/student/package.json` + `package-lock.json`, and each service's `pyproject.toml` / `uv.lock` / `requirements.txt`: no crash-reporting, analytics, telemetry or session-replay SDK (Sentry, Crashlytics, Bugsnag, Datadog, New Relic, Amplitude, Mixpanel, Segment, PostHog, LogRocket, FullStory, Firebase Analytics, the OpenTelemetry SDK or exporters, …). `opentelemetry-api` is allowed by name. An allowed-processor list that is empty today | R4, A3 |
| T4 | @implementer | [x] Owner decided 2026-12-03 "Turn it off now (Recommended)". Disable FastAPI's built-in telemetry in both services, with a test that it is off | R4, A3 |
| T5 | @implementer | [x] Firestore: if a Firestore emulator path already exists for a service's tests, run a scripted session against it and scan every collection recursively for markers. If not, prove it statically (T6) and say so. Add rules tests (`infra/rules.test.mjs`) for client free-text writes to arbitrary paths as an approved, an unapproved and a signed-out user, all denied | R2, A1 |
| T6 | @implementer | [x] Static Python scan of `cst_session/` (and `cst_accounts/` for session data): no Firestore write calls, file writes, `print`, or loggers outside the allow-listed helper. Pin `--no-access-log` in both Dockerfiles with a test | R2, R4, A1 |
| T7 | @implementer | [x] Client journey (web jest, through the route-level session screen so it survives #43's refactor): after end, lost, leave, time-up, page hide and sign-out, no marker in localStorage, sessionStorage, IndexedDB, cookies, Cache API, `location.href`, `history.state`, console or the start request. Native: no SecureStore write except the refresh token. A reducer test that every final state holds no turn text | R3, A2 |
| T8 | @implementer | [x] Client static guards: `no-console` for all of `apps/student/src` (bench included), no storage API, service worker or analytics in `src`, and session API paths are fixed strings with no query | R4, A1, A3 |
| T9 | @implementer | [x] Infrastructure static test (in `infra`, run by its `npm test`): read `infra/gateway.yaml.template` and `infra/session-grading/*.tf` and assert no request/response body logging on the gateway or Cloud Run and no Agent Platform request logging or data retention beyond what the zero-retention record allows. If a setting can't be proven from the files, report it, don't assume | R2, A1 |
| T10 | @qa | [x] Run every component's checks (`uv run pytest/ruff/mypy` for both services, `npm test/lint/typecheck` for apps/student, `npm test` for infra); map A1–A3 to evidence in `verification.md`; API/CLI transcript GIF per pr-demo | A1–A3 |

Deferred (Issue stays open): voice audio (#43 live), deletion after report generation (#35), the manual
iOS app-switcher snapshot check (S16, needs a device). Spellcheck: accepted risk in POLICY §10 (owner, 2026-12-03).
