# Build log: 024-accessible-primitives

## 2026-11-30 Phase 0: Intake
- Request (Sandy), verbatim: "/build gh issues  #57 and #24 using stacked prs in parallel".
- Start gates 0–5: pass. #24 is Ready, HR is Reviewed, #17 is closed and no OD applies.
- Branch `feature/24-accessible-primitives` was cut from `feature/57-figma-reference` (bddc3b8). It
  lives in worktree `.claude/worktrees/24-accessible-primitives`, under the parallel exception, and
  is removed after push.
- Board: #24 In Progress; start comment issuecomment-7287216898.

## Phase 1: Frame and route
- Surfaces: UI and accessibility (shared primitives, existing screens moved onto them). There is no
  auth, data or service change.
- The existing primitives in `apps/student/src/components/Page.tsx` (`ActionButton`, `AlertText`,
  `NoticeText`, `moveFocus`, `colors`) are extended, not duplicated (Issue: "do not create two
  component libraries").
- axe-core isn't installed, and a new dependency is an L2 under the project CLAUDE.md. It's asked
  together with the palette-source question.
- Lead contrast check of the #57 Make palette: every text pair is ≥5.0:1, but `--border` #CBD6CE is
  1.39:1, so input and checkbox boundaries need a darker border token (WCAG 1.4.11).
- Roster:
  - implementer: builds R1–R6 test-first across six primitives and the screen migration.
  - qa-tester: gives independent keyboard-only proof (AC2) in a real browser, mutation-checks the
    a11y tests, and records the demo GIF.
  - ux-language-advocate (review, Phase 5): an independent check that announcements, timer wording
    and focus behavior make sense to a screen-reader user, from screenshots.
  - Skipped:
    - architect: the location and pattern are already set by `Page.tsx` and the README extension boundary.
    - security: no sensitive surface.
    - domain: no domain rule.
    - policy-reviewer: decided at Phase 5 from the diff. It's needed only if user-visible text changes.
    - critic, devops: no matching surface.

## Phase 3: Decisions (Sandy)
- A11y checks, verbatim: "axe-core on web (Recommended)". axe-core is approved as a devDependency
  for jest-expo/web component tests.
- Palette, verbatim: "create a claude doc mockup of pallette of colors". The Lead published the
  mockup https://claude.ai/artifact/GeyViv7b41h156RuLqDnay (Figma teal vs current blue, contrast
  tables, side-by-side drawing) and re-asked the question.
- Palette, verbatim (after the mockup): "Figma teal now (Recommended)". The primitives and existing
  screens adopt the #57 Make tokens, plus a new `input-border` #6F817A (3.83:1 on ivory) for field
  and checkbox edges. `--border` #CBD6CE stays decorative only. Fonts, spacing and layout stay for #58.

- D3 policy-reviewer ESCALATE: Banner default labels (Note, Done, Warning, Error) and SessionTimer wording ("Time
  left", "<n> left.", "Time is up.") are new student-facing text that no Issue or figure settles; Figma reads
  "08:42 remaining". Asked Sandy as one multiple-choice question.
- Wording, verbatim: "Hold for a wording review". #24 ships only after the owner approves final wording that a
  ux-language-advocate review proposes. Non-blocking policy items to fold in: D-26 placeholder colour in
  TextField, record timer thresholds [300, 60] as provisional on #32, note the 3 edited colour assertions in the PR.
- D4 ux-language-advocate proposal: specs/024-accessible-primitives/ui-wording.md. Asked Sandy with the e2e question.
- Wording, verbatim: "Proposal, 2-min warning (Recommended)". Banner drops prefix words for a required
  caller-written bold lead phrase; timer "mm:ss remaining", announcements "<n> remaining.", zero "Time is up.
  The session has ended."; default thresholds 5 and 2 minutes, provisional, #32 owns the final call (the anchor
  spec scores closing with a summary and next step).
- Browser test, verbatim: "Keep it out of the repo (Recommended)". apps/student/e2e/ and the Playwright configs
  stay out of the commit; the script is kept with the PR evidence and jest + axe remain the automated checks.

## Dispatches
- D1 DONE implementer (T1–T4). Continued once via SendMessage after maxTurns. 288 tests pass (101 before), lint
  and typecheck clean. Deviations: relative jest globs (Windows dot-folder rootDir bug), 3 colour assertions
  moved to tokens, Dialog focuses Cancel on open (keeps Account behaviour), new Banner labels and timer wording.
- Branch fast-forwarded onto feature/57-figma-reference 3a50b89 (PR #145) so the stacked diff is #24 only.
- D2 RUNNING qa-tester (verify T5). Routing: real-browser keyboard-only proof of AC2 (jsdom only emulates Tab),
  an independent mutation check of the axe tests, before/after screenshots and the demo GIF.
- D3 DONE (ESCALATE, see Phase 3) policy-reviewer. Routing: the diff adds user-visible text (Banner labels, timer announcements) and
  restyles every screen, so check it against POLICY and ARCHITECTURE and the Issue ACs.
- D2 qa-tester hit maxTurns; continued via SendMessage.
- D4 DONE ux-language-advocate (review). Routing: Sandy asked for a wording review; propose final Banner labels
  and timer text/announcements from a screen-reader student's view, aligned with the Figma reference, for owner approval.
- D2 DONE qa-tester. AC 3/3 PASS: 288/288 jest, lint and typecheck clean; real-Chromium keyboard and axe (0
  violations) via apps/student/e2e/ against a fake backend; base 3a50b89 fails 2/4 of the same e2e. Observations:
  focus barely visible on quiet/secondary buttons; tab bar uses browser default outline; committing e2e/ needs
  @playwright/test as a new devDependency (L2). The Lead reverted QA's root .gitignore edit (out of scope).
- D5 RUNNING implementer (fix round 1). Routing: non-wording findings from QA and policy-reviewer: focus ring
  visible on quiet/secondary buttons, the shared ring on tab-bar items, D-26 placeholder colour, thresholds marked
  provisional on #32. Wording waits for D4 and the owner.
- D5 extended: the approved wording sent to the implementer as fix round 2 (same dispatch, SendMessage).
- D5 DONE implementer (fix rounds 1 and 2). 307/307 jest, lint and typecheck clean. Offset focus ring (edge, gap,
  ring) everywhere, TabButton via expo-router tabBarButton, placeholder muted, Banner required title, timer
  "remaining" wording, thresholds [300, 120] provisional on #32.
- D2 re-check RUNNING qa-tester (SendMessage). Routing: re-prove the changed parts in a real browser (quiet and
  secondary focus, tab-bar ring clipping), rerun the suite and axe, re-record the GIF on the final code.
- Lead fix: the tab ring was clipped at the bottom screen edge. Added `focusStyles.insetRing` (offset -6) for TabButton,
  test-first (tab-button test failed 2, then passed).
- D2 re-check 2 DONE qa-tester. AC 3/3 PASS, ring inside the viewport on all four sides, e2e 6/6, GIF re-recorded.

## Phase 6: Ship
- Base for the PR: feature/57-figma-reference (stacked on PR #145), retargeted to dev after #145 merges.
- e2e/ and Playwright configs moved out of the tree (owner decision); QA's apps/student/.gitignore edit dropped.
  Final checks: 307/307 jest, lint and typecheck clean.
- Demo published to pr-media 06a6cb1.
- Final roster: implementer (D1, D5), qa-tester (D2 plus 2 re-checks), policy-reviewer (D3), ux-language-advocate
  (D4). 5 dispatches, 4 SendMessage continuations.
