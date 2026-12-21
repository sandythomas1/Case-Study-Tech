# Threat model: 120-deploy-hardening

Mode: design-time threat model (security-reviewer, 2026-12-20). Base `origin/dev` 6d147a8. Static
analysis only; nothing live was called. VERIFIED = read in this repo. SUSPECTED = depends on Google
behaviour or live IAM state that must be proven at the owner's apply or with a read-only check.

## Assets
- Runtime identities `cst-accounts`, `cst-deletion`, `cst-session`, `cst-grading`, `cst-gateway`, and
  what they can reach: Firebase Auth users (disable and delete), Firestore access records and deletion
  markers, the Identity Platform API key secret, the session signing key, the Deepgram key, and Gemini spend.
- The `accounts` and `practice` Artifact Registry repos, and the images Cloud Run trusts from them.
- The API Gateway `accounts` config, the only public front door to the private services.
- Invoker-private Cloud Run services (`accounts`, `session`, `grading`) and the `account-deletion` job.

## Trust boundaries and entry points
1. GitHub `deploy.yml` on a first-attempt push to `staging`, then WIF, then `cst-deploy`. **Every step
   in the `development` job** can mint the OIDC token (`id-token: write` is job-wide) and pass the provider
   condition. Any code or action in that job therefore holds `cst-deploy`.
2. `cst-deploy` to the Cloud Run Admin API (`run.services.update`, `run.jobs.update`), Artifact Registry
   (writer on `accounts` and `practice`), API Gateway, and `actAs` on the five runtime identities.
3. Other repo writers: `cst-build` (writer on both repos, used by owner-run Cloud Build), owners, and
   possibly the default compute or Cloud Build accounts.
4. The project Binary Authorization policy and the project constraints, which only owners can change.

## Attacker model
A (main case): malicious or compromised code runs in the `development` job, through a bad merge to
`staging` or a hijacked pinned action or scanner. B: another identity that can write to an allowed repo.
C: an honest mistake by an agent or operator (a wrong flag or a wrong pattern).

## Threats (STRIDE, ranked by likelihood × impact)

### T1 HIGH (Tampering/EoP) [SUSPECTED, refusal is plausible]: if the constraint is refused, `run.services.update` can turn Binary Authorization off
`gcloud run services update --clear-binary-authorization` (also `jobs update`) changes only the
service spec, which is covered by `run.services.update`/`run.jobs.update` in `cstDeploy`
(infra/ci-deploy/main.tf:111-119, VERIFIED). Without `run.allowedBinaryAuthorizationPolicies` in
force, attacker A drops `use_default` and rolls any public image. R2 then guards only against mistakes
(attacker C), not against a misused deploy identity.
**Mitigations:** (a) Apply in this order: policy, then `use_default` on all three services and the
job, then the constraint. Read the constraint back with `gcloud org-policies describe`, or
`resource-manager org-policies`, at project level. If it is refused, say on #120 that AC2 is a
mistake guard only and get the owner to accept that residual. (b) Keep `binary_authorization` out
of every `ignore_changes`, so the next plan shows a cleared setting as drift. (c) Add a log-based
alert: Cloud Run Admin Activity `ReplaceService`/`ReplaceJob` where
`binaryAuthorization.useDefault` is absent, or the principal isn't the owner. (d) Add a deploy
invariant test that bans `--clear-binary-authorization`, `--no-binary-authorization`,
`--binary-authorization=`, `--breakglass`, `--no-invoker-iam-check` and `--allow-unauthenticated`.

### T2 HIGH (EoP), residual that #120 doesn't close [VERIFIED]: the allow-list admits by location, not by who built the image
`cst-deploy` is `roles/artifactregistry.writer` on both allowed repos (ci-deploy/main.tf:136-153).
Attacker A can `docker pull` any external image, push it to `accounts/anything:new-tag`, and roll it.
Binary Authorization admits it. Immutable tags don't help, because a new tag is always allowed. So
"rolls only this project's images" is true but doesn't stop a misused deploy identity from running
code as any of the five runtime accounts. That covers user deletion, the API-key secret, the signing
key and Gemini spend. `run.services.update` can also change env vars directly, for example
`CST_ADMIN_UID` to make an attacker's UID the admin, or `CST_ALLOWED_ORIGINS`, as well as secret
references, ingress and scaling. The `--set-env-vars` invariant test only checks the workflow text,
not the identity.
**Mitigations:** Word AC2 and the PR honestly: "refuses images from outside this project's repos",
not "refuses a bad deploy". Record the owner's acceptance on #120. Follow-up Issue for the real fix:
an attestation rule (`REQUIRE_ATTESTATION`) whose attestor key `cst-deploy` can't use. For example,
build and sign in a separate identity or job, and give the rolling identity no repo write. Until
then, the T1(c) audit alert is the detective control.

### T3 MEDIUM (Tampering) [SUSPECTED]: breakglass bypasses enforcement even with the constraint
Cloud Run accepts a breakglass justification on deploy or update, and admits a violating image with
an audit entry. The built-in constraint pins *which policy* applies, not breakglass. Blocking
breakglass would need a custom constraint, and custom constraints need an Organization.
**Mitigations:** T1(d) bans `--breakglass` in the workflow. Add a log-based alert on Binary
Authorization breakglass events (Cloud Run audit entries that carry a breakglass justification).
List breakglass as a residual risk on #120.

### T4 MEDIUM (EoP/Info disclosure) [SUSPECTED]: gateway config as a way to make a service public
`apigateway.apiconfigs.create` plus `gateways.update` plus `actAs` on `cst-session` (R4) lets attacker A
publish a config whose `backend-auth-service-account` is `cst-session`, with an unauthenticated route
to `grading`. Grading's IAM and AG-7 check both accept `cst-session` tokens, so the grader becomes
public (Gemini spend, and score writes if `score_records_enabled`). Routes to `accounts`/`session`
without JWT are blunted by the backends' own token check. This gets around AC3's intent without
`setIamPolicy`. IAM Deny policies need an org-level admin role, so they're unavailable here.
**Mitigations:** Name this in AC3 as a residual risk. Add a log-based alert on
`apigateway.apiconfigs.create` whose `gatewayServiceAccount` isn't `cst-gateway`. Follow-up: grading
also requires a value only the session service holds (for example an HMAC with the signing key).

### T5 MEDIUM (Tampering) [VERIFIED path, SUSPECTED extra writers]: a pre-pushed `src-<hash>` tag is reused without build or scan, and immutable tags make it permanent
`publish_image` (deploy.yml:70-88) reuses any existing tag. The tree hash is public as soon as a PR
exists. Any writer can push it first: `cst-build` (accounts/main.tf:107-112,
session-grading/main.tf:335-340), owners, and possibly the default compute or Cloud Build accounts,
which may still hold Editor because no Organization policy stops the automatic grant. With
`immutable_tags`, CI can no longer overwrite that tag.
**Mitigations:** (a) Trivy scans the **final digest**, whether built or reused (see T6). (b) Remove
`cst-build`'s writer on `practice` now, since CI is the only builder (the #171 S3 follow-up). Grant it
on `accounts` only for bootstrap, or record it as a residual. (c) The owner runs a read-only check of
`gcloud projects get-iam-policy` for `roles/editor` on `*-compute@` or `@cloudbuild` accounts and
removes it.

### T6 MEDIUM (Supply chain/EoP) [VERIFIED placement risk]: Trivy runs third-party code in a job that can become `cst-deploy`
Any step in `development` can request the OIDC token, before or after `auth`. A hijacked scanner
action (scanner actions have had their tags hijacked before) would get `cst-deploy`. Today build and
push are one function (deploy.yml:75-78), so "scan before push" also needs that function split.
**Mitigations:** (a) Preferred: a separate `scan` job with `permissions: contents: read` and no
`id-token`. It builds the accounts image, scans it, and hands over `docker save` output as an
artifact. `development` `needs: scan`, loads the image, checks the image ID, then pushes. Second
choice: install the Trivy **binary** at a pinned version with a sha256 check, and run it before
`auth`. Never use `aquasecurity/trivy-action@<tag>`; pin any action by full SHA. (b) Flags:
`--scanners vuln,secret --pkg-types os,library --severity HIGH,CRITICAL --ignore-unfixed --exit-code 1`.
Without `--ignore-unfixed`, unfixed Debian HIGH findings in `python:3.12-slim` block every deploy.
(c) Use a pinned DB source (for example `mirror.gcr.io/aquasec/trivy-db`) to avoid ghcr rate-limit
flakes. Fail closed if the DB can't be downloaded. (d) Every exception goes in a `.trivyignore` that
the owner reviews, with an expiry for each CVE. (e) Scan the reused-digest path too (T5a).

### T7 MEDIUM (DoS/breakage) [SUSPECTED]: ALWAYS_DENY breaks the apply or a rollback
Setting `use_default` on a service or job makes a **new revision with the live image**. If any live
image or reference form doesn't match, the apply fails partway. Risks: `hello` still on a service; a
pattern that doesn't match the `@sha256:` form that Cloud Run stores; job executions run by the
Scheduler, if they are re-checked; and rollback to an old revision whose image is outside the list.
Firebase Hosting has no Cloud Run rewrites or Functions (VERIFIED), so none of those get denied.
**Mitigations:** Before applying, list the live image of all three services, the job and every
revision kept for rollback. Use `enforcementMode = ENFORCED_BLOCK_AND_AUDIT_LOG`, not dry-run.
Enable `binaryauthorization.googleapis.com` in Terraform. Prove AC2 two ways: one refused deploy of an
outside image, and one admitted roll by digest.

### T8 MEDIUM (Spoofing) [design rule]: allow-list glob scope
**Mitigations, all required:** the project segment is the literal `casestudy-tech-dev-2e03d0`, never
`*`, and never the shared `var.project_id`, because a production project ID must not admit dev
images. Use exactly `us-central1-docker.pkg.dev/casestudy-tech-dev-2e03d0/accounts/**` and `.../practice/**`,
with the trailing `/`, so a repo named `accounts-x` doesn't match. **Never** use `<project>/**`: it
would admit any later remote or virtual repo that proxies Docker Hub, and `gcf-artifacts`. Give
`us-docker.pkg.dev/cloudrun/container/hello` exactly, ideally `@sha256:` digest-exact, and remove it once
T7 shows nothing uses it. It is Google-owned and can't be pushed to, so it's a LOW risk while it is
listed. Add a Terraform text test that asserts these patterns and that no other pattern exists.

### T9 MEDIUM (EoP) [design rule]: contents of the custom gateway role
**Must include only what deploy.yml:236-252 calls:** `apigateway.gateways.get`, `apigateway.gateways.update`,
`apigateway.apiconfigs.get`, `apigateway.apiconfigs.create`, `apigateway.apis.get`, `apigateway.operations.get`.
Add `apigateway.apiconfigs.list` or a `servicemanagement.services.get`-class read only if a real create
fails without it. Record that evidence on #120.
**Must exclude:** every `*.setIamPolicy` (apis, apiconfigs, gateways), every `*.delete` (deleting the
gateway causes an outage, and deleting old configs removes the rollback targets), `apigateway.apis.create/update`,
`apigateway.gateways.create` (a second front door), and `servicemanagement.services.{create,delete,update,setIamPolicy,bind}`.
Also exclude `serviceusage.services.enable/disable` and any `iam.*`. Check each permission's custom-role
support level with `gcloud iam list-testable-permissions` (read-only) before applying. Add an invariant
test so that `cstDeploy` and the gateway role never contain `setIamPolicy`, `.delete` or `.create` except
`apiconfigs.create`.

## LOW (one line each)
- L1 [VERIFIED] The AC3 fallback holds: `cstDeploy` has no `run.services.setIamPolicy` or `run.jobs.setIamPolicy`.
  Keep it that way with the T9 invariant test (also covers `binaryauthorization.policy.update`).
- L2 [VERIFIED] `cst-deploy` has no `cloudbuild.*` permission and no `actAs` on `cst-build`, so it can't run builds as `cst-build`.
- L3 [VERIFIED] Accounts `requirements.txt` is hash-pinned. R5 should keep the tag in the pin
  (`python:3.12-slim@sha256:...`) so Dependabot can track it.
- L4 Dependabot reads config from `main` only (like #110). The `docker` entry takes effect after promotion. Set `target-branch: dev` and the 7-day cooldown.
- L5 With no delete permission, API configs pile up. The owner prunes them before hitting the per-API config quota.
- L6 Session and grading images aren't scanned, and `practice` tags stay mutable (non-goal). Record both as follow-ups.
- L7 R4 residual (accepted): `cst-deploy` can move a service between the five named runtime accounts.
