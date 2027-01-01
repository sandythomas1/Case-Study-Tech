# Review: 69-release-parity

Review depth: Standard, but the PR touches `.github/`, so it waits for the owner's review. Reviewers:
security-reviewer (audit of the workflow, guard and signing guidance), plus pinned zizmor. No
policy-reviewer: the change has no service, contract, session data, scores, access or user-visible text.

| # | Severity | Finding | Disposition |
|---|---|---|---|
| 1 | MEDIUM | `workflow_dispatch` could build an artifact from an unreviewed branch, which the owner might sign | **Fixed**: both jobs run only on `refs/heads/staging`, a test enforces it, and the checklist has the owner check the run's branch and commit before signing. Artifact attestations would be stronger, but they need `id-token` and `attestations: write`. Not taken for the MVP |
| 2 | MEDIUM | The checklist said the gitignore covered signing files; `*.keystore` and `key.properties` were not ignored, and gitleaks can't see a binary keystore | **Fixed**: the gitignore now covers them, and the checklist keeps the keystore outside the repository and drops the gitleaks claim |
| 3 | MEDIUM | The Gradle distribution was downloaded with no checksum | **Fixed**: `pin-gradle` refuses any version other than 9.4.1 and pins Gradle's published sha256. Four tests cover it, and it was tried on the real generated wrapper |
| 4 | MEDIUM | `upload-artifact` (and the Gradle toolchain) had no CI tool record | **Recorded**: `docs/decisions/ci-tool-upload-artifact.md` and `ci-tool-gradle.md`, both Proposed and waiting for the owner. The pin matched the upstream `v7.0.2` tag (`gh api`, 2026-12-14) |
| 5 | LOW | JitPack in the generated Maven repositories, with no dependency verification | Accepted for the MVP and recorded in `ci-tool-gradle.md`. Turn on verification before a store release |
| 6 | LOW | The Android secret scan missed the bundled JavaScript | **Fixed**: the workflow also scans `android/app/build/generated/assets` |
| 7 | LOW | The signing guidance made Play App Signing sound like an alternative to signing | **Fixed**: upload-key signing is always required, followed by `jarsigner -verify -verbose -certs` |
| 8 | LOW | The v1 regex missed `META-INF/SIG-*`, and no test tied the checked path to the uploaded path | **Fixed**: the regex and two tests |

No blocking finding remains open.
