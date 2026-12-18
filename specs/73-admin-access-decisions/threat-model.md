# Threat model: Admin access decisions (#73)

> Mode: threat-model (design time) · Security agent · 2026-12-18 · Inputs: spec.md, `services/accounts`
> (api, domain, store, main, firebase, content_free_log, tests/test_access.py), `infra/firestore.rules`,
> `infra/gateway.yaml.template`, `infra/accounts/main.tf`, POLICY ACC-4..9, DAT-2/3/7, §10, ARCHITECTURE §5–§8.
> The plan cites the controls below by ID (TM-n). Each one names the test that proves it.

## Assets
- **A1 Admin capability.** Approve, deny or revoke. It opens every protected route (ACC-4, ACC-7).
- **A2 Access records `access/{uid}`.** Google display name, verified email, state, times, version (DAT-2). This is personal data.
- **A3 Audit entries.** New in this feature: action, time and admin UID for each decision.
- **A4 Admin UID setting.** `CST_ADMIN_UID`, set by Terraform. It identifies the owner but is not a credential.
- **A5 Gate integrity.** A record is never resurrected after erasure (DAT-3), a malformed record fails closed (ACC-7), and scores survive a revoke (ACC-8).

## Trust boundaries and entry points
Untrusted device → API Gateway (Firebase JWT check) → private Cloud Run `accounts` (invoker: the gateway SA only;
the service checks the token again from `X-Forwarded-Authorization`) → Firestore through the Admin SDK (client
rules deny `access/**`). Terraform and the deploy workflow set the container environment.
New entry points: **E1** `GET` list access requests, **E2** `POST` decision, plus their `OPTIONS` preflights.

## Threats (STRIDE, ranked by likelihood × impact)
| ID | S/T/R/I/D/E | Threat | Rank | Controls |
|---|---|---|---|---|
| T1 | E | A client becomes admin through a forged body, query or header field, a custom claim, a matching email or a Firestore field | CRITICAL | TM-1 |
| T2 | E | The check fails open when the setting is missing, empty or whitespace, or when it is compared loosely (strip, case-fold, prefix, `in`) | CRITICAL | TM-2 |
| T3 | I | A non-admin learns whether a request exists from a different status, body or timing | HIGH | TM-3 |
| T4 | E | A new admin route skips every guard, or an admin whose deletion is pending keeps access | HIGH | TM-4 |
| T5 | T | A decision upserts a missing record, which creates an approval with no request | HIGH | TM-5 |
| T6 | T/I | A decision races account deletion and writes the record (name, email) back after erasure (DAT-3) | HIGH | TM-5 |
| T7 | T | Two decisions race and one is lost, or an action is applied twice | HIGH | TM-5, TM-7 |
| T8 | I | A name or email reaches logs, error bodies or URLs (DAT-7) | HIGH | TM-10, TM-14 |
| T9 | I | Audit entries outlive the account (a subcollection orphaned by `erase_student_data`) or grow without bound | HIGH | TM-8 |
| T10 | T | An invalid transition goes through, for example revoking a pending request or approving an approved one | MEDIUM | TM-6 |
| T11 | T | The target UID or the cursor is injected into a Firestore path (`/`, `..`, `__x__`, oversized) | MEDIUM | TM-9, TM-11 |
| T12 | D/I | An unbounded page, or a cursor used to walk or probe the collection | MEDIUM | TM-10, TM-11 |
| T13 | I | The list returns more than the access record holds (extra stored fields, scores) (POLICY §1) | MEDIUM | TM-12 |
| T14 | I | An intermediary caches a response that holds personal data | MEDIUM | TM-13 |
| T15 | R | A decision can't be attributed, or the client chooses the attribution | MEDIUM | TM-8 |
| T16 | T/D | A store outage or contention admits a caller or leaves a partial write | MEDIUM | TM-15 |
| T17 | E | A new method widens CORS, or a gateway route drops the JWT check | MEDIUM | TM-16 |
| T18 | T | A revoke deletes scores or does not take effect on the next request | MEDIUM | TM-17 |

## Required controls
**TM-1 [CRITICAL] The admin is one UID from server configuration.** Load `Settings.admin_uid` (env `CST_ADMIN_UID`)
in `main.py` and pass it to `create_app` as a parameter. `api.py` still reads no environment variable, and the
`"environ" not in source` assertion stays. The caller is admin only if `hmac.compare_digest(caller_uid, admin_uid)` is true,
where `caller_uid` comes only from `token_owner`, the existing `auth.verify` path with signature, `check_revoked=True` and
the `google.com` provider. Never consult the email, custom claims, the body, the query, headers
(`X-Apigateway-Api-Userinfo`, `X-Admin`, `X-Uid`) or any Firestore document. *Test:* each forgery below gets the TM-3 403
and makes zero store calls: `admin`, `is_admin`, `role`, `admin_uid` or `by` in the body or query; forged headers; a token with
a custom `admin: true` claim; a token whose email equals the owner's. Only the configured UID passes.

**TM-2 [CRITICAL] A missing or bad setting fails closed.** Unset, empty or whitespace means no admin: every admin route
returns the TM-3 403 for every caller. The service still starts, student routes keep working, and it logs
`admin_not_configured` (WARNING) once, without the value. A non-empty value that fails the TM-9 UID pattern refuses to
start, so Cloud Run keeps the previous revision. Compare exactly, with no normalization. The ACC-9 test
(`test_no_setting_turns_the_gate_off`) is **extended** to the new signature, not removed. *Test:* `None`, `""`, `"  "` each deny
the configured user and everyone else, and `"*"` fails Settings validation.

**TM-3 [HIGH] The admin check runs before any lookup and returns one stable error.** Guard order: verify the bearer token →
compare UIDs (pure, no I/O) → check the admin's own deletion marker → run the handler. Every signed-in non-admin
(missing, pending, denied or approved state) gets an identical `403 {"detail": "not_authorized"}` (one code, chosen once) on list
and on decide, whatever the target's existence, state, version, filter or cursor. A missing or invalid token is still 401.
FastAPI decodes a malformed JSON body before dependencies run (400), and routing returns 404/405. Both are acceptable
**only because they do not depend on stored data**. *Test:* a spy store records zero calls on every non-admin request,
and the status and body bytes are identical for an existing vs missing target, a valid vs stale version, and each filter.

**TM-4 [HIGH] The admin guard and the route walk.** Expose `app.state.admin_guard` the same way as `approval_guard`.
Extend `test_every_route_outside_the_allow_list_depends_on_the_approval_guard` so every route belongs to exactly one closed set:
the ungated allow-list, the approval guard, or a closed `ADMIN_ROUTES` set that depends on `admin_guard`. The admin
guard includes the deletion-pending check (DAT-3: access ends at confirmation), so an admin with a pending deletion
gets `account_deletion_pending`. Whether the admin guard also requires `approved` is **ESCALATE E1**.

**TM-5 [HIGH] Each decision is one Firestore transaction that never creates a record.** Read `access/{uid}` and
`account_deletions/{uid}` inside one transaction. A missing record returns 404 `access_request_not_found` and writes
nothing. Use `transaction.update`, never `set`, `merge` or `create`. A deletion marker returns 409
`account_deletion_pending` and writes nothing. A version mismatch returns 409 `version_conflict` and writes nothing. An
invalid transition returns 409 `invalid_transition` and writes nothing. Otherwise update only `state`, `decided_at` (server clock),
`version` + 1 and `decisions` (TM-8). Never write `display_name`, `email` or `requested_at`.
*Tests (emulator plus fake):* two decisions carrying the same version → exactly one succeeds, and the other gets 409; a decision after
`erase_student_data` → 404 and the record stays absent; a decision with a deletion marker present → 409 and no change;
the update payload has no `display_name` or `email` key.

**TM-6 [MEDIUM] The transition table is closed.** approve: pending|denied → approved · deny: pending → denied ·
revoke: approved → denied. Every other pair is rejected. Keep it as a pure function in `domain.py`, tested on all
3 actions × 3 states. The body model uses `extra="forbid"`, `action: Literal["approve","deny","revoke"]` and
`version: StrictInt` (1 ≤ v < 2^31).

**TM-7 [HIGH] Stale versions and retries.** A stale version returns 409 and changes nothing (AC3). The 409 body may give
the current `state` and `version`, but never the name or email. There is no hidden idempotency: retrying a decision after
a lost response gets 409, and the admin lists again. A success returns `{uid, state, version, decided_at}`.

**TM-8 [HIGH] Audit entries are bounded, written only by the server, and erased with the account.** Store them in
`access/{uid}` as `decisions`, keeping at most the 20 newest. Trim the oldest in the same transaction. Each entry is
exactly `{action, at, by}`: `by` is the verified caller UID, and `at` comes from the server clock. Store no name, email, IP,
user agent or free-text reason. Do **not** use a subcollection or a separate collection: `erase_student_data` deletes
only the parent document, so a subcollection would be orphaned (DAT-3). If the plan chooses one anyway, it must
extend `erase_student_data` and the emulator test. Client rules already deny the record. *Test:* after 25 decisions there are 20
entries, newest kept; the keys are exactly `{action, at, by}`; `by` is the caller even when the body forges `by` or `admin_uid`;
the emulator shows `erase_student_data` leaves nothing; `_stored_state` still reads a record that has `decisions`.

**TM-9 [MEDIUM] Validate the target UID.** Match `^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$`, which rejects `/`, `.`, `..`,
`__x__` and control characters. Validate after the admin check (TM-3). A failure returns the existing generic
`400 "Invalid request."` and echoes nothing. Put the target UID in the **POST body**, not the path, so Cloud Run request
logs (which record URLs) carry no UID. *Test:* each bad shape gets 400 from the admin and 403 from a non-admin.

**TM-10 [MEDIUM] Bound the list.** Allow exactly the query parameters `state`, `limit` and `cursor`; any other gets 400.
`state` ∈ {pending (default), approved, denied, all}. `limit` is an int from 1 to 50 (default 25). The query is
`state == X order by requested_at desc, __name__ desc`, with `limit+1` to detect a next page. There is no search or
filter by name or email, so that personal data never enters a URL. *Test (AC5):* seed 60 records; pages hold at most
`limit`, run newest first within a state, and have no gap or duplicate across pages; `limit` of 0, 51, -1 or `abc` gets 400.

**TM-11 [MEDIUM] Make the cursor opaque and strict.** Base64url of strict JSON `{state, requested_at, uid}`, at most 512
characters, parsed with a pydantic model (`extra="forbid"`). Its `uid` must match TM-9, and its `state` must equal the
request's filter. It is used only as `start_after` values, never as a document path or field name, and no document read
is made for it. Any failure gets a generic 400 that does not echo the cursor. *Test:* tampered, oversized, non-JSON,
wrong-state and slash-UID cursors get 400 from the admin and the TM-3 403 from a non-admin.

**TM-12 [MEDIUM] Project the list response.** Build each item field by field as `{uid, display_name, email, state,
requested_at, decided_at, version}`, never with `**doc.to_dict()`. Return no scores, transcripts or deletion data
(POLICY §1). Skip a malformed record and log only its count. Never log pydantic `ValidationError` text, because it
embeds input values. *Test:* a stored extra field never appears in the response; a malformed record is skipped,
and the log holds only a count.

**TM-13 [MEDIUM] Never cache.** The global middleware adds `Cache-Control: no-store` and `nosniff` to every admin
response, including 403, 409, 503 and 500. *Test:* assert both headers on each of those statuses.

**TM-14 [HIGH] DAT-7 logging and its proof.** Log only `log_event` code-literal events (`access_approved`,
`access_denied`, `access_revoked`, `access_decision_conflict`, `access_list_skipped` with a count). Add no UID, name or
email field to `content_free_log`. *Log-capture test (AC6):* run, at DEBUG: list success; list with a malformed record;
each decision; a stale version; an invalid transition; a missing target; a store outage; and a store fault raising `RuntimeError`
whose message carries the synthetic name and email. Then assert that capsys out+err, caplog and every error or
non-admin body hold no synthetic name, email or `@`. The admin's 200 list body is exempt. Also assert that no
non-admin response contains the admin UID.

**TM-15 [HIGH] Fail closed.** A store failure in the guard, the list or a decision returns 503 with the generic body. A
transaction that exhausts its retries maps through `storage_operation` to 503. Nothing is partly written.
*Test:* inject `Unavailable` into each path; the emulator shows no change.

**TM-16 [MEDIUM] Methods, CORS and gateway.** Use only `GET` (list) and `POST` (decide). The CORS `allow_methods` and
`allow_headers` stay as they are, and the 405 test for PUT/PATCH/DELETE stays. Each new gateway path gets an `OPTIONS` preflight
with `security: []`. Its `GET` or `POST` keeps the global `firebase` security and adds no logging extension
(`infra/data-audit.test.mjs`). *Test:* a template check that the new operations don't override `security`.

**TM-17 [MEDIUM] Revoke keeps scores and takes effect at once.** A revoke writes `denied` only. The next
`/v1/scores` returns 403 `access_not_approved`, `store.records` is unchanged, and a request by the revoked student
returns 403 `access_denied`. *Test (AC4):* approve, then revoke, through the API.

## Infrastructure and IAM
- **`infra/firestore.rules`: no change.** `access/{uid}` denies everything, and any subpath falls to the catch-all deny.
- **IAM: no change.** `cstAccounts` already has `entities.get`, `list` and `update` (transactional update). Trimming is done by update, so no `delete` is needed.
- **New Terraform (the owner applies it, AGT-6):** `var.admin_uid` (default `""`, validated against the TM-9 pattern) → env
  `CST_ADMIN_UID`. This is plain env, not Secret Manager, because it is an identifier, not a credential. Add a
  `google_firestore_index` on `access` (state ASC, requested_at DESC, __name__ DESC), and update the
  `data-audit.test.mjs` resource allow-list if it lists resources. `deploy.yml` uses `services update --image`, which keeps env vars.

## LOW (one line each)
- A stolen admin ID token is usable for up to 1 h. `check_revoked` limits it; the owner's Google account hygiene (2SV) is the main control.
- `cst-deploy` can change any service setting, including `CST_ADMIN_UID`. This is the accepted 2026-11-22 decision; workflow review is the control.
- A client-sent `X-Forwarded-Authorization` grants nothing beyond a token the caller already holds, because the service fully re-verifies it, and Cloud Run is private.
- Display names are untrusted text in the JSON. #76 must escape them and never place them in HTML, a URL or a mail header.
- There is no rate limit on the admin routes. Only one UID can pass, and the non-admin path does no I/O.
- The list cursor puts a UID in request-log URLs. A UID is pseudonymous and DAT-7 allows it; encrypt the cursor only if the owner wants it.
- Audit entries are erased with the account (DAT-3), so a denied-then-deleted account leaves no trace. This is the accepted risk in POLICY §10 (#72).

## ESCALATE (owner decisions)
- **E1. Does the admin also need an `approved` access record? (ACC-4, ACC-7; it also changes #72's route-walk test.)**
  (a) *Recommended:* a separate admin guard (token + UID + deletion check, no approval) and a closed `ADMIN_ROUTES` set in the
  route walk. Trade-off: one route set is exempt from "every route behind `approved`". (b) Also require `approved`.
  This follows ACC-7 literally, but the first approval needs a manual Firestore edit, and a self-revoke locks the admin out.
- **E2. DAT-2's "only these" field list, and the ARCHITECTURE §7 access-record row, don't include the decision history
  (action, time, admin UID) or `version`.** *Recommended:* the owner approves a one-line DAT-2 and §7 amendment
  ("… state, request and decision times, a version, and up to 20 decision entries (action, time, admin UID)").
  The alternative is to drop R5's admin UID and store only `decided_at`, which loses attribution.

## Audit, 2026-12-18
> Mode: audit · Scope: `git diff dev` working tree plus untracked `tests/test_admin_access.py` and `tests/test_admin_domain.py`.
> The owner decided E1 ("Separate admin guard (Recommended)") and E2 ("Amend DAT-2 and ARCHITECTURE §7 (Recommended)").
> The diff applies both: POLICY DAT-2 and the ARCHITECTURE §7 row are amended.
> Runs: the full accounts suite gives 696 passed, 35 skipped. ruff and mypy are clean. The Firestore emulator suite
> `tests/test_store_emulator.py`, run against the local emulator on 127.0.0.1:8085, gives 34 passed. There are no dependency
> changes, so no `pip-audit` run was needed. `firestore.rules` and IAM are unchanged.

| Control | Verdict | Evidence (code) | Proved by a test |
|---|---|---|---|
| TM-1 | MET | `api.py:326-338`: `admin_only` takes `token_owner` only and compares with `hmac.compare_digest`. `main.py:66` passes Settings into `create_app`, and `api.py` reads no environment. | Yes. `test_admin_access.py` covers forged body, header and query fields (176-222), an admin flag on the caller's own record (225), a custom claim or the owner's email in a real-verifier token (236), and an exact comparison (289) |
| TM-2 | MET | `main.py:34` maps whitespace to `""` and refuses a malformed value. `hide_input_in_errors` keeps the value out of errors. `api.py:190` treats None, empty or whitespace as no admin. `main.py:64` warns once. | Yes, at 265, 855-908. The ACC-9 test is extended, not weakened (`test_access.py`) |
| TM-3 | MET | The UID comparison does no I/O. Body and query validation run after dependencies. | Yes. 157 checks 4 caller kinds × 41 requests: byte-identical 403 and `spy.calls == []`. 309 checks malformed JSON gets 400 for everyone with no store call |
| TM-4 | MET | `api.py:338` makes `eligible` run after the comparison. `app.state.admin_guard` is exposed. | Yes. The route walk has a closed `ADMIN_ROUTES` set, and every `/v1/admin/` path must be in it. 347 covers the admin with a pending deletion |
| TM-5 | MET | `store.py:196-240`: one transaction reads the record and the marker, then `transaction.update` only. Missing → 404, marker → 409, version → 409, transition → 409. | Yes. Emulator: concurrent decisions (exactly one winner), after erasure (404, nothing recreated), account being deleted, malformed record. The fake covers the same cases at 414-513 |
| TM-6 | MET | `domain.py:82-97` holds a closed table. The body is `extra="forbid"` with a Literal action and `StrictInt` 1..2^31-1 (`api.py:113-119`). | Yes. `test_admin_domain.py` checks all 12 pairs. 438 checks 17 bad bodies get 400 |
| TM-7 | MET | The 409 body is the code only, and a success returns exactly `{uid,state,version,decided_at}`. | Yes, at 372, 482 and 494 (retry → 409) |
| TM-8 | MET | `store.py:224-232`: in-document `decisions`, the 20 newest, `by` = verified caller, `at` = server time. `store.py:65` rejects a malformed log. No subcollection, so `erase_student_data` removes it. | Yes. 423 checks the cap of 20 and the keys. Emulator: twenty newest, and erasure removes the record and its decisions. A forged `by` is **rejected (400)** at 323 instead of ignored. This is an accepted deviation: it is stricter and consistent with `extra="forbid"` |
| TM-9 | MET | `domain.py:78` holds the pattern. The UID is in the body, not the path. `store.py` also checks listed IDs. | Yes, at 438 (`a/b`, `..`, `__x__`, 129 characters, trailing `\n`, empty) and the domain pattern tests |
| TM-10 | MET | `api.py:90-95` is a closed query model with limit 1..50 (default 25). The store reads `limit+1`, has no name or email filter, and the index is in Terraform. | Yes, at 595-622 and 654. There is a static index-to-query check at 963 |
| TM-11 | MET | `api.py:147-163`: ASCII b64url, at most 512 characters, strict model, state bound to the filter, generic 400. `store.py:174` uses values only. `requested_at` covers the full datetime range, so it can't overflow (it reaches no 500). | Yes, at 654 (±10^30, wrong state, slash or `__x__` UID, extra key, non-JSON) and 693/702 |
| TM-12 | MET | `api.py:166-176` projects field by field. Malformed records are skipped, and only the count is logged (`api.py:432`). | Yes, at 625 and 644 |
| TM-13 | MET | The global middleware at `api.py:215` covers every status. | Yes, at 721 (200/403/409/500/503) |
| TM-14 | MET | The events are code literals with no fields. `admin_access_refused` carries only `severity/message/event`. | Yes, at 752: names, emails, `@` and every UID absent from stdout, stderr, caplog and every error or non-admin body; event keys checked against an allow-list |
| TM-15 | MET | Store errors map to 503. Exhausted retries map through `storage_operation`. | Yes. 711 for the fake; the emulator for the concurrency case |
| TM-16 | MET | CORS is unchanged (`api.py:205`). The gateway adds open OPTIONS only, and GET/POST keep the global firebase security with no logging extension. `data-audit.test.mjs` lists the index. | Yes, at 937 (template) and 994 (405 for PUT, PATCH, DELETE) |
| TM-17 | MET | A revoke writes `denied` only. | Yes. 524: the next `/v1/scores` gets 403, scores unchanged, a re-request gets `access_denied`, re-approve restores access. Also the emulator revoke-keeps-scores test |

**Implementer deviations**
- Forged `by` → 400: **accept** (see TM-8).
- A full page with no readable record → 503: **accept**, because it fails closed (F3).
- Target deletion pending → 409 in the handler, admin's own → global 403: **correct**. Only the admin reaches the 409, so it is no oracle.
- `admin_access_refused` on every refusal: it carries no fields (F1).
- Race losers → 503: **accept**. Nothing is written, and the emulator proves one winner (F4).
- Cursor `requested_at` across the full datetime range: **correct**. The bounds keep `_EPOCH + n µs` inside the datetime range and inside Firestore's year 1..9999 Timestamp range.

**New findings** (none CRITICAL, HIGH or MEDIUM)
- F1 [LOW, VERIFIED] `api.py:336`: `admin_access_refused` is written at WARNING on every refusal. Any Google account holder can generate one line per request. It is bounded by 2 instances × 20 concurrency, and Cloud Run already logs each request, but it can bury real WARNINGs. Consider INFO or a log-based metric with an alert threshold. Not blocking.
- F2 [LOW, VERIFIED] `.github/workflows/ci.yml:77`: the emulator tests are the only proof of TM-5 against real Firestore (race, erasure, deletion marker), and CI does not run them. Put the local emulator run (34 passed) in the PR evidence.
- F3 [LOW, VERIFIED] `store.py:188`: more malformed records in a row than `limit` (only possible by hand or under the POLICY §10 grading-grant risk) make that filter's paging 503 past them. This is the right fail-closed choice; the admin can raise `limit` to 50.
- F4 [LOW, VERIFIED] `store.py:239-240`: a loser that exhausts its transaction retries gets 503, not 409. #76 should treat a 503 on decide as "list again", never as an automatic resend.

**Verdict:** CLEAR. No blocking findings. Every TM control is met and backed by a test.
