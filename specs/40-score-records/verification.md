# #40 Score records: verification

Branch `feature/40-score-records`. All data is synthetic. Firestore runs only in the emulator.

## Acceptance criteria

| AC | Evidence |
|---|---|
| AC1 A completed session creates exactly one record with only the allowed fields (schema test) | `services/grading/tests/test_score_store.py`: a standard record holds `scenario_id`, `completed_at`, `overall {value, display}`, six `{id, level}` and `provenance: null`, and no safety result. A crisis record adds `safety_result`. `completed_at` is always `SERVER_TIMESTAMP`. No transcript, quote, feedback, model or uid text reaches the record. `test_score_store_emulator.py` (real transaction): one record per session, with server time; the same session again is refused; no record once the owner's deletion has begun. The demo writes one synthetic crisis score and reads it back |
| AC2 Failed, lost and conduct-ended attempts create no record | `services/grading/tests/test_application.py`: every rejected handoff (`content_lost`, `ended_for_conduct`, `incomplete`, malformed, version mismatch) never calls the grader or the score writer. Failed grading, evidence failure, `not_determined` and `narrative_only` reports call it never. `test_score_store.py`: a writer failure fails the report (`score_record_saved: false`) without echoing its reason |
| AC3 Security rules block cross-student reads | `infra/rules.test.mjs` "#40 records": the owner reads their own crisis record; another student's document, collection and a collection-group query fail; no client (owner included) creates, updates or deletes one, with or without a client time. `services/accounts/tests/test_history.py`: `GET /v1/scores` returns only the token owner's records as a `cst.history` document, newest first, and passes `check_history` |
| Policy (owner, 2026-10-31): server completion time; crisis safety result; a client time is rejected | `test_the_completion_time_is_always_the_servers`, `test_a_crisis_record_keeps_its_safety_result`, `test_a_standard_record_holds_only_the_allowed_fields_and_no_safety_result`, `test_a_client_supplied_completion_time_is_rejected_before_grading` (the handoff schema refuses the field), and the rules test above |

## Checks

- `services/grading`: `uv run pytest` 832 passed, 5 skipped (the emulator tests skip without
  `FIRESTORE_EMULATOR_HOST`). `ruff` and `mypy` clean. pip-audit over the locked runtime
  dependencies: no known vulnerabilities.
- `services/accounts`: `uv run pytest` 506 passed, 19 skipped. `ruff` and `mypy` clean.
- Emulator: grading `test_score_store_emulator.py` 5 passed; accounts `test_store_emulator.py`
  18 passed; `infra/rules.test.mjs` 12 passed.
- `terraform test` (mocked provider): 23 passed. `terraform validate` and `fmt -check` clean.
  `test_grading_identity_terraform.py` 5 passed.
- `scripts/ci/tests`: 445 passed. `infra/data-audit.test.mjs`: 7 passed.
- Demo (`e2e/`): 3 passed.

## Owner decisions applied

- 2026-12-13, "Grading: create+get on main DB (Recommended)": `cstScoreRecordWrite` holds
  `datastore.databases.get`, `entities.create` and `entities.get`, bound to `cst-grading` and
  conditioned on `(default)`. The deletion-marker read is in the same transaction as the create. The
  residual risk is a new POLICY §10 row.
- 2026-12-13, after both reviews showed that a forged deletion marker can make the hourly deletion job
  erase an account: "Fix wording + flag off (Recommended)". The §10 row names erasure, a permanent
  lockout, approving an account and point-reads. The binding needs `score_records_enabled = true`
  (default false), and #47 re-decides it. `tests/grading_identity.tftest.hcl` checks it is off by
  default and, when on, that it is conditional and holds exactly the three permissions.
- 2026-12-13, contract D-3 and D-5: "Keep both defaults (Recommended)". No record for a crisis
  safety failure without an average, and `provenance: null`. Recorded in contract v1 §7, §9 and §11.
- 2026-12-13, the new `google-cloud-firestore` dependency in grading: "Yes, covered (Recommended)".
  It is the same vendor and processor that accounts and session already ship.

## Review

- Policy review: ESCALATE (the three owner items above, all settled). The non-blocking fixes are
  applied: stale "no Firestore permission" comments, and same-second ties (the older record is
  shown a second earlier, because the time only orders the list: `test_records_saved_in_the_same_second_never_tie`).
- Security review: no Critical or High finding. M1 is the §10 wording, now fixed and re-decided by
  the owner. The Lows are fixed: the grant is behind the flag; the writer checks `owner_uid` and
  `session_id` itself before building a path (`test_a_path_is_never_built_from_an_unchecked_id`);
  create-only is proven by `AlreadyExists` in one event loop, in the emulator test and in the demo.
  Runbook check G10 prints the grant's condition once the flag is on.

## Not covered here

- Nothing is applied. An apply with the default `score_records_enabled = false` creates the role but
  no binding. Until #47 adds numbers, live grading is `narrative_only`, so the writer is never called
  live.
- Live: no record was written to the dev project. Seeding synthetic records into the owner's dev
  account for the demo is a separate, owner-approved step.
