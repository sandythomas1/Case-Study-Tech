# 058 Figma visual tokens, assets and shared presentation

Issue: #58 (child of #56; PA-8, RISK-05) · Review depth: Standard · Branch: `feature/58-figma-visual-tokens`
from `origin/dev` (aacfd1e). Owner chose "#58 then #75" on 2026-11-30.

## Outcome

Screens built later (#28, #29, #32, #38, #41, #75) compose one consistent, Figma-faithful interface from
shared tokens and presentation components. They never restyle primitives locally, and #24's accessible
behavior is reused, not copied.

## Requirements

- R1. Tokens: typography (DM Sans body, Manrope headings, type scale), spacing (4 px scale), radii,
  shadows (web box-shadow, iOS shadow, Android elevation), layout sizes and the 700 px web breakpoint,
  all from `docs/design/figma-reference/tokens-assets.md`. Every colour still comes from `palette.ts`.
- R2. Fonts are bundled with the app (no runtime request to Google), the OFL licence ships next to them,
  and native text scales with the system text size.
- R3. Assets: the 14 Figma icons and the client avatar (3 colourways) redrawn for the app, decorative
  by default (hidden from assistive tech, D-19), with provenance recorded.
- R4. Shared presentation built on the #24 primitives (no second button/field/dialog library):
  scenario card (sage/lavender/amber tones), content and status notices, page header and session
  header, timer presentation (wraps `SessionTimer`), report category row, score presentation (score
  hero + score ring), dialog styling, and web and native navigation presentation with the active tab
  exposed as current/selected (D-23).
- R5. Report presentation takes criteria, levels, scale and labels as props shaped by report contract v1
  (`report/report-contract.v1.md`) and renders loading, failure and unavailable-score states. No grader
  call, no hard-coded grades, weights or instrument names.
- R6. The score ring shows the overall on the contract's scale with no percent sign (D-1, RISK-05). Its
  arc is proportional to the value and centred; geometry is verified by test.
- R7. A usage guide maps each component to the reference captures and its consuming Issue.
- R8. Existing screens keep their behavior and copy; they may adopt the new type and spacing tokens.

## Acceptance criteria (Issue #58)

- AC1. Shared components match the recorded reference tokens/assets and representative platform layouts.
- AC2. Existing #24 primitives are reused or extended without duplicating semantic/focus/announcement code.
- AC3. Shared report presentation supports supplied criteria, score scales and unavailable-score states
  without invoking a grader.
- AC4. The score-ring alignment defect is corrected and reference asset geometry is verified.
- AC5. Rendering checks and #24 accessibility checks pass; remaining screen-specific work has explicit owners.

## Non-goals

- Any screen's behavior, routes (#17), auth, persistence, model calls, scoring, PDF export, speech.
- The radar chart and final report layout (#38), chat thread (#32), status pill (#43), history rows (#41).
- Final assessment wording (D-27..D-38 stay placeholders fed by props).
