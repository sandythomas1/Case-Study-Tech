# Grounded feedback examples

Issue #36 · Reviewed · 2026-12-07

## Outcome

Students can trace each feedback example to the completed simulated conversation. If the grader cannot establish that trace, it returns the report contract's failure result without a score or saved record.

## Requirements

1. Trace each quoted or paraphrased example to specific transcript turns.
2. Check cited turn numbers, speakers and original quoted text. Reject missing or invalid evidence before reporting or acknowledging a score.
3. Preserve developmental score labels and prevent feedback from presenting an MITI score.
4. Keep the existing failure and retry contract. #68 owns live retry availability and client wiring.

## Acceptance criteria

- A fabricated turn reference rejects the report.
- Every example in a valid report links to an existing turn.
- MITI never appears as a score label.

## Scope

Work is limited to the grading service and this feature's evidence. RC-18, RISK-01, POLICY SCO-4 and SCO-6, and the #59 report contract govern the change.
