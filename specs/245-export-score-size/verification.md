# Verification: #245

Lead, 2026-12-19. Synthetic fixtures, mocked services.

| Criterion | Evidence |
|---|---|
| The sentence is body text in each no-score state | `245-export-size.spec.ts` in Chromium: narrative-only, insufficient-evidence and safety-not-demonstrated-no-average, 3 of 3. All 3 fail on the build without the fix. The unit test covers every fixture of those states |
| The score number keeps its size | Same spec: 30 pt before and after, and nothing else is larger than the title |
| A test fails if it happens again | `tests/web/report-export-styles.test.ts` fails without the fix, in the scored reports too |
| Tests, lint and typecheck | Targeted export tests 41 of 41, lint and typecheck clean. The full suite runs in CI |

Screenshots: `narrative-only-before.png`, `narrative-only.png`, `insufficient-evidence.png`,
`safety-not-demonstrated-no-average.png`, `scored-standard.png`.

Gaps: checked as the page given to the print dialog, not on iOS or Android, which print the same page.
