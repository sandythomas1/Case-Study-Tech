# Build log: 69-release-parity (Milestone 4)

## 2026-12-14 Intake
- Same /build run as 45-a11y-audit (milestone-level owner decisions recorded there, verbatim).
- Gates: HR Reviewed, Ready; blocker #45 reached Agent Review (PR #230). Status → In Progress. Branch ref
  feature/69-release-parity from origin/dev (checkout busy with #60's implementer; #69 files are new and
  untracked until then).

## Design (Lead, no architect: one workflow + a stdlib guard; no new service, contract or data)
- `.github/workflows/release-builds.yml`: workflow_dispatch + push to staging; permissions contents:read;
  no secrets, no OIDC, no cache (release artifacts must not restore a writable cache); pinned actions
  (upload-artifact v7.0.2 cf430e0 added: the only new action).
- Public client config from repository variables EXPO_PUBLIC_API_URL / EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID
  (public values, not secrets) → HUMAN ACTION for the owner to set them.
- Android: expo prebuild → `release_build_checks.py unsign` strips the template's debug signing from the
  release build type → `gradlew bundleRelease` → `assert-unsigned` (no META-INF signature files, no v2 block)
  → upload. JDK from the runner's JAVA_HOME_21_X64 (no setup-java action).
- Alternatives rejected: EAS Build (owner chose no new vendor); keeping the template debug signing (a public
  key; looks "signed" but proves nothing and could be mistaken for a release signature).
- Tests: scripts/ci/tests/test_release_build_checks.py (18): guard behaviour + workflow invariants.
- Local proof: unsign applied to the real generated build.gradle; bundleRelease built locally and checked.

## Local proof (15:20)
- `unsign` on the real Expo-generated build.gradle removed only the release signingConfig.
- `gradlew bundleRelease` (x86_64, local short-path copy) → app-release.aab 28 MB; `assert-unsigned` exit 0;
  `jarsigner -verify` → "jar is unsigned." Negative control: the debug-signed emulator APK fails the guard
  ("APK Signing Block (v2+)", exit 1). Local build file restored afterwards.

## Roster
- Lead: workflow, guard, docs, Android parity run (blocked on the Android OAuth client).
- security-reviewer (audit) at verification: routing: "a new CI workflow that builds release artifacts:
  confirm no secret/credential path, no publish path, supply-chain pinning."
- qa-tester: web parity rows reuse #45/#60 evidence; Android rows need the signed-in emulator.

## Verification (2026-12-14, evening)
- Web PDF export (qa-tester, fixture report, Chromium print-to-PDF): P1–P5 pass. Letter and A4 are 2 pages
  each. Evidence: `evidence/web-pdf.md`. The report carries no dates (REP-5), so the P4 wording was corrected.
- zizmor 1.32.0 (pinned, pedantic, offline): no findings for the workflow or the repository.
- security-reviewer (audit): no blocking finding. 4 MEDIUM and 4 LOW, all fixed or recorded (see `review.md`).
  The upload-artifact pin was checked against the upstream v7.0.2 tag.
- Two new CI tools (upload-artifact, Gradle toolchain) have records marked Proposed. They wait for the
  owner's decision under ARCHITECTURE §8, which is asked in the PR.
- CI script tests: 473 passed (26 for the release guard).
