# Build log: #289

- 2027-01-02. Base `dev` at 1eae411. No blockers, Status Ready. Cost and approval note posted on the Issue.
- Lead builds it. No implementer, because the change is small and needs the lead's picture of #287.
- **One line, not two.** `session_turn` already had the persona's time, but nothing joins it to a voice turn. So the
  `voice_turn` line now has both calls' own times. That changes what `persona_ms` means on that line.
- **The allow-list grew by one name,** `conduct_ms`, in the canonical copy and the two others (owner's copy rule, #63).
- **The ending line** (`voice_turn_conduct_ended`) has `duration_ms` instead of `persona_ms`, because it also covers
  closing the record.
- **Percentiles are nearest rank,** like the speech bench (#20), so the two can be compared.
- **The log command was tried** on the development project, read-only. The service is called `session`, not
  `cst-session`, and my first version returned nothing.
- It also showed 26 live turns from 14 and 15 December, where the plan knew of 3. Recorded in `voice-latency.md`.
- Checks: 2,940 session tests pass, 4 skipped; accounts 802 and grading 861 pass. `ruff` and `mypy` are clean in all three.
  19 deliberate mistakes are each caught, from a passing start.
- Dispatch: qa-tester, to test the log line and the script as the owner will use them, and that #287's behavior is the same.
- Dispatch: policy-reviewer, because the log line and its allow-list changed (DAT-7).
- No security-reviewer: no auth, access, secret or student data changes. The one new log field takes a number only.
- policy-reviewer on 966782a: nothing blocking, 6 notes. All used: the calculated total isn't the December app, turns the
  script didn't count, the bench did time playback, the baseline's method, the field list in the accounts README, and the
  Issue's old text.
- qa-tester on 966782a: R5 only partly met, the rest proven. Several kinds of untimed turn weren't counted. Now each one
  that writes a log line is counted by its reason. In 64 turns the calculated total equalled the real old order exactly.
- The documented steps were run for real against the development project, read-only.
- After these fixes: 2,976 session tests pass, 4 skipped. 24 deliberate mistakes are each caught.
