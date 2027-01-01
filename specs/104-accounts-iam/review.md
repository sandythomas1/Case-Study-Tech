# Review: #104, PR #256

Reviewed at acfc5b1 on 2026-12-19. No critical or high finding.

| Source | Finding | Disposition |
|---|---|---|
| QA | A double click could drop a good sign-in | Fixed, with a test |
| QA | Tests missed a removed one-use guard, a logged nonce, a second secret grant and four job faults | Tests added |
| QA | 100 tampered markers could hold up the purge of completed ones | Deferred to #257; needs a compromised service |
| Security | The session-grading step had no flags and expected the wrong plan (medium) | Fixed in the runbook |
| Security | Key rotation printed the admin UID; the pinned numbers weren't rechecked; signing-key and Deepgram steps could use the wrong version; general rollback missed the #104 order; state-bucket check was incomplete | Fixed in the runbooks |
| Security | Open weaknesses are described in a public repository | Accepted: same practice as earlier threat models. Live findings stay out |
| Policy | The accounts service can write a deletion marker for any user (escalated; predates this) | Owner, 2026-12-19: fix before real students, #257 |
| Policy | ARCHITECTURE flow 1 and §3, and one comment in `session.ts`, were out of date | Fixed |
| PR review | The rollout missed two Terraform settings, and its rollback could pick a revision with the new image | Fixed in the runbook |
| Policy | S17, S20 and S22 were deferred to #104 without a criterion | Moved to #258 |
