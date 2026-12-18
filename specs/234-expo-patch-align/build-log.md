# Build log: #234 Expo patch alignment

- 2026-12-18. `/build keep working on the issues in the board`. Next pick was #73, but the Start gate failed: PR #233 (retire the Human Review gate) was unmerged. Owner, verbatim: "you can do all of this" (merge #233, switch to dev, continue).
- `gh pr merge 233 --squash` was refused by the base branch policy: the Student app CI job fails at `npx expo install --check` (run 49946397949) because Expo shipped expo 58.1.4, expo-router 58.1.1 and jest-expo 58.0.17. No `--admin` bypass was used. Filed #234 and fixed the drift first, as #191 and #205 did.
- The Lead did this alone: a dependency patch bump, no specialist needed. Branch `feature/234-expo-patch-align` from origin/dev cb0ed0c, in the main checkout.
- Edited the three ranges in `package.json`; `npx npm@11 install --package-lock-only` (npm 11.21.3); `npx npm@11 ci` clean. `expo install --check` exit 0; expo-doctor 20/20; tests 2285 passed; lint and typecheck clean; audit 27 moderate / 0 high / 0 critical, the same packages as dev.
- Demo: `demo-recording.py`, adapted from #205, which runs the real commands and replays their output.