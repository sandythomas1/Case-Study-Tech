# #29 Preparation screen
Branch: feature/29-preparation-screen · Lead run: 2026-11-30 21:35 (overnight) · Status: ready (PR into dev, awaiting merge)
Intent: Preparation at /library/preparation?scenario=<id> shows the objective, format, length, feedback timing and notice. The crisis scenario needs an opt-in, and starting is blocked offline.
Change surfaces: student app UI (new src/preparation/), the preparation route, and a connectivity seam
Likely touch points: apps/student/src/app/(student)/library/{preparation,session}.tsx, src/preparation/*, src/session/startRequest.ts, src/auth/session.ts (signOut clears the start request), src/components/Button.tsx, eslint.config.mjs, package.json (expo-network), tests/
Coordination: #32 consumes the start hand-off (R7). There are no other active plans.
