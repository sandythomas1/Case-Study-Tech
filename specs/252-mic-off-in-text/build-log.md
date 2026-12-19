# Build log: #252 microphone off in text

- 2026-12-19. Ready → In Progress. No cost, no owner decision. Taken before #104 because a live microphone is a privacy fault.
- Roster: Lead, qa-tester, policy-reviewer, pr-reviewer. Skipped: security-reviewer (no auth, rules or stored data), ux (no visible change).

## Dispatches
1. qa-tester. Routing: the Lead wrote the fix and its tests; I expect independent proof that voice still works after the check.
2. policy-reviewer. Routing: audio capture is session data; I expect a check against the data rules only.
3. pr-reviewer. Routing: required before an agent merges.
## Outcomes
- policy-reviewer on `90386de`: nothing blocking. Suspected a live microphone behind the lost and couldn't-start cards; confirmed by QA. A stale README sentence and two gaps in the spec, fixed.
- pr-reviewer on `90386de`: PASS. Void once the second commit landed.
- qa-tester on `90386de`: 3 of 3 criteria proven, 7 of 7 mutations caught, no regression. Four older faults in the same microphone handling.
- Decision (L1): fix all four here, not in new Issues. They are one fault to a student: the microphone doesn't match what the screen shows.

## Dispatches on the second commit
4. qa-tester, resumed. Routing: the rule now decides when a running voice session may listen; I expect proof that it never cuts one off.
5. policy-reviewer, resumed. Routing: its suspected finding is fixed; I expect a check of the new lines only.
6. pr-reviewer. Routing: a verdict counts for one commit.
## Outcomes on `74d3385`
- qa-tester PASS, policy-reviewer nothing blocking, pr-reviewer PASS, CI green. All three reviewers raised the message limit. Fixed here, because the same one-line rule decides it.
- Third commit: QA, policy and PR review again on the new lines only.
## Outcomes on `09ac163`
- qa-tester PASS with a test gap, policy-reviewer nothing blocking, pr-reviewer PASS, CI green.
- Fourth commit closes the gap: the rule's most important job is to leave a running conversation alone, and no test said so. No app code changed, so QA is not repeated; CI and pr-reviewer are.
