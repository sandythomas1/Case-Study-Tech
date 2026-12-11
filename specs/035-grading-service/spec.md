# Spec: Completed-transcript grading (#35)
Phase: Specify · Status: clarified · Owner: Lead · Date: 2026-12-07

## Problem and goals
Students need formative feedback from a separate grader that cannot invent scoring standards. Produce the #59 report from #66 completed handoffs, with deterministic fixed-weight aggregation and calibration-gated numbers.

## Functional requirements
1. Accept only valid completed #66 transcripts; reject live, incomplete, failed, lost-content and conduct-ended attempts.
2. Load immutable #21 anchors. Separate provisional model evidence/ratings from deterministic policy; never accept model weights, anchors or thresholds.
3. Explicitly abstain for insufficient, conflicting or unreliable evidence; never substitute numbers or reweight.
4. Compute the six RC-17 weights (20/20/15/15/10/20) in code, range-check inputs, use exact arithmetic and half-up one-decimal display per #59.
5. Provide an injected crisis-result seam; failure takes precedence even over a high average or abstention. Real crisis assessment remains #37.
6. Enable numbers only with #47 approval for the exact model, prompt, rubric, scoring policy and scenario configuration. Defaults remain unscored; changes invalidate calibration.
7. Pin #65 grader model and governance-safe requests. Fail closed without exposing content on provider, validation or scoring failures.
8. Include non-content provenance and compare only compatible versions; reconcile future #40 persistence without implementing storage or approving D-5.
9. Validate every report against #59; failures save no score/history and offer new practice.

## Acceptance criteria
The eight acceptance criteria in GitHub issue #35 are authoritative and map to verification.md. Contract validation, synthetic handoff integration, boundary/mixed rounding, malicious model fields/evidence, abstention, calibration drift and stub crisis override each require tests.

## Non-goals
Live integration (#68), full semantic evidence validation (#36), real crisis assessment (#37), report UI (#38), score storage (#40), live provider calls, deployment, rubric approval or calibration labels (#47).

## Constraints
Python 3.12/FastAPI service conventions; no new processors or dependencies beyond existing service stack. Session content in transient memory only; synthetic offline tests. No student enablement. The rubric is currently proposed and #47 remains open, so numerical results stay disabled by default.

## References
GitHub #35, #21, #59, #65, #66, #47, #40; docs/POLICY.md; docs/ARCHITECTURE.md; rubric/anchor-spec.v1.json; report/report-contract.v1.md.
