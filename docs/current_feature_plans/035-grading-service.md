# Completed-transcript grading (#35)
Branch: feature/35-grading-service · Lead run: 2026-12-07 · Status: ready (draft PR; merge held on #47 & PR #179)
Intent: separate grader; #66 completed-only input; #59 report; fixed RC-17 aggregate; fail-closed calibration gate and crisis seam.
Change surfaces: grading domain, service architecture, transient sensitive content, pinned model provider.
Likely touch points: services/grading/, specs/035-grading-service/, docs/POLICY.md, docs/lab3/implementation-plan.md, report/report-contract.v1.md; report contract schema unchanged.
Coordination: #20 overlaps session/speech/infra; grader stays separate and consumes committed handoff fixtures/schema without session code changes.
