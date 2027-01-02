# Build log: 287-overlap-conduct-persona

- Issue #287, step 1 of `docs/decisions/voice-latency.md`. Owner, 2027-01-01: "Overlap and stream".
- Branch `feature/287-overlap-conduct-persona`, started on top of #293 (in review) and moved to `dev` once that merges.
- Route: the Lead builds it. The change is one method, and the risk is in the finishing orders, so the tests come first.
  - qa-tester: does each outcome really match today's in both orders, and does anything keep running?
  - security-reviewer: can a reply that the check would have stopped leak through a log, an error or a race?
  - policy-reviewer: does the new order still meet SAF-1 to SAF-3, DAT-1 and DAT-7?
  - pr-reviewer: required before the merge.
- Tests first: 9 of 18 failed on the old code, each for the right reason. The other 9 fix outcomes that must not change.
- Six deliberate breaks of the change: two tests missed theirs at first (the persona called twice, and a slow call left
  running) and were strengthened. All six are caught now.
- The log test was empty at first, because the harness kept the failed call alive and Python never reported it. Its setup
  is now its own function.
- Mistake, fixed: `ruff format` over the whole tests folder rewrote 11 unrelated files. They were restored from git.
- The review of #293 found that a "before" timing run wasn't possible (LOW thinking isn't deployed). #289 now logs the
  check's time, so one run gives both orders. `voice-latency.md` is corrected here.
