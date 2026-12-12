# Verification: #68 live grading

QA, 2026-12-11, branch `feature/68-live-grading` at ed6ef23. Windows 11, Python 3.12 (uv), Node 24.
All data is synthetic. No production code was changed by QA.

## Acceptance criteria

| AC | Test(s) or screenshot that prove it | Command | Result | Evidence |
|---|---|---|---|---|
| AC1 report delivered to the client | `services/grading/tests/test_live_integration.py::test_ac1_a_completed_session_ends_with_the_graded_report` (real session `create_app` → `HttpGrader` → real `/v1/grade` with RS256 test tokens → `GradingApplication`), `::test_ag7_...`, `services/session/tests/test_session_end_api.py::test_r4_a_graded_session_returns_the_report_unread` | `uv run --locked pytest -q` in services/grading and services/session | PASS | 415 / 2,615 passed; body `outcome:"report"`, `check_report(...) == []`, one claim; demo AC1 |
| AC2 delivered opens; refused shows failure path | `apps/student/tests/session-report.test.tsx` "a delivered report (AC2)" (4 tests); web e2e `68-live-grading.spec.ts` delivered + refused at 1280/390 | `npm test`; `npx playwright test` (harness, see e2e/README.md) | PASS | 2,138 Jest passed; e2e 10/10; `screenshots/report-delivered-narrative-only-*.png`, `report-refused-*.png`; URL has no query, storage has no report text; demo AC2 |
| AC3 conduct-ended, lost, incomplete never call the grader | `test_lifecycle_grading.py::test_ac3_*` (conduct ending, end after conduct, tampered/foreign/expired, empty, not_gradable) | session pytest | PASS | no claim and `grader.received == []` in each; demo AC3 |
| AC4 replayed pre-conduct state never graded | `test_lifecycle_grading.py::test_ac4_a_replayed_pre_conduct_state_is_never_graded`, `::test_ac4_a_replayed_state_cannot_continue_into_a_gradable_session`, `test_session_end_api.py::test_ac4_..._over_http` | session pytest | PASS | both earlier states → `already_ended`; QA probe (below) adds the parallel race |
| AC5 grader failure → grading-failed, no score record | Server: `test_ac5_*` (every `GradingFailure`, 9 HTTP failure shapes, deadline timeout, unexpected error, no re-grade), `test_live_integration.py::test_ac5_*` (#36 rejection, provider error → `failed` report, `score_record_saved:false`, no receipt candidate). Client: `session-report.test.tsx` "a failed grading (AC5, client half)"; e2e grading-failed | session + grading pytest; `npm test`; e2e | PASS | only write is the claim; `screenshots/grading-failed-*.png`; demo AC5 |
| AC6 no transcript held after delivery | `test_lifecycle_grading.py::test_ac6_the_session_service_holds_no_transcript_after_end[reported/grader 500/bad body]` (gc walk + canary reachability) and positive control `::test_ac6_the_checks_find_a_grader_that_keeps_the_session` | session pytest | PASS | demo AC6 |
| AC7 no log line contains turn text | `test_lifecycle_grading.py::test_ac7_no_log_line_carries_turn_text` (report, already_ended, grading_failed, conduct paths; stdout, stderr, logging) | session pytest | PASS | demo AC7 |
| R9 End locked while sending; first claim wins | `session-report.test.tsx` "End session while a turn is on its way (R9)"; `conversation.test.ts`; e2e End disabled; `test_r9_*` (both orders) | `npm test`; e2e; session pytest | PASS | `screenshots/end-disabled-while-sending-*.png`; forced click opens no dialog, 0 `/end` calls |
| R10 not configured → "feedback not available yet" | `test_session_end_api.py::test_r10_without_live_grading_the_end_body_is_unchanged`, `test_live_grading_startup.py`, `session-report.test.tsx` "keeps today's words"; e2e R10 | session pytest; `npm test`; e2e | PASS | `screenshots/r10-grading-not-configured-desktop.png` |

## Commands

| Command | Result |
|---|---|
| services/session: `uv sync --python 3.12 --locked`; `uv run --locked pytest -q`; `ruff check .`; `mypy .` | 2,615 passed, 4 skipped (emulator), 9 deselected; ruff clean; mypy clean (130 files) |
| services/grading: same | 415 passed; ruff clean; mypy clean (32 files) |
| services/accounts: same | 488 passed, 18 skipped (emulator, not run, see below); ruff clean; mypy clean (21 files) |
| apps/student: `npm run lint`; `npm run typecheck`; `npm test` | lint clean; typecheck clean; 2,138 passed, 2 skipped (85 suites) |
| infra: `npm test` under `firebase emulators:exec --only firestore` | 19/19 passed (private emulator on 127.0.0.1:8185: 8085 was held by another agent's emulator) |
| Session emulator audit: `tests/test_session_firestore_audit.py` incl. `test_live_grading_writes_only_content_free_claims` | 4/4 passed on 127.0.0.1:8185. The repo test asserts host `:8085`, which was taken, so QA ran an unmodified copy with only that host guard changed to `127.0.0.1:8185` (scratch, not committed). Claims are only `claims/*` with `{created_at, expires_at}`; no marker in any document |
| `python -m unittest discover -s scripts/ci/tests` | 439 OK |
| `check_synthetic_fixtures.py`, `check_report_contract.py`, `check_anchor_spec.py`, `check_client_vendor_free.py` | all pass (1,350 tracked files, 35 allowlisted; contract fixtures valid; anchor spec current; 213 client files vendor-free) |
| Web e2e `specs/068-live-grading/e2e` `npx playwright test e2e/68-live-grading.spec.ts` | 10/10 passed |
| Demo `PR_DEMO=1 ... 68-demo.spec.ts` + `to_gif.py` | 7/7 passed; `demo/068-live-grading.gif` (~26 s, 5.7 MB, 1280 px, AC1–AC7) and `.webm` (gitignored) |

Not run here: the accounts emulator test (`test_store_emulator.py` hard-asserts `:8085`, which another agent's
emulator held), `npx expo install --check` (known CI failure on every branch; the Lead is fixing it elsewhere).

## Adversarial probes (scratch, not committed: none exposed a gap)

All passed against the shipped code: two `/end` calls in parallel → one `Reported`, one `already_ended`, one grader
call; a conduct turn racing `/end` in both orders → at most one grading, conduct always ends; conduct claiming
while `/end` waits on its claim → `already_ended`, no grading; a grader that hangs for an hour → `grading_failed` at
the deadline (< 1 s with a 0.2 s timeout); a hanging ID-token fetch → `grading_failed`; 100,000-deep JSON nesting,
NUL bytes, an empty body, a report (and a `failed` report) for another scenario → `grading_failed`; a 307 to
another host → not followed, `grading_failed`; a double-click on the end confirmation in the browser → one `/end`.
