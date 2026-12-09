# Verification: #191 Expo patch alignment

Run on Windows 11, Node from the repo's engines range, branch `feature/191-expo-patch-align`.

| AC | Evidence | Result |
|---|---|---|
| AC1 `npx expo install --check` is clean | After `npm ci`: "Dependencies are up to date", exit 0 (demo GIF, scene 1) | Pass |
| AC2 Student app CI job and CI gate pass | The PR's own checks | See PR |
| AC3 tests, lint, typecheck, exports, audit | `npm test` 1717/1717 (73 suites); lint and typecheck clean; `expo export` web, Android, iOS all exported; `npm audit --audit-level=high` exit 0 with 23 moderate / 0 high / 0 critical, identical to the `dev` lockfile (demo GIF, scene 2) | Pass |
| AC4 audit doc records the bump | `docs/student-toolchain-audit.md` § "Expo patch alignment, 2026-12-09 (#191)" | Pass |

Not verified: no installed Android or iOS build (react-native and react-native-screens carry native code;
JavaScript exports prove bundling only). Recorded as a limitation in the audit doc.
