# 264 — Give grading enough time to grade a full 10-minute session

Issue: #264 · Base: `dev` · Branch: `feature/264-grading-deadline`

## Outcome

A student who practises for the full 10 minutes gets a report. The grader no longer gives up after
45 s on the model call (60 s for the whole grade) when the infrastructure already waits 120 s.

## Requirements

- R1. The model-call deadline and the whole-grade deadline sit inside the grading service's 120 s
  Cloud Run timeout, with the whole-grade deadline above the model-call deadline.
- R2. The AD-3 order holds: model call < whole grade < grading request (120 s) < the session's call
  to grading (130 s). No infra, gateway or client change.
- R3. A test reads the grading timeout from `infra/session-grading/main.tf` and fails if either code
  deadline reaches it.
- R4. A grade that still runs out of time fails as today: reason `timeout`, retryable, no partial
  score.

## Acceptance criteria

1. Grading allows a model call that takes longer than 45 s and finishes before 120 s.
2. A model call that never answers still ends as a retryable `timeout` failure before 120 s.
3. A test ties both code deadlines to the AD-3 chain in Terraform.
4. Grading tests, lint and type checks pass.

## Non-goals

- Making grading faster (prompt, model or thinking changes).
- Changing any infra, gateway or client timeout.
