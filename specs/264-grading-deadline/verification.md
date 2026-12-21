# Verification — 264-grading-deadline (Issue #264)

QA, 2026-12-20, branch `feature/264-grading-deadline` (uncommitted tree on `origin/dev`). Commands run
from `services/grading` unless noted. No cloud or model calls: the model is an `httpx.MockTransport`
answer, and the real-deadline tests run on a virtual-clock event loop.

## Acceptance criteria

| AC | Test(s) or evidence | Command | Result | Evidence |
|---|---|---|---|---|
| 1. Grading allows a model call longer than 45 s that finishes before 120 s | `test_qa_deadline_virtual_clock.py::test_ac1_a_model_call_past_45s_and_inside_the_deadline_gets_a_report[46,60,80,99]`, `::test_ac1_the_same_46s_call_failed_under_the_old_45s_deadline` (QA). Lead's `test_deadline_chain.py::test_a_slow_model_call_inside_the_deadline_returns_a_proposal` (scaled) | `uv run pytest -v tests/test_qa_deadline_virtual_clock.py` | PASS | The production defaults (`AgentPlatformGrader` at `DEADLINE_S` = 100, `GradingApplication` at `GRADE_DEADLINE_S` = 110, wired as `main.production_grading` wires them) return `narrative_only` reports for model calls of 46, 60, 80 and 99 virtual seconds. The same 46 s call at the old 45 s deadline fails with `timeout`, which reproduces the bug. Mutation: `DEADLINE_S = 45` makes all 4 AC1 rows fail, and `GRADE_DEADLINE_S = 60` makes the 60/80/99 rows fail. |
| 2. A model call that never answers still ends as a retryable `timeout` failure before 120 s | `test_qa_deadline_virtual_clock.py::test_ac2_a_model_call_that_never_answers_ends_as_a_timeout_report_at_100s`, `::test_ac2_a_grade_that_stalls_after_a_99s_model_call_ends_at_the_110s_whole_grade_deadline` (QA). `apps/student/tests/report/qa-grading-timeout-report.test.ts` (QA). Lead's `test_deadline_chain.py::test_a_model_call_that_never_answers_fails_as_timeout_at_its_deadline`, `::test_a_grade_past_its_deadline_is_a_retryable_timeout_report` | `uv run pytest -v tests/test_qa_deadline_virtual_clock.py`; in `apps/student`: `npx jest --runInBand tests/report/qa-grading-timeout-report.test.ts` | PASS | A model call that never answers ends at 100.0 virtual s. A grade that stalls after a 99 s model call ends at 110.0 s. Both end before the 120 s request with `failure = {reason: timeout, conversation_available: false}`, `score_record_saved: false`, no categories, overall score or narrative, and `check_report` reports no contract errors. The student app's `readReport` accepts that exact document in a production build as a failed `timeout` report. `timeout` is in `retryableReasons` (`readReport.ts:130`), and `failureView` draws the W68 timeout card with `new_practice`. That is the same behaviour as before (`reporting.failure_report` is unchanged). |
| 3. A test ties both code deadlines to the AD-3 chain in Terraform | `test_deadline_chain.py` (6 tests), mainly `test_code_deadlines_sit_inside_the_ad3_chain` and `test_deadlines_leave_headroom_before_cloud_run_cuts_the_request` | `uv run pytest -v tests/test_deadline_chain.py` | PASS | 6/6 passed. The test reads `grading_timeout_seconds` = 120 and `session_grading_client_seconds` = 130 from `infra/session-grading/main.tf` and checks 45 < 100 < 110 < 120 < 130. Mutation results are in the table below: every mutation fails the test. |
| 4. Grading tests, lint and type checks pass | Whole grading suite | `uv run pytest -q`; `uv run ruff check .`; `uv run mypy .` | PASS | 861 passed, 15 skipped (853 before QA plus the 8 QA tests); ruff "All checks passed!"; mypy "Success: no issues found in 48 source files". |

## Mutation check (each mutation reverted; sha256 of both files matched the originals afterwards)

| Mutation | `test_deadline_chain.py` | `test_qa_deadline_virtual_clock.py` |
|---|---|---|
| `provider.DEADLINE_S = 45` | 1 failed (`test_code_deadlines_sit_inside_the_ad3_chain`) | 5 failed (4 AC1 rows plus the 110 s stall) |
| `application.GRADE_DEADLINE_S = 125` | 2 failed (chain, headroom) | 2 failed (both AC2) |
| `application.GRADE_DEADLINE_S = 120` | 2 failed (chain, headroom) | not run |
| `application.GRADE_DEADLINE_S = 100` (equal to the model call) | 2 failed (chain, headroom) | not run |
| `application.GRADE_DEADLINE_S = 60` (old) | not run | 4 failed |
| `main.tf grading_timeout_seconds = 105` | 2 failed (chain, headroom) | not run |

After the mutations, `git diff` shows `DEADLINE_S = 100` and `GRADE_DEADLINE_S = 110`, and `infra/` has
no changes.

## Other checks

- Session side: the grading client's `DEFAULT_TIMEOUT_S` is 130.0 (`services/session/cst_session/grading_client.py:51`), and Terraform sets `CST_GRADING_TIMEOUT_SECONDS` from `session_grading_client_seconds` (130). The end-session client waits `END_TIMEOUT_MS = 200_000`. The chain holds end to end.
- `production_grading` (`main.py:299-302`) builds both objects with their default deadlines, so the new constants are the deadlines that run in production.
- Student app (QA test only): jest 2/2 passed; `npx tsc --noEmit` and `eslint` on the new file are clean.

## Demo

`specs/264-grading-deadline/demo/264-grading-deadline.gif` (26.4 s, 3.9 MB, 1280 px, 10 fps) and `.webm`.
The transcript is generated by `specs/264-grading-deadline/e2e/e2e/264-grading-deadline.spec.ts`, which
has one test per AC (4/4 passed) and uses real output from `deadline_demo.py` and pytest. Checked frames
show the AC1 slow-call table, the AC2 100 s and 110 s timeouts, the AC3 chain, and the AC4 counts.

## Note (not a defect)

The grading service always reports `conversation_available: false`, so the app never offers "Try
again" (`retry_grading`) on a grader timeout card. It offers only a new practice. That matches the
behaviour before #264, as R4 requires.
