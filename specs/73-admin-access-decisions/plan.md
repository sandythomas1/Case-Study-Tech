# Plan: Admin access decisions (#73)

> **Phase:** Plan · **Status:** draft · **Date:** 2026-12-18
> Derived from `spec.md` (R1–R8, AC1–AC6). Reconciled with `threat-model.md` (TM-1..TM-17); its
> codes, key names and patterns are adopted below. The tasks pass cites TM IDs per task.
> Owner decisions, 2026-12-18 (both escalations are closed):
> - E1: "Separate admin guard (Recommended)"
> - E2: "Amend DAT-2 and ARCHITECTURE §7 (Recommended)"

## Summary
Two admin-only routes in the accounts service: one lists access records, the other applies one decision
in a Firestore transaction that checks the version and the transition, then writes the new state, time
and version and appends to a capped decision log on the same document. The admin is one Firebase UID
in `CST_ADMIN_UID`, set by Terraform and passed into `create_app`. If it is unset, every admin call is
refused. A separate `admin_only` guard compares UIDs before any store read. No new service,
collection, dependency or client write path. Firestore rules are unchanged.

## Architecture
```
admin client -> API Gateway (JWT) -> accounts: token_owner -> admin_only -> handler -> FirestoreAccounts
                                                (uid == CST_ADMIN_UID?)        list: query access/
                                                                               decide: txn on access/{uid}
```
- **Layers:** `domain.py` holds the transition table (`next_state`), `Decision`, `AccessRecord` and the
  errors, with no framework imports. `store.py` holds the query and transaction. `api.py` holds the
  routes, the guard and the cursor wire format.
- **Guard placement (decision 3): next to `approved`, not on top of it.** `admin_only` depends on
  `token_owner`, compares the UID with `hmac.compare_digest`, and only then calls `eligible()`, which
  reads the deletion marker. A non-admin never causes any store read (TM-3). An admin with a pending
  deletion gets `account_deletion_pending` (TM-4).
  *Lost: stacking on `approved`.* The owner would need an access record (more DAT-2 data, a
  hand-edited bootstrap in the console), and revoking their own record would lock them out.
  **Decided by the owner** (E1, 2026-12-18): "Separate admin guard (Recommended)".
- **Route walk (`tests/test_access.py`):** every route outside `ALLOWED_WITHOUT_APPROVAL` depends on
  exactly one of `app.state.approval_guard` or `app.state.admin_guard`. A new closed set,
  `ADMIN_ROUTES`, must equal the set of routes that use the admin guard. Every `/v1/admin/` path must
  be in it, and it must be a subset of the routes seen. `test_no_setting_turns_the_gate_off` adds
  `admin_uid` to the allowed signature and asserts that the admin UID still gets 403
  `access_not_approved` on `/v1/scores` (admin is not student approval). `"environ"` stays absent from
  `api.py`.

## Stack & Dependencies
- Python 3.12, FastAPI ≥0.158 (query-parameter models with `extra="forbid"`), google-cloud-firestore.
  No new dependencies and no deviation from the stack, so no ADR.

## Deployment Target
- **Cloud:** GCP `us-central1` (project CLAUDE.md). **Runtime:** existing `accounts` Cloud Run service
  behind API Gateway. **IaC/CI:** Terraform `infra/accounts`, with the gateway config rendered by
  `deploy.yml` (#105). **Guidance:** `skills/gcp_architecture.md`.

## Admin identity (decision 2): the Lead's choice stands
- `Settings.admin_uid: str = ""` (env `CST_ADMIN_UID`).
  `create_app(auth, store, origins=(), admin_uid: str | None = None)`, and `app_factory` passes it in.
  Tests inject it directly.
- **Unset, empty or whitespace-only means no admin** (TM-2). Both admin routes then return 403
  `not_authorized` for everyone, including the owner, and student routes are unaffected. Startup logs
  WARNING `admin_not_configured` once, without the value.
- **Any other value must match `UID_PATTERN = ^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$`** (TM-9), or
  `Settings()` fails. The revision then does not start, the error is loud, and Cloud Run keeps the
  previous revision. The Terraform `validation` blocks the same value before apply. Comparison is
  exact, with no normalization.
- It is not stored in Secret Manager because a UID is not a credential. The real value is still kept
  out of git: the owner passes `-var admin_uid=…` or an untracked tfvars file.
- *Lost: Firebase custom claim.* Removing it lags until the token expires (≈1 h), it needs an owner
  Admin SDK script, and a claim check is easy to get wrong.
- *Lost: an `admins/{uid}` Firestore doc.* The accounts SA has create/update on the whole default DB,
  so a store bug could mint an admin.
- Trade-off: changing the admin needs a new revision (terraform apply). That is fine for one owner.

## Data Model (decision 4)
- `access/{uid}` keeps the #72 fields: `display_name`, `email`, `state`, `requested_at`, `decided_at`,
  `version`. A decision writes `state`, `decided_at = now`, `version = stored + 1`, and `decisions`.
- **`decisions`:** an array of at most **20** entries, each exactly `{action: approve|deny|revoke, at:
  server time, by: verified caller UID}` (TM-8). Oldest entries are trimmed in the same transaction.
  A decision never writes `display_name`, `email` or `requested_at` (TM-5). It lives on the record, so `erase_student_data`
  already deletes it with the document (DAT-3) and no erase change is needed.
  *Lost: a `decisions` subcollection.* It is unbounded unless pruned, Firestore does not delete a
  subcollection with its parent (it would need an erase change plus a test), and it adds a second
  write per decision.
- **Version:** created as 1 (#72), and each decision adds 1. A stored version that is not an int ≥ 1, a
  missing `requested_at`, or a bad `state` is malformed and fails closed (`Unavailable`, 503) on
  decide. On list, such a record is skipped and counted. Hand-made legacy test records (`{"state":
  "approved"}`) are therefore neither listed nor decidable; the owner edits those by hand.
- **Transitions (`domain.next_state`):** approve: pending→approved, denied→approved (re-approve).
  deny: pending→denied. revoke: approved→denied. The other 8 of the 12 (AccessState × action) pairs
  raise `InvalidTransition`: 5 on stored states, plus 3 on `missing`, which the store reports as 404
  first. A revoke stores `denied` (R3), and scores are untouched (ACC-8).

## Store protocol and transaction (decision 6)
- `list_access_requests(state: AccessState | None, limit: int, after: ListCursor | None) -> AccessPage`.
  The query is `where state == s` (omitted for "all"), then `order_by requested_at DESC`,
  `order_by __name__ DESC`, `start_after(cursor values)`, `limit(limit + 1)`. The extra row sets
  `next`.
- `decide_access(uid, decision, version, admin_uid, now) -> AccessRecord`, run as one
  `@firestore.transactional`:
  1. `get(ref, transaction)` and `get(account_deletions/{uid}, transaction)`. Missing record →
     `RequestNotFound`. Marker present → `DeletionPending` (TM-5).
  2. `_stored_state` and version parse. Malformed → `Unavailable`.
  3. `version != stored` → `VersionConflict`. This is checked before the transition, because a stale
     client's view of the state is wrong too.
  4. `next_state` → `InvalidTransition`.
  5. `transaction.update` (never `set` or `create`), so a record erased in parallel is never
     recreated (DAT-3).

  Wrapped in `storage_operation()`, so exhausted retries become 503.
- `AccessRecord`: a frozen dataclass whose `display_name` and `email` use `field(repr=False)`, like
  `Profile` (DAT-7).
- FakeStore (test_accounts.py) keeps `access: uid→state` so #72's tests don't change. It adds
  `access_meta: uid→{display_name, email, requested_at, decided_at, version, decisions}` and calls
  `domain.next_state`, so the fake cannot drift from the transition rules.

## API Contract (decision 1)
Both routes sit under `/v1/admin/` and use only GET and POST, which fit the existing CORS allow-list.
Neither puts a UID in the path, so UIDs stay out of URLs and request logs.
- **`GET /v1/admin/access-requests?state=pending|approved|denied|all&limit=1..50&cursor=…`**
  - Defaults are `state=pending` and `limit=25`. It is a query model with `extra="forbid"`, so an
    unknown parameter is 400.
  - 200 response: `{"requests": [Item], "next_cursor": str | null}`.
  - Item: `{uid, display_name, email, state, requested_at, decided_at|null, version}`, projected field
    by field (TM-12), with times as ISO-8601 UTC `Z`. The decision log is not returned (YAGNI for
    #76).
  - "all" is newest first across states, which also makes it newest first within each state (AC5).
    *Lost:* grouping by state, which needs 3 queries and a composite cursor.
- **Cursor (TM-11):** base64url (no padding) of strict JSON `{state, requested_at (µs int), uid}`,
  at most 512 chars. It is parsed by a pydantic model with `extra="forbid"`, its `uid` must match
  `UID_PATTERN`, and it is used only as `start_after` values, never for a document read. Bad base64,
  bad JSON or the wrong filter → 400, which never echoes the cursor. It is unsigned on purpose: tampering only
  moves the admin's own page position.
  *Lost:* an HMAC cursor, which needs a key and gains nothing.
- **`POST /v1/admin/access-decisions`**
  - Body: `{"uid": UID_PATTERN, "action": "approve"|"deny"|"revoke", "version": StrictInt 1..2^31-1}`,
    with `extra="forbid"`.
  - 200 response: `{uid, state, version, decided_at}`, with no name or email echoed (TM-7).
    Re-approve is `approve` on a denied record.
  - *Lost:* `PATCH /access/{uid}` (needs a CORS/gateway method change and puts a UID in the URL) and
    one route per action (three gateway paths, three preflights).
- **Errors:** each uses the existing `{"detail": code}` envelope.

  | Status | Code | Who | When |
  |---|---|---|---|
  | 401 | `Sign in again.` | anyone | bad token (existing) |
  | 403 | `not_authorized` | non-admin | every refusal, any target, query or body; also admin unset |
  | 400 | `Invalid request.` | admin | bad query, cursor or body |
  | 403 | `account_deletion_pending` | admin | the admin's own deletion is pending |
  | 404 | `access_request_not_found` | admin | no such record |
  | 409 | `version_conflict` | admin | stale version (body is the code only) |
  | 409 | `invalid_transition` | admin | transition not allowed |
  | 409 | `account_deletion_pending` | admin | the target's deletion is pending (TM-5) |
  | 503 | (existing) | anyone | store outage |
- **One answer for non-admins (R6):** FastAPI runs dependencies before query, path and body
  validation, so a non-admin gets a byte-identical 403 for every target, version, query and filter.
  One exception: unparseable JSON is rejected (400) before dependencies run. That outcome does not
  depend on any data, so it is not an existence oracle. Accepted and pinned by a test.
- **Idempotency:** the version is the guard. A retry after a lost response gets `version_conflict`,
  and the client lists again.

## Infra (decision 7)
- **In this PR:**
  - `infra/gateway.yaml.template`: two paths, each with `options` (`security: []`) and its method on
    the global `firebase` security and the default accounts backend. Responses list 401/403/404/409.
  - `infra/accounts/main.tf`: `variable "admin_uid"` (default `""`, with validation); env
    `CST_ADMIN_UID` on the **service only** (not the deletion job); `google_firestore_index`
    `access` (`state` ASC, `requested_at` DESC, `__name__` DESC, database `(default)`). The repo
    declares no indexes anywhere yet. Terraform matches session-grading's `google_firestore_field`
    pattern, so there is no `firestore.indexes.json`. The "all" filter uses the automatic
    single-field index.
  - `infra/data-audit.test.mjs`: add the new index to its known data-store map with a reason, or
    `npm test` in `infra` fails.
  - `infra/firestore.rules` and the IAM roles are unchanged: the role already has
    `datastore.entities.list` and `datastore.entities.update`.
- **Owner only, after merge (AGT-6, AG-9):**
  1. `terraform apply` in `infra/accounts` with `-var admin_uid=<owner UID>`. This creates the index
     (minutes) and rolls a revision with the env var.
  2. The staging merge → `deploy.yml` rolls the image and the gateway config.

  Either order is safe: with no UID the admin routes return 403, and with no index the list returns
  503.

## Security & Privacy
- R1/ACC-6: admin comes only from server config. Body, query and header fields, custom claims and
  Firestore fields are never read for admin.
- The UID check runs before any store read. All input is validated at the boundary. A store error is
  503, never a grant.
- R8/DAT-7: name and email exist only in the list response body. Logs never carry a UID, name, email
  or cursor. Errors use only the codes above.
- POLICY §1: the list returns access-record fields only, never scores. The UI that renders names
  (#76) must HTML-escape them (carry-over).

## Observability
- Each log is an event name with no fields, so `content_free_log.py` and its byte-identical copies
  stay unchanged.
  - Decisions: `access_approved`, `access_denied`, `access_revoked`.
  - Refusals: `access_decision_conflict`, `access_decision_invalid`.
  - WARNING `admin_access_refused` for non-admin attempts, to make probing visible.
  - `access_list_skipped` with `failed=n` on the list.
  - WARNING `admin_not_configured` once at startup.
  - Never log pydantic `ValidationError` text (TM-12).
- The Firestore `decisions` log is the audit trail. Logs are not.

## Testing Strategy (decision 8)
Fakes in `tests/test_admin_access.py`; `create_app(..., admin_uid="admin-owner")`; FakeAuth gains the
admin token. Emulator tests in `test_store_emulator.py` use synthetic `uuid4` UIDs.

| AC | Proof |
|---|---|
| AC1 | Non-admin callers × both routes get a byte-identical 403 and a store spy records zero calls. Callers: approved, pending, missing, and pending-deletion accounts. Forged admin through: body `admin`/`role`, query `admin=true`, `X-Apigateway-Api-Userinfo`/`X-Uid` headers carrying the admin UID, a token whose claims include `admin: true` (patched `verify_id_token`, as in the emulator tests), and `admin: true` on the caller's access record. Targets: existing, unknown and malformed UIDs. Admin with `admin_uid` set to `None`, `""` or `"  "` → 403. `"*"` fails `Settings` validation. A forged `by` in the body is ignored. Admin succeeds. Route walk updated. Malformed JSON → 400 for everyone. |
| AC2 | `next_state` over all 12 (state, action) pairs. API: 4 valid → 200, new state, version+1, `decided_at`, one log entry. 5 invalid → 409 `invalid_transition` and an unchanged record. Missing → 404. Log capped at 20, newest kept. Emulator: one valid and one invalid on the real transaction. |
| AC3 | Stale version → 409 `version_conflict`, record identical before and after (fake and emulator). Emulator: 8 concurrent decisions with the same version → exactly one 200. |
| AC4 | Admin revokes an approved student through the API → the student's next `GET /v1/scores` is 403 `access_not_approved`, and `store.records` is intact. Same with the real store in the emulator. |
| AC5 | Seed about 7 records across states with distinct times plus one tie. Page with `limit=2` → newest first, ties broken by UID, no duplicate or gap, `next_cursor` null at the end, for each filter and "all". `limit` 0 or 51 → 400. Default 25. A cursor from another filter or a tampered cursor → 400. A static test asserts `main.tf` declares the index fields the store queries, because the emulator does not enforce indexes. |
| AC6 | Capture logs (capsys/caplog) across list, each decision, conflict, invalid transition, non-admin, outage, and a store crash whose message echoes the name and email. No `Synthetic`, `test.invalid` or `@` appears in logs. The crash is logged as its class only. |
| DAT-3 | Emulator: after decisions, `erase_student_data` removes the record and its `decisions`. A decision after the erase → 404 with nothing recreated. A target deletion marker → 409 with no change. |
| TM-13/17 | `no-store` and `nosniff` on admin 403/409/503/500. After a revoke, the student's `POST /v1/access/request` → 403 `access_denied`. |
| Infra | A test reads the gateway template: both admin paths exist, preflights are open, and methods are not `security: []`. |

## Risks & Trade-offs
- **Risk:** the index is missing in an environment → the list returns 503. **Mitigation:** the
  index is in Terraform, a static test, and the owner apply step.
- **Risk:** one config value is the only admin gate. **Mitigation:** it fails closed when unset, has
  format validation in two places, the comparison runs first, and the route walk is closed.
- **Trade-off:** single admin UID, which is simple but means a revision per change (YAGNI for one
  owner).
- **Trade-off:** decision log capped at 20 per account. History beyond that is dropped in exchange for
  a bounded document and erase for free.
- **Trade-off:** the cursor carries a UID in the query string. Cloud Run request logs record URLs, so
  admin list requests may log UIDs. UIDs are pseudonymous and not on the DAT-7 list (threat model,
  LOW).
- **Policy amendment, decided by the owner** (E2, 2026-12-18): "Amend DAT-2 and ARCHITECTURE §7
  (Recommended)". This PR adds one line to each doc: the access record also holds a version and up
  to 20 decision entries (action, time, admin UID), erased with the account. The exact wording is in
  `tasks.md` I3.

## Skills Consulted
`system_design.md` (idempotency), `software_architecture.md` (layering), `gcp_architecture.md`,
`security.md` (authz ordering, oracle).
