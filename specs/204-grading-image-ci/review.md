# Review: #204 grading image in CI

Reviewers: security-reviewer (audit), policy-reviewer (audit), qa-tester (verify). No open blocking finding.

| # | Source | Severity | Finding | Disposition |
|---|---|---|---|---|
| 1 | policy | BLOCKING | ARCHITECTURE §3 grading-records row still recorded the moot #68 early-claim risk | **Fixed** (Lead): row now says grading holds no Firestore permission since #204 |
| 2 | security + policy | MEDIUM | S12 order (Terraform apply before a real image rolls) enforced only by the runbook | **Fixed** (option B): `gradingImage` stays the placeholder in this PR; the image is built and pushed but not rolled. A one-line follow-up PR flips it to `"built"` after the owner's S12 apply and check 10 |
| 3 | security | LOW | `practice` tags are mutable and the `src-<hash>` tag is predictable; `cst-build` is also a writer, and the ci-deploy comment overstated the guarantee | **Comment fixed.** Immutable tags suggested on #120, which already requires them for `accounts` (scope left to the owner) |
| 4 | security | LOW | Base image `python:3.12-slim` not pinned by digest; `uv` installed without hashes | **Deferred** to #120 (same requirement for accounts; comment added) |
| 5 | security | LOW | No real Docker build proves the dockerignore allowlist | **Accepted**: the image holds only explicit COPY paths, and an invariant test pins them to the tag list; the first CI build is the real run |
| 6 | policy | nit | ARCHITECTURE §5 "Only the grading service writes scores" could mislead readers about today's IAM | **Fixed**: clause added (#40 adds its own grant; none today) |
| 7 | qa | note | `terraform test` and the infra Python tests don't run in CI | **Accepted** (pre-existing); local evidence, plus the owner's plan review |
| 8 | qa | note | The validator accepts any `hello@sha256:` digest, not only the pinned one | **Accepted** (pre-existing, placeholder only) |

The PR changes `.github/`, so it waits for the owner's review (CLAUDE.md). It is `Part of #204`: AC1–AC3 are
live and are proven after the S12 apply, the flip PR and the `staging` deploy.
