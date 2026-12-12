# Tasks: #68 live grading

Status: in progress Â· Plan: plan.md Â· Owners: @implementer (A, B, C), @devops (D), @qa (E), Lead (docs)

## Batch A â€” session service (`services/session`) Â· @implementer
- [x] A1 `cst_session/gcp_auth.py`: `IdTokenSource(audience)` (cached, locked, fixed `TokenUnavailable`, no repr,
  never logged). Tests in test_gcp_auth.py. (R1)
- [x] A2 `cst_session/grading.py` + new `cst_session/grading_client.py`: `GraderPort.grade`, `HttpGrader` (URL
  pinning, no redirects, trust_env off, one connect-error retry within deadline, streamed 256 KB cap, response
  checks, semaphore fail-fast, `from None`). `httpx.MockTransport` tests per failure path. (R1, R6, R7)
- [x] A3 new `cst_session/grading_record.py`: `GradingRecords` port, Firestore create-only adapter on the named
  database (`asyncio.to_thread`), `expires_at` from verified state, fake. (R3)
- [x] A4 `lifecycle.py`, `api.py`, `main.py`: startup modes (plan Â§Startup), claim-then-grade in `end()`, bounded
  marker retry and `conduct_after_end` in the conduct path, new `Ended` shape and `EndResponse` union. (R1â€“R4, R7,
  R8, R9, R10)
- [x] A5 tests: AC3 (conduct-ended, invalid, foreign, expired, empty, not_gradable never call the grader), AC4
  (replayed pre-conduct state), AC5 session half (timeout, 5xx, bad body, oversized, wrong contract â†’
  `grading_failed`, no score write), AC6 (gc + sentinel walk), AC7 (caplog no turn text), race (claim exists â†’
  conduct still ends, logs `conduct_after_end`), not-configured mode unchanged, partial config refuses start,
  expires_at anchoring.
- [x] A6 data-audit guards: `tests/test_no_session_content_writes.py` (all service copies) and `audit_markers.py`
  allow only `grading_record.py`, `create()` only, fixed field names; emulator audit updated.

## Batch B â€” grading service (`services/grading`) Â· @implementer
- [x] B1 `cst_grading/main.py` + new `cst_grading/caller.py`: `POST /v1/grade`, RequestLimits, AG-7 ID-token
  verification with cached certs, production wiring, `/ready` flag, fixed error codes. Tests in test_main.py. (R1, AG-7)
- [x] B2 `services/grading/Dockerfile` + `.dockerignore` (repo-root context; copies only cst_grading, the needed
  cst_session subpackages, scripts/ci checkers, rubric and contract files). Done-check: image imports
  `cst_grading.main:app_factory` (or, without Docker, a documented build-context test). (R1)
- [x] B3 (after A4) `services/grading/tests/test_live_integration.py`: session `create_app` â†’ `HttpGrader` over
  `httpx.ASGITransport` â†’ grading app with a synthetic fake provider: AC1 report delivered; AC5 grader `failed` /
  #36 rejection â†’ failed report, `score_record_saved:false`.

## Batch C â€” student app (`apps/student`) Â· @implementer
- [x] C1 `src/session/sessionApi.ts`: 200 s end timeout, `outcome:"report"` â†’ `{kind:'reported', document}`, new
  reasons, no auto-retry. (R5)
- [x] C2 new `src/report/handoff.ts`: read-once in-memory holder, cleared on read, sign-out/account change, abandon.
  (R5, REP-1)
- [x] C3 `conversation.ts`, `useConversation.ts`, `PracticeSession.tsx`: `canEnd` false while sending (R9); on
  report clear conversation, hold report, `router.replace('/library/report')`; `grading_failed` same route;
  `already_ended` uses the existing not-gradable sentence. (R5, R7, R9)
- [x] C4 `app/(student)/library/report.tsx`, `ReportScreen.tsx`, `failure.ts`: handed document via `readReport`,
  `gradingFailedView`. Tests: AC2 (delivered opens, refused shows failure path), AC5 client half, no storage
  writes, never in router params.

## Batch D â€” infrastructure Â· @devops
- [x] D1 `infra/session-grading/main.tf` (+ tftest): named database `grading-records`, TTL policy, deny-all
  ruleset, delete protection, custom role + conditional IAM for cst-session, env on both services
  (`CST_GRADING_AUDIENCE`, `CST_GRADING_RECORDS_DATABASE`, `CST_SESSION_INVOKER`, `CST_SESSION_INVOKER_ID`).
  `terraform fmt/validate/test` only; the owner applies.
- [x] D2 `docs/runbooks/session-grading-deploy.md`: apply order, live checks (403 for non-session callers, the
  (default)-database create probe is PERMISSION_DENIED for cst-session, TTL), the R10 modes.

## Lead
- [x] L1 Docs: ARCHITECTURE Â§3/Â§6/Â§7/AD-2, POLICY DAT-2 and Â§10, READMEs.
- [x] L2 Follow-up Issue: grading CI build and roll (`.github/`, deploy_config.py grading image).

## Batch E â€” verification Â· @qa
- [ ] E1 Suites (session, grading, client, rules, emulator audit), ruff, mypy, typecheck, lint; AC1â€“AC7 matrix in
  verification.md.
- [ ] E2 Demo: API transcript GIF of AC1/AC4/AC5 plus report-screen screenshots (delivered and failure).
