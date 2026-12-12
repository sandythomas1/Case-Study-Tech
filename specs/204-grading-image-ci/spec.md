# #204 Build and roll the grading service image in CI

Issue: https://github.com/sandythomas1/Case-Study-Tech/issues/204 · Milestone: Update #3 · Grading & safeguards
Follows #68 (route, Dockerfile, Terraform). Guardrail AG-7. `.github/` changes wait for the owner.

## Outcome

A `staging` deploy builds the reviewed grading image and rolls it to the development project, so that
once the owner switches live grading on (#68 runbook §6.3), End session returns a real written report.
Before that, the security finding that forbids any real grading image (S12) is closed.

## Requirements

- R1. `.github/workflows/deploy.yml` builds `services/grading/Dockerfile` with the repo root as context,
  tagged by the source of every path the image copies, reused when unchanged, pinned by digest, and
  rolled the same way as accounts and session (callee first).
- R2. `scripts/ci/deploy/deploy_config.py` accepts `"built"` for `gradingImage` (the image this run
  builds) as well as the digest-pinned placeholder; nothing else. `infra/environments/development.json`
  switches to `"built"`.
- R3. **S12 closed (owner, 2026-12-12, verbatim: "Drop grading's Firestore perms (Recommended)").**
  `cst-grading` holds no `datastore.*` permission. The `cstGrading` binding is removed; the role
  itself stays (custom role IDs can't be reused for weeks), disabled and without `entities.create`.
  The future score writer (#40) adds its own narrow, conditional grant.
- R4. Runbooks (`ci-deploy.md`, `session-grading-deploy.md`, `infra/session-grading/README.md`) give the
  order: owner applies the S12 Terraform change, then merges into `staging`; the validator text and
  the S12 gate are updated; the §6.2 checks (G5, G8) run on the real image.
- R5. The health check verifies grading runs the image this deploy built.

## Acceptance criteria (from the Issue)

- AC1. A CI run builds and rolls the grading image to dev.
- AC2. A non-session caller gets 403 from the grading service, and the session service's call succeeds.
- AC3. A synthetic session ended on staging shows a written feedback report.

AC1–AC3 are live: they are proven after the owner's Terraform apply and `staging` merge. Before merge,
offline evidence: workflow invariant tests, validator tests, `terraform test`, and a local image build
or the image-contents test.

## Non-goals

- Production roll (owner, AGT-6). Turning live grading on (the owner runs §6.3). The #40 score writer.
- The other #104 findings (S1, S4, S6, S7).
