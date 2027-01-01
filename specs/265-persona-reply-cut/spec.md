# 265 — Stop cutting the practice client's replies off mid-sentence

Issue: #265 · Base: `dev` · Branch: `feature/265-persona-reply-cut`

## Outcome

The practice client never stops mid-sentence. The persona request leaves room for thinking plus a
full reply, and a reply that still hits the cap is shown only up to its last complete sentence.

## Requirements

- R1. The persona request sends `thinkingLevel: LOW` and an output cap of 1024 tokens (the conduct
  check's precedent on the same model).
- R2. A `MAX_TOKENS` reply reaches the student ending at its last complete sentence.
- R3. A `MAX_TOKENS` reply with no complete sentence is the existing retryable `bad_reply` failure.
- R4. The request model stays closed: fixed values only, any other key or value refused.
- R5. No change to model pin, region, prompts, filters or the 12 s persona deadline.

## Acceptance criteria

1. Request-shape tests prove LOW thinking and the 1024 cap, and still reject any other key or value.
2. A mid-sentence `MAX_TOKENS` reply ends at its last full sentence (unit test).
3. A `MAX_TOKENS` reply with no full sentence becomes the retryable persona failure (unit test).
4. Session tests, lint and type checks pass.

## Non-goals

- Tuning persona realism or prompts (#218 and the January Gemma work).
- A live latency or quality measurement (owner-run harness, if wanted).
