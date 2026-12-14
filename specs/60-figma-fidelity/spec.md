# Spec: Figma visual fidelity and cross-screen navigation (#60)

> **Status:** clarified · **Owner:** Sandy · **Date:** 2026-12-14 · **Issue:** #60 (Standard review) · Milestone 4

## Problem
The sign-in screen didn't match the Figma mock-ups until #164 (owner, Update #2). No one has compared
every screen against the approved reference or exercised every cross-screen route, recovery path and
exception state together.

## Scope decision (owner, 2026-12-14)
- "Web + Android emulator": web captures + Android emulator captures. iOS captures need a Mac and are a
  documented open owner check.
- "Drop the #30 link (Recommended)": the missing educational-boundary text is logged as a gap owned by #30.
- Crisis screens (prototype 05, 06, 22) are switched off in the MVP (CD-6). They're recorded as an
  approved difference, owned by #34.

## Requirements
1. R1 A screen/state/route matrix built from `docs/design/figma-reference/screen-state-matrix.md` and
   `captures/INDEX.md`, with a web capture (1280×800 and 390×844) of the implementation beside each
   reference capture, plus Android emulator captures where reachable.
2. R2 Typography, colour, spacing, assets, geometry and composition compared per screen. Each mismatch is
   fixed, accepted as an approved difference with a reason, or linked to its owning Issue.
3. R3 Automated navigation regression (fixture-based): sign-in → library → preparation → session (text and
   voice) → report → export → leave-report confirmation → history (empty and populated) → account →
   deletion, including back/cancel/retry, voice-to-text recovery and no dead controls.
4. R4 Regressions covered: history empty state, score-ring percent alignment, unavailable/failed grading
   shows no partial score, conduct-ended/lost attempts never reach a fabricated completed report.
5. R5 An evidence ledger separates fixture-based results from real-integration evidence (#25/#32/#38/#40/
   #41/#42/#43/#44/#46, #219 live check), and lists the remaining gaps for #56 (iOS, #45 VoiceOver).

## Acceptance criteria (Issue)
- [ ] AC1 Every reference screen/state has matching platform captures or a documented, justified platform difference.
- [ ] AC2 All listed navigation, recovery, cancel/back/retry and report-exit transitions pass controlled checks with no dead controls.
- [ ] AC3 History emptiness, score-ring alignment, crisis precedence and unavailable/failed grading presentation regressions are covered.
- [ ] AC4 Visual mismatches are fixed or explicitly accepted; feature defects are linked to their actual owners.
- [ ] AC5 Fixture-based and real integration results are clearly distinguished, with remaining gaps linked for #56.

## Non-goals
The accessibility audit (#45), platform parity and release builds (#69), crisis implementation (#34), boundary text (#30).
