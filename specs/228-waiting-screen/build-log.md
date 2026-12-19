# Build log: #228 waiting screen

- 2026-12-19. The last of the owner's 2026-12-16 picks. The wording was approved today, so Backlog → Ready → In Progress. No cost.
- Roster: Lead, qa-tester, policy-reviewer. Skipped: ux-language-advocate (the owner approved the words and Figma fixes the layout),
  architect (no new boundary), security-reviewer (no auth, rules or stored data).
- The browser spec caught a defect the unit tests couldn't: after a failed end the thread jumped to the newest message. Fixed in `Thread.tsx`.

## Dispatches
1. DONE qa-tester. Routing: the Lead wrote the screen and its tests; I expect independent proof of the failed-end and time-limit
   paths, by text and voice, and of focus and announcements.
2. DONE policy-reviewer. Routing: the conversation stays in memory behind the screen and student text changes; I expect a check of
   the data rules (DAT-1), the safety and conduct rules, and the wording.
- Outcomes: policy, nothing blocking; stale documents fixed here, the leave question's wording filed as #251. QA, 4 of 4 proven, plus a
  microphone that stayed on behind the waiting screen. It was there before, but this screen hides the voice controls, so it was fixed
  here rather than deferred, with three small regressions.
3. PENDING qa-tester (same agent). Routing: the fixes touch capture and announcements; I expect its own reproductions to come back clean.
4. PENDING pr-reviewer. Routing: required before an agent merges; I expect a cold check of each criterion on the final commit.
