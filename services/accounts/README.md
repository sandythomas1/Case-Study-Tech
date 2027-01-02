# Accounts service

Owns Google credential exchange, current-student identity, the owner approval gate, owner-scoped score reads, and account deletion. No persona/model invocation, transcript, narrative feedback, or score-writing endpoint exists here.

Use Python 3.12 and `uv sync --python 3.12`. Copy `.env.example` to ignored `.env` and supply server configuration. Use Application Default Credentials for local development; Cloud Run must use its workload service account. Do not download or commit a service-account JSON key.

```powershell
uv run --python 3.12 uvicorn cst_accounts.main:app_factory --factory --port 8080 --no-access-log
```

Protected routes independently verify Firebase ID tokens and revocation. Only Google sign-in is accepted. Identity comes from that token, never a query parameter or unverified gateway metadata. All responses are `no-store`. Validation errors and provider failures do not return credentials. HTTP client logs that might include API-key query strings are suppressed; do not enable request-body or debug HTTP logging in deployment.

## Owner approval gate (#72)

The MVP is invite-only (POLICY ACC-4…ACC-9). Each account has at most one server-only record at `access/{uid}`: display name, Google email, `state` (`pending`, `approved` or `denied`), `requested_at`, `decided_at` and `version`. No record means `missing`. A revoke sets `denied`.

- `GET /v1/access` returns `{"state": ...}` for the caller only.
- `POST /v1/access/request` takes no body fields. It creates one `pending` record from the verified token's `name` and verified `email` claims, or returns the existing state. The deletion-marker read and the create share one transaction. A denied account gets 403 `access_denied`. A token without a verified email gets 403 `profile_unusable`. The name is NFC-normalized, with control and invisible direction characters removed. Anything that shows it (#73, #74, #76) must still HTML-escape the name and email, and never put either in a mail header or URL.
- Every other route except `/health`, sign-in, refresh and deletion depends on the `approved` guard, `GET /v1/me` included (owner, 2026-11-24). An unapproved account gets 403 `access_not_approved`. The guard reads the record on every request, with no cache. A failed or malformed read is a 503, never an approval. `tests/test_access.py` walks the route table and fails on a route that skips the guard. **#31 must copy that test and guard every session route.**
- `infra/firestore.rules` lets an owner read their scores only while `access/{uid}` says `approved`, and no client can read or write `access/*`.
- Deletion cleanup removes the access record with the scores. A denied student who deletes their account can request again (accepted risk, POLICY §10).
- #73 adds the admin approval API (below). A hand-made console record such as `{"state": "approved"}` still gates a student, but the admin API neither lists nor decides it (it lacks `requested_at` and `version`), so the owner edits such records by hand. Until #75, a pending account can't finish sign-in in the app, because sign-in calls `/v1/me`. Because `/v1/me` is gated, **every** existing synthetic dev account needs an approved record before the next deploy, or app sign-in fails for it too. The admin queue (#73) and email (#76) should show the verified email as the primary identifier and the name second: the cleaned name can still imitate another person's, for example with look-alike letters. A name longer than 256 characters after cleanup gets `profile_unusable` (accepted for the MVP).

## Admin access decisions (#73)

Two admin-only routes let the owner list access requests and decide them. #76 (queue screen) and #74 (email) build on this contract.

**Admin identity.** The admin is one Firebase UID in `CST_ADMIN_UID`, set by Terraform (`var.admin_uid` in `infra/accounts/main.tf`, passed with `-var` or an untracked tfvars file, never committed). `main.py` reads it and passes it to `create_app(..., admin_uid=...)`, and `api.py` reads no environment variable. It fails closed: if it is unset, empty or whitespace, every admin call gets 403 `not_authorized` for everyone, including the owner, and startup logs WARNING `admin_not_configured` once, without the value. Student routes are unaffected. Any other value must match `^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$`, or `Settings()` fails and the revision does not start (Terraform validates the same pattern before apply). No body, query or header field, custom claim, email or Firestore field ever grants admin.

**Two guards (owner decision E1, 2026-12-18).** Every route is in exactly one closed set, which `tests/test_access.py` walks:

- the ungated allow-list;
- the `approved` guard (student routes);
- `ADMIN_ROUTES`, which use `admin_only`.

`admin_only` verifies the token, compares the UID with `hmac.compare_digest` before any store read, then checks the admin's own deletion marker. The admin needs no access record, and admin is not student approval: the admin UID with no approved record still gets 403 `access_not_approved` on `/v1/scores`. Every `/v1/admin/` path must be in `ADMIN_ROUTES`.

**`GET /v1/admin/access-requests?state=&limit=&cursor=`**

- `state` is `pending` (default), `approved`, `denied` or `all`. `limit` is 1 to 50 (default 25). Any other query parameter is 400.
- The response is `{"requests": [Item], "next_cursor": str | null}`, newest request first, with ties broken by UID descending. `all` is newest first across states. A null `next_cursor` means the last page.
- Item: `{uid, display_name, email, state, requested_at, decided_at | null, version}`, with times as UTC `YYYY-MM-DDTHH:MM:SSZ`. The decision log is not returned. A malformed record is skipped, and only its count is logged (`access_list_skipped`, `failed`).
- Cursor: opaque to clients. It is base64url (no padding) of strict JSON `{state, requested_at (µs since epoch), uid}`, at most 512 characters. A cursor only works with the filter that produced it; a different filter, or a bad or oversized cursor, gets 400 without echoing it. It is unsigned on purpose, because tampering only moves the admin's own page position.
- The query needs the composite index `google_firestore_index.access_queue` (`state` ASC, `requested_at` DESC, `__name__` DESC). Without it the list returns 503.

**`POST /v1/admin/access-decisions`**

- The body is `{"uid": <UID pattern>, "action": "approve" | "deny" | "revoke", "version": <int 1..2^31-1>}`. Extra fields, a query string or a non-integer version get 400.
- Allowed transitions: approve on pending or denied (re-approve), deny on pending, revoke on approved. A revoke stores `denied` and keeps the scores (ACC-8), and the student's next protected request gets 403.
- The response is `{uid, state, version, decided_at}`, with no name or email.
- One Firestore transaction reads the record and the target's deletion marker. It writes with `update` only: `state`, `decided_at`, `version + 1`, and `decisions` (each entry exactly `{action, at, by}`, with `by` the verified admin UID and the 20 newest kept). It never writes the name, email or `requested_at`, and never recreates an erased record. `erase_student_data` removes the entries with the record (DAT-2, DAT-3).

**Version and retry.** Send the `version` from the list. A stale version gets 409 `version_conflict` and changes nothing. There is no hidden idempotency: a retry after a lost response also gets 409, so list again and decide on the fresh version.

| Status | `detail` | When |
|---|---|---|
| 401 | `Sign in again.` | Missing or invalid token |
| 403 | `not_authorized` | Any non-admin, for every target, query and body (one byte-identical answer, no store read), or no admin configured |
| 400 | `Invalid request.` | The admin's bad query, cursor or body. Malformed JSON is 400 for everyone, because it is rejected before the guard runs and depends on no stored data |
| 403 | `account_deletion_pending` | The admin's own deletion is pending |
| 404 | `access_request_not_found` | No access record for the target |
| 409 | `version_conflict` | Stale version |
| 409 | `invalid_transition` | Transition not allowed |
| 409 | `account_deletion_pending` | The target's deletion is pending |
| 503 | `Service temporarily unavailable.` | Store outage, malformed target record, or missing index |

**Logs.** Event names only, never a UID, name, email or cursor: `access_approved`, `access_denied`, `access_revoked`, `access_decision_conflict`, `access_decision_invalid`, `admin_access_refused` (INFO), and `access_list_skipped` with `failed`. The Firestore `decisions` entries are the audit trail; the logs are not.

**For #76 and #74.** The display name is untrusted text. HTML-escape it and the email, never put either in a URL or mail header, and show the verified email as the primary identifier with the name second.

## Logging

Log only through `cst_accounts/content_free_log.py` (POLICY DAT-1, DAT-7): `log_event("event_name", severity="INFO", **fields)` or, in an error path, `log_error("event_name", exc, code="stable_code", **fields)`. Each call writes one JSON line to stdout for Cloud Logging. Only allow-listed fields with the right type are written: `request_id` and `session_id` (a lowercase UUID or 32 lowercase hex), `scenario_id` (exactly `routine_intake`, `resistant_client` or `crisis_risk`), `scenario_version` (`MAJOR.MINOR.PATCH`), `provider` (one configured lowercase word), `conduct_category` and `conduct_confidence` (fixed values), `status_code` (100 to 599), the durations `duration_ms`, `stt_ms`, `conduct_ms`, `persona_ms`, `tts_first_chunk_ms`, `tts_ms`, `total_ms` and `audio_ms`, and the counts `completed`, `failed`, `overdue` and `chars` (non-negative, below `2**63`). Anything else, including a Firebase UID or a key in an id field, is dropped. Errors carry only the exception class and the stable code, never the message or a traceback. Pass only ids the service minted, never request or provider data.

An unhandled exception gets the generic 500 envelope (or a 1011 close on a websocket) from `ContentFreeErrors`, a framework-free ASGI middleware in the same module that `api.py` adds innermost. It logs the error by class and code before uvicorn could print its traceback. Ruff (`T20`, `LOG015`) and `tests/test_logging_calls.py` fail on `print`, the root logger (including `logging.root`) any use of `sys.stdout`/`sys.stderr` outside the helper, and `os.write`. From an exception group, the middleware answers the errors and re-raises only the rest, such as a cancellation, under a fixed message. Importing `logging`, `traceback` or `warnings` is allowed only in the files on that test's allow-list, each with its reason; today that is `cst_accounts/firebase.py`, which quiets the HTTP client loggers. `tests/test_body_logging_off.py` checks that the gateway, Terraform, the deploy workflow and the container command keep body and access logging off.

This module is the canonical copy. Every other service keeps a byte-identical copy in its `cst_<service>` package, and `tests/test_content_free_log_copies.py` fails in each service on drift or a missing copy. Change this file, then copy it over the others in the same PR.

The API key stays server-side. `/v1/auth/google` exchanges a Google ID token using Identity Platform. A web sign-in also sends `nonce`, a one-time value whose SHA-256 Google put in the token; without the match the answer is 401 and Identity Platform is never called (`cst_accounts/google_credential.py`, #104). iOS and Android send none until #248; `/v1/auth/refresh` rotates the session through the Secure Token API. The private development deployment is available through API Gateway with finite request/provider timeouts and bounded service scaling. Configure the actual Google provider/OAuth clients, public-auth abuse controls and operational notification destinations before enrolling students. Live Google sign-in is still pending; do not substitute a synthetic auth bypass.

Deletion acceptance writes a durable per-owner denial marker. The API can't disable a user itself (#104), so until the job succeeds the marker is what refuses the owner's tokens. API and direct Firestore reads deny access while the marker exists. Run `uv run python -m cst_accounts.main` as a private hourly job, with `CST_PROJECT_ID` only and no API key: it disables the identity and revokes its tokens, removes only that owner's scores, deletes the identity, then retains the denial marker for two hours so old signed tokens cannot regain direct database access. Failed requests remain retryable. Alert on any nonzero `failed`/`overdue` result, missed job executions, and approaching deadlines; a local worker test is not evidence of a deployed 30-day guarantee.

The #40 score writer (grading service) checks the deletion marker in the same transaction as writing a score, so cleanup can't miss one. `GET /v1/scores` returns the owner's newest 100 records as a `cst.history` document (report contract v1 §7), newest first by the server-set `completed_at`. A record that fails validation is skipped, and only the count is logged (`score_records_skipped`, `failed`). Future additional account-data collections need explicit deletion coverage; the current worker only owns `students/{uid}`, its direct `scores` subcollection and `access/{uid}`.

Failed cleanup attempts move to a later `next_attempt_at` so a failing first page cannot permanently starve later owners. The original request timestamp/deadline never moves. Completed requests remove their pending-attempt field and keep the two-hour denial marker; no compound Firestore index is required for the current single-field due query.
