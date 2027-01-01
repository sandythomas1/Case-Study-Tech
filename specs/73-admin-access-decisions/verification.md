# Verification: Admin access decisions (#73)

> QA agent · 2026-12-18 · branch `feature/73-admin-access-decisions` (uncommitted working tree on `db098bc`).
> Every result below comes from a command QA ran in this session. Synthetic data only.

## Checks (Q1)

| Check | Command (from) | Result |
|---|---|---|
| Install | `uv sync --python 3.12` (services/accounts) | OK, 62 packages |
| Unit + API tests, no emulator | `uv run pytest` (services/accounts) | **PASS**: 700 passed, 37 skipped (the emulator-only tests), 1 warning (Starlette httpx deprecation, pre-existing) |
| Full suite on the Firestore emulator | `firebase emulators:exec --only firestore --project demo-casestudy-tech "uv run --project services/accounts --python 3.12 python -m pytest services/accounts"` (repo root) | **PASS**: 736 passed, 1 skipped (a pre-existing empty parameter set) |
| Coverage, same emulator run | `--with pytest-cov ... --cov=cst_accounts` | 95% total; `api.py` 99% (only `/health` unhit without the emulator), `domain.py` 99%, `store.py` 97% |
| Lint | `uv run ruff check .` | **PASS**: All checks passed |
| Types | `uv run mypy .` | **PASS**: no issues in 24 source files |
| Firestore rules + data audit | `npm ci`, then `firebase emulators:exec --only firestore --project demo-casestudy-tech "npm --prefix infra test"` | **PASS**: 21 tests, 21 pass, 0 fail |
| Gateway deploy script | `python -m unittest scripts/ci/tests/test_deploy_gateway_config.py` | **PASS**: 25 tests OK |
| Terraform format | `terraform fmt -check -diff infra/accounts` | **PASS** (exit 0) |
| Formatter (not a CI gate) | `uv run ruff format --check .` | 8 files would be reformatted. Line-length wrapping only. It includes the unchanged `tests/test_history.py`, so the drift is partly pre-existing. No CI job runs it. |

The first two emulator runs were before QA added its tests (730 passed, 1 skipped). Each `emulators:exec` run left its own `java` process running on Windows, and QA stopped each one by PID.

## Acceptance criteria (Q2)

All tests are in `services/accounts/tests/`. The run commands are in the table above. "Emulator" means the test runs only under `FIRESTORE_EMULATOR_HOST`.

| AC | Test(s) that prove it | Result | Evidence |
|---|---|---|---|
| **AC1** A non-admin, including a student with a forged admin field, cannot list or decide; the admin can | `test_admin_access.py`: `test_the_admin_can_list_and_decide`; `test_every_non_admin_gets_one_byte_identical_403_with_no_store_call` [approved, pending, missing, deletion_pending] (41 list/decide requests each: existing, unknown and malformed targets, every filter, bad cursors and limits, all byte-identical `403 not_authorized`, zero store calls); `test_a_forged_admin_field_in_the_body_grants_nothing` [admin, is_admin, role, admin_uid, by]; `test_a_forged_admin_header_or_query_grants_nothing` [X-Apigateway-Api-Userinfo ×2, X-Admin, X-Uid, `?admin=true`]; `test_an_admin_flag_on_the_callers_own_access_record_grants_nothing`; `test_a_custom_admin_claim_or_the_owners_email_in_the_token_grants_nothing` (real `FirebaseIdentity`, SDK patched); `test_with_no_admin_configured_everyone_is_refused` [None, "", "  ", "\t\n"]; `test_the_uid_comparison_is_exact`; `test_a_missing_or_invalid_token_is_still_401`; `test_the_admin_needs_no_access_record_and_is_not_a_student`; `test_an_admin_whose_deletion_is_pending_is_refused`; settings and factory tests (`test_a_malformed_admin_uid_setting_refuses_to_start`, `test_an_empty_admin_uid_setting_means_no_admin`, `test_the_factory_with_no_admin_starts_with_admin_off_and_warns_once`, `test_the_factory_passes_the_configured_admin`). `test_access.py`: `test_every_route_outside_the_allow_list_depends_on_the_approval_guard` (three closed route sets), `test_no_setting_turns_the_gate_off` | PASS | pytest runs above; demo scene AC1 |
| **AC2** Each valid transition succeeds and each invalid one is rejected | `test_admin_domain.py`: `test_the_table_covers_all_twelve_pairs`, `test_each_allowed_transition_gives_its_new_state` (4), `test_every_other_transition_is_rejected` (8). `test_admin_access.py`: `test_each_valid_decision_succeeds` (approve, deny, revoke, re-approve), `test_each_invalid_decision_is_rejected_and_changes_nothing` (revoke a pending request and 4 more, each `409 invalid_transition` with the record unchanged), `test_a_decision_on_a_missing_record_is_404`, `test_a_bad_decision_body_from_the_admin_is_400_and_echoes_nothing` (17 bodies). Emulator: `test_a_valid_decision_updates_state_time_version_and_log_only`, `test_an_invalid_transition_through_the_transaction_changes_nothing` | PASS | pytest runs above; demo scene AC2 |
| **AC3** A stale version returns a conflict and changes nothing | `test_a_stale_version_is_a_409_and_the_record_is_unchanged` [1, 3, 2^31-1], `test_a_retry_after_a_lost_response_is_a_conflict`. Emulator: `test_a_stale_version_is_a_conflict_and_the_record_is_unchanged` (same `update_time`), `test_concurrent_decisions_with_one_version_let_exactly_one_win` (8 threads), and **QA added** `test_real_store_stale_version_and_revoke_through_the_api` (HTTP → real transaction, `update_time` unchanged) | PASS | pytest runs above; demo scene AC3 |
| **AC4** After a revoke the student's next protected request is rejected, and their scores still exist | `test_a_revoke_blocks_the_next_protected_request_and_keeps_scores` (`/v1/scores` 403 `access_not_approved`, `records` byte-equal, `/v1/access/request` 403 `access_denied`, re-approve restores access). Emulator: `test_a_revoke_keeps_the_students_scores`, and **QA added** `test_real_store_stale_version_and_revoke_through_the_api` (revoke over HTTP on the real store, the next `/v1/scores` refused, the `scores` subcollection intact, decision entry `by` = admin) | PASS | pytest runs above; demo scene AC4 |
| **AC5** List paging is bounded and ordered newest first within each state | `test_pages_are_bounded_newest_first_with_no_gap_or_duplicate` [pending, approved, denied, all], `test_the_default_filter_is_pending_and_the_default_page_is_25`, `test_a_bad_query_or_cursor_is_400_for_the_admin_and_403_otherwise` (24 cases), `test_a_cursor_from_another_filter_is_rejected`, `test_a_tampered_cursor_only_moves_the_admins_own_position`, `test_the_terraform_queue_index_matches_the_store_query`. **QA added**: `test_the_largest_page_is_fifty`, `test_paging_past_a_skipped_record_loses_and_repeats_no_valid_record`, `test_a_page_of_only_malformed_records_with_more_behind_fails_closed`. Emulator: `test_paging_is_newest_first_tied_by_uid_with_no_gap_or_duplicate` [4 filters over 60 seeded records], and **QA added** `test_real_store_paging_through_the_api_across_a_skipped_record` (cursor codec + real query, a tie broken by UID, a malformed record ending a page) | PASS | pytest runs above; demo scene AC5 |
| **AC6** A log-capture test shows no name or email in logs | `test_no_name_or_email_reaches_logs_or_error_bodies` (DEBUG; list success and skip, every decision, stale, invalid, missing, bad body, non-admin, bad cursor, outage, and a `RuntimeError` whose message holds the synthetic name and email on both decide and list; capsys, caplog and every non-200 body checked for `Synthetic`, `test.invalid`, `@`; no UID in logs; the crash logged as its class only; event keys allow-listed), `test_a_malformed_record_is_skipped_and_only_counted`, `test_an_access_record_repr_hides_the_name_and_email` | PASS | pytest runs above; demo scene AC6 (12 real service log lines, 0 matches) |

## Threat-model controls

| Control | Proving tests (beyond the AC rows) | Result |
|---|---|---|
| TM-1 admin from server config only | AC1 forgery tests; `test_no_setting_turns_the_gate_off` (`"environ" not in api`) | PASS |
| TM-2 fail closed on missing or bad setting | `test_with_no_admin_configured_everyone_is_refused`, `test_a_malformed_admin_uid_setting_refuses_to_start`, `test_terraform_validates_the_admin_uid_and_sets_it_on_the_service_only` | PASS |
| TM-3 check before lookup, one stable error | `test_every_non_admin_gets_one_byte_identical_403_with_no_store_call`, `test_malformed_json_is_400_for_everyone`; **QA added** `test_an_outage_in_the_admin_guard_is_503_and_a_non_admin_still_gets_the_403` | PASS |
| TM-4 guard and route walk | `test_every_route_outside_the_allow_list_depends_on_the_approval_guard`, `test_an_admin_whose_deletion_is_pending_is_refused` | PASS |
| TM-5 one transaction, never creates | Emulator: `test_a_decision_after_erasure_is_not_found_and_recreates_nothing`, `test_a_decision_on_an_account_being_deleted_is_refused_with_no_change`, `test_a_decision_on_a_malformed_record_fails_closed`, `test_a_valid_decision_updates_state_time_version_and_log_only` (name, email, requested_at unchanged); API: `test_a_decision_on_an_account_being_deleted_is_409_and_changes_nothing`, `test_a_malformed_target_record_fails_closed` | PASS |
| TM-6 closed transition table | `test_admin_domain.py` (12 pairs) | PASS |
| TM-7 stale and retry | AC3 rows | PASS |
| TM-8 bounded, server-written audit entries | `test_the_decision_log_is_capped_at_the_twenty_newest`, `test_a_forged_by_from_the_admin_is_rejected_and_the_entry_names_the_caller`; emulator `test_the_decision_log_keeps_the_twenty_newest_entries` | PASS |
| TM-9 target UID validation | `test_the_uid_pattern_*` (domain), the bad-body test (`a/b`, `..`, `__x__`, 129 chars, newline, empty) | PASS |
| TM-10 / TM-11 bounded list, strict cursor | AC5 rows | PASS |
| TM-12 field-by-field projection | `test_a_list_item_is_projected_field_by_field`, `test_a_malformed_record_is_skipped_and_only_counted`, `test_a_stored_record_is_read_field_by_field` | PASS |
| TM-13 never cached | `test_admin_responses_are_never_cached_on_any_status` (200, 403, 409, 503, 500); also asserted in the QA guard-outage test | PASS |
| TM-14 DAT-7 logging | AC6 row | PASS |
| TM-15 fail closed on store errors | `test_a_store_outage_on_the_list_or_a_decision_is_503`; **QA added** guard-outage test and the all-malformed-page test; emulator concurrency test (a lost race is `VersionConflict` or `Unavailable`, never a partial write) | PASS |
| TM-16 methods, CORS, gateway | `test_the_gateway_routes_each_admin_path_with_the_jwt_check` [list, decide], `test_the_admin_routes_take_no_other_method` [PUT, PATCH, DELETE]; `infra` data-audit suite | PASS |
| TM-17 revoke keeps scores, takes effect at once | AC4 row | PASS |

## DAT-3 checks

| Check | Test | Result |
|---|---|---|
| Audit entries are erased with the account | Emulator `test_erasure_removes_the_record_together_with_its_decisions` (entries live in `access/{uid}.decisions`, no subcollection) | PASS |
| A decision never resurrects an erased record | Emulator `test_a_decision_after_erasure_is_not_found_and_recreates_nothing` | PASS |
| A decision during a pending deletion changes nothing | Emulator `test_a_decision_on_an_account_being_deleted_is_refused_with_no_change`; API `test_a_decision_on_an_account_being_deleted_is_409_and_changes_nothing` | PASS |

## Policy amendment wording (I3.3)

Checked with a script against `HEAD` (whitespace-normalized for the wrapped POLICY paragraph):

- `docs/POLICY.md` DAT-2: the old sentence appears once at `HEAD`. Replacing it with the I3.3 text gives exactly the working-tree file, so **no other words changed**. The new text matches I3.3 word for word.
- `docs/ARCHITECTURE.md` §7: the old first cell appears once at `HEAD`. Replacing it with the I3.3 cell gives exactly the working-tree file. **Match.**

The Lead's later ACC-7 / §4 flow 2 clause edits were made after this check and are not covered here.

## Demo (Q3)

`specs/73-admin-access-decisions/demo-recording.py` drives the real `create_app` in process with the test fakes and synthetic `example.test` identities. It asserts every call before replaying it, and runs one captioned scene per AC in order. The output is `demo/73-admin-access-decisions.gif` (27.0 s, 4.5 MB, 1280 px, 10 fps) and `demo/73-admin-access-decisions.webm`. QA opened frames from every scene: each caption matches its AC and the outcome is on screen. No tokens, local paths or real data are shown. The tasks.md Q3 wording (`demo/api_transcript.py`, `api-transcript.txt`) was replaced by the Lead's brief, which follows the repo's `demo-recording.py` pattern.

## Observations (no blocking defect)

1. **Low.** `cst_accounts/store.py:192`: when a malformed record ends a page, the cursor resumes after the last valid record. The next page reads the malformed record again, so `access_list_skipped` counts it once per page that reads it. No valid record is lost or repeated (proven by the QA paging tests on the fake and the emulator). Only the log count is inflated.
2. **Low.** `ruff format --check` would rewrap 8 files. It is not a CI gate.
