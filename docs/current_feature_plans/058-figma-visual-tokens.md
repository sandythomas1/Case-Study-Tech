# 058 Figma visual tokens, assets and shared presentation
Branch: feature/58-figma-visual-tokens · Lead run: 2026-11-30 · Status: ready (PR into dev)
Intent: Figma tokens (type, spacing, radii, shadows), bundled fonts, icons/avatar, and shared presentation
components (scenario card, notices, headers, timer, report category row, score hero/ring, navigation) on top
of the #24 primitives (Issue #58 AC1–AC5).
Change surfaces: UI in apps/student; new dependencies for fonts and SVG (owner decision pending).
Likely touch points: apps/student/src/theme/**, apps/student/src/components/**, apps/student/assets/**,
apps/student/src/app/_layout.tsx, apps/student/tests/**, apps/student/package.json, docs/design/figma-reference/.
Coordination: #75 (next in this run) stacks on this branch and consumes these components. No other active plan.
