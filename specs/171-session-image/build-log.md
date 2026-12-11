# Build log — 171 session image from CI

- 2026-12-04: Gates pass (Reviewed, Ready, no blockers). Branched from origin/dev. Status set to In Progress.
- Lead design: a `"built"` sentinel instead of a pinned practice digest. It matches accounts (every
  staging merge rolls the reviewed source), and staging merges are the owner's approval (AG-9).
  Rejected: pinning a practice digest, which means a PR for every session change and a two-PR first rollout.
- The key goes in through one owner `gcloud run services update --image --update-secrets` (a single
  revision), followed by a Terraform apply with inject=true. Terraform can't set the image (it ignores
  image changes), and injecting the key while `hello` runs is forbidden. CI never touches a secret.
- The rollout decision lives in a tested Python helper (scripts/ci/deploy/session_rollout.py). The
  workflow bash stays minimal.
- Routing: security-reviewer (audit). Reason: secrets wiring, a new IAM binding and a deploy
  validator relaxation are mandatory triggers. policy-reviewer: the diff touches a service deploy
  contract and ARCHITECTURE §9 boundaries.
- Reviews on 1e23f04: policy-reviewer FINDINGS (2 blocking doc items, no violation, no ESCALATE). security-reviewer FINDINGS (2 MEDIUM, 6 LOW, not blocking). All dispositions are in review.md. Fix round 1 applied by the Lead.
