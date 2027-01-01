# Build log: 45-a11y-audit (Milestone 4 "Final · Proof-of-concept demo")

## 2026-12-14 Intake
- Input: `/build finish milestone Final · Proof-of-concept demo`. Milestone state: #40/#41/#42/#224 closed,
  #219 Staging Candidate; open and Ready: #45, #60, #69. Promotion PR #227 (dev → staging) is still open,
  so no feature PR is merged into dev until #227 lands (it would grow the demo promotion).
- Owner decisions, verbatim:
  - Scope: "Web + Android emulator".
  - Android CI: "Unsigned AAB in Actions (Recommended)".
  - #45 blocker: "Drop the #34 link (Recommended)". #60 blocker: "Drop the #30 link (Recommended)".
    Both links removed and commented on #45, #34, #60.
- Gates for #45 now pass (HR Reviewed, Ready, blockers closed). #69 waits for #45 to reach Agent Review.
- Native Android sign-in needs an Android OAuth client (package com.casestudytech.student, SHA-1 of the
  unique local debug key at %USERPROFILE%/.android/cst-dev-debug.keystore). HUMAN ACTION REQUIRED issued.
- Branch: feature/45-a11y-audit from origin/dev cb0ed0c.

## Android build (Lead)
- expo prebuild --platform android (android/ is gitignored); prebuild rewrote package.json scripts → reverted.
- Debug signing key replaced with the unique local key before building.
- First assembleRelease failed: local node_modules predated #42 (expo-print/expo-sharing missing). L0: npm ci, retry.
- Second failure: ninja can't create CMake object dirs. Windows MAX_PATH (LongPathsEnabled=0, CMake 3.22.1);
  `subst` doesn't help because Node resolves the real path. L1 workaround: build from a short copy
  C:\cstb (apps/student + report/fixtures, npm ci, prebuild, unique key), x86_64 only for the emulator.
  Lesson candidate: Expo/RN native builds on Windows need a short root (or long paths enabled).
- Also needed: CMake buildStagingDirectory moved to C:/y (libraries via root subprojects/withId; app module
  in app/build.gradle; afterEvaluate is "too late"), and an even shorter root C:\c\a\t. Build 9 succeeded:
  app-release.apk (x86_64, 37 MB), installed on Pixel_7 (API 36 Play Store, TalkBack present), launches to
  sign-in. uiautomator dump: the Google button has content-desc "Sign in with Google", text is all exposed.
- Leftover dirs the safety check won't let me delete: C:\cstb, C:\c (C:\c\a\s partial), C:\x. Owner to delete.
- HUMAN ACTION REQUIRED #2 issued: owner adds the test Google account on the emulator.
- Dispatched qa-tester (web audit, 45) and qa-tester (evidence pack, 60) in parallel; separate scratch dirs/ports.

## QA return (~15:00)
- R1 keyboard PASS, R2 tree PASS, R3 announcements PASS (17/17), R4 no-audio PASS; R5: axe 66 scans 0 AA
  violations, but manual reflow D1 FAILS (1.4.10: session log 0 px at 320x256). Best-practice B1 focus rings on
  history rows/log, B2 no main landmark, B3 aria-label on role-less div, B4 dialog titles h1 (info). GIF recorded.
- Dispatch: implementer for D1+B1+B2+B3. Routing: "D1 is the one open AA failure blocking AC3; B1–B3 are cheap
  on the same files." No merge risk to the demo: nothing merges into dev before #227.

## Roster
- qa-tester (web audit): routing: "Prove AC1 web / AC2 / AC3 with a keyboard-only Playwright run plus
  axe WCAG 2.2 AA scans on every screen and state; this is the evidence the Issue is about."
- implementer: only if the audit finds AA failures (fix + tests).
- Lead: Android build + TalkBack run (needs the OAuth client), docs record, board, PR.
- No architect/security/product: no new contract, data or access change; scope is settled.

## 2027-01-01 — Landing the PR (Lead)
- The hold is over (#227 merged 2026-12-15). Took `dev` after #269 repaired CI. One conflict, in
  `PracticeSession.tsx`, against the #228 waiting screen.
- Re-ran the whole harness: 97 passed. Adding the waiting screen found D2 (2.1.1); fixed test-first.
- Added the `main` landmark to the admin queue (#76), which came after B2.
- qa-tester not sent again: its own harness is the evidence and was re-run in full.
- pr-reviewer before the merge: "Is the conflict resolution right, and does the PR claim only what it proves?"
- pr-reviewer on 5fa5f14: FAIL. P1: the voice stage was 0 px at 320x256 (now D3). P2: the record claimed TalkBack
  evidence that doesn't exist. Both fixed; live voice added to the audit, which then passed 112 of 112.
- Filed #271 (blank flash before the report) and added the web's double "Time is up" to #253.
