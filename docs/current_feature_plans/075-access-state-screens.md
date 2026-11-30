# 075 Access-state screens
Branch: feature/75-access-state-screens (stacked on feature/58-figma-visual-tokens) · Lead run: 2026-11-30 · Status: ready (PR into dev)
Intent: after sign-in the app reads GET /v1/access and shows checking / request / pending / denied / error screens
before any protected route mounts; sign-out and deletion from every state; never cache approved (Issue #75 AC1–AC6).
Change surfaces: client auth/session state machine (security), access screens and copy (UI), root routing guard.
Likely touch points: apps/student/src/auth/{session,errors,transport}.ts, apps/student/src/app/_layout.tsx,
new apps/student/src/app/access* route(s), apps/student/tests/**, docs/design/figma-reference/screen-state-matrix.md.
Coordination: depends on #58 (PR #148) components; PR into dev after #148. No other active plan.
