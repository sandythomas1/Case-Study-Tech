# Review: 039-session-data-audit (#39 text-mode slice)

Review Depth: Deep review (the owner merges). Reviewers: security-reviewer (threat model, audit, re-check), policy-reviewer (review, re-check), qa-tester.

No open blocking finding.

| # | Source | Severity | Finding | Disposition |
|---|---|---|---|---|
| TM1 | Security (threat model) | Medium | FastAPI built-in telemetry on by default in both services | Fixed (T4): `telemetry=NO_TELEMETRY`, test that it stays off. Owner: "Turn it off now (Recommended)" |
| TM2 | Security (threat model) | Medium | Composer spellcheck/keyboard features can send typed turns off-device | Accepted risk, POLICY §10, DAT-1 (RC-03). Owner: "Accept the risk (Recommended)", "Reword as a browser risk (Recommended)", "Yes, include keyboards (Recommended)" |
| TM3 | Security (threat model) | Medium | Gateway/Cloud Run/Agent Platform logging unverified | Partly closed: static infra test (T9), now in CI. Settings outside Terraform stay unproven (stated in verification.md) |
| S1 | Security audit | Medium | Injected-client Firestore writes passed the static guard; emulator audit didn't use the real wiring | Fixed: all Firestore calls flagged outside the allow-list; emulator audit via `main.app_factory` |
| S2 | Security re-check | Low | Allow-listed session modules could name any collection | Fixed: `READING_SERVICES` pin |
| S3 | Security | Low | `.document("a/b")`, capsys vs fd-level, log sinks, name-list gaps, globalThis.console, infra static not in CI, `npm ci` in the static job | Fixed |
| Q1 | QA | Medium | LLM tracing SDKs (langfuse etc.) not on the denylists | Fixed, with catch cases |
| P1 | Policy | Escalated | §10 row cited DAT-4 (reads as a waived terms gap) and missed keyboards | Fixed per the owner's two answers |
| P2 | Policy | Non-blocking | Allowed-store comments overclaimed; DAT-1 paraphrase | Fixed in all four copies |
| P3 | Policy | Non-blocking | A1 evidence: CI vs local-only | Stated in verification.md and the PR body |
| D1 | Lead | Info | The Firestore emulator audit and `infra/rules.test.mjs` run only locally; no CI job starts the emulator | Deferred: an emulator CI job is a separate infra change |

Deferred, and #39 stays open for them: voice audio (#43 live), deletion after report generation (#35), the S16 device snapshot check.
