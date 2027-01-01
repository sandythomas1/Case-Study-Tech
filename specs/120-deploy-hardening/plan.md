# Plan: 120-deploy-hardening (PR 1: infra + accounts Dockerfile)

Spec: `spec.md` (R1–R6 here; R7 `.github/` and R8 `.claude/settings.json` are separate owner-review PRs).
Threat model: `threat-model.md`.

## Deployment Target

GCP, development project `casestudy-tech-dev-2e03d0`, `us-central1`, no Organization parent
(resolved from the project `CLAUDE.md`, `infra/*/versions.tf` `hashicorp/google` and the #120 owner
decisions). Terraform, GCS backend `casestudy-tech-dev-2e03d0-tfstate`. Only the owner applies
(POLICY AGT-6). Production (#77) copies this with its own literal project ID in the allow-list.

## Changes

| Req | File | Change |
|---|---|---|
| R1 | `infra/ci-deploy/main.tf` | `roles/apigateway.admin` binding replaced by custom role `cstDeployGateway`, bound to `cst-deploy` at project level |
| R2 | `infra/accounts/main.tf` | `binaryauthorization.googleapis.com` enabled; `google_binary_authorization_policy.project`; `binary_authorization { use_default = true }` on `accounts` and `account-deletion` |
| R2 | `infra/session-grading/main.tf` | `binary_authorization { use_default = true }` on `grading` and `session` |
| R3 | `infra/org-policy/` (new module, own state) | `orgpolicy.googleapis.com`; `run.allowedBinaryAuthorizationPolicies` = `default`; `run.managed.requireInvokerIam` enforced |
| R4 | `infra/ci-deploy/main.tf` | Unchanged: `serviceAccountUser` per runtime identity only (already true) |
| R5 | `services/accounts/Dockerfile` | `FROM python:3.12-slim@sha256:d348349087e79cfc52b4a3eda389c62ff9cee8f71f01cafb9e0f4e3e7eb70c14` (multi-arch index, 3.12.16-slim-trixie, read 2026-12-20 from Docker Hub with `docker buildx imagetools inspect` and the registry API; both agreed) |
| R6 | `infra/accounts/main.tf` | `docker_config { immutable_tags = true }` on `accounts` (provider sends `dockerConfig` in the update mask: an in-place update, not a replacement) |
| #204 fold-in (owner 2026-12-20) | `infra/session-grading/main.tf` | `immutable_tags` on `practice` (in place); `cst-build`'s writer on `practice` and the `cst-build` data source removed |
| #204 fold-in | `services/session/Dockerfile`, `services/grading/Dockerfile` | Both pinned to the same `python:3.12-slim@sha256:d348…0c14` (both grading stages); grading's `uv==0.12.5` install is now hash-pinned |
| Alerts (owner 2026-12-20, "Accept, with alerts") | `infra/ci-deploy/alerts.tf` | `alert_email` variable (no default), one email channel, 3 log-based metrics + 3 alert policies |
| Tests | `scripts/ci/tests/test_deploy_hardening_invariants.py` | Locks every invariant below; runs in CI's "Synthetic-fixture check" job (`unittest discover -s scripts/ci/tests`) |
| Docs | `docs/runbooks/ci-deploy.md` | Binding table, troubleshooting rows, "Deploy hardening (#120)" apply order, live checks and alert proofs |
| Docs | `docs/runbooks/session-grading-deploy.md`, `infra/session-grading/README.md`, `docs/ARCHITECTURE.md` | Bootstrap `-target` list and prerequisites without `cst-build`; IAM table; deploy-identity note |

## R1: gateway role permissions (to be proven by the owner's apply + staging deploy)

From `deploy.yml`'s gateway step (lines 236–252):

| Permission | Call |
|---|---|
| `apigateway.gateways.get` | `gateways describe`, and the read `gateways update` does first |
| `apigateway.apiconfigs.get` | `api-configs describe` (live config `--view=FULL`, and the existence check) |
| `apigateway.apis.get` | `api-configs create` reads the parent API first |
| `apigateway.apiconfigs.create` | `api-configs create` |
| `apigateway.gateways.update` | `gateways update --api-config` |
| `apigateway.operations.get` | waiting on each long-running operation |

Left out: `apigateway.apiconfigs.list` (deploy.yml never lists; threat model T9), every `*.delete`,
`*.setIamPolicy`, `apis.create/update`, `gateways.create`, and all `servicemanagement.*`. Reason for
no Service Management permission: Google's API Gateway Management Service Agent holds
`servicemanagement.services.create/update` and builds the managed config
([IAM roles](https://cloud.google.com/iam/docs/roles-permissions/apigateway)); the caller needs only
`iam.serviceAccounts.actAs` on the backend identity
([configure-dev-env](https://cloud.google.com/api-gateway/docs/configure-dev-env)), which `act_as`
grants on `cst-gateway`. The old admin role's only Service Management permission was
`servicemanagement.services.get`. **If AC1's deploy is denied a permission, add exactly that one
and record the error on #120.** The owner may first run the read-only
`gcloud iam list-testable-permissions //cloudresourcemanager.googleapis.com/projects/casestudy-tech-dev-2e03d0 --filter="name:apigateway"`
to confirm each is supported in custom roles.

## R2: allow-list

Literal project ID, never `var.project_id` (T8):

- `us-central1-docker.pkg.dev/casestudy-tech-dev-2e03d0/accounts/**`
- `us-central1-docker.pkg.dev/casestudy-tech-dev-2e03d0/practice/**`
- `us-docker.pkg.dev/cloudrun/container/hello@sha256:44bfcbb0d45a7e7354093bf16c66c8c3bc955151b5c7c6f52e1c19f008c4c8f6`
  (today's `hello:latest`, read 2026-12-20). `deploy_config.py` still accepts the placeholder, and the
  bootstrap runbooks read `hello:latest` at plan time. If Google moves `latest`, a new seed with
  that digest is refused until this entry is updated. Remove the entry once preflight shows nothing uses `hello`.

Default rule `ALWAYS_DENY`, `ENFORCED_BLOCK_AND_AUDIT_LOG`. `global_policy_evaluation_mode = DISABLE`:
the system policy only exempts Google's GKE system images, and Cloud Run pulls none. The services have
no sidecars. Firebase Hosting has no Cloud Run rewrites (T7). `binary_authorization` is in no
`ignore_changes`, so a cleared setting shows as drift. The policy lives in `infra/accounts`, the
module that already owns the project's APIs and is applied first.

## R3: constraints

Separate module so a refusal (no Organization) can't block anything else. If refused, AC3 is met by
the cited permission: turning off the invoker IAM check needs `run.services.setIamPolicy`
([Cloud Run access](https://cloud.google.com/run/docs/securing/managing-access)), which `cstDeploy`
lacks; and AC2's Binary Authorization becomes a mistake guard only, because `run.services.update` can
clear it (T1). That residual needs the owner's acceptance on #120.

## R6: reuse logic with immutable tags

`publish_image` describes `repo:src-<tree>` first and reuses the digest if it exists; it builds and
pushes only a tag that doesn't exist, which immutable tags allow. If the describe fails for another
reason (its stderr is swallowed by `|| true`), the push of an existing tag is now refused and the
deploy fails instead of moving the tag. That is the safe direction.

## #204 fold-in

- **`cst-build` writer on `practice` removed.** Checked first: no Cloud Build config builds session
  or grading (only `services/accounts/cloudbuild.yaml` exists, and it pushes to `accounts`); the
  deploy pushes as `cst-deploy` (writer from `infra/ci-deploy`); no bootstrap script pushes to
  `practice`. The only reference was the bootstrap `-target` list in
  `docs/runbooks/session-grading-deploy.md`, now removed. `cst-build` keeps its `accounts` writer
  for the owner's accounts Cloud Build bootstrap (`infra/accounts/README.md` step 5).
- **Grading `uv` hash pin: done cheaply.** The deps stage writes a one-line requirements file with
  the PyPI sha256 of the `uv 0.12.5` manylinux_2_17 x86_64 wheel and both aarch64 wheels, then
  `pip install --require-hashes --only-binary=:all: --no-deps`. No new COPY source, so the grading tag
  manifest in deploy.yml is unchanged. Proven offline with `pip download` for both platforms (each
  resolved and hash-checked). The Docker daemon wasn't running, so no `docker build` was run.

## Alerts (`infra/ci-deploy/alerts.tf`)

All three are **unproven until they fire once or their fields are read from a real entry**
(runbook step 6).

| Alert | Filter basis | Confirmed from docs | Not confirmed |
|---|---|---|---|
| Binary Authorization not kept by `cst-deploy` | Admin Activity; the Cloud Run v1/v2 Create/Replace/Update service and job methods; principal `cst-deploy`; none of the four "kept" paths true | Method names ([Cloud Run audit logging](https://cloud.google.com/run/docs/audit-logging)); v1 annotation `run.googleapis.com/binary-authorization`; v2 `binaryAuthorization.useDefault` | That the audit `request` carries the full service or job under `request.service` / `request.job`. If it doesn't, the alert fires on every deploy (noisy, not silent) |
| Breakglass on Cloud Run | Google's documented System Event query (`cloud_run_revision`, `"breakglass"`) OR an Admin Activity request carrying the v1 annotation or the v2 `breakglassJustification` | The System Event query ([BinAuthz Cloud Run audit logs](https://cloud.google.com/binary-authorization/docs/run/viewing-audit-logs-cloud-run)); both field names | The request paths in the audit entry; whether a job breakglass writes a System Event |
| Gateway config not backed by `cst-gateway` | Admin Activity `CreateApiConfig` (v1, v1beta), excluding only an LRO end entry that isn't also the start; fires when `request.apiConfig.gatewayServiceAccount` or the beta `request.apiConfig.gatewayConfig.backendConfig.googleServiceAccount` is set to anything but `cst-gateway`, or when neither is logged | Method names ([API Gateway audit logging](https://cloud.google.com/api-gateway/docs/audit-logging)); `ApiConfig.gatewayServiceAccount` | The request paths in the audit entry. If neither is logged, the alert fires on every config create (noisy) |

The alert conditions name no `resource.type` (the three metrics span several resource types). If
Monitoring rejects that at apply, add the type per alert; the apply fails loudly, never silently.
The breakglass proof needs a cleanup apply because `--breakglass` leaves the justification on the
service (runbook step 6). That Terraform shows a gcloud breakglass as `breakglass_justification`
drift is expected, but it is also unproven.

## Round 3 fixes (security audit and policy review)

- `infra/org-policy` provider sets `user_project_override = true` and `billing_project`, so the Org
  Policy API's quota and billing go to this project, not to whatever project the user's credentials
  default to. Step 4 now has explicit plan and apply lines, and the owner posts the exact error so a
  no-Organization refusal can be told apart from a setup error.
- `google_project_iam_member.gateway` has `create_before_destroy`, so a later role change never
  leaves the deploy without the gateway grant.
- AC2 identity check runs only as `cst-deploy` by impersonation, under a Token Creator grant with
  an IAM expiry condition and an explicit removal right after. If it unexpectedly succeeds, the
  owner applies `infra/session-grading` at once. Policy Troubleshooter is the read-only alternative.
- AC5 uses a throwaway `immutability-probe:t1` package in each repository, never a live
  `src-<tree>` tag. **Deviation from the brief:** the probe can't be deleted afterwards, because
  Google refuses deleting a tagged image in an immutable repository
  ([Container image versions](https://cloud.google.com/artifact-registry/docs/docker/names)). So
  both probe pushes use images that are already in that repository (two accounts digests; the
  session and grading digests), and no outside image is left behind. The leftover tag points at a
  reviewed image.
- Step 0 lists services and jobs too, and any `hello` or other outside revision is deleted before
  step 1 rather than relying on the pinned digest entry.

## Owner apply order

0. Read-only preflight: list services and jobs (exactly three and one), then the image of every
   revision of `accounts`, `session`, `grading` and the `account-deletion` job (`docs/runbooks/ci-deploy.md`, "Deploy hardening (#120)" step 0). Every
   image must match the allow-list, or step 1 or 2 fails partway.
1. `infra/accounts` (policy, API, `use_default` on accounts + job, immutable tags).
2. `infra/session-grading` (`use_default` on session + grading, immutable tags on `practice`, and
   one destroy: `cst-build`'s `practice` writer).
3. `infra/ci-deploy` with `-var=alert_email=<owner address>` (`cstDeployGateway`; admin role
   removed; channel, 3 metrics, 3 alert policies). Confirm the channel's verification email.
4. `infra/org-policy` (constraints), then read back with
   `gcloud org-policies describe <constraint> --project=casestudy-tech-dev-2e03d0 --effective`.
5. Live checks in the runbook: AC1 staging deploy with a gateway change; AC2 one refused outside
   image (`--no-traffic`), one admitted digest roll (the deploy), one refused `actAs` (`cst-build`);
   AC3 read-back or permission listing; AC5 one refused re-push of an existing `src-<tree>` tag.
6. Alert proofs (runbook step 6): read the deploy's audit entry for alert 1; a no-traffic breakglass
   with the live image plus the cleanup apply for alert 2; a throwaway config backed by
   `cst-deletion`, then deleted, for alert 3.

## Invariants locked by tests

`test_deploy_hardening_invariants.py`: `cstDeployGateway` holds exactly the six permissions; neither
deploy role holds `setIamPolicy`, `.delete`, a `create` other than `apiconfigs.create`, or any
`iam.`/`servicemanagement.`/`serviceusage.`/`binaryauthorization.` permission; no module grants a
predefined `roles/apigateway.*`; exactly the three allow-list patterns, no variables;
`ALWAYS_DENY` + `ENFORCED_BLOCK_AND_AUDIT_LOG`; one policy resource; the API is enabled;
`use_default = true` on the three services and the job, and no other Cloud Run resource exists;
`binary_authorization` never in `ignore_changes`; both constraints; `immutable_tags` on `accounts`;
`python:3.12-slim@sha256:<64 hex>`; `deploy.yml` contains none of `--clear-binary-authorization`,
`--no-binary-authorization`, `--binary-authorization`, `--breakglass`, `--no-invoker-iam-check`,
`--allow-unauthenticated`. Round 2 adds: immutable tags on both repositories; no Artifact Registry
IAM binding and no `cst-build` in `infra/session-grading`; every service Dockerfile `FROM` (accounts
1, session 1, grading 2) in `python:3.12-slim@sha256:<64 hex>` form with one shared digest;
grading's uv install hash-only; `alert_email` has no default and no literal address is in
`alerts.tf`; the three metric names and their key filter terms; every alert notifies the channel.

## Not done in this PR

- T2 (attestation-based admission so `cst-deploy` can't admit its own pushes): owner accepted the
  location-based allow-list; the Lead files the follow-up Issue.
- Session and grading images aren't scanned (Trivy covers accounts only, R7).

## Cost

Sourced from [Google Cloud Observability pricing](https://cloud.google.com/stackdriver/pricing), read 2026-12-20:

- Binary Authorization: free for Cloud Run. Custom roles, the Org Policy API and immutable tags: no charge.
- Alerting policies: $0.35 a month per metric reference plus $0.50 per million points returned,
  effective 2027-09-01 (no charge before then). 3 policies × 1 reference = **$1.05 a month** from
  September 2027. Points: about 43,200 per condition a month at a 60 s period, so about 130,000 in
  total, about $0.07.
- User-defined log-based metrics are chargeable Monitoring metrics ($0.2580/MiB after the first
  150 MiB per billing account). These write a point only when a matching audit entry occurs, so
  they stay inside the free allotment: **about $0**.
- Total: **$0 a month until 2027-09-01, then about $1.12 a month.** No always-on resource.
