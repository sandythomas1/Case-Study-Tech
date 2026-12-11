# Verification — #171 session image from CI

Branch `feature/171-session-image`. Run on 2026-12-04 by the Lead.

| AC | Evidence | Result |
|---|---|---|
| AC1: a staging deploy builds and pushes the session image once per source tree, then rolls to that digest | Workflow invariant tests: build from `services/session` into `practice/session`, tagged `src-<git tree>`; roll only the decided image. Local `docker build services/session` succeeded. The live run log comes from the first `staging` deploy after merge. | PARTIAL: offline evidence now, run log after the owner's merge |
| AC2: the validator refuses a tag, a foreign registry or project, and a real grading image | `test_deploy_config.py` (rejected images for both fields, `built` refused for grading and malformed for session). Demo transcript. | PASS |
| AC3: after the owner runbook, session starts with the key; approved starts, unapproved refused | Owner steps in runbook 3a, steps 6–7. A local container without the key exits at startup on `state_signing_key`. With a throwaway key it gets past config and key decoding, then needs Google credentials, which only Cloud Run has. | PENDING OWNER (AGT-6) |
| AC4: the key is never injected while session runs the placeholder | `session_rollout.py`, 16 tests: placeholder refused while any secret is mounted; `wait` changes no image. Workflow invariants: wait never updates; fresh recheck before the roll; CI never wires a secret. Terraform validation plus 2 `terraform test` runs. Runbook 3a order. | PASS (offline). The owner's plan review is part of 3a step 6 |

## Checks

| Command | Result |
|---|---|
| `python -m unittest discover -s scripts/ci/tests` | 241 tests, OK |
| `terraform -chdir=infra/session-grading test` | 12 passed, 0 failed |
| `python -m unittest discover -s infra/session-grading -p "test_*.py"` | OK |
| `terraform fmt -check` (ci-deploy, session-grading); `terraform -chdir=infra/ci-deploy validate` | clean, valid |
| `docker build services/session` | succeeded |

The `infra/ci-deploy` plan (one added binding: `roles/artifactregistry.writer` on `practice` for `cst-deploy`) is the owner's to run (AG-9). Expect `1 to add, 0 to change, 0 to destroy`.
