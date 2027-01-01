# Verification: #269 toolchain advisories and Expo patch drift

Checked on 2027-01-01 by the lead, on Windows with an npm 11 lockfile, as CI uses, after a clean `npm ci`.

| AC | Result | Evidence |
|---|---|---|
| 1. `npm audit --audit-level=high` exits 0 | PASS | 20 moderate, 0 high, 0 critical. `dev` exits 1 with 26 moderate and 10 high |
| 2. `npx expo install --check` exits 0 | PASS | "Dependencies are up to date". `expo-doctor` passes 20/20 |
| 3. Tests, lint, type check and the three exports pass | PASS | 2608 passed, 2 skipped, 103 suites. Lint and type check are clean. Web, Android and iOS exported |
| 4. The Student app CI job passes | On the PR | The PR's own check |

## The test limit

- Two full runs failed one test, `tests/admin/access-requests-screen.test.tsx`, at Jest's 5 s limit. It is
  the first test to render the app, so after a clean install it also compiles every route.
- Measured with an empty cache and a 60 s limit: 8.2 and 8.8 s here, 8.6 and 8.2 s on `dev`. The
  dependency changes didn't cause it.
- `jest.config.cjs` now allows 20 s. No test was skipped or changed.

## How the full suite was run

The full run was repeated in three parts (`jest --runInBand --shard=1/3` to `3/3`), starting from an empty
cache, because the machine was short of memory. The parts cover every suite: 842, 728 and 1038 passed, and
2 skipped. CI runs the suite in one go.

## Not tested

- An installed Android or iOS build. The exports prove bundling only.
