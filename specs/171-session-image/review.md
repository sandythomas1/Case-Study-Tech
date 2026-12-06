# Review — 171 session image from CI

Review Depth: Owner decision. Reviewers: security-reviewer (audit) and policy-reviewer, both on 1e23f04.

| # | Source | Sev | Finding | Disposition |
|---|---|---|---|---|
| P1 | policy | BLOCKING | ci-deploy.md "What a development deploy does" step 1 still said session was placeholder-only | Fixed: steps 1, 3, 4 and 5 rewritten, and the steps renumbered |
| P2 | policy | BLOCKING | The same steps didn't mention the session build or the rollout decision | Fixed: new step 4 describes wait, roll and refuse |
| P3 | policy | non-blocking | Old one-time plans that pass `$hello` without the key flag would strip the key if rerun after 3a | Fixed: warnings in ci-deploy.md and #20 runbook O2. Terraform also refuses `inject=true` with hello (S7) |
| P4 | policy | non-blocking | Billing alert (L2-3) not a 3a prerequisite | Fixed: 3a step 2 (#20 O1 confirmed the $25 budget on 2026-12-03) |
| P5 | policy | info | The gate for a real session image moved from a code-owned file to the owner's staging merge | Accepted. #171 asks for exactly this, and it matches accounts. Called out in the PR |
| S1 | security | MEDIUM | TOCTOU: `wait` could roll `hello` over the owner's 3a revision, which inherits the key | Fixed: `wait` never updates the image (traffic only). `roll` decides again on a fresh read right before the update and stops on any change. Invariant tests cover both. 3a now says to start only with no staging deploy queued or running. Residual: a few seconds between the fresh read and the update. Compare-and-set with `services replace` was rejected as too heavy for one owner and serialized deploys |
| S2 | security | MEDIUM | The placeholder guard ignored other secrets (Deepgram env, secret volumes) | Fixed: the guard refuses the placeholder on any `secretKeyRef` env or secret volume (tests). The rollback doc uses `--clear-secrets` with `--image` in one command |
| S3 | security | LOW | An existing `practice/session:src-<tree>` tag is trusted. Writers are cst-build, cst-deploy and owners | Accepted, deferred. Same trust model as accounts, and only owner-controlled identities can write. Immutable tags wouldn't stop a tag pushed before CI builds. Follow-up: drop cst-build's practice writer once CI is the only session builder |
| S4 | security | LOW | Practice-repo writer lets cst-deploy push a grading image | Accepted. The validator still rolls only the placeholder for grading. Revisit with a separate grading repository in Phase 5 |
| S5 | security | LOW | `BUILT_IMAGE` accepted any project, and the live image wasn't sanitized | Fixed: `--repository` is matched exactly, and the live image must be printable with no whitespace (tests) |
| S6 | security | LOW | The 3a PowerShell check ignored case and didn't compare the digest | Fixed: `-cnotmatch`, and the described digest must equal the `@sha256` suffix |
| S7 | security | LOW | No Terraform guard against `inject_state_signing_key=true` with hello | Fixed: variable validation plus 2 `terraform test` runs |
| S8 | security | LOW | Secret-wiring denylist gaps. Base image not pinned by digest | Fixed: denylist extended (deploy, replace, env-vars-file, clear and remove secrets). Base-image pin deferred: same as accounts, a separate change |

No open blocking finding.
