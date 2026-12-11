# Build log: 039-session-data-audit

## Phase 0: Intake (2026-12-03)
- Second of the two Milestone 2 items the owner chose: "#43 UI slice + #39 text audit (Recommended)".
- Gates: 0 pass; 2 pass (HR Reviewed); 3 Backlog → Ready, which is now reality (blockers #32 closed, #43 in open PR #161); 4 pass (#43 Agent Review); 5 pass (no SDK added, AG-3; SDD v1.0 RC-03 holds).
- Board: Backlog → Ready → In Progress; comment 7393257955. Branch feature/39-session-data-audit from origin/dev.

## Phase 1: Frame and route
- Surfaces: security/data (persistence, logs, client storage), test infra (cross-component audit). No user-visible change expected.
- Roster:
  - security-reviewer (threat-model): reduces the uncertainty about which persistent sinks exist and which the audit must cover, so the audit isn't blind to a store. Mandatory trigger: student data and logging.
  - implementer, qa-tester: default.
  - policy-reviewer at ship: diff touches session data and logging.
  - Skipped: architect (test-only addition along existing seams; the Lead writes tasks from the threat model), ux (no user-visible change), product-owner and domain-expert (scope fixed).

## Phase 2: Consult
- security-reviewer (threat-model): hit maxTurns once, continued, then FINDINGS, none blocking. Text mode leaks nothing today. MEDIUM: FastAPI built-in telemetry is on by default in both services (inert only because no OTel SDK is installed); no dependency guard; composer spellcheck can send typed turns to a browser vendor; gateway/Cloud Run/Agent Platform logging settings UNVERIFIED. threat-model.md written (S1–S18).

## Phase 3: Synthesize
- Lead wrote tasks.md (T1–T10; T4 waits for the owner). L2 batched to the owner: FastAPI telemetry off (product code, logging rule) and spellcheck.
- Dispatch: implementer, one batch T1–T3, T5–T9 (test-only). Routing: default; it builds the audit along the seams the threat model named.
- Owner decisions (2026-12-03, verbatim): FastAPI telemetry: "Turn it off now (Recommended)" (T4, product code in both services, with a test). Spellcheck: "Accept the risk (Recommended)" — Lead added the row to docs/POLICY.md §10 (DAT-4, RC-03; revisit before real students are enabled).
- implementer hit maxTurns once (PARTIAL); continued with T4 added.
- implementer: DONE. T1–T9 incl. T4 (FastAPI telemetry off in both services). session 1920 passed (1923 with emulator), accounts 413 (430 with emulator), apps/student 1499, infra 17/17; ruff, mypy, lint, typecheck clean. Guards were checked by deliberately breaking product code, then restored. No leak found. Limits: the emulator checks skip in CI (no FIRESTORE_EMULATOR_HOST) and infra npm test isn't a CI job; T9 can't prove settings made outside Terraform.

## Phase 5: Verify
- qa-tester (T10): default; reduces the risk that A1–A3 lack evidence; transcript GIF.
- security-reviewer (audit): mandatory trigger (student data, logging, product change in both services).
- policy-reviewer: diff touches services, logging, session data and POLICY §10.
- policy-reviewer: ESCALATE (the §10 row as worded cited DAT-4, which reads as waiving a terms gap that §1/CD-1 forbid; native keyboards not covered). NON-BLOCKING: allowed-store comments overclaim "nowhere else"; DAT-1 paraphrase omits the REP-1 export; A1 must state CI vs local-only evidence.
- Owner answers (2026-12-03, verbatim): "Reword as a browser risk (Recommended)"; "Yes, include keyboards (Recommended)". Lead reworded the §10 row: student-device risk, browser spellcheck + native keyboard learning/autocorrect, cites DAT-1 (RC-03).
- security-reviewer (audit): FINDINGS, none blocking. MEDIUM: the static Firestore guard only checks imports outside allow-listed files, so an injected client writing `.collection("transcripts")` passes; the emulator audit doesn't build through main.app_factory and skips in CI. LOW: `.document("a/b")` path, capfd + loguru/structlog/FileHandler bans, name denylist gaps (LLM observability, log shippers, RN storage libs), infra static checks not in CI, globalThis.console.
- qa-tester: hit maxTurns before reporting; resumed after the fix round.
- Fix round 1 (implementer, SendMessage): all security findings + policy comment fixes, plus a `test:static` infra script and a CI job for it (.github change, owner reviews; the PR is Deep review anyway).
- Re-checks: policy-reviewer CLEAR (all four findings closed). security-reviewer: all 7 fixes closed; two new LOWs (session allow-listed files could name any collection; infra-static ran npm ci for nothing). Its §10 note was stale (the row already covers keyboards).
- Fix round 2 (Lead, two small edits): READING_SERVICES pins the session's read collections (access, account_deletions) with a may_write flag; the guard tests run 68 + 64 passed and the Python copies are byte-identical. infra-static no longer installs packages; test:static passes with no node_modules.
- qa-tester: hit maxTurns once, continued, then PASS 3/3 (A2 partial by design). Guard bites B1–B7 caught; B8 (langfuse) not caught → Q1. Transcript GIF recorded.
- Lead closed Q1 (LLM tracing names in both denylists). Re-run: session 1957, accounts 450, student guards 53/53, lint/typecheck/ruff/mypy clean.

## Phase 6: Ship
- Deep review, no open blocking finding → standing rule: commit, push, PR into dev. The owner merges (Deep review + a .github change).
- Demo published to pr-media at ae96813.
