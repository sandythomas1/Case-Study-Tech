# Verification: #247 "messages" wording

2026-12-19, commit 0ac300c plus the QA test below (uncommitted when checked).

| AC | Test or screenshot | Command | Result | Evidence |
|---|---|---|---|---|
| 1. The report and its export say "Based on {n} messages in your conversation", in a real browser | `e2e/e2e/247-wording.spec.ts`; `screenshots/report.png`, `screenshots/export.png` | `npx playwright test e2e/247-wording.spec.ts` (Chromium, new web export) | PASS | 1 passed. Both captures read "Based on 12 messages in your conversation". |
| 1. One message reads "1 message" | `apps/student/tests/report/report-export-document.test.tsx`, "counts the conversation's messages" (added by QA, for 1 and 2) | `npx jest tests/report/report-export-document.test.tsx tests/report/report-screen.test.tsx` | PASS | Checked on the export page. The screen calls the same `copy.W56`. |
| 2. App tests, lint and typecheck pass | The two suites above; the Lead's run of all report tests; CI for the full suite | The Jest command above, `npm run lint`, `npm run typecheck` | PASS, full suite left to CI | QA: 92 passed, lint and typecheck clean. Lead: 452 report tests passed, 2 skipped (before the QA test was added). |

Not run by QA: the full app suite. The one-message case was not opened in a browser.

Fixed by the Lead: `specs/38-report-screen/e2e/e2e/38-report-screen.spec.ts:164` still expected the old words. That older
harness was not run again, and CI does not run it.
