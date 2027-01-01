# Build log: #269 toolchain advisories and Expo patch drift

## 2027-01-01 — Intake (lead)
- Found while starting the loop: PR #268 (workflow files only) fails the Student app job, so every
  branch does. Two causes: 10 high npm audit entries, and five Expo patch releases.
- Sandy's picks for this loop (2027-01-01): first repair CI and land #230 and #231; then "3 small app
  bugs (Recommended), Tuned Gemma persona plan #218, Faster voice design #178"; #251 wording "Leave
  before feedback (Recommended)".
- Gates 0–4 pass. Cost and approval: not applicable.

## Decisions (lead, L1)
- In-range fixes for js-yaml, node-forge, ws, terser and semver (`npm audit fix`, no `--force`).
- Overrides only where no in-range fix exists: `parse5` ^8.1.1 under jsdom and its types (test tooling),
  and `css-select` ^7 under react-native-svg (used only by `react-native-svg/css`, which the app doesn't
  import). Alternative lost: npm's own fix, jest-expo 47 and react-native-svg 10 (incompatible).

## Routing
- Lead implements (config-only change, no new logic).
- pr-reviewer: mandatory before the merge.
- qa-tester, policy-reviewer, security-reviewer: skipped. No code, contract, data or access change; the
  commands in the demo are the evidence.

## Outcome (lead)
- The first two full runs failed one test at Jest's 5 s limit. Cause: a cold cache, the same on `dev`.
  `testTimeout` is now 20 s (L0). Evidence in `verification.md`.
- A background run was stopped because the machine was low on memory. The suite then ran in three parts.
- The demo shows the test that timed out instead of the full suite, which CI runs.
