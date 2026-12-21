# Build log: 120-deploy-hardening

- 2026-12-20 Start gates 0–4 pass (config current; Ready; blocker #105 closed). Owner decisions
  (verbatim): "Project-level controls (Recommended)"; "Trivy in the workflow (Recommended)".
- Facts: dev project has no Organization parent. Built-in `run.allowedBinaryAuthorizationPolicies` is
  documented as settable at project level; whether a no-org project accepts it can't be read (Org
  Policy API disabled), so it's proven at the owner's apply. Disabling the invoker check needs
  `run.services.setIamPolicy` (Cloud Run docs); `cstDeploy` lacks it. Binary Authorization is free on
  Cloud Run.
- Branch `feature/120-deploy-hardening` from origin/dev. In Progress; start comment with cost posted.
- Plan: PR 1 infra + accounts Dockerfile (lead-mergeable); PR 2 `.github/` (owner review);
  PR 3 `.claude/settings.json` (owner review).
- Dispatch: `devops` (frontier: new IAM, Binary Authorization). Reduces: correct, minimal Terraform for
  R1–R6 that won't break the existing deploy (gateway step, session/grading/hello images).
- Dispatch: `security-reviewer` (threat-model). Reduces: bypass paths in the project-level route (an
  update that drops Binary Authorization, the allow-list's glob scope, Google-managed images being
  denied, the custom gateway role).
- Outcome security-reviewer (threat-model): 2 HIGH residuals (constraint refused → deploy can drop
  binauthz; allow-list by location), several MEDIUM design items. Folded into devops brief.
- Outcome devops: R1–R6 done, new infra/org-policy module, 15 invariant tests, runbook; alerts not
  built (filters unverifiable offline).
- Owner decisions 2026-12-20 (verbatim): images → "Accept + follow-up Issue (Recommended)";
  constraint refused → "Accept, with alerts (Recommended)"; #204 items → "Yes, fold in (Recommended)".
  Recorded on #120.
- Dispatch (continue devops): practice fold-in + log alerts. Reduces: implementing the owner's
  "with alerts" choice and the #204 items in the same Terraform pattern.
- Outcome devops round 2: practice immutable tags, session/grading digest pins, uv hash pin, cst-build
  practice writer removed (verified unused), alerts.tf (3 metrics + policies, email var no default;
  request paths unconfirmed, proof in runbook step 6), 21 invariant tests. Cost $0 until 2027-09-01,
  then about $1.12/month (alerting). docker build not run locally.
- Filed #260 (signed build attestations, Backlog).
- Dispatch: qa-tester. Reduces: independent proof of the offline-provable criteria + demo transcript.
- Dispatch: security-reviewer (audit). Mandatory: IAM/role changes.
- Dispatch: policy-reviewer. Diff touches services' Dockerfiles, a contract (deploy), infra.
- Outcome policy-reviewer: ESCALATE (alert email channel + cost not chosen by the owner, DAT-5) plus
  non-blocking items (spec stale, Issue body stale, AC5 probe unsafe, TokenCreator cleanup, ARCH hello).
- Owner decision 2026-12-20 (verbatim): alerts → "Email from Cloud Monitoring (Recommended)".
  Recorded on #120 (issuecomment-7899730528) with cost + DAT-5 reasoning; Issue body revised to match
  all decisions; spec updated.
- Outcome security-reviewer (audit): no blocking; 3 MEDIUM (AC5 probe, AC2 identity test as owner,
  gateway alert misses backendConfig), 6 LOW. All routed to devops round 3.
- QA stopped at its turn limit mid-run; checked: no leftover mutations, invariant tests pass. Resume
  after devops round 3.
