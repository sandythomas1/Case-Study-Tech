# Plan

- Reuse the completed handoff and exact citation matcher. Check every generated strength and next step before assembling a report. Require a turn reference for every generated item so unsupported performance claims cannot pass as generic advice. The shared report format still permits other producers to omit evidence on purely prospective next steps.
- Keep quotations and numbered turn references in the structured evidence, where exact excerpts and speakers can be checked against the original turn. Run a separate normalization check for instrument names in generated prose.
- Treat an explicit rejection from the existing contextual evidence validator as a failed attempt. The validator's richer responsibility and the separate calibration requirement remain in force. A valid citation establishes traceability, and contextual relevance requires judgment.
- Reuse the content-free evidence failure envelope. The grader cannot infer that the app still holds the conversation. Issue #68 owns whether retry is available.
- Bump the prompt and scoring policy versions. Existing exact-configuration approvals must not transfer to the revised evidence policy. After merging `dev`, #35 had already released 1.1.0, so #36 is 1.2.0.

## Accepted gap against implementation plan §3.5

§3.5 requires each cited turn to support the claim it backs. Only a contextual evidence validator can judge that, and the MVP configures none while #47 is deferred.

- **Owner decision, 2026-12-11, verbatim:** "Allow citation-only (Recommended)".
- **Behavior:** with no contextual verdict, written feedback ships as `narrative_only` when every quote and turn reference traces to the transcript (turn, speaker and exact excerpt) and the feedback prose carries no quotation or turn number. Any untraceable citation fails as `evidence_check` with no score. An explicit rejection fails the same way.
- **Numbers:** still require an affirmative contextual verdict and then the #47 exact-configuration approval. On the citation-only branch, calibration is never consulted.
- **Where:** the `CITATION_ONLY` branch in `GradingApplication.grade` (`services/grading/cst_grading/application.py`), documented in `services/grading/README.md` under "Citation-only narrative (accepted gap)" and pinned by `services/grading/tests/test_citation_only.py`.
- **What stays open:** a traceable quote can still sit under a strength or next step it does not support. The gap closes when a contextual validator is injected.
