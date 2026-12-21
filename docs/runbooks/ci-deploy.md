# CI deploy runbook (#105)

`.github/workflows/deploy.yml` rolls the Cloud Run services and the gateway config from GitHub
Actions. It signs in with Workload Identity Federation, so no Google Cloud key exists anywhere.
This runbook covers the owner's one-time setup, what a deploy does, how to roll back and how to
test the rollback once.

Only the owner merges into `staging` and `main` (Rulesets, POLICY AGT-6). That merge is the
approval for a development deploy (owner decision 2026-11-22, plan AG-9). No agent merges into
those branches or runs any cloud command below. Re-running a Deploy run cannot deploy: the
provider issues a token only to a run's first attempt.

Project `casestudy-tech-dev-2e03d0`, region `us-central1`, synthetic data only (AD-5). Commands run
from the repository root in PowerShell and set no gcloud defaults.

## When it runs

| Push to | Job | What happens |
|---|---|---|
| `staging` | Deploy to development | Runs at once. The merge was the approval. |
| `main` | Deploy to production | Waits for the owner's approval on the `production` environment. Until #77 creates the production project, an approved run deploys nothing and says so in its summary. |

Pushes to the same branch queue. A deploy that has started is never cancelled halfway.

## What a development deploy does

1. **Validates `infra/environments/development.json`** (`scripts/ci/deploy/deploy_config.py`).
   A malformed project, provider, URL or image stops the run before it signs in. `sessionImage`
   and `gradingImage` are each `"built"` (the image this run builds) or the digest-pinned Cloud Run
   `hello` placeholder. Nothing else is accepted (#171, #204, see below).
2. **Builds and scans the accounts, session and grading images** in the `scan` job (#120). That
   job has no `id-token` permission and no environment, so nothing in it can reach Google Cloud.
   `services/accounts` is tagged `…/accounts/accounts:src-<git tree>`, and `services/session`
   `…/practice/session:src-<git tree>`. Grading builds from the repository root with
   `services/grading/Dockerfile` (#204). Its tag is `…/practice/grading:src-<sha256>`, a hash of the
   Dockerfile, its `Dockerfile.dockerignore` allowlist and every path the Dockerfile copies. Trivy
   (`scripts/ci/scan-image.sh`, [ci-tool-trivy.md](../decisions/ci-tool-trivy.md)) fails the run on
   any fixed HIGH or CRITICAL vulnerability or any secret, or if its database can't be downloaded.
   The scanned images go to the deploy job as a one-day artifact.
3. **Signs in and pushes** as `cst-deploy` with a short-lived token. The provider accepts only the
   first attempt of a `push` to `refs/heads/staging` in this repository (by numeric ID), running
   `.github/workflows/deploy.yml` in the `development` environment. Before signing in, the job
   loads the scanned images and stops if any image ID differs from the one the scan job reported.
   It pushes an image only when its tag is new. If the tag already exists (tags are immutable), the
   run pulls that image by digest and scans it before reusing it, so unchanged source is never
   rebuilt and every rolled image is scanned. The CI gate already ran each service's tests on the
   pull request that reached `staging`. Grading rolls the published image only when `gradingImage`
   is `"built"`; otherwise it stays on the placeholder.
4. **Decides the session rollout** (`scripts/ci/deploy/session_rollout.py`, #171) from the live
   service's env names, never their values:
   - Target `built` and the state-signing key is mounted: roll the built image.
   - Target `built` and no key yet: keep the live image and warn. The owner then runs
     `docs/runbooks/session-grading-deploy.md` step 3a.
   - Target is the placeholder and the key is mounted: refuse and fail before any rollout.

   The summary shows the built image and the decision.
5. **Rolls the services**, callee first: `grading`, `session` (the step 4 image), `accounts`, then
   the `account-deletion` job. A service gets a new revision only when its image differs from the
   target. Each service then sends 100% of traffic to its newest revision.
6. **Rolls the gateway config** only when the rendered `infra/gateway.yaml.template` differs from
   the config the gateway serves (`scripts/ci/deploy/gateway_config.py`). The new config is named
   `accounts-ci-<first 12 hex of its sha256>`, uses the `cst-gateway` backend identity, and is
   reused if a re-run renders the same content.
7. **Checks health** (`scripts/ci/deploy/check_health.py`): each service is Ready, runs exactly the
   target image and serves all traffic from its newest revision. Then gateway `/health` and
   `/v1/sessions/health` must return 200, and each service's own run.app URL must refuse an
   anonymous caller with 403, so the deploy made none of them public. The HTTP
   checks retry for up to 2.5 minutes while a new gateway config starts serving. The job summary
   lists status codes and revision names only.

## Who owns what

CI now owns the running images and the served gateway config. Terraform still owns everything
else: services' settings, environment, secrets, scaling, IAM, the job's schedule and the gateway
itself.

| Setting | Owner after the first deploy | Terraform setting |
|---|---|---|
| accounts service and `account-deletion` job image | CI (`services/accounts` on `staging`) | `ignore_changes` on the image and the gcloud client annotations |
| `session` image | CI (`services/session` on `staging` when `sessionImage` is `"built"`, #171) | same |
| `grading` image | CI (`services/grading/Dockerfile` on `staging` when `gradingImage` is `"built"`, #204) | same |
| Served gateway config | CI (`infra/gateway.yaml.template`) | the api_config ignores `openapi_documents`; the gateway ignores `api_config` |

So `-var=image` (accounts), `-var=session_image`, `-var=grading_image` and
`-var=session_service_url` only seed a new environment. They still need valid values, but a plan
never changes a running image or the served gateway config. A change to the gateway template
reaches the gateway on the next deploy, not through `terraform apply`.

**Real images:** session runs the image CI builds (#171). The #72 precondition in
`docs/runbooks/session-grading-deploy.md` step 3 is met, and the deploy rolls that image only once
the service mounts the signing key (step 3a, one time). `scripts/ci/deploy/session_rollout.py`
refuses to roll the placeholder onto a service that mounts the key.

Every deploy builds the grading image (#204), and rolls it only when `gradingImage` is `"built"`.
Security finding S12 (#104) is closed in Terraform: `cst-grading` lost its project-wide Firestore
create (owner decision 2026-12-12). #40 gives it back create and get on `(default)` only, for score
records (owner decision 2026-12-13, POLICY §10). **Order:** `gradingImage` became `"built"` only after the owner had
applied that change and check 10 passed (`docs/runbooks/session-grading-deploy.md` step 3,
"Grading", 2026-12-12). In a new environment, keep the placeholder until the same check passes. The validator
(`scripts/ci/deploy/deploy_config.py`, CODEOWNERS) still accepts only `"built"` or the placeholder.

## One-time owner setup

### 1. Apply the deploy identity

```powershell
$env:GOOGLE_OAUTH_ACCESS_TOKEN = (gcloud.cmd auth print-access-token --project=casestudy-tech-dev-2e03d0 --quiet) -join ''
terraform -chdir=infra/ci-deploy init -backend-config=bucket=casestudy-tech-dev-2e03d0-tfstate -backend-config=prefix=ci-deploy/development
terraform -chdir=infra/ci-deploy plan "-out=ci-deploy.tfplan" "-var=alert_email=OWNER_ALERT_EMAIL"
terraform -chdir=infra/ci-deploy apply ci-deploy.tfplan
terraform -chdir=infra/ci-deploy output
```

The plan should create the STS API enablement, the `github` pool and its `case-study-tech`
provider, the `cst-deploy` account, the `cstDeploy` and `cstDeployGateway` custom roles, the
#120 alerts (one email channel, three log-based metrics, three alert policies) and these bindings.
`alert_email` has no default and is never committed: type it on the command line.

| Binding | Scope |
|---|---|
| `roles/iam.workloadIdentityUser` | `cst-deploy`, for subject `repo:sandythomas1@145699956/Case-Study-Tech@1382155772:environment:development` only (GitHub's immutable subject format, #124) |
| `cstDeploy` (get and update services and jobs, read revisions and operations) | project |
| `cstDeployGateway` (#120): `apigateway.apiconfigs.create/get`, `apigateway.apis.get`, `apigateway.gateways.get/update`, `apigateway.operations.get` | project |
| `roles/artifactregistry.writer` | the `accounts` and `practice` repositories only (`practice` since #171; it holds the session and grading images) |
| `roles/iam.serviceAccountUser` | each of `cst-accounts`, `cst-deletion`, `cst-gateway`, `cst-session` and `cst-grading` |

Stop if it grants anything on the state bucket, a secret, Firestore or a project-wide
`serviceAccountUser`. The two outputs must equal `workloadIdentityProvider` and
`deployServiceAccount` in `infra/environments/development.json`.

### 2. Move image and gateway ownership to CI

Re-plan both existing modules with this branch. Adding `ignore_changes` changes no resource:

```powershell
$hello = "us-docker.pkg.dev/cloudrun/container/hello@" + (gcloud.cmd artifacts docker images describe us-docker.pkg.dev/cloudrun/container/hello:latest --format="value(image_summary.digest)")
$accountsImage = gcloud.cmd run services describe accounts --region=us-central1 --project=casestudy-tech-dev-2e03d0 --format="value(spec.template.spec.containers[0].image)"
$sessionUrl = gcloud.cmd run services describe session --region=us-central1 --project=casestudy-tech-dev-2e03d0 --format="value(status.url)"
terraform -chdir=infra/session-grading plan "-var=session_image=$hello" "-var=grading_image=$hello"
terraform -chdir=infra/accounts plan "-var=image=$accountsImage" "-var=session_service_url=$sessionUrl"
```

Both must report no changes. If either wants to change an image, an annotation or the gateway,
stop: the branch is not the one this runbook describes.

After `session-grading-deploy.md` step 3a, add `-var=inject_state_signing_key=true` to the
`infra/session-grading` plan, and pass the live session image instead of `$hello`. Without the flag,
the plan removes the key and the next session revision won't start.

### 3. Create the GitHub environments

Create both before this change is promoted to `staging`. GitHub creates a missing environment on
first use with no protection rules, so a `production` run that arrives first would not wait for
approval. In **Settings → Environments**:

| Environment | Required reviewers | Deployment branches | Secrets and variables |
|---|---|---|---|
| `development` | none (the `staging` merge is the approval) | **Selected branches**: `staging` only | none |
| `production` | `sandythomas1` | **Selected branches**: `main` only | none |

Leave **Prevent self-review** off on `production`. The owner is the only person who merges into
`main`, so turning it on would block every approval. Leave **Allow administrators to bypass** off
if the plan offers it.

The provider also checks the branch and environment, so a workflow on another branch, or a job
without the `development` environment, cannot get a token even if this setting is wrong.

## The first deploy (AC1 evidence)

1. Merge `dev` into `staging` through a pull request.
2. Open **Actions → Deploy** and watch **Deploy to development**.
3. The job summary ends with lines like:

   ```text
   grading: healthy (revision grading-00002-abc)
   session: healthy (revision session-00002-def)
   accounts: healthy (revision accounts-00004-ghi)
   accounts through the gateway: HTTP 200 (expected 200)
   session through the gateway: HTTP 200 (expected 200)
   grading refuses anonymous callers: HTTP 403 (expected 403)
   session refuses anonymous callers: HTTP 403 (expected 403)
   accounts refuses anonymous callers: HTTP 403 (expected 403)
   All services are healthy.
   ```

4. Copy the summary into #105. Then rerun the eleven checks in
   `docs/runbooks/session-grading-deploy.md` step 5 and `python infra/accounts/check_gateway.py`.

## Rollback

A rollback is an owner action. All commands print revision and config names only.

```powershell
$where = @("--region=us-central1", "--project=casestudy-tech-dev-2e03d0")
```

**Going back to an accounts image from before #104** needs its own order, also when a revert pull request does
it. Otherwise web sign-in breaks and the deletion job can't start. Follow
[the #104 rollback](accounts-iam-rollout.md#rollback) first.

### A service

List the newest two revisions, then send all traffic to the previous one:

```powershell
gcloud.cmd run revisions list --service=accounts @where --sort-by="~metadata.creationTimestamp" --limit=2 --format="value(metadata.name)"
gcloud.cmd run services update-traffic accounts "--to-revisions=PREVIOUS_REVISION=100" @where
```

This takes effect in seconds and builds nothing. It works the same for `session` and `grading`.

### The deletion job

A job has no traffic. Point it at the previous image:

```powershell
$previous = gcloud.cmd run revisions describe PREVIOUS_REVISION @where --format="value(spec.containers[0].image)"
gcloud.cmd run jobs update account-deletion "--image=$previous" @where
```

### The gateway

```powershell
gcloud.cmd api-gateway api-configs list --api=accounts --project=casestudy-tech-dev-2e03d0 --sort-by="~createTime" --format="table(name.basename(),createTime,state)"
gcloud.cmd api-gateway gateways update accounts --api=accounts "--api-config=PREVIOUS_CONFIG" --location=us-central1 --project=casestudy-tech-dev-2e03d0
```

A gateway update can take several minutes to serve.

### Make it stick

Every rollback above lasts only until the next deploy. That deploy sends all traffic to each
service's newest revision, points the job at the target image and rolls the gateway back to the
template. If the bad change is still on `staging`, it comes back.

To stay rolled back, revert the change in a pull request into `dev`, then promote it to `staging`.
For accounts, reverted source has the old git tree, so the deploy reuses the old image under a new
revision instead of rebuilding. Grading works the same way: reverted source has the old tag, so
the deploy reuses that image. To return grading to the placeholder, set `gradingImage` to it.
For the gateway, revert the template; the deploy reuses the old content-addressed config.

For session, reverted source has the old tree too, so the deploy reuses that reviewed image.

Once the session service mounts any secret (the signing key, or the Deepgram key during #20),
never roll it back to the `hello` placeholder: that would hand the secret to a third-party image.
The deploy refuses it (`scripts/ci/deploy/session_rollout.py`), and so does Terraform for the
signing key. For a manual rollback, pick an earlier revision of the practice image. To return
to the placeholder on purpose, drop every secret and set the placeholder in one command:
`gcloud.cmd run services update session --clear-secrets --image=<placeholder digest>`. Then
plan with `inject_state_signing_key=false` and `inject_deepgram_api_key=false`.

## Prove the production gate (AC2)

After the environments exist, merge `staging` into `main`. The **Deploy to production** run must
stop at **Waiting for review** with the owner as the required reviewer. Screenshot that, approve
it, and post both on #105. The approved run deploys nothing until #77.

## Test the rollback once (AC4)

Run this on development after the first deploy, while the services still run the placeholders or
other synthetic builds. It needs at least two accounts revisions, which the first deploy creates.

1. Record the current state:
   `gcloud.cmd run services describe accounts @where --format="value(status.traffic)"`.
2. Roll accounts back to the previous revision (see **A service**).
3. Check that traffic moved: the same `describe` shows `PREVIOUS_REVISION` at 100%.
4. Check that it still serves: `python infra/accounts/check_gateway.py` passes, and the private URL
   still returns 403.
5. Restore: `gcloud.cmd run services update-traffic accounts --to-latest @where`, and check step 1
   again.
6. Post the revision names and the results of steps 3–5 on #105. Tick AC4 only then.

## Clean up old gateway configs

Every gateway template change leaves an `accounts-ci-*` config behind. API Gateway allows a
limited number of configs per API, so prune once more than five exist:

```powershell
gcloud.cmd api-gateway api-configs list --api=accounts --project=casestudy-tech-dev-2e03d0 --sort-by="~createTime" --format="table(name.basename(),createTime)"
gcloud.cmd api-gateway api-configs delete OLD_CONFIG --api=accounts --project=casestudy-tech-dev-2e03d0
```

Keep the config the gateway serves, the one before it (the rollback target) and the Terraform
bootstrap config (`accounts-` followed by a timestamp, without `ci`). Deleting the bootstrap config
makes the next accounts plan recreate it.

## Troubleshooting

| Symptom in the log | Cause | Fix |
|---|---|---|
| **Build and scan images** fails with a vulnerability or secret table | Trivy found a fixed HIGH or CRITICAL vulnerability, or a secret, in a built image (#120). Any finding in any image blocks the whole deploy (owner decision 2026-12-20). The table, with CVE IDs, package names and versions, is printed to the Actions log, which is public for this repository. These are public CVEs about public code; no student data is involved. | Upgrade the package or base image in a PR (Dependabot's `docker` PR moves the base). Only if that can't happen in time, the owner adds the finding to `.github/trivyignore` with an `exp:` date no more than 30 days out ([ci-tool-trivy.md](../decisions/ci-tool-trivy.md#exceptions)). |
| Trivy fails to download its database | `mirror.gcr.io` unreachable or rate-limited | The scan fails closed by design. Retry by merging again (a re-run can't sign in). Never skip the scan. |
| `The <name> image differs from the one the scan job built and scanned` | The artifact doesn't match the scan job's image ID | Treat as tampering until shown otherwise. Nothing was pushed. Merge again to rebuild. |
| `already exists; scanning it before reuse`, then a finding | An image reused for unchanged source now has a newly published vulnerability. Tags are immutable, so the old image can't be replaced, and the deploy stays blocked until the source changes. | Bump the base image: merge Dependabot's `docker` PR, or move the `python:3.12-slim@sha256:…` pin in that service's Dockerfile to the current digest by hand. That changes the source tree, so a new tag builds and is scanned. For a library CVE, upgrade the package in its lock file instead. |
| `Deploy config rejected: <field> is missing or malformed` | `development.json` changed | Fix the field in a pull request. Never weaken the validator to pass. |
| Auth fails with `unauthorized_client` or an attribute condition error | The run is a re-run, not a push to `staging`, not from `deploy.yml`, not in the `development` environment, or the repository ID changed | Re-runs never deploy. To retry a failed deploy, merge a fix (or an empty change) into `staging` through a pull request. Re-read the ID with `gh api repos/sandythomas1/Case-Study-Tech --jq .id`. |
| Auth passes, then the first `gcloud` call fails with `iam.serviceAccounts.getAccessToken` denied | The token's subject doesn't match the `workloadIdentityUser` binding on `cst-deploy` | Check the repository's OIDC subject format first: `gh api repos/sandythomas1/Case-Study-Tech/actions/oidc/customization/sub`. With `use_immutable_subject: true`, the subject is `repo:OWNER@OWNER_ID/REPO@REPO_ID:environment:development`. Fix `github_owner_id`, `github_repository` or `github_repository_id` in `infra/ci-deploy` in a reviewed change, and have the owner apply it. Never widen the binding to a `principalSet`. |
| `iam.serviceAccounts.actAs` denied | A service runs as an identity the deploy cannot act as | Add the identity to `runtime_identities` in `infra/ci-deploy/main.tf` in a reviewed change |
| `run.services.update` denied on a new service | `cstDeploy` updates services; it cannot create them | Create the service with Terraform first |
| Health check `the revision does not run the image this deploy set` | A revision failed to start, or someone deployed by hand | Read the revision's logs. Fix forward or roll back as above. |
| Gateway `/health` not 200 after retries | The new config failed or is still starting | Roll the gateway back, then read the config's state |

| `Revision ... uses an unauthorized container image` | Binary Authorization refused an image outside `accounts/**`, `practice/**` or the pinned `hello` digest (#120) | Build the image through the deploy. Never use `--breakglass` or clear Binary Authorization. |
| `docker push` fails with a tag-immutability error on `accounts` | The `src-<tree>` tag already exists, but the describe before it failed (#120 R6) | Read the describe error; the existing image is the one to reuse. Never delete the tag. |

Never make a Cloud Run service public, add an invoker or download a service-account key to get a
deploy through.

## Deploy hardening (#120)

#120 narrows `cst-deploy` and the accounts image before production. The owner applies it in this
order; each step stands on its own if a later one fails. Set the token and `$where` as above.

**0. Read-only preflight.** Every image a service, the job or a kept revision runs must match the
allow-list, or step 1 fails partway. First confirm there is nothing beyond the three services and
the one job, then list every image:

```powershell
gcloud.cmd run services list @where --format="value(metadata.name)"
gcloud.cmd run jobs list @where --format="value(metadata.name)"
foreach ($s in "accounts","session","grading") { gcloud.cmd run revisions list --service=$s @where --format="value(metadata.name,spec.containers[0].image)" }
gcloud.cmd run jobs describe account-deletion @where --format="value(spec.template.spec.template.spec.containers[0].image)"
```

The lists must show exactly `accounts`, `session`, `grading` and `account-deletion`. Each image must
start with `us-central1-docker.pkg.dev/casestudy-tech-dev-2e03d0/accounts/` or
`us-central1-docker.pkg.dev/casestudy-tech-dev-2e03d0/practice/`. If any revision runs `hello` or
any other image, delete that revision before step 1 (`gcloud.cmd run revisions delete REVISION @where`;
a revision that serves traffic must be moved off first). Don't rely on the pinned `hello` entry
for this: after step 1, Binary Authorization refuses every image outside the list, including on a
rollback.

**1. Policy, accounts service and job, immutable tags** (`infra/accounts`): the plan should show
the Binary Authorization API enabled, `google_binary_authorization_policy.project` created,
`binary_authorization` added in place on `accounts` and `account-deletion`, and `docker_config`
added in place on the `accounts` repository. Stop if it replaces the repository or a service.

**2. Session and grading** (`infra/session-grading`, with the usual image and key variables):
`binary_authorization` added in place on both services, `docker_config` added in place on the
`practice` repository, and one destroy: `google_artifact_registry_repository_iam_member.build`
(`cst-build` loses its writer on `practice`; CI is the only builder). Stop on anything else.

**3. Deploy identity and alerts** (`infra/ci-deploy`), now with the alert address, which is never
committed: `terraform -chdir=infra/ci-deploy plan "-out=ci-deploy.tfplan" "-var=alert_email=<owner address>"`.
Expect `cstDeployGateway` created and bound, `roles/apigateway.admin` removed, one email
notification channel, three log-based metrics and three alert policies. Google emails the address
to confirm the channel; confirm it. A new log-based metric can take a few minutes to become
visible to Cloud Monitoring, so the first apply may fail on an alert policy with a "metric not
found" error. Wait a few minutes, plan again (only the alert policies remain) and apply that plan.

**4. Project constraints** (`infra/org-policy`, new state prefix `org-policy/development`). This
project has no Organization, so this apply may be refused. If it is, nothing else changes.

```powershell
terraform -chdir=infra/org-policy init -backend-config=bucket=casestudy-tech-dev-2e03d0-tfstate -backend-config=prefix=org-policy/development
terraform -chdir=infra/org-policy plan "-out=org-policy.tfplan"
terraform -chdir=infra/org-policy apply org-policy.tfplan
gcloud.cmd org-policies describe run.allowedBinaryAuthorizationPolicies --project=casestudy-tech-dev-2e03d0 --effective
gcloud.cmd org-policies describe run.managed.requireInvokerIam --project=casestudy-tech-dev-2e03d0 --effective
```

The plan should create the API enablement and two policies, nothing else. If the apply fails,
post the **exact error text** on #120. A refusal because the project has no Organization is the
expected outcome this step tests. An error about the API not being enabled, a quota or billing
project, or a permission is a setup problem: fix it and re-run, before concluding anything about
the Organization. A refusal means the fallback the owner accepted ("Accept, with alerts"):
AC3 rests on the missing `run.services.setIamPolicy`, and the step 6 alerts cover a cleared
Binary Authorization setting.

**5. Live checks** (post each result on #120). The image refusal and AC5 are platform refusals,
so the owner runs them as themself. The identity refusal is about `cst-deploy`'s own IAM, so it runs
**only** as `cst-deploy` by impersonation, never as the owner (the owner can act as any account, so
an owner call would succeed and change the service).

| AC | Check | Expected |
|---|---|---|
| AC1 | Merge a gateway template change to `staging`; the deploy rolls `accounts-ci-*` and the health check passes | Health check passes; no `PERMISSION_DENIED` |
| AC2 admitted | The deploy's own roll of a digest from `accounts` or `practice` | Revision Ready |
| AC2 refused image | `gcloud.cmd run services update grading --image=docker.io/library/nginx@sha256:<digest> --no-traffic @where` (`--no-traffic`, so a wrong policy can't serve it) | `uses an unauthorized container image`; no new revision |
| AC2 refused identity | See "AC2 identity check" below; impersonating `cst-deploy` only | `iam.serviceaccounts.actAs` denied |
| AC3 | Step 4's read-back, or `gcloud.cmd iam roles describe cstDeploy --project=casestudy-tech-dev-2e03d0` shows no `run.services.setIamPolicy` | Constraint enforced, or the permission is absent |
| AC5 | See "AC5 immutability probe" below; never a live `src-<tree>` tag | Second push refused: the tag is immutable |

*AC2 identity check.* Grant yourself Token Creator on `cst-deploy` with an expiry, run the one call,
then remove the grant at once:

```powershell
$deploy = "cst-deploy@casestudy-tech-dev-2e03d0.iam.gserviceaccount.com"
$owner = "user:OWNER_EMAIL"
$expiry = (Get-Date).ToUniversalTime().AddHours(1).ToString("yyyy-MM-ddTHH:mm:ssZ")
$condition = "expression=request.time < timestamp('$expiry'),title=120-ac2-identity-test"
gcloud.cmd iam service-accounts add-iam-policy-binding $deploy --member=$owner --role=roles/iam.serviceAccountTokenCreator "--condition=$condition" --project=casestudy-tech-dev-2e03d0
gcloud.cmd run services update grading --no-traffic --service-account=cst-build@casestudy-tech-dev-2e03d0.iam.gserviceaccount.com @where "--impersonate-service-account=$deploy"
gcloud.cmd iam service-accounts remove-iam-policy-binding $deploy --member=$owner --role=roles/iam.serviceAccountTokenCreator "--condition=$condition" --project=casestudy-tech-dev-2e03d0
```

Expect `Permission 'iam.serviceaccounts.actAs' denied`. If the update **succeeds**, `cst-deploy`
can act as `cst-build`: remove the grant, then apply `infra/session-grading` at once to restore
`cst-grading` on the service, and stop the rollout. A read-only alternative that changes nothing:
Policy Troubleshooter,
`gcloud.cmd policy-intelligence troubleshoot-policy iam //iam.googleapis.com/projects/casestudy-tech-dev-2e03d0/serviceAccounts/cst-build@casestudy-tech-dev-2e03d0.iam.gserviceaccount.com --principal-email=$deploy --permission=iam.serviceAccounts.actAs`
should report access not granted. It explains IAM; it doesn't exercise Cloud Run.

*AC5 immutability probe.* Never push over a live `src-<tree>` tag. Use a throwaway package name and
only images that are already in that repository, so no outside image enters it. Google refuses
deleting a tagged image in a repository with immutable tags
([Container image versions](https://cloud.google.com/artifact-registry/docs/docker/names)), so the
`immutability-probe:t1` tag stays afterwards. It points at an image the repository already holds.

```powershell
$acc = "us-central1-docker.pkg.dev/casestudy-tech-dev-2e03d0/accounts"
$a = gcloud.cmd run services describe accounts @where --format="value(spec.template.spec.containers[0].image)"
$b = "PREVIOUS_ACCOUNTS_IMAGE"  # another accounts digest, from "gcloud.cmd run revisions list --service=accounts"
gcloud.cmd auth configure-docker us-central1-docker.pkg.dev --quiet
docker pull $a; docker pull $b
docker tag $a "$acc/immutability-probe:t1"; docker push "$acc/immutability-probe:t1"
docker tag $b "$acc/immutability-probe:t1"; docker push "$acc/immutability-probe:t1"
```

The first push succeeds and the second must be refused. Repeat for `practice` with the live
session image as A and the live grading image as B, under
`us-central1-docker.pkg.dev/casestudy-tech-dev-2e03d0/practice/immutability-probe:t1`.

**6. Prove each alert** (`infra/ci-deploy/alerts.tf`). Each alert is **unproven** until it has
fired once, or its fields have been read from a real entry as below. Post each result on #120.

```powershell
$p = "--project=casestudy-tech-dev-2e03d0"
```

- *Binary Authorization not kept.* After the first staging deploy past step 3, read one of
  `cst-deploy`'s update entries and check the request carries the setting:
  `gcloud.cmd logging read 'log_id("cloudaudit.googleapis.com/activity") AND protoPayload.serviceName="run.googleapis.com" AND protoPayload.authenticationInfo.principalEmail="cst-deploy@casestudy-tech-dev-2e03d0.iam.gserviceaccount.com" AND protoPayload.methodName:("ReplaceService" OR "ReplaceJob" OR "UpdateService" OR "UpdateJob")' $p --freshness=1d --limit=1 --format="json(protoPayload.methodName,protoPayload.request.service.metadata.annotations,protoPayload.request.job.metadata.annotations,protoPayload.request.service.binaryAuthorization,protoPayload.request.job.binaryAuthorization)"`.
  Proven when it shows `run.googleapis.com/binary-authorization: default` (or `useDefault: true`)
  **and** that deploy raised no alert. If the request fields are empty, the alert fires on every
  deploy: fix the filter before trusting it. A deliberate firing would need `cst-deploy` to clear
  the setting, which nothing should do, so this read is the proof.
- *Breakglass.* Fire it harmlessly with the image grading already runs, on a revision that takes no traffic:
  `$img = gcloud.cmd run services describe grading @where --format="value(spec.template.spec.containers[0].image)"`, then
  `gcloud.cmd run services update grading "--image=$img" --no-traffic --breakglass="alert test #120" @where`.
  The alert email should arrive within a few minutes. Then clean up in this order, before any
  deploy: plan `infra/session-grading` (it shows `breakglass_justification` drift; apply to clear
  it, or later deploys keep bypassing the policy), then delete the test revision with
  `gcloud.cmd run revisions delete <test revision> @where`.
- *Gateway backend identity.* Create a config that no gateway serves, backed by another identity,
  then delete it. Render the template as the deploy does
  (`python -I scripts/ci/deploy/gateway_config.py render ...`, see deploy.yml), then:
  `gcloud.cmd api-gateway api-configs create alert-test-120 --api=accounts --openapi-spec=accounts.yaml --backend-auth-service-account=cst-deletion@casestudy-tech-dev-2e03d0.iam.gserviceaccount.com $p`.
  After the email arrives: `gcloud.cmd api-gateway api-configs delete alert-test-120 --api=accounts $p`.
  Also check a normal deploy's `accounts-ci-*` create raised no alert.

**Residual risks** (threat model): `cst-deploy` can still push any image into `accounts` or
`practice` under a new tag and roll it (T2); `--breakglass` bypasses Binary Authorization with an
audit entry (T3); a gateway config backed by `cst-session` could expose `grading` (T4); if step 4 is
refused, `run.services.update` can clear Binary Authorization (T1; owner decision 2026-12-20:
"Accept, with alerts"). The step 6 alerts detect T1, T3 and T4 after the fact; they don't prevent
them. The next plan of each module also shows a cleared setting as drift.
