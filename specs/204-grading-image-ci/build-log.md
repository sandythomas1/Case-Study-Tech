# Build log: #204 grading image in CI

- Started 2026-12-12 from `/build finish milestone 3, i merged 207 and you can run terraform apply`.
- #68: PR #207 merged by the owner (929e4b4). Done in Dev set by hand (no `PROJECT_BOARD_TOKEN`). §6.1 plan
  on dev: 7 add, 2 change, 0 destroy, no `grading_url_is_served` warning, the same as the runbook.
  `terraform apply` is blocked for the agent by the auto-mode policy (`Bash/PowerShell(terraform apply *)`).
  Handed to the owner as HUMAN ACTION; the saved plan is `infra/session-grading/grading-records.tfplan` (gitignored).
- Owner (AskUserQuestion), verbatim: "Approve #204 now (Recommended)". Human Review set to Reviewed, Status
  to Ready, #204 added to Milestone 3, owner quoted on the Issue (AGT-4). Gates 0–5 passed (#68 is Done in Dev).
- Gate found: runbooks and `deploy_config.py` forbid a real grading image until S12 (#104) is resolved
  (`cstGrading` has project-wide `datastore.entities.create`; a grading bug could write a deletion marker).
  The grading code has no Firestore client. Owner (AskUserQuestion), verbatim: "Drop grading's Firestore
  perms (Recommended)".
- Branch feature/204-grading-image-ci from origin/dev.
- Roster: devops (build), then qa-tester + security-reviewer (audit, mandatory: IAM and CI deploy identity) +
  policy-reviewer (access/deploy of a service) in parallel. No architect (no new contract or store), no ux (no
  user-visible change).
- Dispatch: devops, build R1–R5. Routing: can the deploy build a repo-root-context image whose tag tracks every
  copied path, and can S12 be closed by removing the binding without a destroy that loses a reusable role ID?
- Outcome (devops, continued once after the turn limit): DONE. publish_image helper; grading built from the repo root
  with BuildKit, tag src-<sha256> over Dockerfile + dockerignore + 13 COPY sources (invariant test parses the
  Dockerfile); rolled only when gradingImage is "built" (grading_rollout output, health check uses it); validator
  accepts built|placeholder; development.json -> built; cstGrading binding removed, role DISABLED with databases.get
  only; new grading_identity.tftest.hcl + static drift test; runbooks/READMEs/decision doc. scripts/ci 445 OK, infra
  44 OK, grading 802 passed, terraform test 22/22, fmt/validate clean, zizmor clean. Docker daemon not running: no
  local build. S12 plan delta: 1 change (role) + 1 destroy (runtime["grading"] binding), nothing else.
  Open: merge order (real image could reach staging before the S12 apply); devops recommends runbook gate (A).
- Phase 5 dispatches, in parallel:
  - security-reviewer, audit. Routing: mandatory (IAM change, CI deploy identity, repo-root build context next to the
    WIF credential file); does the build leak anything into the image, and does the merge order need a code gate?
  - policy-reviewer, audit. Routing: the diff changes a service's deploy and its access (AG-7, ARCHITECTURE §5–§8);
    do docs and invariants still agree?
  - qa-tester, verify. Routing: independent rerun of every suite plus the transcript demo GIF for this CI/infra change.
- Outcome (policy-reviewer): one BLOCKING doc item, ARCHITECTURE §3 grading-records row still recorded the #68
  early-claim risk; fixed by the Lead, plus the optional clause at §5 "Only the grading service writes scores".
  Non-blocking: S12 gate moves from code to the runbook order (security-reviewer to rule); the PR waits for the
  owner (.github/); keep the unrelated SDD .docx deletion and untracked output/ files out of the commit.
- Outcome (security-reviewer, audit): no CRITICAL/HIGH. MEDIUM: S12 order enforced only by the runbook; recommends
  option B (ship gradingImage as the placeholder, flip in a one-line follow-up after the S12 apply). LOW: mutable
  practice tags + predictable src-<hash> (cst-build is a writer; ci-deploy comment overstated); unpinned base image
  and uv install; no real-docker check of the dockerignore. Build context, validator, injection and S12 closure verified.
- Lead decision (L1): option B. Makes the unsafe state unreachable before the owner's #186 staging promotion, and the
  demo loses nothing (live grading needs the apply anyway). This PR is `Part of #204`; the flip PR says `Refs #204`.
  development.json back to the placeholder; test, runbooks (S12 gate), ci-deploy comment updated. scripts/ci 445 OK,
  ci-deploy fmt clean. LOWs: comment corrected; immutable tags + digest pinning suggested on #120 (covers the same
  gaps for accounts) as a comment, scope left to the owner; post-build image listing accepted (explicit COPY lines,
  invariant test pins them).
- Outcome (qa-tester, verify, continued once after the turn limit): PASS offline after option B. scripts/ci 445,
  infra 44, grading 802 (+ruff/mypy), terraform test 22/0, synthetic-fixture check, zizmor clean. Tag probe: 21/21
  copied-path changes change the tag, 7/7 outside edits don't. Validator 54 cases, 0 mismatches. Mutations caught.
  Transcript GIF (27.8 s). AC1–AC3 pending live.
- review.md written; no open blocking finding. Ship: PR into dev, `Part of #204`, waits for the owner (.github/).
- Shipped: PR #208 into dev (Part of #204), waits for the owner's review (.github/). #204 → Agent Review. Demo on pr-media 4d593b6.
- Closed. Roster: devops (1 continuation), security-reviewer, policy-reviewer, qa-tester (1 continuation): 6 dispatches.
  Lessons: Issue wording understating an inherited gate; ship-dark-then-flip for infra-first ordering; auto-mode apply deny and `!`.
- 2026-12-12 owner ran the #68 apply: partial. Created cstGradingRecordCreate, firebaserules API, the conditional
  binding, the grading-records database, the TTL field (~6 min) and grading's env/custom_audiences. Failed:
  google_firebaserules_ruleset (403: firebaserules needs a quota project with user ADC; consumer was gcloud's
  OAuth project). Not reached: release, session env change.
- Lead: fresh plan on feature/204 with GOOGLE_BILLING_PROJECT=casestudy-tech-dev-2e03d0 and USER_PROJECT_OVERRIDE=true:
  2 add (ruleset, release), 2 change (session drops CST_GRADING_URL; cstGrading → DISABLED), 1 destroy
  (runtime["grading"]). That is the #68 remainder plus S12, nothing else. Saved as finish.tfplan (gitignored).
- Owner applied finish.tfplan: 2 added, 2 changed, 1 destroyed. Live: G1 us-central1/NATIVE/delete protection on/PITR
  off; G2 claims.expires_at ACTIVE; G3 200 (the runbook's %2F form returns 400 and needs x-goog-user-project; fixed);
  G4 condition on grading-records; check 10 cst-grading = cstAgentPlatformInvoke only; cstGrading DISABLED with
  databases.get; session env has no CST_GRADING_URL. S12 closed live.
- Lead (L1): the S12 apply and check 10 are done, so the option-B flip goes into #208 itself instead of a separate PR
  (the unsafe order is no longer reachable). gradingImage → "built"; test, runbooks updated; PR now `Refs #204`.
  Runbook: quota-project env (GOOGLE_BILLING_PROJECT + USER_PROJECT_OVERRIDE) added to every token block, G3 fixed.
  scripts/ci 445 OK, synthetic-fixture check passed. Remaining live: G5–G8, AC1–AC3 after the staging deploy.
