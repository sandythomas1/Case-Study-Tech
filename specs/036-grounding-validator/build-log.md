# Build log

- Owner authorized the one-time stacked start for #36 with "yes" on 2026-12-07. The documented gate found #36 Ready/Reviewed and #35 In Progress in PR #180.
- Started at f3a336df621e8093767c44c5cd58b720932313c5 from origin/feature/35-grading-service. The lead tracks overlap here to stay within the owner's two-directory boundary.
- Domain expert, consult. Check how the issue's grounding requirement applies to prospective next steps and whether the accepted design calls for semantic verification beyond citation traceability.
- Security reviewer, threat-model. Assess fabricated evidence that could reach the report or score receipt and confirm that checks can stay in memory without expanding transcript access.
- Domain and security consultations confirmed that the report contract permits uncited future advice, an explicit contextual rejection must suppress the report, and a transcript match cannot confer semantic approval. The implementation narrows the grader's output to evidence-linked recommendations. It preserves the existing contextual attestation boundary.
- Implementer, build. Own grading-service changes and unit/integration coverage while the lead prepares independent Playwright evidence. The implementation needs to cover untrusted output and scoring eligibility together.
- Implementation completed within the grading service. The lead added regressions for invented multiline quotations, unsupported turn references in prose, and additional spellings of instrument labels.
- QA tester, verify. Independently prove all three Issue criteria through the grader entry point and look for gaps in rejection before score acknowledgement.
- Policy reviewer, audit. Confirm the feature-only diff preserves the report contract and retry authority, and that data handling and the calibration gate honor policy.
- Security reviewer, audit. Check the finished guard for reachable citation, score receipt, instrument-label, and sensitive-data bypasses.
- QA and security found that checking individually formatted prose citations missed an invented plural turn list and unfamiliar quote delimiters. The fix keeps turn numbers and verbatim excerpts in structured evidence, which independent tests exercise, and adds separator-delimited instrument label cases.
- QA tester, retest. Reproduce the former plural-reference failure and confirm the final test suite and all three Issue criteria.
- Security reviewer, targeted recheck. Confirm the known quote, plural citation, and underscore-label cases no longer pass the grading boundary.
- QA retest cleared all three Issue criteria. Security retest confirmed prior plural-reference, quote delimiter, and instrument-label cases are rejected. Shared anchor and report checkers plus 242 shared CI tests pass.
- Policy review found that §3.5 requires the cited turn to support the claim. The #35 default permits narrative feedback while the contextual verdict is absent. Owner decision requested on whether to require an affirmative verdict for all feedback or explicitly permit a citation-only narrative fallback.
