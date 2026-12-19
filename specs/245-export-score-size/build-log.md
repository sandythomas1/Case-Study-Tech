# Build log: #245 export score size

- 2026-12-19. Found while reviewing #216's QA screenshots. Filed, refined to Ready and claimed the same day. No cost, no open decision.
- Roster: Lead, then qa-tester, which CLAUDE.md requires after every code change. No wording, contract, data or access change, so
  no policy or security review.
- Built on top of #216 (PR #244), because both change the export.

## Dispatches
1. PENDING qa-tester. Routing: the Lead wrote the fix, the test and the browser spec; I expect independent proof that no state
   prints a sentence large and that nothing else on the exported page changed.
