# #32 Text conversation screen
Branch: feature/32-text-session · Lead run: 2026-11-30 23:38 (overnight) · Status: ready
Intent: "Start in text" starts a real #31 session. Fig. 5 chat with the countdown and End session; the conversation is kept in memory only. AC: start, conduct and end; closed at the time limit; works with the mic denied; no scoring UI.
Change surfaces: student app UI (new src/session/ client + screen), auth transport/errors (session codes, per-call timeout)
Likely touch points: apps/student/src/session/*, src/app/(student)/library/session.tsx, src/auth/{transport,errors,session}.ts, src/components/SessionTimer.tsx, tests/
Coordination: none active. 029's plan file is stale (merged).
