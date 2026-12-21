# CI tool: Gradle and the Android build toolchain

**Status:** Proposed in #69, waiting for the owner's decision (ARCHITECTURE §8).

## Purpose

Builds the unsigned Android App Bundle in the `Release builds` workflow (`gradlew bundleRelease`, after
`expo prebuild`).

## Pin and verification

- The Gradle wrapper comes from the Expo template inside `node_modules/expo`, which the lockfile pins by
  integrity hash.
- The Gradle distribution is `gradle-9.4.1-bin.zip`. `release_build_checks.py pin-gradle` refuses any
  other version and adds `distributionSha256Sum=2ab2958f…7ec6cb` to the wrapper, so the wrapper rejects a
  download that doesn't match. The sum is the one Gradle publishes at
  `https://services.gradle.org/distributions/gradle-9.4.1-bin.zip.sha256` (read 2026-12-14). When an Expo
  upgrade wants another Gradle version, the job fails until the pin is reviewed and updated.
- JDK 21 is the one preinstalled on the GitHub-hosted `ubuntu-latest` image (`JAVA_HOME_21_X64`).

## Data it sees

The app's source and dependencies on the GitHub-hosted runner. No user data, secret or signing key.

## Risks and limits

- Maven dependencies resolve from Google, Maven Central and JitPack with no Gradle dependency verification.
  JitPack builds artifacts from GitHub tags, which can be moved. Accepted for the course MVP because the
  bundle is signed and published only by the owner. Before a store release, turn on dependency verification
  (`gradle/verification-metadata.xml`) or drop JitPack if nothing needs it.
- The runner image's JDK changes when GitHub updates the image.
