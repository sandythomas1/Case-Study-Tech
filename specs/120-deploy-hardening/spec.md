# 120: Harden the CI deploy identity and accounts image before production

Issue: #120. Owner decisions 2026-12-20 (verbatim, recorded on #120): "Project-level controls
(Recommended)", "Trivy in the workflow (Recommended)", "Accept + follow-up Issue (Recommended)" (#260),
"Accept, with alerts (Recommended)", "Yes, fold in (Recommended)", "Email from Cloud Monitoring
(Recommended)". The Issue body was revised to match.

## Outcome

The deploy identity `cst-deploy` can roll only images from this project's own repositories, can't make a
service public, and holds no predefined API Gateway admin role. The accounts image is reproducible,
watched and scanned, and its tags can't be overwritten. The dev project has no Organization, so this uses
project-level controls.

## Requirements

- R1. Replace `roles/apigateway.admin` on `cst-deploy` with a custom role holding only what
  `deploy.yml`'s gateway step uses (api configs create/get, api get, gateway get/update, operations get).
  The list is proposed, not tested: the owner's AC1 deploy proves it, and any permission that config
  creation turns out to need is added then and recorded.
- R2. A project Binary Authorization policy admits only images from
  `us-central1-docker.pkg.dev/<project>/accounts/**` and `.../practice/**` (plus the `hello` placeholder
  while in use) and denies the rest. The accounts and session/grading services and the deletion job
  enforce the project's default policy.
- R3. A built-in project constraint `run.allowedBinaryAuthorizationPolicies` = `default`, so an update
  can't turn Binary Authorization off. Also enforce `run.managed.requireInvokerIam` at project level.
  Whether a project with no Organization accepts them is proven at the owner's apply. If not, R3 falls
  back to: `cst-deploy` lacks `run.services.setIamPolicy`, which Google requires to turn off the
  invoker check.
- R4. Runtime identity: `cst-deploy` keeps `roles/iam.serviceAccountUser` only on the named runtime
  accounts, never project-wide. Residual risk, accepted by the owner: it can move a service between those
  accounts.
- R5. `services/accounts/Dockerfile` pins `python:3.12-slim` by digest.
- R6. `immutable_tags = true` on the `accounts` repository.
- R7 (owner-review PR). `.github/dependabot.yml` adds the `docker` ecosystem for `services/accounts`;
  `deploy.yml` scans the accounts image with Trivy before pushing it.
- R8 (separate owner-review PR). `.claude/settings.json` denies `gcloud run services update`,
  `gcloud run services update-traffic`, `gcloud run jobs update`, `gcloud api-gateway ... create/update`
  and `gh run rerun`.

- R9 (decisions 2026-12-20). Fold-in: `immutable_tags` on `practice`, digest-pinned session and grading
  base images, hash-pinned `uv`, and `cst-build`'s writer on `practice` removed. Log alerts (drop of
  Binary Authorization by `cst-deploy`, breakglass, an API config with a non-`cst-gateway` backend)
  email the owner through Cloud Monitoring. The address is given only at apply.

## Acceptance criteria (as revised on #120, 2026-12-20)

- AC1. `cst-deploy` holds no predefined API Gateway role; a dev deploy that rolls a new gateway config
  still passes its health check. *(live: owner apply + staging deploy)*
- AC2. A refused test call shows Binary Authorization rejecting an image from outside this project's
  repositories, and IAM rejecting a runtime identity outside the named accounts. *(live; images an
  allowed writer pushes are #260)*
- AC3. No Cloud Run service can be made invoker-public by the deploy identity: the constraint shown on the
  project, or the permission requirement cited.
- AC4. The service base images are digest-pinned, Dependabot watches them, and the deploy scans the
  image before pushing it. *(Dependabot and the scan: PR 2)*
- AC5. The `accounts` and `practice` repositories refuse a push that reuses an existing tag. *(live)*
- AC6. The deny rules are in `.claude/settings.json`. *(PR 3)*

## Non-goals

- Applying anything. Agents never run `terraform apply` (POLICY AGT-6).
- Signed-build attestation (#260).
- `.github/` (R7) and `.claude/settings.json` (R8) are separate owner-reviewed PRs.