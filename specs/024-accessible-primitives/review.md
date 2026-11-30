# Review: 024-accessible-primitives

Review depth: Standard · Diff: apps/student shared components, palette, tests, the Account screen and tab bar.

## Reviewers routed
- qa-tester (verify, plus two re-checks): AC 3/3 PASS. See `verification.md`.
- policy-reviewer: ESCALATE on new student-facing wording. The owner resolved it (below). No other blocking finding.
- ux-language-advocate (review): proposed the final wording in `ui-wording.md`, which the owner approved.
- Skipped: security-reviewer (no auth, access-rule, secret or student-data change; the policy review confirmed
  nothing is logged, stored or sent), architect (the pattern was set by `Page.tsx`), critic (no contested choice).

## Owner decisions (verbatim, 2026-11-30)
- A11y checks: "axe-core on web (Recommended)".
- Palette: "Figma teal now (Recommended)".
- Wording: "Hold for a wording review", then "Proposal, 2-min warning (Recommended)".
- Browser test: "Keep it out of the repo (Recommended)".

## Findings and dispositions
| # | Source | Severity | Finding | Disposition |
|---|---|---|---|---|
| 1 | policy | Blocking (owner) | Banner prefix words and timer wording were unreviewed student-facing text | Fixed: approved wording. Banner takes a required caller-written title; timer reads "mm:ss remaining" |
| 2 | policy | Non-blocking | Timer default reads "Time left", but Figma reads "08:42 remaining" | Fixed with 1 |
| 3 | policy | Non-blocking | Default thresholds quietly settle D-17 | Fixed: [300, 120], commented as provisional, with #32 owning the final call |
| 4 | policy | Non-blocking | D-26 placeholder colour not set | Fixed: `palette.muted`, a covered text pair |
| 5 | policy | Note | 3 existing colour assertions changed | Accepted: they follow the approved palette and assert the same properties |
| 6 | QA | Non-blocking | Focus barely visible on quiet and secondary buttons | Fixed: offset ring (edge, gap, ring) |
| 7 | QA | Non-blocking | Tab bar used the browser's default outline | Fixed: `TabButton` via `tabBarButton` |
| 8 | QA | Minor | The tab ring's bottom edge was clipped at the screen edge | Fixed by the Lead: `insetRing` (offset -6) for tabs |
| 9 | UX | Follow-up | No visible cue for sighted students at the last threshold; WCAG 2.2.1 (fixed limit needs an "essential" exception or an accommodation); announcements must not be captured as a voice turn | Deferred to #32, #43 and #45, and listed for the owner |
| 10 | UX | Follow-up | The "Score history" tab differs from Figma's "History" | Deferred to #58 (R6 bars copy changes here) |

No blocking finding is open.
