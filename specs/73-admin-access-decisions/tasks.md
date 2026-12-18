# Tasks: Admin access decisions (#73)

> **Phase:** Tasks · **Status:** draft · **Date:** 2026-12-18
> Derived from `plan.md` and `threat-model.md`. Owner decisions E1 and E2 are settled (plan header).
> Work test-first: write the failing test, then make it pass. Agents run no deploys or applies (AGT-6, AG-9).

## Legend
- `[ ]` todo · `[x]` done · **(dep: X)** depends on X · **[P]** touches only files no sibling touches
- Owner: `@implementer`, `@qa`. No `@devops` task: the infra work here is code in this PR, and the
  owner does the apply and deploy (see Owner steps).
- Each task cites R (spec), AC (spec), TM (threat model) and `plan:` sections.
- Commands, run from `services/accounts`: `uv run pytest`, `uv run ruff check .`, `uv run mypy .`.
  Emulator tests need `FIRESTORE_EMULATOR_HOST=127.0.0.1:8085`. From `infra`: `npm test`.

## Batch I1 — domain and store (@implementer)
- [x] I1.1 Tests first in a new `tests/test_admin_domain.py`:
  - `next_state` over all 12 `AccessState` × `Decision` pairs: 4 allowed, 8 raise `InvalidTransition`.
  - `AccessRecord` repr hides `display_name` and `email`.

  Then implement them in `cst_accounts/domain.py`:
  - `Decision` StrEnum, `next_state`, and a frozen `AccessRecord` with `repr=False` on name and email.
  - `ListCursor(requested_at, uid)` and `AccessPage(records, next)`.
  - Errors: `InvalidTransition`, `VersionConflict`, `RequestNotFound`, `NotAuthorized`.
  - `UID_PATTERN = ^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$`.
  - The two new `AccountStore` protocol methods.

  Done when the tests pass and mypy is clean. R3 · AC2 · TM-6, TM-9 · plan: Data Model, Store protocol and transaction.
- [x] I1.2 Implement `FirestoreAccounts.list_access_requests` and `decide_access` in `cst_accounts/store.py` (dep: I1.1).
  - List query: `state ==` (left out for `all`), `order_by requested_at DESC, __name__ DESC`, `start_after`, `limit+1`.
  - Decide: one transaction that reads `access/{uid}` and `account_deletions/{uid}`.
  - Check order: missing record → `RequestNotFound`, malformed → `Unavailable`, marker → `DeletionPending`, then version → `VersionConflict`, then `next_state`.
  - Write with `transaction.update` only: `state`, `decided_at`, `version+1`, and `decisions` as `{action, at, by}`, trimmed to the 20 newest.
  - Wrap both methods in `storage_operation()`. Never write `display_name`, `email` or `requested_at`.

  R2–R5 · TM-5, TM-8, TM-10, TM-11, TM-15 · plan: Data Model, Store protocol and transaction, API Contract (Cursor).
- [x] I1.3 Extend `FakeStore` in `tests/test_accounts.py` (dep: I1.1).
  - Add `access_meta` and implement both methods, with transitions via `domain.next_state`.
  - Leave `access: uid→state` as it is, so the #72 tests are unchanged.

  Done when the existing suite still passes. plan: Store protocol and transaction.
- [x] I1.4 Add emulator tests to `tests/test_store_emulator.py` (dep: I1.2). Use synthetic `uuid4` UIDs only.
  - A valid and an invalid transition through the real transaction.
  - Stale version → `VersionConflict`, with the record byte-equal afterwards.
  - 8 concurrent decisions with the same version → exactly one succeeds.
  - Decision log capped at 20, newest kept, keys exactly `{action, at, by}`.
  - A decision after `erase_student_data` → `RequestNotFound`, and nothing is recreated.
  - A deletion marker → `DeletionPending`, with no change.
  - `erase_student_data` removes the record together with its `decisions`.
  - Paging over 60 seeded records: newest first, a tie broken by UID, no gap or duplicate, for each filter and `all`.
  - A revoke keeps `students/{uid}/scores`.

  AC2, AC3, AC4, AC5 · R5, R7 · TM-5, TM-8, TM-10, TM-17 · plan: Testing Strategy.

## Batch I2 — API, admin guard and route walk (@implementer)
- [x] I2.1 Tests first in a new `tests/test_admin_access.py`, using `create_app(FakeAuth(), FakeStore(), admin_uid="admin-owner")` (dep: I1.3).
  - Add `admin-owner` to the FakeAuth `SYNTHETIC_ACCOUNTS`.
  - Write the AC1–AC6 rows of the plan's Testing Strategy, plus the TM-13/17 row.
  - Non-admin callers × both routes × targets (existing, unknown, malformed) and forged inputs (body `admin`/`is_admin`/`role`/`admin_uid`/`by`; query `admin=true`; `X-Apigateway-Api-Userinfo`/`X-Admin`/`X-Uid` headers; `admin: true` on the caller's record) all give a byte-identical 403 `not_authorized`, and a store spy records zero calls.
  - `admin_uid` of `None`, `""` or `"  "` → 403 for the owner too.
  - Malformed JSON → 400 for everyone.
  - Revoke via the API → the student's next `/v1/scores` is 403 `access_not_approved`, `records` is intact, and `POST /v1/access/request` is 403 `access_denied`.
  - Paging and limit bounds; a bad, oversized or other-filter cursor → 400, and → 403 for a non-admin.
  - `no-store` and `nosniff` on 403/409/503/500.

  R1–R8 · AC1–AC5 · TM-1–TM-4, TM-7, TM-9–TM-13, TM-17 · plan: API Contract, Testing Strategy.
- [x] I2.2 Implement in `cst_accounts/api.py` (dep: I2.1).
  - Add the `admin_uid: str | None = None` parameter to `create_app`. Whitespace-only means none.
  - Add the `admin_only` guard: `token_owner` → `hmac.compare_digest` → `eligible()`. Raise `NotAuthorized` (403 `not_authorized`) before any store read. Expose it as `app.state.admin_guard`.
  - Routes:
    - `GET /v1/admin/access-requests`: a query model with `extra="forbid"`, `state` defaulting to pending, `limit` 1..50 with default 25, and a cursor codec of base64url strict JSON at most 512 chars that must match the filter.
    - `POST /v1/admin/access-decisions`: body `{uid, action, version}` with `extra="forbid"` and `StrictInt` 1..2^31-1; response `{uid, state, version, decided_at}`.
  - Project list items field by field.
  - Handlers map to 404 `access_request_not_found`, 409 `version_conflict`/`invalid_transition`/`account_deletion_pending`.
  - Log the plan's events (`access_approved`, `access_denied`, `access_revoked`, `access_decision_conflict`, `access_decision_invalid`, WARNING `admin_access_refused`, `access_list_skipped` with `failed=n`), with no fields and no `ValidationError` text.

  R1–R6, R8 · TM-1–TM-4, TM-7, TM-9–TM-14 · plan: Architecture, API Contract, Observability.
- [x] I2.3 Settings in `cst_accounts/main.py` (dep: I2.2).
  - Add `admin_uid: str = ""`: whitespace-only becomes empty; any other value must match `UID_PATTERN`.
  - Pass it to `create_app` from `app_factory`. Log WARNING `admin_not_configured` once when it is empty.
  - Tests: `"*"` fails validation; empty starts with admin off. `api.py` still has no `environ`.

  R1 · TM-1, TM-2 · plan: Admin identity.
- [x] I2.4 Update `tests/test_access.py` (dep: I2.2).
  - The route walk: every route is in exactly one closed set (ungated allow-list, `approval_guard`, or `ADMIN_ROUTES` = `{GET /v1/admin/access-requests, POST /v1/admin/access-decisions}` using `admin_guard`), and every `/v1/admin/` path is in `ADMIN_ROUTES`.
  - `test_no_setting_turns_the_gate_off`: allow the `admin_uid` parameter, and assert the admin UID with no approved record still gets 403 `access_not_approved` on `/v1/scores`.

  R1, R7 · AC1 · TM-4 · plan: Architecture (Route walk).
- [x] I2.5 Log-capture test in `tests/test_admin_access.py` (dep: I2.2).
  - Run at DEBUG: list success, list with a malformed record, each decision, stale version, invalid transition, missing target, outage, and a store fault whose `RuntimeError` message carries the synthetic name and email.
  - Assert capsys, caplog and every error or non-admin body hold no `Synthetic`, `test.invalid` or `@`. The admin's 200 list body is exempt.
  - Assert no non-admin body contains the admin UID, and the crash is logged as its class only.

  R8 · AC6 · TM-14 · plan: Observability, Testing Strategy.

## Batch I3 — infra, gateway, Terraform and docs (@implementer)
- [x] I3.1 `infra/gateway.yaml.template` [P]: add `/v1/admin/access-requests` (options with `security: []`, then `get`) and `/v1/admin/access-decisions` (options, then `post`).
  - Use the default accounts backend and global firebase security, with no logging keys.
  - Responses 200/400/401/403/404/409/503 as they apply.
  - Add a test in `services/accounts/tests/test_admin_access.py` that reads the template: both paths are present, the preflights are open, and the methods don't override `security`.

  R2, R3 · TM-16 · plan: Infra.
- [x] I3.2 `infra/accounts/main.tf` and `infra/data-audit.test.mjs` [P]:
  - `variable "admin_uid"`: string, default `""`, with a validation of empty or `^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$`.
  - Env `CST_ADMIN_UID` on `google_cloud_run_v2_service.accounts` only.
  - `resource "google_firestore_index" "access_queue"`: database `(default)`, collection `access`, fields `state` ASC, `requested_at` DESC, `__name__` DESC.
  - Add to the data-audit known-store map: `'accounts/main.tf google_firestore_index.access_queue': 'Query index for the admin access queue (#73). Holds no data beyond the access records it indexes.'`
  - A test in `services/accounts/tests` asserts the index fields equal the store's query fields.

  Done when `npm test` in `infra` passes, and `terraform fmt -check` passes if terraform is installed. R2, R1 · TM-2, TM-10 · plan: Infra.
- [x] I3.3 Policy amendments [P]. Copy this wording exactly; it was decided by the owner 2026-12-18 (E2).
  - `docs/POLICY.md` DAT-2 (the original text wraps across lines 151–152; keep the wrapping style): replace "one access request holding the Google display name, Google email, state, and request and decision times (**owner, 2026-10-31**)." with:
    "one access request holding the Google display name, Google email, state, request and decision times, a version, and up to 20 decision entries (action, time, admin UID), erased with the account (**owner, 2026-10-31; decision entries owner, 2026-12-18, #73**)."
  - `docs/ARCHITECTURE.md` §7 table: replace the first cell "Access record: display name, Google email, state, times" with:
    "Access record: display name, Google email, state, times, version, up to 20 decision entries (action, time, admin UID; owner, 2026-12-18, #73), erased with the account"

  Change no other words. R5 · plan: Risks & Trade-offs (policy amendment).
- [x] I3.4 `services/accounts/README.md` [P]: add an "Admin access decisions (#73)" section. It is the contract #76 and #74 build on:
  - The routes, query, body and response shapes, and the error-code table.
  - The cursor rules and the version/retry semantics.
  - `CST_ADMIN_UID` and its fail-closed behaviour.
  - The two-guard route walk.
  - A note that #76 must HTML-escape names and show the email as the primary identifier.

  plan: API Contract, Admin identity.

## Verification (@qa)
- [ ] Q1 Run the full checks, from `services/accounts` and `infra`. Report any failure with its output. (dep: I1–I3)
  - `services/accounts`: `uv run pytest` (with and without the Firestore emulator), `uv run ruff check .` and `uv run mypy .`.
  - `infra`: `npm test`.
  - `scripts/ci/tests/test_deploy_gateway_config.py`.
- [ ] Q2 Write `specs/73-admin-access-decisions/verification.md`, mapping AC1–AC6, the TM-n controls and the DAT-3 checks each to a test name and its passing output. Also confirm the I3.3 wording matches word for word. (dep: Q1)
- [ ] Q3 Write `specs/73-admin-access-decisions/demo/api_transcript.py` and run it to record `demo/api-transcript.txt`. (dep: Q1)
  - It drives `create_app` with the fakes and synthetic data, and uses no live service.
  - The run covers a non-admin refused, admin list paging, approve, deny, revoke (then the student's `/v1/scores` 403 and scores kept), re-approve, a stale version 409 and an invalid transition 409.
  - The transcript is the PR demo for this non-UI change.

## Owner steps after merge (not agent tasks; AGT-6)
1. `terraform apply` in `infra/accounts` with `-var admin_uid=<owner UID>`, using `-var` or an untracked tfvars file so the UID is never committed. This creates the index and a new revision.
2. Merge to staging, so `deploy.yml` rolls the image and the gateway config. Either order fails closed.
