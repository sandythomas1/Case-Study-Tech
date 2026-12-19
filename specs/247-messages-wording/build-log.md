# Build log: #247 "messages" wording

- 2026-12-19. Raised by #216's policy review and QA. The owner chose the wording the same day. Ready → In Progress. No cost.
- Roster: Lead, qa-tester and policy-reviewer (the project requires both when user-visible text changes).

## Dispatches
1. DONE qa-tester. Routing: the Lead changed the words and their test; I expect proof that the screen, export and one-message case agree.
2. DONE policy-reviewer. Routing: text a student reads changes; I expect a check that it is still true to `turn_count` and that no document promises the old words.
- Outcomes: QA pass, 2 of 2; it added the missing "1 message" test. Policy: nothing blocking, and the sentence is true to `turn_count`.
  Both found the same stale line in #38's old browser script; fixed. PR #249 into dev. 2 dispatches.
