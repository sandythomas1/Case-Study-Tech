# Review — #165 access-contact wording

Review Depth: Standard. Reviewer: policy-reviewer (read-only), 2026-12-03. Verdict: **PASS**, no blocking finding, no escalation.

| # | Finding | Severity | Disposition |
|---|---|---|---|
| P1 | The new wording matches POLICY §1 (no instructor role) and ACC-6 (only the admin decides, and may re-approve a denied account). It's the owner's own OD-1 wording, so AGT-3 is met. | — | Confirmed |
| P2 | AC1's guard covers every `.ts`/`.tsx` in `src`, with an exact one-line allowlist (ETH-1). | — | Confirmed |
| N1 | The guard matches only "instructor", so "teacher", "professor" or "faculty" would pass. | Non-blocking | Accepted. AC1 is worded as "names an instructor". Widening the scan to words like `TA` or `faculty` would also hit identifiers in code, which would make the guard noisy. Revisit if other role words appear. |
| N2 | POLICY §1 calls the role "Admin", and the copy says "program administrator". | Non-blocking | Accepted. OD-1 is the owner's choice and POLICY §2 asks for plain language. Optional owner follow-up: add "program administrator" to POLICY §2 Terms as the student-facing name. |

Stale `apps/student/coverage/` and `dist/` still hold the old text. Both are gitignored build outputs and aren't part of the change.
