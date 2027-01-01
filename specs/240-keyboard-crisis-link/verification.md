# #240 verification (QA, 2026-12-19)

Real Chromium ran on the preview web export, port 8251, with 988lifeline.org stubbed. The export predates the last
edit to the two source files, which only reworded comments. The "without the fix" runs used a separate copy of
origin/dev (a00209a), with its own install and export.

| AC | Test or screenshot | Command | Result | Evidence |
|---|---|---|---|---|
| AC1 Enter opens 988 (rendered test) | `tests/web/support-link.test.tsx` | `npx jest --runInBand tests/web/support-link.test.tsx` | PASS | 4/4 pass with the fix. On origin/dev source 3 of 4 fail, including the Enter test (the axe test passes on both) |
| AC1 Enter opens 988 (real browser) | `e2e/240-links.spec.ts`; `screenshots/link-focused-1280.png`, `link-focused-390.png` | `npx playwright test e2e/240-links.spec.ts` | PASS | 5/5. Enter and click each open one tab. On the origin/dev export, Enter opens none |
| AC1, every place the card appears | QA probe, all 26 preview states | Playwright, one fresh page per state | PASS | The card shows in 10 states; Enter opened 988 once in each. The other 16 show no 988 text |
| AC2 report and sign-in kept | `e2e/240-links.spec.ts` AC2, plus the probe | as above | PASS | In all 10 states the address, page text and focus were unchanged, no dialog appeared, and there was one sign-in call. The AC2 test then opens Account without signing in again |
| AC3 other links | `e2e/240-links.spec.ts` AC3; `HeaderTabs` test in `tests/web/presentation.test.tsx`; source search | as above | PASS | Back, Review access requests, Back to library and the three tabs answer Enter in Chromium. `HeaderTabs` has no caller, so it is proven by the rendered test only (fails on origin/dev) |
| iOS/Android unchanged | `tests/report/report-screen.test.tsx`, "links to the 988 Lifeline" | `npx jest --runInBand tests/report/report-screen.test.tsx` | PASS | A press calls `Linking.openURL`. Removing that handler makes one test fail. Not run on a device |
| Look unchanged | Computed styles, 480 properties, origin/dev against the fix, 1280 and 390 wide | Playwright | PASS, one 1 px difference | At rest and on hover: no differences, and the card screenshots at rest are byte-identical. On focus: see finding 2 |

**Suite.** The Lead's full run: 2524 passed, 1 failed, 2 skipped. The failure was `palette.test.ts`, which read `#240` in
two source comments as a hex colour. The comments were reworded and the six affected files pass (215). The full suite has
not been re-run since that comment-only edit. Lint and typecheck were re-run and are clean.

## Found
1. **Medium, test gap: `tests/web/presentation.test.tsx:137-151`.** The `leftToBrowser` assertion can't fail. React Native
   Web stops the click from bubbling, so the `window` listener never runs. With `event.preventDefault()` deleted from
   `Navigation.tsx`, all 19 tests still pass, yet that line is what stops a header tab reloading the app and signing the
   student out. Listening on `document` in the capture phase and checking `defaultPrevented` afterwards fixes it: tried in
   a copy, it passes with the line and fails without it. The code itself is correct.
2. **Low, cosmetic.** The browser's default focus outline sits 1 px further out (`outline-offset` 0 to 1 px), because the
   link is now an `<a>` and not a `<span>`. Colour, width and style are the same.
3. **Low, evidence.** `screenshots/link-focused-1280.png` has the demo caption bar across the bottom, because the demo run
   overwrote it. The link and its focus outline are clear.

Not defects: Space scrolls the page and opens nothing, as on origin/dev and for any web link. Ctrl+Enter, Ctrl+click,
Shift+click and middle click each open one tab. The exported PDF's 988 link already had an address. PR #231 uses
`HeaderTabs` and must pass `href` once this merges.

## After QA (Lead, 2026-12-19)
Findings 1 and 3 are fixed; finding 2 is accepted (`review.md`). With `event.preventDefault()` deleted, the corrected test
fails (1 of 19); restored, it passes. Lint and typecheck are clean and the browser spec passes 5 of 5. The full suite
runs again in CI on the PR.
