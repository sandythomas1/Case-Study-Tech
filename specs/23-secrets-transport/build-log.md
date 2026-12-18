# Build log: #23 secrets and transport

- 2026-12-18. Owner: "/build work on 3 issues in parallel on the workflow board". Picked with #76 and #187: Ready, Critical, in the owner's 2026-12-16 pick list, no file overlap. Worktree ../cst-23 (parallel exception), removed after push.
- Start checks 0–4 passed (configuration matches dev; Ready; #18 and #51 closed; no open decision).
- Finding: gitleaks 8.30.1 exits 0 on a Google-shaped key planted in the string table of the real Android bundle; the new check exits 1. The unmodified web, Android and iOS exports are clean (225 files).
- Lead decision (L1): fix in `check_client_vendor_free.py`, which CI already runs over the same exports, not with a custom gitleaks rule. A gitleaks config change is an owner decision and lives in `.github/`.
- No implementer, architect or devops: small, well-understood change, written by the Lead test-first where it adds logic.
- Dispatches: security-reviewer (audit; the diff handles key patterns, a secret-copy script and logging of credentials) and qa-tester (independent proof of AC1–AC3, including trying to get a key past the check). Policy-reviewer: the diff touches logging tests and secrets docs; asked to check RC-06 and the scope boundary with #104 and #120.
- Review round 1: no Critical or High. One policy blocker (the `latest` rule conflicted with #104) and 13 lower findings fixed; two accepted with reasons. See review.md.
- Fix-round recheck: qa-tester (changed parts, re-recorded demo) and security-reviewer (rewritten runbook only).
- Review round 2: QA PASS on all ACs and R1–R6; security's two Mediums closed, six new Lows fixed. Demo re-recorded at 258a058 and checked by the Lead.
- Dispatches: 5 (security 2, QA 2, policy 1).
- CI green on a499ca3 (250 client files, 142 commits, 464 script tests). Active plan removed before the merge; final roster: security-reviewer, policy-reviewer, qa-tester; the Lead implemented.
