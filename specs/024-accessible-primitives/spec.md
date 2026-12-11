# 024 Accessible component baseline

Issue: #24 (SDD §4.3, RC-11) · Review depth: Standard · Branch: `feature/24-accessible-primitives`,
stacked on `feature/57-figma-reference`. Its PR targets that branch, then moves to `dev` once #57 merges.

## Outcome

Every screen builds on one set of shared primitives in `apps/student/src/components/`. They're
accessible by default: WCAG 2.2 AA on web, and equivalent role, name and state semantics on Android
and iOS. #58 adds the Figma styling to these same primitives, so there's never a second component
library.

## Requirements

- R1. Primitives: Button (extends the existing `ActionButton`), TextField (label, hint, error),
  Checkbox (label, checked), Banner (info, warning, error, success), Dialog (modal confirmation) and
  SessionTimer. Each exposes a programmatic name, role and state on web and native.
- R2. Logical focus order, keyboard access on web (Tab, Shift+Tab, Enter, Space, Escape on dialogs),
  and a visible focus indicator on every interactive primitive. Dialogs move focus in, trap it on
  web, close on Escape and return focus to the trigger.
- R3. Contrast meets AA: text ≥4.5:1, large text and UI boundaries or focus ≥3:1. Status never relies
  on colour alone: each Banner tone carries a text label or icon and its role.
- R4. Status messages are announced. Errors and warnings are assertive, notices polite. The session
  timer announces at thresholds, not every second.
- R5. Automated accessibility checks run in component tests for every primitive, and a palette
  contrast test fails the build on any pair below AA.
- R6. Existing screens move to the primitives without changing their behavior or copy. `Page.tsx`
  keeps its public exports (re-exported or delegated) so there's one implementation.

## Acceptance criteria (Issue #24)

- AC1. Automated accessibility checks pass for all shared components.
- AC2. Web components are operable keyboard-only.
- AC3. The colour palette passes an AA contrast check.

## Non-goals

- Figma visual styling: fonts, layout and spacing (#58).
- The full platform audit (#45).
- New screens or routes.
- Real session timing logic: the timer takes its remaining time as a prop.
