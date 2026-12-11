# Completed-transcript grading (#35)
Branch: feature/35-grading-service · Lead run: 2026-12-07, resumed 2026-12-10 · Status: building (draft PR #180; merge held on #47 + owner Deep review)
Intent: separate grader; #66 completed-only input; #59 report; fixed RC-17 aggregate; fail-closed calibration gate and crisis seam. 12-10 resume: reconcile with rubric 1.1.0 (#179 merged), fix the secret-scan false positives, draft report contract v2 with the `not_determined` safety value (owner, 2026-12-09).
Change surfaces: grading domain, service architecture, transient sensitive content, pinned model provider, report contract (major v2), CI secret-scan ignore list.
Likely touch points: services/grading/, specs/035-grading-service/, report/ (v2 doc, fixtures, validation cases), scripts/ci/check_report_contract.py + its tests, .github/.gitleaksignore, docs/POLICY.md, docs/lab3/implementation-plan.md.
Coordination: #20 overlaps session/speech/infra (grader stays separate). #38 d2 consumes the report contract: the app stays on v1 until #38 d2 adopts v2. #36 (another session, worktree cst-36-grounding) branches from this PR's first commit and will need to merge this branch again.
