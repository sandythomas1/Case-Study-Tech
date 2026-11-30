# 024 Accessible component baseline
Branch: feature/24-accessible-primitives (stacked on feature/57-figma-reference) · Lead run: 2026-11-30 · Status: verifying
Intent: shared accessible primitives (button, text field, checkbox, banner, dialog, session timer) with
automated a11y checks, keyboard-only web operation and an AA palette test (Issue #24 AC1–AC3).
Change surfaces: UI/accessibility in apps/student; axe-core devDependency (owner-approved); Figma palette adopted (owner-approved).
Likely touch points: apps/student/src/components/**, apps/student/tests/**, apps/student/jest.config.cjs,
apps/student/package.json, and existing route files that use Page.tsx primitives.
Coordination: #57 supplies the reference tokens (docs/design/figma-reference/). #58 restyles these
same primitives later. No file overlap with #57.
