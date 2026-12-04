# Session-data minimization audit, text mode (#39)
Branch: feature/39-session-data-audit · Lead run: 2026-12-03 · Status: verifying (PR open)
Intent: one automated audit proves no text-session content reaches any persistent store, transient state is cleared after ended or abandoned attempts, and crash reporting and analytics are absent and guarded.
Change surfaces: tests and guards across services/session, services/accounts, infra (Firestore emulator), apps/student. No product behavior change expected.
Likely touch points: services/session/tests, services/accounts/tests, infra tests, apps/student/tests, a shared marker/allowed-store list.
Coordination: #43 (PR #161) changes apps/student/src/session; this run reads it from dev only after merge. Until then, the client audit targets dev's code and must not edit session screens.
