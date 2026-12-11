# Security audit: #32 (security-reviewer, audit mode, 2026-12-01, saved by the Lead)

**Verdict: FINDINGS, not blocking.** No Critical or High findings.

Verified with no finding:
- The session-code allowlist: status-scoped, strict equality, `hasOwnProperty`, exact path match.
- Accounts refusal behaviour is unchanged. Session and refusal codes don't overlap.
- `timeoutMs` comes from a constant only.
- `startRequest.ts` carries no content.
- The reducer clears memory on ended, lost and left.
- Rendering uses only `<Text>`.
- `save_transcript` is false and tested.
- No dependency changes.
- 5 suites, 325 tests pass. `git status` was the same before and after.

| # | Sev | Where | Finding | Disposition |
|---|---|---|---|---|
| S1 | MEDIUM | SessionScreen.tsx:109 | Backgrounding mid-session lets iOS and Android save an app-switcher snapshot of the thread to disk (DAT-1, ARCH §7) | **Fix (no new dependency):** cover the thread with a privacy overlay on AppState `inactive`/`background` while a conversation is held. This covers the iOS snapshot. **Owner decision:** Android FLAG_SECURE needs `expo-screen-capture`, a new dependency that also blocks screenshots. It is parked as DECISION NEEDED for a follow-up and doesn't block #32 |
| S2 | LOW | Composer.tsx:61-71 | Spellcheck and autocorrect are on. Cloud spellcheckers (Edge Editor, Chrome Enhanced) or keyboard sync may send turn text to a third party (DAT-4/5) | **Owner check** in the PR. Turning them off costs students spellcheck. Left unchanged |
| S3 | LOW | SessionScreen.tsx:116 (web) | A bfcache restore after leaving to another origin can bring the thread and the state token back | **Fix:** on web, clear the held conversation on `pagehide` |
| S4 | LOW | tests (source guards) | The regex guards miss `require()`, `import()`, double quotes and casing, skip the shared components and auth files, and no runtime spy test exists. There is no live leak today | **Fix:** add a runtime spy test (storage, TokenStore, console, router) over start → turn → end, lost and leave. Widen the regexes and the scanned set |
| S5 | LOW | transport.ts:20 | `response.json()` on error bodies has no size cap | **Accepted:** the address is https-only and the service sends fixed `{"detail": code}` bodies. A Content-Length gate would risk dropping real codes when a proxy strips the header. Revisit if a gateway is added |
