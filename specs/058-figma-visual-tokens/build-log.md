# Build log: 058-figma-visual-tokens

## 2026-11-30 Phase 0: Intake
- Request (Sandy), verbatim: "I want you to build out the next milestone: two issues on GitHub. I want you to
  build out a maximum of two of the open issues in the milestone."
- No open Update #2 Issue passed the Start gates (#20 blocked by #101/#102; #28→#29→#32→#43/#39 chain blocked
  by #58→#75). Update #3 Issues all have HR Pending. Asked Sandy.
- Sandy, verbatim: "#58 then #75 (Recommended)".
- Start gates for #58: 0 pass (CLAUDE.md/.claude match origin/dev); 2 HR Reviewed; 3 Ready; 4 blockers #57 and
  #24 closed; 5 no OD, no POLICY/ARCHITECTURE conflict. Branch `feature/58-figma-visual-tokens` from origin/dev
  aacfd1e, in the main checkout.

## Phase 1: Frame and route
- Surfaces: UI only (tokens, assets, shared presentation). No auth, data, service or rules change.
- L2 found: fonts need a loader + static font files; icons, avatar and score ring need SVG on native. Both are
  new dependencies (project CLAUDE.md), flagged by #57's handoff as owner approvals. Asked as one batch.
- 700 px web breakpoint: tokens-assets.md leaves it to #58 as a proposal. Lead adopts it (L1).
- Roster:
  - implementer: builds tokens, fonts, assets and shared presentation test-first on the #24 primitives.
  - qa-tester: independent proof of AC1–AC5, web captures side by side with the reference, demo GIF.
  - ux-language-advocate (review, Phase 5): an independent visual-fidelity and accessibility read of the
    screenshots against the #57 captures; AC1 is a judgement a second pair of eyes reduces.
  - policy-reviewer (Phase 5, if the diff adds user-visible text): CLAUDE.md agents table.
  - Skipped: architect (the component location and extension pattern are set by #24's foundation.ts and
    palette.ts); security-reviewer (no sensitive surface); domain-expert (no domain rule; report wording stays
    a placeholder fed by props); critic, devops (no matching surface).

## Phase 3: Decisions (Sandy)
- Fonts, verbatim: "Expo Google Fonts pkgs (Recommended)". expo-font (SDK 58) plus @expo-google-fonts/dm-sans
  and @expo-google-fonts/manrope as dependencies; static OFL TTFs loaded locally, never from Google at runtime.
- SVG, verbatim: "react-native-svg (Recommended)". react-native-svg at the SDK 58 version (15.16.0) via
  `npx expo install`. Native dev clients must be rebuilt (noted for the PR).

## Dispatches
- D1 PENDING implementer (T1–T9). Routing: the code change itself; one cohesive batch in apps/student.
- D1 implementer hit maxTurns (PARTIAL); continued via SendMessage.
- D1 DONE implementer (T1–T9). 457/457 jest (307 earlier unchanged), lint, typecheck, expo install --check clean.
  Deviations: no TimerPill (SessionTimer is the pill); black scrim kept (palette test pins it); eyebrow 800 drawn
  with 700; avatar keyed by card tone; jest web moduleNameMapper for react-native-svg's asset registry (Expo's
  Metro does the same redirect). No new fixed student-facing words.
- D2 PENDING qa-tester (T10). Routing: independent proof of AC1–AC5 in a real browser, side-by-side captures vs the
  #57 reference, and the demo GIF; the implementer's own tests can't judge visual fidelity.
- D3 PENDING policy-reviewer. Routing: the diff adds four dependencies and restyles every screen (CLAUDE.md agents
  table: dependency + user-visible); check against ARCHITECTURE §5–§8, POLICY and the Issue ACs.
- Lead: Playwright scripts stay out of the repo, as the owner decided for #24 (no @playwright/test devDependency).
- D3 DONE policy-reviewer: FINDINGS, none blocking, no ESCALATE. P-1 (non-blocking, SCO-5/REP-4): ScoreHero ignores
  overall.role and draws a fixed success check, so it could lead a safety_not_demonstrated report in #38. Lead
  disposition: fix now (narrow the type to role 'primary', drop the fixed check, document), batched with QA findings
  in one implementer round after D2 returns so QA's evidence isn't invalidated mid-run.
- D2 DONE qa-tester (continued once after maxTurns): PASS 5/5 ACs. 457/457 jest, lint, typecheck, expo check, 5/5 Playwright
  (third-party hosts blocked), ring geometry mutation-tested (3 breaks caught). Findings: Q-1 Medium CategoryRow always
  shows level (contract D-2); Q-2..Q-5 Low visual/structural. Gallery route removed. GIF in demo/.
- Skipped ux-language-advocate review: the diff adds no student-facing words (policy-reviewer confirmed) and QA already
  did the side-by-side against the captures; final wording is D-27..D-38 in #38/#41/#43. No uncertainty left for it.
- D4 PENDING implementer fix round 1 (SendMessage). Routing: P-1, Q-1, Q-2 are small, contract-relevant fixes in files it wrote.
- D4 DONE implementer fix round 1: P-1 (PrimaryOverall type + ts-expect-error tests, plain eyebrow), Q-1 (showLevel),
  Q-2 (Button fullWidth; ScenarioCard full-width chevron-right). 462/462 jest, lint, typecheck clean.
- D5 PENDING qa-tester re-check (SendMessage). Routing: confirm the three fixes in the browser and re-record the GIF so
  the demo shows the code being shipped (pr-demo: never re-use a stale recording).
- D5 DONE qa-tester re-check: PASS 5/5; P-1, Q-1, Q-2 resolved in browser; 462/462 jest (one env-timeout flake, rerun
  green), 5/5 Playwright, axe 0. GIF re-recorded at true 1280 px. Gallery route removed.
- Phase 6: shipping #58 under the standing dev-PR rule.
- Shipped: commit 6a9c1be, PR #148 into dev. Demo on pr-media 62e7940. #58 → Agent Review with progress comment, ACs
  ticked. #75 Backlog → Ready (comment). Merge waits for the owner's OK (gh runs as the owner identity).
- Merged: the owner merged PR #148 into dev on 2026-12-01. #58 is Done in Dev.
