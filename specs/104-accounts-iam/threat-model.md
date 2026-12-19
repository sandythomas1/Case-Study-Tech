# Threat model: #104 accounts IAM and web sign-in nonce

Static analysis of `origin/dev` at 9622a84 and the draft spec, 2026-12-19. No cloud access, no live test.
V = verified in source. S = suspected; the missing proof is named.

## Assets
Student accounts, scores and access records; deletion markers; the identity API key; the state signing key;
Google credentials and their raw nonces; Terraform state (holds the API key's value).

## Trust boundaries and entry points
- Internet to gateway to accounts: `/v1/auth/google` and `/v1/auth/refresh` take no JWT.
- Accounts to Identity Platform (`signInWithIdp`, `securetoken`): the only verifier of a Google credential.
- Accounts to Firestore `account_deletions/{uid}` to the deletion job: a marker is an instruction to erase.
- Owner to Terraform, Secret Manager and the state bucket. CI (`cst-deploy`) to the images and settings of existing services.

## Nonce: why checking unverified claims first is sound
It is sound if one string is both parsed and forwarded, unchanged. Google's signature covers the encoded header and
payload, so a stolen credential's `nonce`, `aud` and `azp` can't be edited. A parser trick has to survive that signature.

| Trick | Result |
|---|---|
| Second `id_token` or `nonce` in postBody | Blocked: `urlencode` escapes `&` and `=` (firebase.py:155-157; checked by running it) |
| Duplicate JSON keys, odd base64 | Needs new signed bytes, so the provider must refuse. Refuse locally too |
| Array `aud`, missing or non-string `azp` | Must never count as native (T1) |
| Web token made to look native | Not possible without breaking the signature; `azp` is signed |
| Token from another client of this project | Accepted as native when `azp` differs from `aud`. Known gap until #248 |

`azp == aud` is enough to spot a web credential, provided native is the case that must be proven. Comparing with a configured
web client ID is optional hardening. It adds a setting that must be applied BEFORE the new image, which reverses the spec's order.
Recommendation: don't add it.

**Fail-closed rule**
1. The credential must fully match three base64url segments. The payload must be one JSON object with no duplicate keys.
2. Nonce sent: the claim must be a string equal to lowercase hex SHA-256 of the nonce's ASCII text. Otherwise 401.
3. No nonce sent: continue only if `aud` and `azp` are both non-empty strings and differ. Otherwise 401.
4. Every 401 here happens before any provider call.

## Threats, ranked

**T1 MEDIUM (S) Spec rule 5 can break iOS sign-in.** "Refuse when a nonce claim exists and doesn't match" also refuses a native
credential that carries a nonce the app never saw. The app calls GoogleSignIn without a nonce (RNGoogleSignin.mm:138), and the iOS run
used GoogleSignIn 9.2.0 with AppAuth 2.1.0 (specs/017 verification.md). From memory, AppAuth adds its own nonce; that source isn't in the repo.
Mitigation: use rule 3, which ignores a native credential's claim when no nonce is sent. Remove the exception in #248. Check iOS live.

**T2 MEDIUM (V) Pinning makes the rotation runbook a trap.** key-rotation.md steps 4-5 roll a label and check that the newest version
predates the revision. With a pinned number both pass while the old key is still served. Step 6 then disables it, and new instances
can't start (min instances is 0). The signing key (session-grading-deploy.md:429-435) and Deepgram steps share the flaw.
Line 183 there also sets `:latest` again.
Mitigation: in the same change, rewrite all three to: add version, change the number in a PR, apply, confirm the serving revision
names that number, then retire the old one.

**T3 MEDIUM (V) The API can still cause a user to be disabled and erased.** `datastore.entities.create` and `update` let a compromised accounts
service write `account_deletions/{any uid}`; the job then disables, erases and deletes that user (deletion.py:14-20). POLICY §10 accepts
this for grading only.
Mitigation: say "cannot call the disable API directly", and have the owner record the remaining risk in POLICY §10.

**T4 MEDIUM (V) A rollback past this change breaks things.**
- Job: the old image without the key fails in `Settings` (main.py:25, 90), so deletions stop. Access stays denied by the marker.
- Accounts: the old image refuses the new `nonce` field with 400 (`extra="forbid"`, api.py:58), so web sign-in stops.
Mitigation: the orders in "Rollout", written into the runbook.

**T5 MEDIUM (S) The state bucket is probably readable by project Viewers and Editors.** README.md:11 creates it and never removes the default
bindings. The live policy was not read. Old state versions hold the key too, so access covers them.
Mitigation: "State bucket" below.

**T6 MEDIUM (V) The marker becomes the only control until the job runs.** Today disabling also makes `check_revoked` refuse. The window isn't capped at
an hour: a failed run, an outage or a queue over 100 extends it (store.py:291-297, 331-335), and the missing-run alert takes three hours.
Mitigation: the marker tests in the requirements; describe the window as "until the job next succeeds".

**T7 MEDIUM (V) A wrong version number.** Missing, disabled or destroyed: the new revision or the next job run fails, and a later scale-from-zero
fails too. Valid but old: it starts, and trusts a retired and possibly leaked key. For the signing key that allows forged session state.
Mitigation: "Secret version" below.

**T8 LOW (V) Parser errors leak or crash.** `google.auth.jwt` puts the whole credential in its error text and that error isn't a `ValueError`.
Deeply nested JSON raises `RecursionError`, and `hmac.compare_digest` raises `TypeError` on non-ASCII text (all three run here).
Mitigation: a small local parser that maps every failure to `Rejected`, raised `from None`.

**T9 LOW (V) The job purges a marker without checking its state** (store.py:283-290). A wrong `purge_after` on a pending marker lifts the
denial with nothing erased. Mitigation: purge only when `state == "completed"`.

**T10 LOW (S) A nonce is paired with the wrong credential.** The browser hash is asynchronous, and `initialize` runs again on retry.
Mitigation: capture the raw nonce in that attempt's callback, use it once, then initialize with a new one.

**T11 LOW (S) The apply may remove the job's secret binding before it updates the job.** A run in that gap fails to start, then retries.
Mitigation: apply just after an hourly run and confirm the next one.

**T12 LOW (S) An auto-created browser key (S20) would let a pending user refresh directly with Google.** The services and rules still refuse the token.

**T13 LOW (V) CI can change the job's identity or settings** (`run.jobs.update` plus act-as on `cst-accounts`), so workflow review guards the key.
Already recorded in ARCHITECTURE §9.

## Deletion window: every path checked

| Path | Marker checked | If Firestore fails |
|---|---|---|
| `/v1/auth/google`, `/v1/auth/refresh` | Yes, after the provider and before tokens are returned (api.py:344-358) | 503 |
| `/v1/me`, `/v1/scores`, `/v1/access`, `/v1/access/request` | Yes (api.py:291-321, 381-384) | 503 |
| `/v1/admin/*` | Yes, after the admin UID match (api.py:326-340) | 503 |
| `/v1/account/deletion` | No, on purpose: returns the user's own existing request | 503 |
| All session, voice, bench and scenario routes | Yes, through `approved` (session api.py:400-430; main.py:267, 292) | 503 |
| Grading | Private; only the session service may call it. The score write also reads the marker | No write |
| Firestore rules, direct read | Yes (`!exists(...)`, firestore.rules:8) | Denied |

A request already past the check when the marker is written still finishes, as today. Markers are purged two hours after completion,
longer than an ID token lives. A new sign-in after the user is deleted gets a new UID, which POLICY §10 already accepts.

## Nonce encoding: evidence and what stays unproven
SHA-256 in the token and the raw value in the request is the right direction. Reversed, a stolen token would carry its own proof.
- Firebase JS SDK 1.13.6 in `infra/node_modules/@firebase/auth/dist/esm/index-4NFEPWkC.js`: the raw nonce goes in postBody as `nonce` (4404-4405), and its
  text says SHA-256 of the raw value must match the claim (211-212, 4923-4924).
- Counter-evidence: `GoogleAuthProvider.credential` takes no nonce (5188-5195).
- The Auth emulator (firebase-tools 15.18.0) never compares a nonce, so an emulator test proves nothing.

Unproven: that Identity Platform compares it for `google.com`, its encoding (the SDK doesn't say hex), and whether it needs one. A live sign-in
that works shows only that the provider doesn't object. The local check is therefore the control; postBody is extra.

## Rollout
- Forward: new image on the service AND the job, confirm both digests, then apply, then the web app. Web sign-in fails between
  the accounts deploy and the Hosting deploy. An early apply breaks the job but not the API, which ignores the failed disable (api.py:414-415).
- Back, accounts: the old web app first, then the old accounts image.
- Back, job: restore its secret binding and env reference in Terraform first, then the old image.
- Keep `google_secret_manager_secret_iam_member.runtime["accounts"]` at the same address. Moving to `iam_binding` in this apply could
  remove the accounts service's access.

## Key access left to the deletion job
With the binding and env reference gone, `cstDeletion` holds no Secret Manager or API Keys permission (main.tf:69-78). What remains: a
binding added outside Terraform (the member resource doesn't detect it), a project-level role, or T13. Check both live policies.

## Secret version
No default number. Best is a number committed in the `.tf` file, because a `-var` value is not a reviewed change. If it must be a variable:
no default, accept only `^[1-9][0-9]*$`, and let Deepgram's be null unless its key is injected. The owner reads the number `latest` means today.
A different number for the signing key ends sessions in progress.

## State bucket
New buckets normally bind `projectOwner` and `projectEditor` (legacy bucket and object owner) and `projectViewer` (legacy bucket and object reader).
These project roles also reach it: Storage Admin, Object Admin, Object User, Object Viewer, some Firebase and Cloud Build roles, and Google
service agents. The default compute account often has Editor. (From general GCP knowledge, not read live.)

Change order: grant the deployer (the owner's account, not `cst-deploy`) `roles/storage.objectAdmin` on the bucket, confirm `terraform plan`
works, then remove the convenience bindings.

Read-only check, all parts needed:
1. `gcloud storage buckets get-iam-policy gs://casestudy-tech-dev-2e03d0-tfstate --format=json`: only the deployer.
2. `gcloud projects get-ancestors-iam-policy casestudy-tech-dev-2e03d0 --format=json`: run `gcloud iam roles describe` on every role in it. No other
   principal may hold `storage.objects.get`, `storage.buckets.setIamPolicy` or `resourcemanager.projects.setIamPolicy`.
3. `gcloud storage buckets describe` shows uniform access and public access prevention; `gcloud storage managed-folders list` shows none.

Part 1 alone proves nothing about inherited roles. Project Owners can always grant themselves access, and Google service agents may remain:
list them as named exceptions instead of claiming "only".
