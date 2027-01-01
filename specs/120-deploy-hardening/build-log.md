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
- Outcome security re-check: CLEAR. Policy re-check: no blocking (spec R1 wording fixed).
- Outcome QA: PASS offline criteria; found a hollow ignore_changes test + 3 coverage gaps → lead
  fixed (25 invariants; probes 11/11 caught).
- Shipped PR 1: c3786db pushed; demo pr-media 5d8410f; PR #261 (Part of #120); Agent Review;
  progress comment posted.
- Dispatch: pr-reviewer on #261 once CI finishes. Mandatory before merge.
- pr-reviewer: PASS @ c3786db. Merged #261 into dev (9a0ab19). Merge brief on #120; AC3 ticked;
  Status back to In Progress.
- PR 3: #262 (.claude/settings.json deny rules, AC6), owner review; lead won't merge.
- PR 2 branch feature/120-image-scan. Dispatch (continue devops): Dependabot docker x3 + Trivy scan
  job without id-token, covering built and reused digests (threat model T5a/T6), + pr-reviewer runbook
  notes 2/3. Owner review (.github).
- Outcome devops PR 2: dependabot docker x3; deploy.yml scan job (contents: read, no id-token) builds,
  scans and saves images; development loads them, checks IDs before auth, pushes new tags, and
  pulls and scans reused digests (fail closed); Trivy 0.77.0 checksum-pinned binary; trivyignore with
  expiry; 11 new invariants; zizmor clean. Cost $0 (public repo); artifact storage watch.
- QA not dispatched for PR 2: no app code. Invariant tests (526 OK) plus zizmor are the evidence, and
  security re-runs them.
- Dispatch: security-reviewer (audit PR 2). Mandatory: OIDC token scope, supply chain, secrets in CI.
- Dispatch: policy-reviewer (PR 2). New dependency (Trivy) and a contract change (deploy pipeline).
- Outcome policy PR 2: ESCALATE (gate strictness; artifact handoff approval) + BLOCKING suspected
  telemetry (lead confirmed the flags exist in 0.77.0 --help) + non-blocking items.
- Outcome security PR 2: no blocking; LOW: strip creds + offline flags for the post-auth scan,
  cosign verification, a download-artifact residual note, dependabot line endings, runbook base bump.
- Owner decisions 2026-12-20 (verbatim): gate → "Block the whole deploy (Recommended)"; handoff →
  "Approve both actions (Recommended)". Recorded on #120 with cost + DAT-5.
- Dispatch (continue devops): PR 2 fix round.
