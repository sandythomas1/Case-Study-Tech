# 287: Run the conduct check and the persona together on a spoken turn

**Outcome:** a spoken turn takes about as long as the slower of its two model calls, not both added together.
Decision and design: `docs/decisions/voice-latency.md`, step 1 (#178). The Issue holds the acceptance criteria.

## Requirements

- R1. On a spoken turn, the conduct check and the persona call start together.
- R2. The check decides first. Nothing from the persona call is used, signed, returned or logged until it clears.
- R3. If the check ends the session or fails, the persona call is cancelled and its result is dropped, even if it had
  already finished or failed.
- R4. On a conduct ending, nothing waits between the decision and the session's grading record. A deadline that lands
  there must not lose the record (#68).
- R5. Every outcome, error code and log line is the same as when the calls ran in order.
- R6. No call is still running when the turn answers or is cancelled.
- R7. Text turns keep the check first.

## Not in this change

Speaking sentences in parallel (#288), timing it live (#289), and streaming (#290 to #292).
