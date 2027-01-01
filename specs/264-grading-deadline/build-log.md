# Build log — 264-grading-deadline

## 2026-12-20 — Intake (lead)
- Loop run "continue building issues in workflow board on a loop". Ready held only epics. Sandy
  chose "3 live bugs (Recommended)": file and build the January-list bugs.
- Mute carry-over: already fixed by #252 (PR #254, 5596c53; `VoiceSession.tsx:84`, test
  `voice-session.test.tsx:245`). No Issue filed.
- Filed #264 (this) and #265 (persona replies cut at 400 tokens), both Ready.
- Gates 0–5 pass. Cost and approval: not applicable.
- Root cause: `provider.py` DEADLINE_S = 45 and `application.py` deadline 60, inside an AD-3 chain
  whose grading request allows 120 s (`infra/session-grading/main.tf`).

## Routing
- Lead implements (two constants plus a chain test; no specialist reduces a real uncertainty).
- qa-tester: independent proof of each AC and the demo transcript (project default after a code change).
- policy-reviewer: the diff touches a service (project "Agents" table).
- security-reviewer: skipped. No auth, access, secrets or student-data change.
- pr-reviewer: mandatory before the merge.

## 2026-12-20 — Implement (lead)
- provider DEADLINE_S 45 → 100; application GRADE_DEADLINE_S 60 → 110; tests/test_deadline_chain.py
  (6 tests, Terraform-tied). README rows updated. Grading 853 passed / 15 skipped, ruff + mypy clean.
- AC1 evidence reworded on the Issue (chain test + scaled timing test; no 46 s real wait).

## 2026-12-20 — Dispatch (parallel)
- qa-tester (verify): "Does each AC hold, independently of the lead's own run, and is there a demo
  transcript GIF?" Reduces the risk that the lead's tests prove less than they claim.
- policy-reviewer: "Does the diff stay inside ARCHITECTURE AD-3 and POLICY (failure reporting,
  logging)?" Reduces the risk of a silent contract or policy drift in a service change.
- policy-reviewer → CLEAR, no findings, no escalations. Non-blocking: a slow grade now holds a grading
  slot up to ~110 s (was ~60 s); the POLICY §10 accepted risk's "about two minutes" bound (120 s Cloud
  Run timeout) is unchanged. To note in the PR body.
- qa-tester → PASS 4/4 (continued once after its turn limit). Added a virtual-clock test that runs the
  real 100 s / 110 s defaults (46–99 s calls succeed; 46 s under the old 45 s fails) and an app test
  that the timeout document renders as the retryable card. Grading 861 passed / 15 skipped.
- review.md written; no open blocking finding. Ship under the standing dev rule.
