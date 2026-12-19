# Verification: #216 turn labels

QA, 2026-12-19, on commit 8681523. Everything is synthetic and the services are mocked in the browser runs.

| AC | Proof | Command | Result | Evidence |
|---|---|---|---|---|
| AC1: each cited message keeps its session label | `e2e/216-turn-labels.spec.ts`: all 6 messages and 2 repeat citations, at 1280 and 390 px | `npx playwright test` (setup in `e2e/README.md`) | PASS, 2 of 2 | `screenshots/session-390.png` and `report-390.png` show all six. At 1280 px the first message's label is scrolled off `session-1280.png`; the test still reads it |
| AC1, edge cases | `e2e/216-edges.spec.ts`: a failed reply sent again, a reply after the time ran out, an odd number of citations, and the page Export prints | same | PASS, 1 of 1 | `screenshots/qa-time-up-session.png`, `qa-time-up-report.png`, `qa-export.png` |
| AC2: app tests, lint, typecheck | Three report test files, with the QA test included | `npx jest --runInBand` on `turn-labels`, `report-screen`, `report-export-document` | PASS, 98 of 98 | QA did not rerun the full suite. The Lead's run: 2532 passed, 2 skipped, before a comment edit and the QA test. CI runs it on the PR |
| AC2 | Lint and typecheck of `apps/student` | `npx eslint .`, `npx tsc --noEmit` | PASS | Both exit 0 |
| Server order | `test_lifecycle_turn.py` | `python -m pytest -q tests/test_lifecycle_turn.py` | PASS, 45 of 45 | |

## Can the tests fail?
Each change was made alone, tested and undone. The unchanged code passed first.

| Change | Failing tests (of 98) | Caught by |
|---|---|---|
| Raw cited number | 9 | `turn-labels`, `report-screen` |
| `floor` instead of `ceil` | 6 | `turn-labels`, `report-screen` |
| Raw number in the export only | 15 | `report-export-document` |
| Raw number on the screen only | 17 | `report-export-document`, `report-screen` |
| Raw number for the student only / the client only | 5 / 6 | `turn-labels`, `report-screen` |
| Session screen numbers the client from 0 / shares one count | 2 / 2 | `turn-labels` |
| Session screen shows the late reply | 1 | `turn-labels`, the test QA added |
| Server adds the client's message before the student's | 4 of 45 | `test_lifecycle_turn.py`, including the new order test |

## Gaps
- A switch from voice to text is tested through the conversation model and the message list, not with a microphone in a browser.
- The export was checked as the page given to the print dialog, not as a saved PDF file, and not on iOS or Android.
- #38's demo script was edited but not run.
- "Based on 6 turns of your conversation" counts both speakers, above labels that stop at 3. Out of scope in `spec.md`.
