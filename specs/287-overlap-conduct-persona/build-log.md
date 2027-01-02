# Build log: 287-overlap-conduct-persona

- Issue #287, step 1 of `docs/decisions/voice-latency.md`. Owner, 2027-01-01: "Overlap and stream".
- Branch `feature/287-overlap-conduct-persona`, started on top of #293 (in review) and moved to `dev` once that merges.
- Route: the Lead builds it. The change is one method, and the risk is in the finishing orders, so the tests come first.
  - qa-tester: does each outcome really match today's in both orders, and does anything keep running?
  - security-reviewer: can a reply that the check would have stopped leak through a log, an error or a race?
  - policy-reviewer: does the new order still meet SAF-1 to SAF-3, DAT-1 and DAT-7?
  - pr-reviewer: required before the merge.
