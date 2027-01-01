# Verification: #245

Lead, 2026-12-19. Synthetic fixtures, mocked services.

| Criterion | Evidence |
|---|---|
| The sentence is body text in each no-score state | `245-export-size.spec.ts` in Chromium: narrative-only, insufficient-evidence and safety-not-demonstrated-no-average, 3 of 3. All 3 fail on the build without the fix. The unit test covers every fixture of those states |
| The score number keeps its size | Same spec: 30 pt before and after, and nothing else is larger than the title |
| A test fails if it happens again | `tests/web/report-export-styles.test.ts` fails without the fix, in the scored reports too |
| Tests, lint and typecheck | Targeted export tests 53 of 53, lint and typecheck clean. The full suite runs in CI |

Screenshots: `narrative-only-before.png`, `narrative-only.png`, `insufficient-evidence.png`,
`safety-not-demonstrated-no-average.png`, `scored-standard.png`.

Gaps: checked as the page given to the print dialog, not on iOS or Android, which print the same page.

## Independent check (qa-tester, 2026-12-19)

- **Nothing else changed.** All 15 previews with an export, old build against new, in Chromium. Turn labels aside, the two pages
  differ only in the selector. Computed styles differ only on the score section, its sentence and the page's total height. With the
  score section hidden, old and new match in pixels, apart from 1/255 noise that two renders of the same page also show.
- **Scored page.** The number and its /5 are unchanged. The gap under the card goes from 0 to 12 pt and the PDF's page count stays
  the same. Five no-score reports print on one page fewer.
- **The test can fail.** Putting `.score` back fails every state that has a score section. Giving the sentence the `score` class fails too.
  The first version missed a size in px or em, a size up to 22 pt, and bold alone, so QA added a second check that fails on each.
- **No other class has the fault.** No other class in the stylesheet matches both a section and something inside it.
- Commands: `npx jest --runInBand report-export exportDocument reportExport` (53 of 53), `npm run lint`, `npm run typecheck`,
  and `245-export-size.spec.ts` again (4 of 4).
