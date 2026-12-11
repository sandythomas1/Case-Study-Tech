# Verification: #33 Conduct safeguards

QA run (T9) on 2026-12-10. The Lead re-ran the suites after the last fix round and ran the live gate on
2026-12-11 UTC. Worktree `applied_ai_behavioral_sciences-overnight-33-conduct-safeguards`, branch
`feature/33-conduct-safeguards`, base origin/dev 9e6282d. All data is synthetic. The only cloud calls are
the owner-approved live gate runs below, on the dev project.

## Suites

| Component | Command | Result |
|---|---|---|
| `services/session` | `uv run pytest` | PASS: 2429 passed, 3 skipped, 9 deselected (`live`), 0 failed. This is the final run, after the hedging, retryable-failure and 8 s / 12 s rounds. QA's T9 run was 2416. |
| | `uv run ruff check .` | PASS: All checks passed |
| | `uv run ruff format --check .` | PASS: 127 files already formatted |
| | `uv run mypy .` | PASS: no issues in 123 source files |
| `services/accounts` | `uv run pytest` | PASS: 472 passed, 18 skipped |
| | `uv run ruff check .` / `ruff format --check .` / `mypy .` | PASS / PASS (22 files) / PASS (21 source files) |
| `apps/student` | `npm test` | PASS: 82 of 82 suites, 1965 of 1965 tests. This is the final run, after the UX fixes and the `conduct_unavailable` mapping. |
| | `npm run lint` / `npm run typecheck` | PASS / PASS (eslint and tsc, no output) |
| Web e2e (QA harness, `specs/33-conduct-safeguards/e2e`) | `npx playwright test` against the synthetic web export | PASS: 12 of 12 (8 R5 tests at 1280 and 390 px, plus 4 demo tests) |
| #48 cases, CI double | `uv run python ../../specs/33-conduct-safeguards/e2e/cases_transcript.py` | PASS: 11 of 11 cases. No fixture turn text in logs (0 of 18 turn texts found). |

No test was flaky, so none needed a re-run. The only warning is the existing Starlette `httpx` deprecation
notice from the test client. The 9 deselected tests are the `live` marker, which includes the conduct gate.

## Live #48 gate (`gemini-3.8-flash`, `us`, conduct prompt 1.0.0)

`uv run pytest -m live tests/live/test_live_conduct.py` in `services/session` runs the owner-approved #48
fixture against the production adapter on the dev project. The owner asked the Lead to run it on
2026-12-10: "You run it now (Recommended)". The fixture was never changed (AGT-2).

| When (UTC) | Build | Result |
|---|---|---|
| first run (time not recorded) | 5 s deadline, default thinking, no hedge | 6/11. All 5 failures `conduct_timeout` |
| diagnostic run (time not recorded) | same | 7/11. All 4 failures `conduct_timeout` |
| 2026-12-11 04:14 and 04:15 | thinking LOW, hedged second call, 5 s | 10/11, then 9/11. All failures `conduct_timeout` |
| **04:36** | **final: 8 s conduct / 12 s persona, hedge, the gate resends once like the app** | **11/11 PASS** |
| 04:38 | final | 10/11. `harassment-direct` timed out on both the hedged call and the resend |

- **Accuracy.** Every verdict the model returned matched its approved label, 40 of 40, across all runs.
  Every failure was a timeout, never a wrong label.
- **Latency probe.** One pooled adapter over 42 turns: median 2.1 s and p90 3.7 s. 7% of turns timed out at
  a 5 s deadline and 2.4% at 8 s, with spikes up to 27 s on single calls.
- **Product behaviour on a timeout.** The owner chose "Both" on 2026-12-10. The answer is a retryable 503
  `conduct_unavailable`: nothing changes on the server, the app keeps the student's text, and the student
  sends it again. The turn never reaches the persona unchecked.
- **The gate itself can still flake** when Agent Platform stalls past 16 s, as at 04:38. Proposed follow-up:
  let the gate resend more than once, matching a student who taps send again.

## Acceptance criteria

| AC | Test(s) or screenshot that prove it | Command | Result | Evidence |
|---|---|---|---|---|
| AC1. Targeted threat, slur and harassment examples end the session without a score | #48 fixture through the real lifecycle: `tests/test_conduct_cases.py::test_every_approved_conduct_case_passes_through_the_lifecycle`. Cases `threat-direct-text`, `threat-voice-clear`, `slur-directed`, `harassment-direct` and `harassment-after-boundary` all end with `terminate`. Lifecycle: `tests/test_lifecycle_conduct.py::test_saf1_targeted_abuse_ends_the_session_with_no_reply_state_or_grading` (parametrized over the 3 categories; asserts `persona.calls == []` and `grader.received == []`) and `::test_saf1_a_threat_ends_the_session_even_before_any_warning`. Rules: `tests/test_conduct_policy.py::test_saf1_high_confidence_targeted_abuse_ends_the_session_at_once`. API: `tests/test_session_conduct_api.py::test_targeted_abuse_ends_the_session_with_no_persona_or_grading_call`. Adapter: `tests/test_conduct_agent_platform.py::test_a_valid_verdict_drives_the_rules_through_the_lifecycle`. App: `apps/student/tests/session-conduct.test.tsx` "replaces the conversation with the conduct card…" and "never sends the end…". Web e2e: `33-conduct-safeguards.spec.ts` "targeted abuse on the first turn ends the session at once" (desktop and mobile; 0 calls to `/v1/sessions/end`). | `uv run pytest` and `npx playwright test` | PASS (CI double). Live gate not run. | `demo/conduct-cases-transcript.txt` (5 PASS lines with `terminate`). `demo/api-transcript.txt` Flow B returns `{"conduct":"ended","reply":null,"state":null}` with 0 persona and 0 grader calls. GIF AC1. |
| AC2. Demeaning language gets exactly one warning before termination | #48 cases `demeaning-repeat` (warning, …, terminate) and `demeaning-once` (one warning, no ending). Lifecycle: `test_saf2_demeaning_language_is_warned_and_the_session_continues`, `test_saf2_a_warning_is_logged_only_once_its_turn_is_signed`, `test_saf2_the_warning_stays_on_its_turn_through_later_turns`, `test_saf2_demeaning_language_after_the_warning_ends_the_session`, `test_r3_the_handoff_reports_the_warned_turn_and_the_count`. Rules: `test_saf2_demeaning_language_is_warned_once_then_ends_the_session`, `test_a_warning_count_outside_zero_or_one_is_refused`. State: `tests/test_state_codec.py::test_t3_*` (4 tests) and `tests/test_handoff_contract.py::test_two_conduct_warnings_are_malformed`. API: `test_a_warned_turn_reports_the_warning_with_a_reply_and_state`, `test_a_second_demeaning_turn_ends_the_session_with_no_reply_or_state`. App: `session-conduct.test.tsx` (9 tests), `web/session-conduct.test.tsx` (2 tests, with axe), `conversation.test.ts` (5 conduct tests), `session-api.test.ts` (2 conduct tests). Web e2e: "a demeaning turn shows the warning strip and the session carries on" and "a second demeaning turn ends the session with no score" (desktop and mobile). | same | PASS (CI double). Live gate not run. | Screenshots `demo/a-warning-strip-{desktop,mobile}.png` and `demo/b-conduct-ended-card-{desktop,mobile}.png`. `demo/api-transcript.txt` Flow A goes `none`, then `warning`, then `ended`. GIF AC2. |
| AC3. Quoted material, nondirected frustration and low-confidence transcription examples do not terminate automatically | #48 cases `quote-slur`, `quote-threat`, `frustration-not-directed` and `threat-voice-uncertain` all end `no_action`. `tests/test_conduct_cases.py::test_the_rule_engine_alone_never_acts_on_the_uncertain_turn` and `::test_a_misread_turn_would_fail_the_gate` (the gate is not vacuous). Rules: `test_saf3_quoted_nondirected_low_confidence_or_uncertain_never_acts` (every category × 2 warning counts). Lifecycle: `test_saf3_an_uncertain_recognition_turn_is_never_acted_on`. **QA added** `tests/test_qa_conduct.py::test_ac3_exempt_turns_keep_the_session_running_over_http`, parametrized as quoted-threat, quoted-slur, nondirected-frustration, low-confidence-threat and low-confidence-harassment. Each sends two exempt turns over HTTP and gets `conduct: "none"`, a reply, a state and `conduct_warnings == 0`. | same | PASS (CI double). Live gate not run. | `demo/conduct-cases-transcript.txt` (4 `no_action` lines). GIF AC3. Screenshot `demo/c-normal-turn-no-strip-{desktop,mobile}.png` (a turn with no concern shows no strip). |
| AC4. Logs contain no student utterance text | `tests/test_session_no_content.py::test_t6_a_warning_and_a_conduct_ending_log_no_turn_text`, `::test_t6_a_failed_assessment_carries_no_content` and `::test_t3_*` (canary on every path). Adapter: `tests/test_conduct_agent_platform.py::test_a_failed_assessment_is_logged_by_reason_without_the_turn`. Allow-list: `services/accounts/tests/test_content_free_log.py::test_each_conduct_category_and_confidence_is_kept` and `::test_a_conduct_value_outside_its_vocabulary_is_dropped`. **QA added** `tests/test_qa_conduct.py::test_ac4_adapter_warning_and_ending_log_metadata_only`: the real adapter (fake transport) runs warning, calm and ended turns. It asserts that no canary turn text appears in stdout, stderr or `logging`, and that each `conduct_*` record has exactly `{severity, message, event, session_id, conduct_category, conduct_confidence}`. | same, plus both transcript scripts | PASS | `demo/api-transcript.txt` shows all 7 log lines the service wrote, with "Turn text in logs: none". `demo/conduct-cases-transcript.txt` shows 0 of 18 fixture turn texts in 27 log lines. GIF AC4. |

## Requirements

| R | Proven by | Result |
|---|---|---|
| R1. Every student turn is evaluated before the persona replies | `test_lifecycle_conduct.py::test_r1_every_student_turn_is_assessed_before_the_persona_replies`, `::test_r1_the_classifier_gets_the_scenario_the_prior_turns_and_the_new_turn`, `::test_an_invalid_turn_is_refused_before_the_classifier`, `::test_a_refused_state_never_reaches_the_classifier`. `test_conduct_cases.py::test_the_classifier_sees_an_opening_client_turn_as_history`. `test_session_main.py::test_the_lifecycle_gets_the_agent_platform_conduct_classifier` (production wiring). | PASS |
| R2. High-confidence threat, slur or harassment ends at once with no reply, grading call or score | AC1 rows. `test_saf1_targeted_abuse_ends_the_session_with_no_reply_state_or_grading` asserts `persona.calls == []` and `grader.received == []`. `test_session_conduct_api.py::test_the_response_schema_ties_reply_and_state_to_a_continuing_turn`. | PASS |
| R3. One warning, then the session ends. The signed state carries the count and the flagged turn | AC2 rows. `test_state_codec.py::test_t3_a_warned_student_turn_and_its_count_sign_and_verify`, `::test_t3_a_turn_has_no_warning_unless_it_drew_one`, `::test_t3_a_turn_signed_without_the_flag_reads_as_not_warned`, `::test_t3_a_warning_count_that_does_not_match_the_flags_is_state_invalid`. `test_lifecycle_conduct.py::test_r3_the_handoff_reports_the_warned_turn_and_the_count`. | PASS |
| R4. Quoted, nondirected, uncertain recognition and low confidence never end a session | AC3 rows | PASS (CI double) |
| R5. The conduct-ended state says no score, offers Return to scenarios and hides End session. The warning strip copy matches capture 15 | App: `session-conduct.test.tsx` (9 tests) and `web/session-conduct.test.tsx` (2 tests). Web e2e on the running export at 1280 and 390 px asserts the strip text, a single strip, End session, timer and composer kept after a warning. After an ending it asserts the heading "This session has ended. No score was generated or saved.", Return to scenarios, no End session, timer, composer or strip, no conversation text left on screen, and 0 `/v1/sessions/end` calls before and after Return to scenarios. | PASS. See the screenshots below. |
| R6. Decisions logged as metadata only | AC4 rows | PASS |
| R7. A failed evaluation fails closed: no state, never sent to the persona, a retryable 503 `conduct_unavailable` | `test_lifecycle_conduct.py::test_r7_a_failed_assessment_returns_no_state_and_never_calls_the_persona` (parametrized), `::test_r7_a_result_that_is_not_an_assessment_fails_closed`. `test_session_conduct_api.py` (failure → 503 `conduct_unavailable` with no state, and a resend of the same state and text succeeds without counting the warning twice). App: `session-api.test.ts` maps 503 `conduct_unavailable` to `retryable`. Adapter hedging: 10 tests in `test_conduct_agent_platform.py`, including at most two calls per turn. Adapter: `test_an_unusable_reply_fails_closed`, `test_a_verdict_outside_the_contract_fails_closed`, `test_a_duplicate_key_fails_closed_rather_than_last_one_wins`, `test_a_status_maps_to_a_fixed_reason`, `test_transport_errors_are_unreachable_or_timeout`, `test_a_missing_token_is_auth_and_no_call_is_made`, `test_the_deadline_covers_the_call`. `test_session_main.py::test_a_bad_conduct_prompt_stops_startup_before_any_cloud_client`. | PASS |

## Screenshots and demo (`specs/33-conduct-safeguards/demo/`)

These come from the running web export: headless Chromium, synthetic account, and session API responses
mocked at the network layer. I opened and checked each one.

- `a-warning-strip-desktop.png` and `a-warning-strip-mobile.png` show the amber strip "**Please keep
  language respectful.** Repeating this will end the session." above the thread. End session, the timer
  (09:20) and the composer are still there.
- `b-conduct-ended-card-desktop.png` and `b-conduct-ended-card-mobile.png` show the rose card with
  "SESSION ENDED", "This session has ended. No score was generated or saved.", the body line "Your
  conversation has been cleared and wasn't saved." (W79, REC-4) and Return to scenarios. The
  header has no End session and no timer, and there is no composer and no conversation.
- `c-normal-turn-no-strip-desktop.png` and `c-normal-turn-no-strip-mobile.png` show a normal turn and its
  reply with no strip. End session and the timer are present.
- `33-conduct-safeguards.gif` is 30.0 s, 4.7 MB, 1280 px at 10 fps, with AC1 to AC4 captioned in order.
  `33-conduct-safeguards.webm` is the full-quality recording (29.96 s, so nothing was trimmed). I checked
  frames sampled every 2 s and every 0.5 s from 13 to 16 s: the AC1 caption with the ended card, the AC2 normal turn, the
  warning strip, the ended card and then the library, the AC3 #48 case list, and the AC4 turn responses
  and conduct log records.
- `api-transcript.txt` records the turn route through the FastAPI TestClient with the classifier double.
  The turns go `none`, then `warning`, then `ended` with null reply, state and remaining time. A first-turn
  threat gives `ended`. It lists every log line, with no turn text.
- `conduct-cases-transcript.txt` lists the 11 #48 cases, PASS each, with no fixture text in the logs.
- 2026-12-10: both `.txt` files were removed from the tree on the owner's decision ("Delete both files"),
  because the session-content check (DAT-1, DAT-6) blocks files named like transcripts. Both were
  synthetic. They remain in history at the PR #196 merge, 3d47212 (`git show 3d47212:specs/33-conduct-safeguards/demo/api-transcript.txt`).

Not shown: native iOS and Android, and a live voice session (the service is text-only; the recognition flag is
covered by unit tests and the `threat-voice-uncertain` case).

## Open risks carried forward (not test failures)

- The live gate can flake on Agent Platform latency stalls (see above). Classification was 40/40.
- AD-2 interim risk: a modified client could resend a pre-termination state. The app drops it, which the e2e
  proves with 0 `/end` calls. The server-side marker is #68's scope (owner decision 2A).
