# Release checklist: student app

Issue #69 · AG-7, AG-9. Record each release candidate here. Agents build and check. Only the owner signs,
deploys or publishes.

## Before a release candidate

1. Merge the candidate into `staging`, which runs the `Release builds` workflow (or **Actions → Release
   builds → Run workflow** with `staging` selected; other branches build nothing). Both jobs must pass.
   Download `student-web-<sha>` and `student-android-unsigned-<sha>`.
2. **Check where the build came from.** On the run's page, confirm that the branch is `staging` and that
   `<sha>` is the current head of `staging`. Never sign an artifact from any other run.
3. Run the [parity checklist](parity-checklist.md) on web, Android and iOS with synthetic accounts.
4. Record the results below, and file each gap as a bug linked from its row.
5. Accessibility: re-run the #45 harness and keep
   [`docs/accessibility/wcag-2.2-aa-review.md`](../accessibility/wcag-2.2-aa-review.md) free of open AA failures.

## Signing the Android bundle

CI produces an **unsigned** bundle on purpose. The signing key never enters the repository, the workflow or
an agent's session.

1. The owner keeps the upload key in their own credential store, such as a password manager or a hardware
   token, and stores the keystore file **outside the repository folder**. Google Play App Signing holds the
   app signing key.
2. After the provenance check above, sign the bundle with the upload key on the owner's machine, for
   example `jarsigner -keystore <path outside the repo> app-release.aab <alias>`. The Play Console accepts
   only a bundle signed with the upload key, and Play then re-signs it with the app signing key.
3. Verify the signature before uploading: `jarsigner -verify -verbose -certs app-release.aab`.
4. Never commit a keystore, password or `key.properties` file. `apps/student/.gitignore` ignores
   `*.jks`, `*.keystore`, `key.properties` and `keystore.properties` as a backstop. gitleaks can't
   recognise a binary keystore, so keeping it outside the repository is the real control.

Publishing to a store and deploying the web build are owner actions (AG-9). They are not part of this checklist.

## Results

### 2026-12-14: dev `cb0ed0c` plus the #45 and #60 branches

Builds:
- **Web:** a deploy-style export with synthetic config, mocked services.
- **Android:** a release APK for x86_64, built locally and signed with a machine-local debug key that is
  not in the repository, on a Pixel 7 emulator (API 36, Play Store image).
- **CI:** the workflow's unsigned-bundle path was proven locally. `bundleRelease` after `unsign` gives an
  AAB that `assert-unsigned` and `jarsigner -verify` both report as unsigned, and a signed APK fails the guard.

| # | Step | Web | Android | iOS |
|---|---|---|---|---|
| 1 | Sign in | Pass: #45 keyboard and announcement runs (fixtures). Live Google sign-in on the dev web app has been in use since #62 | Partial: the app installs and launches, and the sign-in screen exposes every label to TalkBack. Google sign-in is blocked until the Android OAuth client is registered (owner) | Owner device check |
| 2 | Scenario library | Pass: #60 captures 03, `60-navigation` | Blocked (sign-in) | Owner device check |
| 3 | Preparation | Pass: #60 04 and 07 (offline), `60-navigation` | Blocked (sign-in) | Owner device check |
| 4 | Text session | Pass: #45 timer, warnings and focus (fixtures); live text sessions in the #186 dry runs (2026-12-12) | Blocked (sign-in) | Owner device check |
| 5 | Voice session | Pass: #60 recovery paths (fixtures); live voice check on the dev web app 2026-12-13 (#219, three spoken turns) | Blocked (sign-in) | Owner device check |
| 6 | Conduct safeguard | Pass: #45 announcements, `60-regressions` | Blocked (sign-in) | Owner device check |
| 7 | Report | Pass: `60-regressions` (no partial score); live grading in the #186 dry run | Blocked (sign-in) | Owner device check |
| 8 | PDF export | See [PDF export](#pdf-export-2026-12-14) | Blocked (sign-in) | Owner device check |
| 9 | Leave the report | Pass: #60 leave dialog, Export first | Blocked (sign-in) | Owner device check |
| 10 | Score history | Pass: #60 25 and 26, #224 sample labels | Blocked (sign-in) | Owner device check |
| 11 | Account | Pass: #60 Account rows and the delete dialog (cancel); deletion itself was proven in #46 | Blocked (sign-in) | Owner device check |
| 12 | Text without audio | Pass: #45 R4 | Blocked (sign-in) | Owner device check |

#### PDF export (2026-12-14)

| # | Check | Web | Android | iOS |
|---|---|---|---|---|
| P1 | Print or share flow | Pass: Export opens the browser print flow (the iframe `print()` is called once) | Blocked (sign-in) | Owner device check |
| P2 | Fonts | Pass on Windows Chromium (Segoe UI, no fallback glyphs); macOS browsers not checked | Blocked | Owner |
| P3 | Page breaks | Pass: Letter and A4 are 2 pages each, nothing split or clipped | Blocked | Owner |
| P4 | Content | Pass: six categories, score, quotes, disclaimer and boundary; nothing beyond the screen | Blocked | Owner |
| P5 | Nothing left on the device | Pass: no request, download or browser storage | Blocked | Owner |

Web PDF evidence (fixture report, Chromium print-to-PDF): `specs/69-release-parity/evidence/web-pdf.md`.

Gaps filed: #228 (grading-wait screen, from #60). No parity defect has been found on web. The Android column
waits for native sign-in.
