# Build log — 165 access-contact-wording

## Phase 0: Intake (2026-12-03)
- Input: "/build Continue building out the rest of Milestone 2."
- Milestone 2 open: #20 (Agent Review, waits on owner steps O1–O9 incl. the owner-run O3 clips), #164 (PR #166 merged → set Done in Dev, comment posted), #165 (Backlog, HR Pending, OD-1 open).
- Housekeeping: PR #167 (`docs/archive-plan-files-3`) removes the stale 039, 043 and 164 plan files. The owner merges it.
- DECISION NEEDED sent. Owner answers, verbatim:
  - OD-1: "Program administrator (Recommended)"
  - Start: "Set Reviewed, build now (Recommended)"
- Lead recorded OD-1 in the Issue body, quoted the instruction on #165 (AGT-4), set HR Reviewed, then Backlog → Ready → In Progress. Gates 0–5 pass.

## Phase 1: Frame and route
- Surfaces: UI/language only (2 strings in `apps/student/src/access/copy.ts` + 3 test assertions). No domain, architecture, security or infra change.
- Roster: none at design time. The wording is the owner's verbatim choice, so ux-language-advocate would reduce no uncertainty. One-file change → the Lead implements it with tests.
- Verification: Lead runs tests, lint and typecheck, takes screenshots and records the demo with Playwright.
- policy-reviewer (after the diff): routing sentence: CLAUDE.md requires it for user-visible text; it independently checks the new wording against POLICY §1/ACC-6 and that no other contact/approver wording remains.

## Phase 4: Implement (Lead, one-file rule)
- `src/access/copy.ts` lines 22 and 47 use the OD-1 wording. Two test files assert the new strings. New `tests/access-contact-wording.test.ts`: AC1 source guard (the only "instructor" in `src/` is the ETH-1 boundary) plus exact OD-1 strings.
- npm test 72 suites / 1706 tests pass; lint and typecheck clean.

## Phase 5: Verify
- Playwright harness (scratchpad `165-e2e`, reused from #164; no repo Playwright setup by owner decision #24): web export with `EXPO_NO_DOTENV=1` and synthetic settings, accounts API mocked. 3/3 pass. Screenshots: `screenshots/denied-{1280,390}.png`, `screenshots/cant-request-{1280,390}.png`.
- PENDING policy-reviewer (read-only): CLAUDE.md requires it for user-visible text. It independently checks the wording against POLICY §1/ACC-6 and AC1's completeness.
- DONE policy-reviewer: PASS, no blocking finding, no escalation. Two non-blocking notes (N1: the guard matches only "instructor"; N2: "program administrator" isn't a POLICY §2 term). Both accepted with reasons in review.md.
- Demo: Playwright recording, 3 tests, 1.8 MB GIF, frames checked (captions match their screens, synthetic data only). Published to pr-media at 5eee1ca.

## Phase 6: Ship
- Standing rule: complete, review has no blocking finding → commit this Issue's files, push, PR into dev. Standard review; the PR is opened from the machine's gh login (sandythomas1), so the owner merges.
- Roster: policy-reviewer (1 dispatch). The Lead implemented and verified (one-file rule). Total dispatches: 1.
