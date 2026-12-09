# Build log: 191-expo-patch-align (#191)

- 2026-12-09: Found during the Milestone 3 session (see specs/047-calibration-set/build-log.md). dev run
  48393802507 and PRs #189/#190 fail Student app at `npx expo install --check` (upstream Expo patches);
  every test passes. Filed #191.
- Owner (AskUserQuestion, 2026-12-09), verbatim: "Mark #191 Reviewed, fix now (Recommended)".
- Roster: Lead only (a one-command dependency alignment with a test run). No specialist would reduce a
  real uncertainty: no new dependency, no code, no user-visible change.
- `npx expo install --fix`: 5 listed packages plus react-native 0.88.1 → 0.88.2 (expo 58.1.2 expects it).
  The lockfile dropped the optional peer `@emnapi/*` top-level entries. Linux `npm ci` in CI is the check.
- Checks: see verification.md. One run hit the pre-existing wall-clock flake in
  `tests/web/voice-session.test.tsx` (real 1.3 s sleep, asserts the timer still reads ≥ 4:50; fails under
  load). It passed on the other two runs and isn't caused by this change. Filed separately.
- CI round 1: Linux `npm ci` failed, "Missing: @emnapi/core@1.11.3, @emnapi/runtime@1.11.3 from lock file".
  Windows npm had pruned the two optional peer entries. Restored them verbatim from dev's lockfile (same
  position and versions); Windows `npm ci` and `expo install --check` still pass.
