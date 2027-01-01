# Student toolchain release gate (#61)

Reproduced from `npm ci --no-fund --no-audit` in the isolated short-path checkout on 2026-10-22, using the committed student lockfile, Node 24.11.1 and npm 11.6.2. The clean install added 646 packages; `npm audit --json` then reported 20 high affected dependency entries, zero critical/moderate/low entries. Raw audit and `npm explain braces node-forge --json` output are retained under ignored `tmp/verification/` in the issue-4 worktree, without credentials.

These are propagated dependency entries across two underlying advisories, not 20 unique vulnerabilities:

| Package | Underlying advisory | Affected range | Registry latest observed |
| --- | --- | --- | --- |
| braces | [GHSA-vfj7-8cjw-p6xm](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm), nested-pattern stack exhaustion | <=3.0.3 | 3.0.3 |
| node-forge | [GHSA-86w9-cpqp-85rv](https://github.com/advisories/GHSA-86w9-cpqp-85rv), RSA signature validation | <=1.4.0 | 1.4.0 |

`npm view` still returns affected latest versions. npm's proposed Expo 44 downgrade is incompatible with the SDK 58/native stack and is not applied. Backend and isolated infrastructure audits being clear do not clear this student/build dependency tree.

The dependency-explanation output identifies Expo/CLI/Metro build-tool paths. A package's presence in the install does not prove execution in the browser/native application bundle. This checkpoint does not claim an absence of runtime exposure, harmless build/signing exposure, or an accepted risk. Build and signing pipelines remain within the release gate; local synthetic verification artifacts are not approved student releases.

Keep #61 open until a supported patched release or an explicitly evidenced inapplicability/mitigation clears every relevant high/critical finding. Then repeat clean-install audit, client checks, native/web builds, emulator authorization tests and the documented release decision. Do not suppress the audit or change its threshold to obtain completion.

## Re-audit, 2026-11-18

Node 24.11.1, npm 11.6.2. Each tree was installed with `npm ci --no-fund --no-audit` from its committed lockfile, then audited with `npm audit --json`. Raw audit JSON (before and after) is in ignored `tmp/verification/2026-11-18/` in this worktree. All counts are affected package entries, not unique vulnerabilities.

### Advisory database changes since 2026-10-22

- braces [GHSA-vfj7-8cjw-p6xm](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm) was **withdrawn** on 2026-10-23. braces 3.0.3 (Metro `metro-file-map` → micromatch) is still installed but is no longer flagged.
- deepmerge [GHSA-gcqx-w48m-w2h4](https://github.com/advisories/GHSA-gcqx-w48m-w2h4) (issue #17 scaffold) was **withdrawn** on 2026-11-16.
- The old lockfiles now also match these advisories:
  - Zod [GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5): high, fixed in 4.6.6.
  - Four more node-forge advisories, all fixed in 1.4.3: [GHSA-6889-vf6x-f3g5](https://github.com/advisories/GHSA-6889-vf6x-f3g5), [GHSA-w4xr-hqv8-ch44](https://github.com/advisories/GHSA-w4xr-hqv8-ch44), [GHSA-6cv4-p8m7-4r25](https://github.com/advisories/GHSA-6cv4-p8m7-4r25) and [GHSA-j8rw-jp99-435v](https://github.com/advisories/GHSA-j8rw-jp99-435v).
  - glob [GHSA-3g3m-2fjr-6pw4](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4): moderate, fixed in 14.0.2.
  - minimatch [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249): moderate, fixed in 11.0.1.

### Fixed versions inside the SDK 58 ranges

- **Expo.** `expo` 58.0.26, which is inside `~58.0.17`, requires `@expo/cli` ^58.1.21.
  - CLI 58.1.20 and later no longer depend on Zod or glob.
  - The CLI and `@expo/code-signing-certificates` 0.0.7 declare node-forge ^1.4.0, which now resolves to 1.4.3. That clears every node-forge advisory, including [GHSA-86w9-cpqp-85rv](https://github.com/advisories/GHSA-86w9-cpqp-85rv) (affects 1.4.0 and earlier).
  - `@expo/config-plugins` 58.0.13 and `@expo/metro-config` 58.0.23 use tinyglobby instead of glob.
- **Lint tooling.** `eslint` 10.15.0 is inside `^10.13.0` and depends on minimatch ^11.0.5. `typescript-eslint` 8.73.0 is inside `^8.72.0` and depends on minimatch ^11.0.1.
- **No in-range fix for two chains:**
  - `@expo/fingerprint` 0.21.10, the latest release, still pins minimatch ^10.2.6.
  - The Jest 30 coverage chain runs from `babel-plugin-istanbul` 8.0.0 (latest) through `test-exclude` ^7.0.1 to glob 10 and minimatch 9.
  - An override for either would be a semver-major change outside the ranges the SDK and Jest declare, so none was applied.

### Changes applied (working tree, not committed)

**feature/4 `apps/student`** (files: `package.json`, `package-lock.json`)
- Ran `npx expo install --fix`. This raised expo to 58.0.26 and applied SDK-aligned patch and minor bumps: expo-dev-client 58.0.21, expo-linking 58.0.17, expo-router 58.0.32, expo-secure-store 58.0.3, expo-status-bar 58.0.5, react-native 0.88.1, react-native-safe-area-context 5.11.1 and react-native-screens 4.30.1.
- Ran `npm update eslint typescript-eslint @eslint/js`, which changed only the lockfile.
- npm also rewrote `package.json` into its standard 2-space format.
- Expo asked to add an `expo-status-bar` plugin entry to `app.config.ts`. It was not added: with no props the plugin does nothing.

**feature/17 `apps/student`** (files: `package.json`, `package-lock.json`)
- Ran the same `npx expo install --fix`, which also raised jest-expo to 58.0.15, and the same `npm update`.
- Expo wrote an `expo-status-bar` plugin entry into `app.json`. It was reverted for the same reason.

No `npm audit fix --force`, Expo or Firebase downgrade, or new override was used. The feature/4 `infra` harness was not changed. It still audits at 0 with its grpc-js 1.14.6 override.

### Counts

| Tree | Before (clean install, 2026-11-18) | After |
| --- | --- | --- |
| feature/4 `apps/student` | 17 entries: 3 high (`@expo/cli`, node-forge, zod) and 14 moderate | 3 moderate entries (`expo`, `@expo/fingerprint`, minimatch). 1 advisory. 0 high or critical |
| feature/4 `infra` | 0 | 0 (unchanged) |
| feature/17 `apps/student` | 35 entries: 2 high (`@expo/cli`, zod) and 33 moderate | 22 moderate entries. 2 advisories (minimatch, glob). 0 high or critical |

### Verification after the change

- **feature/4.** `npx expo install --check` reports dependencies up to date. Expo Doctor passes 20/20. `tsc --noEmit` and `eslint .` pass. Vitest passes 12/12. `expo export` succeeds for web, Android and iOS.
- **feature/17.** `npx expo install --check` is clean. Expo Doctor passes 20/20. Typecheck and lint pass. Jest passes 15/15 across 2 suites. `expo export` succeeds for web, Android and iOS.
- **Not re-run:** emulator rules and real-store tests, backend pytest and pip-audit, and installed native or device builds. Infra and the backend did not change. The student dependency bump still needs the emulator, real-store and installed-device runs before a release decision.

### Reachability

- **Cleared findings** (node-forge, Zod, glob in `@expo/cli`) were build, signing and dev-server tooling. They are now resolved, so their exposure no longer needs to be argued.
- **minimatch GHSA-g3hv-75wg-m249** reaches the app through `expo` → `@expo/fingerprint`. This is build-time tooling:
  - `expo` reaches it only from `bin/fingerprint` and the Node-only `expo/fingerprint` subpath. The app source imports neither.
  - Fingerprinting hashes repository-controlled native project files.
  - A search of the web, Android and iOS exports from both trees for `minimatch`, `globparts`, `braceExpand`, `test-exclude` and `node-forge` found no matches.
- **glob GHSA-3g3m-2fjr-6pw4, and minimatch through Jest 30 coverage** (feature/17 only): test-only tooling that runs on repository-controlled patterns.
- **Shipped bundle:** no flagged package was found in the exported web or native bundles.

### Residual risk

No high or critical advisory remains in either student tree. Moderate denial-of-service and cancellation-bypass advisories remain in build and test tooling. They have no in-range upstream fix, and their inputs come from the repository. This is not a clean audit and not a risk acceptance.

Adopt the fixes when they ship:
- `@expo/fingerprint` moves to minimatch 11.0.1 or later.
- The Jest coverage chain moves to test-exclude 8.

The #61 release gate stays open until two things happen: the bump is committed, and the emulator, real-store and native checks are repeated on it.

## Closing re-audit, 2026-11-22

The 2026-11-18 bump is now committed. It is `f514c56` on `feature/4-access-accounts` (PR #62), and the same Expo 58.0.26 tree reached `dev` through #71 (`62462d8`). This section repeats the clean-install audit and the checks the release gate asked for on the committed trees.

Environment: Windows 11, Node 24.11.1, npm 11.19.1 (the version CI uses), uv 0.12.5, Java 25.0.2, firebase-tools 15.18.0. Trees: `origin/dev` at `a365ed4` and `origin/feature/4-access-accounts` at `bfa5066`.

### Audit results

| Tree | Method | High or critical | Moderate |
| --- | --- | --- | --- |
| `dev` `apps/student` | `npm ci`, then `npm audit --json` | 0 | 22 entries, 2 advisories |
| PR #62 `apps/student` | `npm audit --json --package-lock-only` | 0 | 22 entries, 2 advisories |
| PR #62 `infra` | `npm ci`, then `npm audit` | 0 | 0 |

- Installed versions on `dev`: expo 58.0.26, `@expo/cli` 58.1.21, node-forge 1.4.3, braces 3.0.3, minimatch 10.2.6 (root), glob 13.0.6 (root), jest 30.5.2 and jest-expo 58.0.15. PR #62's lockfile resolves the same versions for each of these packages.
- The two advisories this Issue was opened for are closed. node-forge [GHSA-86w9-cpqp-85rv](https://github.com/advisories/GHSA-86w9-cpqp-85rv) affects 1.4.0 and earlier, and 1.4.3 is installed. braces [GHSA-vfj7-8cjw-p6xm](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm) was withdrawn on 2026-10-23.
- The 22 moderate entries come from the same two advisories the 2026-11-18 section describes: minimatch [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249) through `expo` → `@expo/fingerprint`, and glob [GHSA-3g3m-2fjr-6pw4](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4) with minimatch 9 through the Jest 30 coverage chain. Each fix is still a semver-major change outside the declared ranges, so no override was applied.
- npm marks part of the Jest chain as `prod` only because `expo-router` declares an optional peer on `@testing-library/react-native`, which peers on `jest`. `npm explain glob@10.5.0` shows the path. The chain still runs only under `npm test`.

### Checks repeated on the committed trees

| Check | Tree | Result |
| --- | --- | --- |
| `npm ci`, `npm audit --audit-level=high` | `dev` student | Pass (exit 0) |
| `npm run lint`, `npm run typecheck` | `dev` student | Pass |
| `npm test` | `dev` student | 15 of 15 tests, 2 suites |
| `npx expo install --check`, Expo Doctor | `dev` student | Pass, Doctor 20 of 20 |
| `expo export` web, Android and iOS | `dev` student | All three pass |
| Bundle search for `minimatch`, `globparts`, `node-forge` and `braces` | `dev` exports | No package code. The only match is React's "wrap your children in braces" warning text in the web bundle. |
| `uv run pytest`, `ruff check`, `mypy` | `dev` `services/session` | 44 passed, clean, clean |
| Firestore rules tests (`npm --prefix infra test` in the emulator) | PR #62 | 4 of 4 |
| Real-store adapter tests (`test_store_emulator.py` in the emulator) | PR #62 | 5 of 5 |
| CI gate | `dev` `a365ed4`, PR #62 `bfa5066` | Green. Both runs include the high-threshold audit and pip-audit. |
| Installed Android release APK | `dev` student (`8f72a84`) | Built, installed and launched on the Pixel_7 emulator (Android 16, x86_64). Welcome screen, then Library with bottom tabs, then Back. No crash-buffer entries and no `FATAL EXCEPTION`. |

### Installed Android build

The bump changed native-code packages (react-native 0.88.1, react-native-screens, react-native-safe-area-context), and it also pulls in react-native-gesture-handler 3.4.0 as an optional peer of expo-router. The JavaScript exports prove bundling only, so a release APK was built and installed on 2026-11-22.

- **Build:** `npm ci` (npm 11.19.1), `expo prebuild --platform android`, then `gradlew assembleRelease -PreactNativeArchitectures=x86_64`, run from the committed tree in WSL Ubuntu 22.04 with JDK 21, NDK 27.1.12297006 and CMake 3.22.1. The app's own native step (`:app:buildCMakeRelWithDebInfo[x86_64]`) compiled, and `app-release.apk` is 29.6 MB.
- **Run:** `adb install` succeeded. `am start -W` reported a cold start of 1,880 ms. The app stayed running through Welcome → Library → Back, the crash buffer was empty, and logcat had no `FATAL EXCEPTION` or React Native error.
- **Windows hosts can't build it natively.** On Windows the same build fails in `:app:buildCMakeDebug` with `ninja: error: mkdir(...)`. The gesture-handler codegen object directory is 267 characters even from `C:\cst61`, which is over the 260-character limit, and the SDK's ninja 1.10.2 has no long-path support. This is a host limit, not an app defect. Build Android on Linux, WSL, macOS or EAS.

### Limitations

- **No iOS installed build.** iOS needs a Mac, and #103 tracks it. The iOS export passes.
- **One ABI.** Only the x86_64 APK was built and run. The arm64-v8a native code for physical devices was not compiled here.
- Real Google sign-in is still unverified on any platform. That gate belongs to #25 and PR #62, not to this audit.
- PR #62's student tree was audited from its lockfile without a separate install. Its own CI run at `bfa5066` installs it and passes.

### Release gate status

Every high and critical finding the gate covers is resolved by a supported in-range update, and the emulator, real-store and installed Android checks the gate asked for were repeated on the committed bump. None of them was declared inapplicable or risk-accepted, and no audit threshold or override changed. Two moderate advisories remain in build and test tooling only, with no in-range upstream fix. They are below the CI gate's threshold, so this is not a clean audit and not a risk acceptance. Adopt the upstream fixes when they ship: `@expo/fingerprint` moving to minimatch 11.0.1 or later, and the Jest coverage chain moving to test-exclude 8. Dependabot does not cover npm in this repository (see [ci-tool-dependabot.md](decisions/ci-tool-dependabot.md)), so check this during dependency updates.

## Expo patch alignment, 2026-12-09 (#191)

Expo published SDK 58 patch releases, so `npx expo install --check`, a step in the Student app CI job, began failing on `dev` (run 48393802507) and on every open PR, with no code change. `npx expo install --fix` moved these to the versions the SDK expects:

| Package | Before | After |
|---|---|---|
| expo | 58.1.1 | 58.1.2 |
| expo-router | 58.0.34 | 58.0.35 |
| expo-secure-store | 58.0.3 | 58.0.4 |
| expo-status-bar | 58.0.5 | 58.0.6 |
| react-native | 0.88.1 | 0.88.2 |
| react-native-screens | 4.30.1 | 4.31.0 |

react-native wasn't in the check's list. The fix moved it because expo 58.1.2 expects 0.88.2. The lockfile also dropped the top-level `@emnapi/core` and `@emnapi/runtime` entries, which are optional peer dependencies.

| Check | Result |
|---|---|
| `npm ci`, then `npx expo install --check` | Dependencies are up to date |
| `npm audit --audit-level=high` | Exit 0. 23 moderate findings, 0 high, 0 critical, the same counts as the `dev` lockfile |
| `npm run lint`, `npm run typecheck` | Clean |
| `npm test` | 1717 passed, 73 suites |
| `expo export` for web, Android and iOS | All three exported |

**Limitation:** react-native and react-native-screens include native code. As in 2026-11-22, the JavaScript exports prove bundling only. No installed Android or iOS build was made for this patch bump.

## Expo patch alignment, 2026-12-11 (#205)

The same drift #191 fixed recurred: Expo published more SDK 58 patch releases, so `npx expo install --check` in the Student app CI job failed again with no code change. It blocked PR #203. `npx expo install` moved these to the versions the SDK expects:

| Package | Before | After |
|---|---|---|
| expo | 58.1.2 | 58.1.3 |
| expo-dev-client | 58.0.22 | 58.0.23 |
| expo-router | 58.0.35 | 58.1.0 |

| Check | Result |
|---|---|
| `npm ci`, then `npx expo install --check` | Dependencies are up to date |
| `npm audit --audit-level=high` | Exit 0. 26 moderate findings, 0 high, 0 critical, the same counts as the `dev` lockfile |
| `npm run lint`, `npm run typecheck` | Clean |
| `npm test` | 2087 passed, 83 suites |
| `expo export` for web, Android and iOS | All three exported |

**Limitation:** expo-dev-client and expo-router include native code. As before, the JavaScript exports prove bundling only. No installed Android or iOS build was made for this patch bump.

**Lockfile:** regenerate it with the npm that CI's Node 24 ships (here `npx npm@11 install --package-lock-only`, npm 11.21.3). The first push used the local npm 11.6.2, which left out the optional peer dependencies `@emnapi/core` and `@emnapi/runtime` (1.11.3). CI's `npm ci` then refused the lockfile as out of sync.

**Recurrence:** this is the second time in three days. `expo install --check` fails whenever Expo ships a patch, independent of our changes. A scheduled dependency-alignment job, or making this step advisory, would stop it from blocking unrelated PRs. That is a CI policy choice for the owner (`.github/`).
## Expo patch alignment, 2026-12-18 (#234)

The drift #191 and #205 fixed recurred a third time: Expo published more SDK 58 patch releases, so `npx expo install --check` in the Student app CI job failed on every branch with no code change. It blocked PR #233. These moved to the versions the SDK expects:

| Package | Before | After |
|---|---|---|
| expo | 58.1.3 | 58.1.4 |
| expo-router | 58.1.0 | 58.1.1 |
| jest-expo | 58.0.16 | 58.0.17 |

| Check | Result |
|---|---|
| `npx npm@11 ci`, then `npx expo install --check` | Dependencies are up to date |
| `npx expo-doctor` | 20/20 checks passed |
| `npm audit --audit-level=high` | Exit 0. 27 moderate findings, 0 high, 0 critical, in the same 27 packages as the `dev` lockfile |
| `npm run lint`, `npm run typecheck` | Clean |
| `npm test` | 2285 passed, 2 skipped, 92 suites |
| `expo export` for web, Android and iOS | All three exported |

**Lockfile:** the three ranges were edited in `package.json` and the lockfile regenerated with `npx npm@11 install --package-lock-only` (npm 11.21.3), as #205 recorded. No optional peer entry was dropped. The Expo packages pin their own `@expo/*` and Babel dependencies, so the lockfile also takes those patch releases, and `babel-preset-expo` 58.0.28 and `@expo/metro-config` now resolve `flow-parser` 0.340.0 in place of `hermes-parser` 0.36.1.

**Limitation:** expo-router includes native code. As before, the JavaScript exports prove bundling only. No installed Android or iOS build was made for this patch bump.

**Recurrence:** third repair in ten days (2026-12-09, 12-11, 12-18). The CI policy choice named under #205 is still open for the owner.

## Advisories and Expo patch alignment, 2027-01-01 (#269)

The Student app CI job failed on every branch for two reasons at once. New npm advisories raised the audit to 10 high entries, and Expo published more SDK 58 patch releases. PR #268, which changes only workflow files, showed it first.

**In-range fixes** (`npx npm@11 audit fix`, no `--force`): node-forge 1.4.5 → 1.7.0, js-yaml 3.15.2 → 3.16.0 and 4.3.3 → 4.4.0, ws 7.5.14 → 7.5.16 and 8.23.0 → 8.23.4, plus the moderate findings in semver, terser and ua-parser-js.

**Overrides.** Two packages are patched only in a new major version that their parents don't allow yet. npm's own suggestion, `jest-expo` 47 and `react-native-svg` 10, would break the app, so `package.json` now has:

| Override | Before | After | Why it is safe here |
|---|---|---|---|
| `parse5` under `jsdom` and `@types/jsdom` | 7.3.0 | 8.1.1 | Test tooling only: jsdom parses HTML for the web tests. No app bundle contains it. |
| `css-select` under `react-native-svg` | 5.2.2 | 7.0.0 | Brings patched `domutils` 4.2.0 and `css-what` 8.1.0. Only `react-native-svg/css` uses it, and the app imports only the shape components. Check this again before anyone uses `SvgCss`. |

Remove each override once its parent allows the patched version.

**Expo:** expo 58.1.4 → 58.1.5, expo-linking 58.0.17 → 58.0.18, expo-router 58.1.1 → 58.1.2, expo-sharing 58.0.24 → 58.0.25 and jest-expo 58.0.17 → 58.0.18.

| Check | Result |
|---|---|
| `npx npm@11 ci`, then `npx expo install --check` | Dependencies are up to date |
| `npx expo-doctor` | 20/20 checks passed |
| `npm audit --audit-level=high` | Exit 0. 20 moderate findings, 0 high, 0 critical. `dev` had 26 moderate and 10 high |
| `npm run lint`, `npm run typecheck` | Clean |
| `npm test`, run in three parts | 2608 passed, 2 skipped, 103 suites |
| `expo export` for web, Android and iOS | All three exported |

**Test limit:** the first test to render the app compiles every route. With a cold cache that took 8.2 to 8.8 s, on this branch and on `dev` alike, so it failed Jest's 5 s limit after a clean install. `jest.config.cjs` now allows 20 s.

**Lockfile:** regenerated with `npx npm@11 install --package-lock-only` (npm 11.21.3), then `npx npm@11 audit fix --package-lock-only`. npm also moved expo-router's optional native peers, which the app doesn't use directly: reanimated 4.8.1 → 4.9.0, worklets 0.14.2 → 0.15.0 and gesture-handler 3.5.1 → 3.5.2.

**Limitation:** the JavaScript exports prove bundling only. No installed Android or iOS build was made for this change.
