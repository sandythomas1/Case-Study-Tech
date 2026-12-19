# Build log: #252 microphone off in text

- 2026-12-19. Ready → In Progress. No cost, no owner decision. Taken before #104 because a live microphone is a privacy fault.
- Roster: Lead, qa-tester, policy-reviewer, pr-reviewer. Skipped: security-reviewer (no auth, rules or stored data), ux (no visible change).

## Dispatches
1. qa-tester. Routing: the Lead wrote the fix and its tests; I expect independent proof that voice still works after the check.
2. policy-reviewer. Routing: audio capture is session data; I expect a check against the data rules only.
3. pr-reviewer. Routing: required before an agent merges.
