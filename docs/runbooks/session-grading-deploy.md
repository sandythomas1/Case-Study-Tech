# Session and grading deployment runbook (development)

Deploys the private `session` and `grading` Cloud Run services from `infra/session-grading/` and
adds the session routes to the shared gateway in `infra/accounts/` (#18). A human runs every
`plan`/`apply` and every cloud command below (plan AG-9). Agents never do. The 2026-11-22 first
run of steps 2–4 by an agent was a one-off owner exception that does not carry forward
(`docs/decisions/ag9-one-off-exceptions.md`).

Project `casestudy-tech-dev-2e03d0`, region `us-central1`, synthetic data only (AD-5). Commands run
from the repository root in PowerShell. They set no gcloud defaults.

What this deploys: two private services, seeded with the Cloud Run `hello` placeholder (session
runs the CI-built image after step 3a; grading runs the CI-built image once the S12 change in
step 3 is applied and `gradingImage` is flipped to `"built"`, #204), two service identities and their custom roles, the `practice` image
repository and the `session-state-signing-key` secret. It stores no transcript, audio or session
state.

Encrypted transcript storage (owner decision 2026-11-18; POLICY DAT-1 and ARCHITECTURE §7–§8 as
amended in `docs/decisions/transcript-storage.md`) is a follow-up Issue and is not built here: app-layer
Cloud KMS, where the grader encrypts and the accounts service decrypts.

## Prerequisites

- Terraform 1.9+, gcloud authenticated as a project Owner, Python 3.12 and `curl.exe`.
- `infra/accounts` is applied, so `cst-gateway` and the gateway
  `https://accounts-7tnmor5w.uc.gateway.dev` exist. This module reads `cst-gateway` as a data
  source and fails at plan time without it.
- The private state bucket `gs://casestudy-tech-dev-2e03d0-tfstate` exists (`infra/accounts/README.md` step 1).
- No `.tfvars` file is needed. Every input has a safe default or goes on the command line, and no
  input is a secret.

## 1. Initialize

```powershell
$env:GOOGLE_OAUTH_ACCESS_TOKEN = (gcloud.cmd auth print-access-token --project=casestudy-tech-dev-2e03d0 --quiet) -join ''
$env:GOOGLE_BILLING_PROJECT = "casestudy-tech-dev-2e03d0"; $env:USER_PROJECT_OVERRIDE = "true"
terraform -chdir=infra/session-grading init -backend-config=bucket=casestudy-tech-dev-2e03d0-tfstate -backend-config=prefix=session-grading/development
```

Do not echo the token. The state prefix is separate from `accounts/development`. The second line gives
Terraform a quota project. Without it, the Firebase Rules API refuses your own login with `403
... requires a quota project` (seen on the #68 apply, 2026-12-12), and the apply stops halfway.
Keep both settings in the same window for the plan **and** the apply.

## 2. Bootstrap identities and the empty secret (first time only)

Cloud Run will not start a revision whose secret has no version, so this runs in two stages, as the
accounts module does. Inspect the saved plan before applying it.

Quote every `-out=`, `-target=` and `-var=` argument. Windows PowerShell 5.1 splits an unquoted
`-name=value` at a dot before passing it on (`-out=bootstrap.tfplan` arrives as `-out=bootstrap` and
`.tfplan`), and Terraform stops with "Too many command line arguments".

A targeted plan still needs both image variables (step 3 explains the digest pin). Without them,
Terraform stops at an `Enter a value:` prompt and holds the state lock until that process exits.

```powershell
$hello = "us-docker.pkg.dev/cloudrun/container/hello@" + (gcloud.cmd artifacts docker images describe us-docker.pkg.dev/cloudrun/container/hello:latest --format="value(image_summary.digest)")
terraform -chdir=infra/session-grading plan "-out=bootstrap.tfplan" "-var=session_image=$hello" "-var=grading_image=$hello" `
  "-target=google_project_service.required" "-target=google_service_account.identity" `
  "-target=google_project_iam_custom_role.agent_platform_invoke" "-target=google_project_iam_custom_role.session" `
  "-target=google_project_iam_custom_role.grading" "-target=google_project_iam_member.agent_platform" `
  "-target=google_project_iam_member.runtime" "-target=google_artifact_registry_repository.practice" `
  "-target=google_secret_manager_secret.state_signing" "-target=google_secret_manager_secret_iam_binding.session"
terraform -chdir=infra/session-grading apply bootstrap.tfplan
python infra/session-grading/bootstrap_signing_key.py
```

The script generates a 256-bit key in memory and adds it as a secret version. It prints only the
version number. Run it again only to rotate the key (see Rollback).
It stores the key as base64url text, the only form the #31 session service accepts, so re-run it
once before you first set `inject_state_signing_key=true`; a raw-bytes version from an earlier run stops startup.

Before the session service gets real traffic, set a billing alert (owner decision L2-3 for #31,
"Caps + billing alert (Recommended)"). The instance and concurrency caps bound throughput, and the
alert catches model spend that a scripted client could still run up. In the Cloud console, go to
Billing → Budgets & alerts → Create budget. Scope it to the dev project, set a monthly amount you
accept, and add email alerts at 50%, 90% and 100%. Agents don't create it, because it needs billing
account access.

## 3. Deploy both services

Both image variables have no default and must end in `@sha256:<64 hex>`. Terraform rejects
tags. On a new environment, seed both services with the public placeholder by digest, using this
read-only lookup. Leave `inject_state_signing_key` at its default of `false`, so the signing key
never reaches a third-party image.

```powershell
terraform -chdir=infra/session-grading plan "-out=services.tfplan" "-var=session_image=$hello" "-var=grading_image=$hello"
terraform -chdir=infra/session-grading apply services.tfplan
$sessionUrl = terraform -chdir=infra/session-grading output -raw session_service_url
$gradingUrl = terraform -chdir=infra/session-grading output -raw grading_service_url
```

The image variables seed the first deploy only. Terraform ignores later image changes, because
the deploy workflow owns the running images (#105, `docs/runbooks/ci-deploy.md`).

- **Session (#171):** `sessionImage` in `infra/environments/development.json` is `"built"`. Every
  `staging` deploy builds `services/session` into
  `us-central1-docker.pkg.dev/casestudy-tech-dev-2e03d0/practice/session`, tagged by its source tree.
  It rolls that image only once the service mounts the signing key. Until then it keeps the live
  image and warns. The deploy refuses to roll the placeholder onto a service that mounts the key.
  Step 3a puts the first built image and the key into one revision.
- **Grading (#204):** every `staging` deploy builds `services/grading/Dockerfile` from the
  repository root into `us-central1-docker.pkg.dev/casestudy-tech-dev-2e03d0/practice/grading`.
  It rolls that image (before session) only when `gradingImage` is `"built"`. `gradingImage` was
  flipped to `"built"` only after the S12 apply below and check 10 passed (2026-12-12), so no
  promotion to `staging` could run the real image while `cst-grading` still held Firestore create. Security review S12 (#104) is closed: `cst-grading` loses its project-wide Firestore
  permissions, which could have written deletion markers (owner decision 2026-12-12).

**S12 gate (#204), in this order:**

1. Apply the S12 change. Merging #204 into `staging` before or after this is safe: the image
   is built but grading keeps the placeholder. Use the same `-var` set as 6.1
   (and the live-grading flag, if you already turned it on):

   ```powershell
   $env:GOOGLE_OAUTH_ACCESS_TOKEN = (gcloud.cmd auth print-access-token --project=casestudy-tech-dev-2e03d0 --quiet) -join ''
   $env:GOOGLE_BILLING_PROJECT = "casestudy-tech-dev-2e03d0"; $env:USER_PROJECT_OVERRIDE = "true"
   terraform -chdir=infra/session-grading init -backend-config=bucket=casestudy-tech-dev-2e03d0-tfstate -backend-config=prefix=session-grading/development
   $session = gcloud.cmd run services describe session --region=us-central1 --project=casestudy-tech-dev-2e03d0 --format="value(spec.template.spec.containers[0].image)"
   $grading = gcloud.cmd run services describe grading --region=us-central1 --project=casestudy-tech-dev-2e03d0 --format="value(spec.template.spec.containers[0].image)"
   terraform -chdir=infra/session-grading plan "-out=s12.tfplan" "-var=session_image=$session" "-var=grading_image=$grading" "-var=inject_state_signing_key=true"
   ```

   Expect **0 to add, 1 to change, 1 to destroy**, once the 6.1 apply is done:
   - destroy `google_project_iam_member.runtime["grading"]` (the `cstGrading` binding on `cst-grading`);
   - change `google_project_iam_custom_role.grading`: `stage` to `DISABLED`, `permissions` down to
     `datastore.databases.get`, new title and description.

   Stop if anything else changes, above all `google_project_iam_member.runtime["session"]`. Then
   `terraform -chdir=infra/session-grading apply s12.tfplan`, and rerun check 10 in section 5:
   `cst-grading` must list only `cstAgentPlatformInvoke`.
2. Only after check 10 passes, set `gradingImage` to `"built"` in
   `infra/environments/development.json` (done in #204 on 2026-12-12), and merge through `dev`
   into `staging`. That deploy rolls the grading image. Its summary lists `grading: healthy` with
   the built `practice/grading@sha256:…` image.
3. Run G5 and G8 (6.2) against the real image.
4. Only then turn live grading on (6.3).

**Hard precondition for any real image or `inject_state_signing_key=true`:** the #72 approval
check is deployed in the accounts service, the session service and the Firestore rules. Without
it, an unapproved account could start sessions. It reached `staging` on 2026-12-04, and the owner
deployed the rules. Stop and ask the owner if a future environment lacks it.

## 3a. First real session image: the image and the key in one revision (one time)

Run this once, after a `staging` deploy whose **Session rollout** summary reads `action=wait`.
Start only when that deploy run has finished and no other `staging` deploy is queued or running
(Actions → Deploy). A deploy rechecks the service before it changes the session image and stops
if it changed, but a quiet pipeline keeps the two from meeting at all.
Rule: never set `inject_state_signing_key=true` while the service runs `hello`, and never roll the
built image without the key. The session service refuses to start without
`CST_STATE_SIGNING_KEY`.

1. Prerequisite: `infra/ci-deploy` is applied with the `practice` writer binding
   (`docs/runbooks/ci-deploy.md` step 1). Without it, the deploy stops at the build, before any
   rollout.
2. The billing alert from step 2 exists (owner decision L2-3 for #31). From here on, real model
   calls run behind the gateway. On 2026-12-03 #20 O1 confirmed "CST Budget Monthly" at $25, with
   alerts at 50%, 90% and 100%.
3. Make sure the key's newest version is base64url text. Step 2 says why: a raw-bytes version from
   an earlier run stops startup. It prints only a version number. If that number differs from the one in the
   `CST_STATE_SIGNING_KEY` block of `infra/session-grading/main.tf`, change it there in a reviewed PR before step 6.

   ```powershell
   python infra/session-grading/bootstrap_signing_key.py
   ```

4. Copy `Built:` from the deploy's **Session rollout** summary, and check that it is this project's
   `practice` image, pinned by digest:

   ```powershell
   $built = "<Built: value from the summary>"
   if ($built -cnotmatch '^us-central1-docker\.pkg\.dev/casestudy-tech-dev-2e03d0/practice/session@sha256:[0-9a-f]{64}$') { throw "not the practice session image" }
   $digest = gcloud.cmd artifacts docker images describe $built --format="value(image_summary.digest)"
   if ($digest -cne $built.Split('@')[1]) { throw "the registry does not hold that digest" }
   ```

5. Roll the image and the key together. This creates one revision, so the key never meets `hello`.
   Use the version number that step 3 printed, not `latest`:

   ```powershell
   gcloud.cmd run services update session --image=$built --update-secrets=CST_STATE_SIGNING_KEY=session-state-signing-key:VERSION_FROM_STEP_3 --region=us-central1 --project=casestudy-tech-dev-2e03d0
   ```

   If the revision fails to start, Cloud Run keeps serving the previous one. Read its logs for
   the reason (they never contain the key), then fix and rerun.
6. Hand the key back to Terraform. From now on, every plan in this module passes
   `-var=inject_state_signing_key=true` and the live image:

   ```powershell
   $session = gcloud.cmd run services describe session --region=us-central1 --project=casestudy-tech-dev-2e03d0 --format="value(spec.template.spec.containers[0].image)"
   terraform -chdir=infra/session-grading plan "-out=key.tfplan" "-var=session_image=$session" "-var=grading_image=$hello" "-var=inject_state_signing_key=true"
   ```

   Expect no change that removes `CST_STATE_SIGNING_KEY` or touches the image. An update that only
   reorders env entries is fine. If the plan shows anything else on `session`, stop. Then
   `terraform -chdir=infra/session-grading apply key.tfplan`.
7. Prove it (#171 AC3). Rerun the checks in section 5, "Verify private access". Then, with a synthetic approved account and a
   synthetic unapproved one (AD-5), start a session through the gateway. Expect `200` for the
   approved one and the #72 refusal for the unapproved one. Paste status codes only, on #171.

**Don't** run a plan without `-var=inject_state_signing_key=true` after step 6. It would remove
the key, and the next revision would not start.

## 4. Add the session routes to the gateway

The first CI deploy adds them (`docs/runbooks/ci-deploy.md`). It renders
`infra/gateway.yaml.template` with the live `session` URL and rolls a new gateway config. Terraform
no longer can: its gateway config is the bootstrap config, and it ignores template changes (#105).
So apply `infra/ci-deploy`, create the GitHub environments, and merge into `staging`. A new gateway
config can take several minutes to serve; the deploy's health check waits for it.

## 5. Verify private access

Never paste a token into a command line, a log or an Issue. Each check prints only a status code.

```powershell
$gw = "https://accounts-7tnmor5w.uc.gateway.dev"
function Get-Status($uri, $method = "GET", $headers = @()) {
  curl.exe -s -o NUL -w "%{http_code}" -X $method @headers $uri
}
```

| # | Check | Command | Expect |
|---|---|---|---|
| 1 | Session refuses unauthenticated callers | `Get-Status "$sessionUrl/health"` | 403 |
| 2 | Grading refuses unauthenticated callers | `Get-Status "$gradingUrl/health"` | 403 |
| 3 | The gateway reaches session | `Get-Status "$gw/v1/sessions/health"` | 200 |
| 4 | Protected session routes need a Firebase JWT | `Get-Status "$gw/v1/sessions/end" "POST" @("-H","Content-Type: application/json","--data","{}")` and `Get-Status "$gw/v1/sessions/turns" "POST" @("-H","Content-Type: application/json","--data","{}","-H","Authorization: Bearer invalid")` | 401, 401. A POST with no body gets 411 from Google's front end before the JWT check runs. |
| 5 | The gateway has no route to grading | `Get-Status "$gw/v1/grading/health"` | 404 |
| 6 | Grading's only invoker is the session identity | `gcloud.cmd run services get-iam-policy grading --region=us-central1 --project=casestudy-tech-dev-2e03d0` | one `roles/run.invoker` binding, member `cst-session@...` only |
| 7 | Session's only invoker is the gateway identity | `gcloud.cmd run services get-iam-policy session --region=us-central1 --project=casestudy-tech-dev-2e03d0` | one `roles/run.invoker` binding, member `cst-gateway@...` only |
| 8 | The gateway holds no project role that could invoke grading | `gcloud.cmd projects get-iam-policy casestudy-tech-dev-2e03d0 --flatten="bindings[].members" --filter="bindings.members:cst-gateway@" --format="value(bindings.role)"` | empty |
| 9 | Grading is healthy | `$t = gcloud.cmd auth print-identity-token; Get-Status "$gradingUrl/health" "GET" @("-H","Authorization: Bearer $t"); Remove-Variable t` | 200 (project Owner includes `run.routes.invoke`) |
| 10 | Runtime roles are the custom ones | `gcloud.cmd projects get-iam-policy casestudy-tech-dev-2e03d0 --flatten="bindings[].members" --filter="bindings.members:(cst-session@ OR cst-grading@)" --format="table(bindings.role,bindings.members)"` | `cst-session`: only `cstSessionIdentity`, `cstAgentPlatformInvoke`, `cstSpeechRecognize` (#20) and, after step 6, `cstGradingRecordCreate` (#68, conditional). `cst-grading`: only `cstAgentPlatformInvoke`, and `cstScoreRecordWrite` only if `score_records_enabled` is true (#40, off until #47); never `cstGrading` (#204, S12). No Owner, Editor or Viewer |
| 11 | Only the session identity reads the signing key | `gcloud.cmd secrets get-iam-policy session-state-signing-key --project=casestudy-tech-dev-2e03d0` | `secretAccessor` for `cst-session@...` only |

Checks 6 to 8 together prove that the session identity can reach grading and the gateway cannot.
Two runtime proofs wait for real code. A session-to-grading call needs the session image that ships
the grader client (#66 and Phase 5), and you exercise it with a synthetic end-session request. The
placeholder cannot make that call. Checks 3 and 9 hit the placeholder too, so rerun all eleven
checks after the first real image deploy. That rerun covers #18's health-through-gateway criterion
for session. Grading has no gateway route by design (AD-3), so check 9 is its health check.

Finish with a full `terraform plan` in both modules. Each must report no changes.

## 6. Live grading: the grading record store and the R10 modes (#68)

#68 adds the `grading-records` database (Native, `us-central1`, delete protection on, PITR off), a
TTL policy on `claims.expires_at`, the deny-all `infra/grading-records.rules` released to that
database, the `cstGradingRecordCreate` role (`datastore.entities.create` only) bound to `cst-session`
with an IAM condition on that database, and new env: `CST_GRADING_AUDIENCE`, `CST_SESSION_INVOKER`
and `CST_SESSION_INVOKER_ID` on grading, and the live-grading trio on session behind
`live_grading_enabled` (default `false`). A claim is `claims/{session_id}` with `created_at` and
`expires_at` only.

### 6.1 Apply order

Apply this before turning live grading on (6.3). It is safe before or after a `staging` deploy rolls
a session image that contains #68. The #68 session's switch is `CST_GRADING_RECORDS_DATABASE`: without
it, the session ignores the `CST_GRADING_URL` that earlier Terraform set unconditionally and keeps
today's behaviour. This apply removes `CST_GRADING_URL` while the flag is off. Today's session image
never reads it, so nothing changes for students.

```powershell
$env:GOOGLE_OAUTH_ACCESS_TOKEN = (gcloud.cmd auth print-access-token --project=casestudy-tech-dev-2e03d0 --quiet) -join ''
$env:GOOGLE_BILLING_PROJECT = "casestudy-tech-dev-2e03d0"; $env:USER_PROJECT_OVERRIDE = "true"
terraform -chdir=infra/session-grading init -backend-config=bucket=casestudy-tech-dev-2e03d0-tfstate -backend-config=prefix=session-grading/development
$hello = "us-docker.pkg.dev/cloudrun/container/hello@" + (gcloud.cmd artifacts docker images describe us-docker.pkg.dev/cloudrun/container/hello:latest --format="value(image_summary.digest)")
$session = gcloud.cmd run services describe session --region=us-central1 --project=casestudy-tech-dev-2e03d0 --format="value(spec.template.spec.containers[0].image)"
terraform -chdir=infra/session-grading plan "-out=grading-records.tfplan" "-var=session_image=$session" "-var=grading_image=$hello" "-var=inject_state_signing_key=true"
```

Read the plan before applying. Expect **7 to add, 2 to change, 0 to destroy**:

- add `google_project_service.required["firebaserules.googleapis.com"]` (already on, since the
  Firebase CLI deploys the `(default)` rules), `google_firestore_database.grading_records`,
  `google_firestore_field.grading_record_ttl`, `google_firebaserules_ruleset.grading_records`,
  `google_firebaserules_release.grading_records`, `google_project_iam_custom_role.grading_record_create`
  and `google_project_iam_member.grading_record_create` (with a `condition` block);
- change `session`: only `CST_GRADING_URL` removed (env reordering is fine); `CST_STATE_SIGNING_KEY`
  and the image untouched;
- change `grading`: only the three new env entries added, and `custom_audiences` set to
  `https://grading-<project number>.us-central1.run.app`.

Stop if anything is destroyed or replaced, or if the plan prints the warning
`check "grading_url_is_served"`: then Cloud Run does not serve
`https://grading-<project number>.us-central1.run.app`, and the audience both sides use is wrong.

```powershell
terraform -chdir=infra/session-grading apply grading-records.tfplan
$aud = terraform -chdir=infra/session-grading output -raw grading_audience
```

From now on every plan in this module passes the same `-var` set (and, after 6.3, the flag), as step
3a step 6 already requires for the signing key.

### 6.2 Live checks

Each prints only a status code or a setting, never a token or document content. Rerun section 5
too (check 10 now lists `cstGradingRecordCreate`).

| # | Check | Command | Expect |
|---|---|---|---|
| G1 | The database is separate and protected | `gcloud.cmd firestore databases describe --database=grading-records --project=casestudy-tech-dev-2e03d0 --format="value(locationId,type,deleteProtectionState,pointInTimeRecoveryEnablement)"` | `us-central1  FIRESTORE_NATIVE  DELETE_PROTECTION_ENABLED  POINT_IN_TIME_RECOVERY_DISABLED` |
| G2 | The TTL policy is active | `gcloud.cmd firestore fields ttls list --database=grading-records --project=casestudy-tech-dev-2e03d0` | `claims` / `expires_at` with state `ACTIVE` (`CREATING` for a few minutes after apply; rerun) |
| G3 | The deny-all rules are released to the database | `$t = (gcloud.cmd auth print-access-token) -join ''; curl.exe -s -o NUL -w "%{http_code}" -H "Authorization: Bearer $t" -H "x-goog-user-project: casestudy-tech-dev-2e03d0" "https://firebaserules.googleapis.com/v1/projects/casestudy-tech-dev-2e03d0/releases/cloud.firestore/grading-records"; Remove-Variable t` (an encoded `%2F` returns 400) | 200 |
| G4 | The record role is conditional on that database | `gcloud.cmd projects get-iam-policy casestudy-tech-dev-2e03d0 --flatten="bindings[].members" --filter="bindings.members:cst-session@ AND bindings.role:cstGradingRecordCreate" --format="value(bindings.condition.expression)"` | `resource.name == "projects/casestudy-tech-dev-2e03d0/databases/grading-records"` |
| G5 | Grading refuses a caller that is not the session identity | see the block below | 403 |
| G6 | `cst-session` cannot create in `(default)` | see the block below | 403 (`PERMISSION_DENIED`) |
| G7 | `cst-session` can create in `grading-records` once, can read the claim, and cannot update or delete it | see the block below | 200, then 409, then GET 200, then 403, 403 |
| G8 | The session identity's token passes both Cloud Run IAM and the AG-7 caller check | see the block after G7; run it after the grading image is live and **before** 6.3 | 422 `handoff_rejected` |
| G9 | The real model's response still grades into a written report | from `services/grading`: `uv run python tools/live_check.py --project casestudy-tech-dev-2e03d0`. Run it before every promotion that changes grading code or the model, and before 6.3 | `PASS` for `routine_intake` and `resistant_client`, then `G9 passed.` |
| G10 | Only if `score_records_enabled` is true (#40): the score role is conditional on `(default)` | `gcloud.cmd projects get-iam-policy casestudy-tech-dev-2e03d0 --flatten="bindings[].members" --filter="bindings.members:cst-grading@ AND bindings.role:cstScoreRecordWrite" --format="value(bindings.condition.expression)"` | Empty while the flag is false. When true: `resource.name == "projects/casestudy-tech-dev-2e03d0/databases/(default)"` |

The GET in G7 succeeds by design: `cstSessionIdentity` grants `datastore.entities.get` project-wide
(Firestore IAM cannot be scoped to a collection), and the session's code reads only
`account_deletions/{uid}` and the access record.

G5 to G8 act as the service identities, so you need `roles/iam.serviceAccountTokenCreator` on
`cst-session` and `cst-grading` (the #20 live speech test already impersonated `cst-session`).
Project Owner does not include it. If you grant it for this, remove it afterwards.

```powershell
$p = "casestudy-tech-dev-2e03d0"
$gradingUrl = terraform -chdir=infra/session-grading output -raw grading_service_url
# G5: cst-grading holds no invoker binding on grading, so Cloud Run rejects it with the right audience.
$t = (gcloud.cmd auth print-identity-token --impersonate-service-account="cst-grading@$p.iam.gserviceaccount.com" --audiences=$aud --include-email) -join ''
curl.exe -s -o NUL -w "%{http_code}`n" -X POST -H "Authorization: Bearer $t" -H "Content-Type: application/json" --data-binary "{}" "$gradingUrl/v1/grade"
Remove-Variable t

# G6 and G7: Firestore REST as cst-session. The probe body holds only an expiry 10 minutes out.
$t = (gcloud.cmd auth print-access-token --impersonate-service-account="cst-session@$p.iam.gserviceaccount.com") -join ''
$fs = "https://firestore.googleapis.com/v1/projects/$p/databases"
$id = "iam-probe-" + [guid]::NewGuid().ToString("N")
$body = Join-Path $env:TEMP "cst-probe.json"
$exp = (Get-Date).ToUniversalTime().AddMinutes(10).ToString("yyyy-MM-ddTHH:mm:ssZ")
[IO.File]::WriteAllText($body, '{"fields":{"expires_at":{"timestampValue":"' + $exp + '"}}}')
function Get-FsStatus($method, $uri) { curl.exe -s -o NUL -w "%{http_code}`n" -X $method -H "Authorization: Bearer $t" -H "Content-Type: application/json" --data-binary "@$body" $uri }
Get-FsStatus POST "$fs/(default)/documents/iam_probe?documentId=$id"          # G6: 403
Get-FsStatus POST "$fs/grading-records/documents/claims?documentId=$id"       # G7: 200
Get-FsStatus POST "$fs/grading-records/documents/claims?documentId=$id"       # G7: 409, create never overwrites
curl.exe -s -o NUL -w "%{http_code}`n" -H "Authorization: Bearer $t" "$fs/grading-records/documents/claims/$id"   # G7: 200, project-wide get (expected)
Get-FsStatus PATCH "$fs/grading-records/documents/claims/$id"                 # G7: 403, no update
curl.exe -s -o NUL -w "%{http_code}`n" -X DELETE -H "Authorization: Bearer $t" "$fs/grading-records/documents/claims/$id"   # G7: 403, no delete
Remove-Variable t; Remove-Item $body
```

**Stop the line** if G6 returns 200: `cst-session` could forge access records, deletion markers or
scores. Delete `iam_probe/<id>` from `(default)` in the console, leave `live_grading_enabled` off,
and tell the Lead. If G7's first call returns 403, the condition does not match how Firestore names
the database. Leave live grading off and report it; do not widen the binding. The probe claim
expires 10 minutes out, and the TTL policy deletes it, usually within 24 hours of that.

G8 is the positive half of G5. Run it once the reviewed grading image is live (#204: the first
`staging` deploy after the `gradingImage` flip in step 3) and before you turn live grading on in 6.3. Rerun
G5 then too, so both halves run against the real image. It sends the session identity's ID token the way
the session does: in `X-Serverless-Authorization`, which Cloud Run IAM checks, and in
`Authorization`, which grading verifies itself. The empty body passes both checks and is then
rejected as a handoff, so no grading runs and no model is called.

```powershell
# G8: cst-session, audience = grading's deterministic URL, both headers.
$t = (gcloud.cmd auth print-identity-token --impersonate-service-account="cst-session@$p.iam.gserviceaccount.com" --audiences=$aud --include-email) -join ''
curl.exe -s -w "`n%{http_code}`n" -X POST -H "X-Serverless-Authorization: Bearer $t" -H "Authorization: Bearer $t" -H "Content-Type: application/json" --data-binary "{}" "$gradingUrl/v1/grade"
Remove-Variable t
```

Expect `422` with the fixed error code `handoff_rejected`: Cloud Run IAM and the AG-7 caller check
both passed. The response body holds only that code, never a token. A `401` means the token was
mangled on the way or the audience is wrong; a `403` means Cloud Run or the caller check refused
the session identity. In either case stop, do not turn live grading on, and report the code to the
Lead.

After the grading image is live (6.3), add the app-level half of G5. Your own identity token passes
Cloud Run IAM (Owner holds `run.routes.invoke`) but is not the session identity and has the wrong
audience, so the AG-7 check must refuse it:

```powershell
$t = gcloud.cmd auth print-identity-token; curl.exe -s -o NUL -w "%{http_code}`n" -X POST -H "Authorization: Bearer $t" -H "Content-Type: application/json" --data-binary "{}" "$gradingUrl/v1/grade"; Remove-Variable t
```

Expect 401 or 403, never 200 or 422.

G9 is the only check that calls the model. Every unit test uses a synthetic grader, and G1 to G8
prove identity and permissions, so none of them would notice the model changing the shape of its
answer (#213: a `thoughtSignature` field made every live grade fail as "We couldn't prepare your
feedback"). G9 runs the grading code in your checkout locally, with your own login, on the
repository's synthetic handoff fixtures. It stores nothing and prints each report's state beside the
service's content-free log lines, never feedback text. Any
`FAIL` (`failed` or an unknown state) means the image would fail every session: don't promote it,
and leave live grading as it is.

### 6.3 R10 modes

| Mode | How | Session behaviour |
|---|---|---|
| Not configured (today, default) | Plans omit `live_grading_enabled` (it defaults to `false`) | `CST_GRADING_RECORDS_DATABASE` is not set (any `CST_GRADING_URL` is ignored). End keeps "feedback not available yet"; no claim is written. Startup logs `live_grading_disabled` |
| Live | `"-var=live_grading_enabled=true"` on the plan, with `inject_state_signing_key=true` and `grading_image` set to the live grading image | All three are set together. End claims the session in `grading-records`, then grades. Startup logs `live_grading_enabled` |
| Partial (never) | `CST_GRADING_RECORDS_DATABASE` set by hand without a matching `CST_GRADING_URL` and `CST_GRADING_AUDIENCE` | The #68 session refuses to start; Cloud Run keeps serving the previous revision. Undo the hand change |

Stay in "not configured" until a `staging` deploy has built and rolled the reviewed grading image
(#204, after the S12 apply and the `gradingImage` flip in step 3) and the #68 session image is live. Terraform refuses `live_grading_enabled=true` while `grading_image` is the
placeholder or the signing key is off. G8 (6.2) must have returned 422 first.

**Switch on only when no practice session has started in the previous 12 minutes** (POLICY, #68
N2). With live grading off, a conduct ending writes no claim, so a session that began before the
switch could still be ended and graded afterwards from replayed pre-conduct state. After 12
minutes, no session started before the switch can still be ended. Check Cloud Run's request log for the session service
(no `POST /v1/sessions` in that window: that is the start route) or plan the switch when nobody is practising. The
same rule applies when turning it back on after a rollback. To go live:

```powershell
$grading = gcloud.cmd run services describe grading --region=us-central1 --project=casestudy-tech-dev-2e03d0 --format="value(spec.template.spec.containers[0].image)"
terraform -chdir=infra/session-grading plan "-out=live-grading.tfplan" "-var=session_image=$session" "-var=grading_image=$grading" "-var=inject_state_signing_key=true" "-var=live_grading_enabled=true"
```

Expect one change, on `session`, adding the three env entries and nothing else. Apply it, then
run one synthetic End session through the gateway (AD-5) and check that a second End with the same
state returns `already_ended`. After that, every plan passes `"-var=live_grading_enabled=true"`; a
plan without it turns live grading off again, which is also the way back (the database stays).

## 7. Prompted or tuned persona (#296)

Owner only, and only after the decision in #297. Today no tuned model exists, so Terraform refuses `tuned`.

| Persona | How | Startup logs |
|---|---|---|
| Prompted (default) | Plans omit `persona_backend` | `persona_backend_prompted` |
| Tuned | `local.agent_platform.tuned_persona_endpoint` holds the endpoint number, in a reviewed PR, and the plan has `"-var=persona_backend=tuned"` | `persona_backend_tuned` |
| By hand (never) | The two settings changed on Cloud Run, past the pin | `persona_backend_tuned` with an empty pin means someone did this. Undo it |

**Before switching on,** all of these:

- The owner has approved the exact endpoint number on #297, and it is the one in the pin.
- `agent_platform_governance.py check` passes for that endpoint. Stop on any `FAIL`: an endpoint with request logging on
  would save every conversation. Today the script can't check an endpoint; #297 adds it.
- The live session image includes #296. An older image ignores both settings and runs the prompted persona.
- No crisis scenario is released. The service refuses to start with both, because the crisis client stays untuned.

**Switch on.** Make the full plan with the live values (6.3) and add `"-var=persona_backend=tuned"`. Expect one change, on
`session`, adding `CST_PERSONA_BACKEND` and `CST_PERSONA_TUNED_ENDPOINT` and nothing else. Apply it and check that the new
revision logged `persona_backend_tuned`. Then hold one made-up session in each released scenario. That also shows that the
number is right: a wrong one starts, and every turn then fails with `persona_unavailable`.

After that, every plan passes `"-var=persona_backend=tuned"`, including those in
[the accounts runbook](accounts-iam-rollout.md). A plan without it brings back the prompted persona.

**Switch back.** Make the same full plan without `persona_backend`. Keep the other live flags: without them the plan also
removes the signing key and live grading. Expect two settings removed from `session` and nothing else, then apply it.
That is the whole rollback, with no code change or new image. Sessions already running carry on, because the signed state
doesn't name a persona.

If the new revision doesn't start, the setting was refused. Cloud Run keeps serving the old revision, and the error names
the setting.

## Rollback

- **Tuned persona (#296):** the full live plan without `persona_backend`, as in section 7 "Switch back".
- **Gateway routes or a bad image:** follow [the CI deploy runbook](ci-deploy.md#rollback).
  Terraform no longer changes the running image or the served gateway config. Rerun the checks
  afterwards.
- **Signing key:** rotation invalidates every signed state in flight. Those sessions take the
  lost-content path (ARCHITECTURE flow 8). To rotate, run `bootstrap_signing_key.py`, note the new
  number with `gcloud.cmd secrets versions list session-state-signing-key --project=casestudy-tech-dev-2e03d0`,
  change it in the `CST_STATE_SIGNING_KEY` block of `infra/session-grading/main.tf` in a reviewed PR
  (#104), then plan and apply with the live values. A new version changes nothing until then, and a
  deploy will not do it, because it rolls only a changed image. Check that the serving revision names the
  new number, as in [the key rotation runbook](key-rotation.md), and disable the old version once the
  longest session time limit has passed.
- **Removing the services:** both services have `deletion_protection = true`. Set it to false in a
  reviewed change and apply that first, then destroy. A deleted custom role ID can't be reused for
  weeks, so leave the roles in place unless they are truly retired.
- **Live grading (#68):** plan without `live_grading_enabled` (6.3) to return to "not configured".
  Leave `grading-records` in place: it has delete protection and `prevent_destroy`, and its claims
  expire on their own. Never widen `cstGradingRecordCreate` or drop its condition to fix a failure.
  Turning it back on follows 6.3, including the rule that no practice session started in the
  previous 12 minutes: while it was off, conduct endings wrote no claim.
- Never make Cloud Run public, or add the gateway as a grading invoker, to work around an access
  failure.
