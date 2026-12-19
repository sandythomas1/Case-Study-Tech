# Build log: #76 admin access-request queue screen

- 2026-12-18. `/build issues in workflow board`. Read as: continue down the board in the owner's pick order (2026-12-16: #73, #76, #228, #216, #23), one feature per cycle.
- Before this cycle: PR #237 (#188) was already merged by the owner. PR #236 (#73) had QA PASS, security CLEAR, policy no violation and a green CI gate, so the Lead squash-merged it into dev (0bed7da) under the new CLAUDE.md merge rule. #73 and #188 set to Done in Dev by hand (board-sync has no token). Merge brief posted on #73.
- #76: both blockers closed; moved Backlog → Ready → In Progress with comments. Branch `feature/76-admin-queue-screen` from dev 0bed7da. Start check 0: CLAUDE.md and .claude are identical to the session's starting copy and to origin/dev.
- Surfaces: UI/language, security/data (names and emails in the client). No backend, contract, rules or infra change.
- Lead decision (L1): "the server says the caller is the admin" means the #73 list endpoint answers 200; 403 means not the admin. No new endpoint, so no architect.
- Roster: ux-language-advocate (design, then review), implementer, qa-tester, security-reviewer (audit), policy-reviewer. Skipped: product-owner (Issue is specific), domain-expert (no domain rule changes), architect (existing contract and app patterns), devops, critic.

## Dispatches
1. DONE ux-language-advocate (design). Routing: the Issue fixes four strings but not the menu label, page title, confirmation wording, not-authorized state, narrow-screen table layout, or where an admin with no approved student record lands; I expect a ui.md that settles these from the existing screens and names what only the owner can decide.- Dispatch 1 outcome (ux-language-advocate, design): `ui.md` written. One OWNER item, O1 (where the admin entry lives: a section on the Account tab and the access screen, or a fourth tab). Two implementation facts: the app's only authenticated request path refuses unless access is approved, and the client does not read 404/409 bodies or know `not_authorized`; the admin calls need their own path and code list. Noted for #74: a signed-out admin following the email link lands on the library or access screen after sign-in, not the queue.
- `tasks.md` written by the Lead (no architect): I1–I6, Q1. I4 (entry point) waits for O1.
2. INTERRUPTED implementer (I1–I3, I5, I6; I4 after O1). Routing: the code change itself; it touches the auth client path, so it works strictly from tasks.md and ui.md.- Owner decision O1, 2026-12-18, verbatim: "Section on Account + access screen (Recommended)". Recorded on the Issue. I4 released to the implementer.
- Owner, 2026-12-18, verbatim: "keep going through the board after #76". After #76 ships, run the next cycle without asking; one feature per cycle, Ready Issues only.

- 2026-12-18 15:05, new session. Owner: "/build work on 3 issues in parallel on the workflow board". Trio: #76 (resumed here), #23 (worktree ../cst-23), #187 (worktree ../cst-187). Dispatch 2 left code and tests on disk but no recorded return; its agent is gone with the old session, so the Lead checks the tree and re-dispatches only what is missing.
- State found by the Lead: lint clean; 5+ type errors in tests/admin/access-requests-screen.test.tsx; suite 2429 passed, 25 failed in tests/access-screens.test.tsx (the new admin probe is not in that file's allowed paths) and tests/web/admin-queue.test.tsx (heading-order).
3. DONE implementer (finish I1–I6). Routing: the old implementer stopped mid-task; the remaining failures are in its own code and tests, and it must decide correctly whether each is a code or a test defect.
- Dispatch 3 outcome: I1–I6 done. Suite 2465 passed, 2 skipped; lint and typecheck clean. Beyond the known failures it fixed: the queue reopening after a 403 when two decisions were in flight, rows surviving an account change, counts never announced on web, and lost focus after a 403.
4. DONE security-reviewer (audit). Routing: the diff adds an authenticated request path that skips the client approval check and shows names and emails; I expect proof that it cannot widen the access gate or leak identity data.
5. DONE policy-reviewer. Routing: user-visible text, access and personal data; I expect a check against ACC-6, ACC-7 and the Issue's scope.
6. DONE qa-tester (Q1). Routing: independent evidence per criterion, screenshots and the demo.
7. After 6: ux-language-advocate (review, resumed design context is gone with the old session). Routing: the card-list heading words and the whole flow need a look at real screenshots.
- Round 1 results on e346ba9. Policy: one blocker (admin title and filters visible before the server's first answer; requirement 1). Security: no Critical, High or Medium; 8 Low. QA: AC2, AC3 and AC5 pass; AC1 (route part) and AC4 fail. QA found two defects the unit tests missed: Back ignores Enter on web (WCAG 2.1.1), and focus does not reach the h1.
- Lead decision (L1): meet requirement 1 as written rather than amend the Issue.
8. implementer (fix round 1): DONE. Nine items plus the UX decisions; full suite 2499 passed, 2 skipped.
9. ux-language-advocate (review): CHANGES_NEEDED, 4 blocking, all wording or alert persistence. The old Revoke text said access ends "the next time they use the app"; the session service checks approval on every turn, so it ends mid-session. All adopted.
- Accepted, not fixed: the admin check downloads one pending row for the admin (a body-free check needs a contract change); `admin_access_refused` now fires for ordinary students, so it can't serve as a probing alert; Approve has no confirmation (the Issue's choice).
- Round 1 committed as 4d64d18 and merged with dev (9a26804). The Lead restored the account's email in the refused-decision message. 383 affected tests, lint and typecheck pass on the merged tree.
- Found beside this Issue: the 988 link in the report has the same Enter fault on web. Confirmed by rendering it; filed as #240, not fixed here.
10. DONE qa-tester (recheck): do the five defects stay fixed in a real browser on the merged build? Re-record the demo and screenshots.
11. DONE policy-reviewer and security-reviewer (recheck, touched findings only): is the requirement 1 blocker closed, and do the admin-route and late-200 fixes hold?
- Recheck results. Policy: CLEAR, blocker closed. Security: every point closed, one new Low (Alt+click on Back may reload the app), accepted. QA: D1–D5 closed; FAIL on AC4 for a new Medium, D6 (a busy Button loses focus and keeps its ring), and a Low, D7 (an address breaks mid-word in the confirmation from 960 to 1020 px).
- Lead decision (L1): fix focus in the queue and the stuck ring in the shared Button. Keeping busy buttons focusable app-wide would be a separate Issue, because about 20 files use Button. D7: the table starts at 1040 px instead of 960.
12. DONE implementer (fix round 2, the last allowed): D6, D7 and two documentation corrections.
- Round 2 outcome: suite 2520 passed, 2 skipped; lint and typecheck clean. The Lead read the shared Button diff: only the ring drawing changed.
13. DONE qa-tester (final check): are D6 and D7 closed in a real browser, and does the shared Button change leave another screen intact? Final demo and screenshots.
- Final QA on 9c939e6: PASS, 5 of 5. Browser tests 112 passed; suite 2520 passed, 2 skipped. D6 and D7 closed; the shared Button checked on the access screen and Account. The Lead checked the demo frames.
- Follow-ups filed: #240 (988 link ignores Enter) and #241 (lost focus on other screens).
- Final roster: ux-language-advocate, implementer, security-reviewer, policy-reviewer, qa-tester. Two fix rounds. The active plan is removed with this commit.
