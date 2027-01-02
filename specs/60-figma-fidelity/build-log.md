# Build log: 60-figma-fidelity (Milestone 4)

## 2026-12-14 Intake
- Same /build run as 45-a11y-audit (see its build-log for the milestone-level owner decisions, verbatim).
- Owner: "Drop the #30 link (Recommended)": link removed, commented on #60.
- Gates pass (HR Reviewed, Ready, blockers closed). Status → In Progress. Branch ref
  feature/60-figma-fidelity created from origin/dev cb0ed0c (not checked out yet: one checkout; the
  evidence lives in untracked specs/60-figma-fidelity until fixes need the branch).

## QA return (2026-12-14 ~14:55)
- 49 Playwright tests green (25 nav/regression/demo + 24 captures), fixture-based. AC2, AC3, AC5 PASS; AC1 PARTIAL
  (Android Lead pending, iOS owner); AC4 PARTIAL: 12 findings F-1..F-12, no dispositions yet. No dead controls.
  No GIF (turns). Notable: F-2 the welcome "Preview" notice says "Scores aren't shown yet" while history now shows
  labelled sample scores (#224); F-1 the grading screen never shows in the live flow (≤200 s "Ending session…").
- Dispatch: ux-language-advocate (review) to decide dispositions. Routing: "accept vs fix vs owner for 12 visual/
  flow mismatches is a UX judgement; it reduces which items must go to Sandy."

## UX review + owner decisions (~15:15)
- UX: nothing blocks the demo; freeze the UI tonight. F-3, F-7 (and F-8 polish) are FIX in #60 without the owner;
  F-5, F-6 (MVP), F-9, F-10→#216, F-11 header, F-12 ACCEPT; F-1/F-2/F-4 need the owner.
- Owner, verbatim:
  - F-2: "New text, after demo (Recommended)" → "Practice sessions and written feedback work now. Your practices aren't scored yet."
  - F-1: "New Issue, after demo (Recommended)" → filed #228 (Backlog, HR Pending, Frontend).
  - F-4: "Figma rows, no identity (Recommended)" → "Your account", Sign out + Delete account rows, no Preview note, no name/email.
  - F-12/F-9/F-11 header: "Approve all three (Recommended)" → record in docs/design/figma-reference/discrepancies.md.
- Demo note given to the owner: expect the "Ending session…" wait; don't reload (signs out, loses the report).

## Implementation (~15:45)
- implementer: T1 F-2 copy, T2 F-4 AccountScreen (rows, no identity), T3 F-3 wide-web header (HeaderTabs, nav
  "Main", 700 px breakpoint `useLayoutMode`), T4 F-7, T5 F-8 amber cards, T6 discrepancies D-41..D-49. App 2297
  tests pass, lint/typecheck clean; harness 25 + 24 pass, 81 captures refreshed. Hit turn limit once (continued).
- Lead: added role="main" to AccountScreen (it left PageFrame; #45 PR #230 puts main on PageFrame, so without this
  Account would lose its landmark after both merge). PageFrame is now unused on this branch: left in place to
  avoid a conflict with #230; delete in a follow-up once both merge.
- Dispatch (parallel): policy-reviewer (routing: "user-visible copy + account deletion wording + REP-2 nav; the
  project requires it for user-visible text"), ux-language-advocate review (continued; routing: "verify fixes in
  captures, judge the new 'Main' landmark name"), qa (continued) for the GIF and screenshots.

## Roster
- qa-tester (evidence pack): routing: "Produce the reference-vs-implementation captures, the navigation
  regression and the fixture-vs-real ledger; the question is which screens actually drift from Figma."
- implementer: only for mismatches that are this Issue's to fix (presentation), batched after the audit.
- ux-language-advocate: review of the mismatch dispositions (accept vs fix) once captures exist, because
  "accepted difference" is a UX judgement.
- No architect/security: presentation and tests only.

## 2027-01-01: Landing the PR (Lead)
- The hold is over (#227 merged 2026-12-15). Took `dev` and the #45 branch. Conflicts: `account.tsx` (kept the new
  Account screen and moved the #76 admin link onto it) and `discrepancies.md` (this Issue's rows became D-41 to D-49).
- Re-ran this suite and the #45 accessibility audit on the merged code.
- qa-tester not sent again: its harness is the evidence and was re-run in full.
- policy-reviewer: "Is the copy approved on 2026-12-14 still true now that live grading has shipped?"
- pr-reviewer before the merge: "Was anything from `dev` lost in the merge, and does the PR claim only what it proves?"

## 2027-01-01: Evidence follow-up after the merge (Lead)
- pr-reviewer on PR #231 found that the crisis-report check never reached the report. It now does, and it fails when an
  ordinary report is served instead. The ledger, `matrix.md` and `verification.md` are corrected.
- Also corrected, from the reviews of #253 and #255: the records of #43, #45, #253 and #255. The #45 "time up" log is a new
  recording, not an edit.
- Plans whose PRs are merged are removed from `docs/current_feature_plans/`, and `specs/` keeps the history. #69 itself
  stays open for Android and iOS parity.
- pr-reviewer on PR #285 (3cd47f5): FAIL, one blocking finding. The ledger's gaps for #56 left out the TalkBack check.
  Added, with the crisis screens (#34). The order check also compares the safety heading now, not the card around it.
- No qa-tester or policy-reviewer: one test and records change, and no app code.
