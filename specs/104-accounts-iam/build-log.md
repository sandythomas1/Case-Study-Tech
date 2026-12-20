# Build log: #104 accounts IAM and web nonce

2026-12-19. Branch `feature/104-accounts-iam` from `dev` at ecba2b5.

**Roster**
- `security-reviewer` (threat model, done): auth and IAM change; find what the spec misses. Result: `threat-model.md`.
- `security-reviewer` (audit): does the code close T1–T11, and does it open anything new?
- `policy-reviewer`: service contract, access and architecture text changed.
- `qa-tester`: prove each criterion independently of the author's tests.
- `pr-reviewer`: required before an agent merge.

**Owner decisions** (2026-12-19): keep `datastore.entities.update` and document why; nonce on web here, iOS and Android in #248.

**Choices**
- Native credentials are recognised by `aud` and `azp` differing, not by a configured client ID. A setting would have to be applied before
  the new image, which reverses the rollout order.
- The API and the job take different identity classes, so the API has no method that could disable a user.
- Secret versions are literals in the `.tf` files, because a `-var` value is not a reviewed change.
- The job also drops `CST_REQUEST_URI`, which only sign-in used.

**Outcomes**
- Security audit, policy review and QA ran on acfc5b1; dispositions are in `review.md`. CI was green on that commit.
- Policy escalated the deletion-marker risk. Owner: "Fix before real students". Filed as #257, which blocks #70.
- S17, S20 and S22 had no criterion here; filed as #258.
