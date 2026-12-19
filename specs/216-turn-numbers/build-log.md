# Build log: #216 turn labels

- 2026-12-19. Same run as #240. Order: #104 is blocked on two owner decisions (recorded on the Issue), #120 is mostly live GCP
  work, #140 is Post-MVP, #30 was already met and is closed out. #216 is one of the owner's 2026-12-16 picks, and its one open
  decision was made. Backlog → Ready → In Progress.
- Start checks 0-5 passed. Cost and approval: not applicable. Branch from dev baabfed.
- Surfaces: user-visible text in the report (a number). No contract, service, data or access change. One new server test.
- Roster: Lead implements, qa-tester, policy-reviewer. Skipped: architect (no contract change), ux-language-advocate (the
  owner chose the wording), security-reviewer, domain-expert, critic.
- Lead decision (L1): compute the label from the cited number instead of carrying the conversation into the report. The
  report is meant to hold no transcript. The cost is a reliance on message order, so a server test now pins that order.

## Dispatches
1. DONE policy-reviewer. Routing: the diff changes text a student reads in the report and relies on a cross-service order; I
   expect a check that the report, export and contract rules still hold and that nothing about the conversation is newly kept.
2. DONE qa-tester. Routing: the Lead wrote the mapping and its tests; I expect independent proof in a real
   browser, including the export, voice sessions and a session cut off by the time limit.
- Dispatch 1 outcome (policy): no blocker, no escalation. Fixed: a wrong reason in spec.md and the code comment (a late reply is
  graded; the labels stay right), a display note in report-contract.v1.md section 9, and a stale assertion in #38's demo. Open for
  the owner: "Based on N turns" counts both speakers, so a 12-turn report has labels that stop at 6.
- Lead's checks: app suite 2532 passed, 0 failed, 2 skipped. Browser spec: the old build fails at both sizes, the new one passes 2 of 2.
  The first new-build run failed because the test's locator also matched the outer list items; only the locator changed.
- Dispatch 2 outcome (QA): pass, 2 of 2 criteria, no product defect. Every mutation was caught, including the export alone. One test added.
- PR #244 into dev. CI passed on 8681523. Demo: pr-media 27fb6b8. Final roster: Lead, policy-reviewer, qa-tester. 2 dispatches.
