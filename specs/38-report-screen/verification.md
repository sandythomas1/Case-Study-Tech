# Verification: 38 feedback report screen (#38)

QA ran this on 2026-12-09 against the uncommitted working tree on `feature/38-report-screen` (base
`4f7f5b2`). This is the **current state after fix round 2 (Figma fidelity)**. That round restyled every
state: chip icon, tinted insight cards, divided category list, radar letters and dots, an ink action
card with Export and Leave side by side and a text "Start a new practice", a rose safety card (sage with
a shield when met), a rose-edged resources card, centred failure cards, an uncarded pending view, and
the back arrow renamed "Back". It came after fix round 1 (policy: 988 card on crisis pending/failed
cards, refused body W84 only, neutral W18Unscored, web beforeunload guard). QA changed no product code.

Evidence comes from three places:

- **Jest** in `apps/student`: the `native` project renders as iOS, the `web` project with
  react-native-web in jsdom.
- **Playwright on two Expo web exports**, rebuilt after fix round 2 with `EXPO_NO_DOTENV=1`, `--clear`
  and synthetic values only (`EXPO_PUBLIC_API_URL=https://api.example.test`, fake Google client ids):
  - **preview**: `EXPO_PUBLIC_REPORT_PREVIEW=1`. It opens the app's own fixture preview at
    `/library/report?preview=<name>` (`src/report/preview.ts`). Every document there is `synthetic: true`.
  - **default**: no preview flag, as a deploy build.

  The harness is out of the repo by owner decision (#24):
  `C:/Users/sandy/AppData/Local/Temp/claude/s/585991482236/scratchpad/38-e2e/`. It holds
  `e2e/38-report-screen.spec.ts`, `e2e/38-default-export.spec.ts`, `e2e/38-demo.spec.ts` and
  `e2e/support/report.ts`.
  - Synthetic account `a` (approved) signs in through the GIS stub. The accounts API is mocked by route
    interception, and every other host is aborted.
  - The report is opened in-app, by history push and popstate, because a reload signs the student out.
  - Traces, HARs and failure screenshots are off.
- **Bundle greps** of both exports.

**Platform honesty.** The 390 px captures are a web viewport at phone size. This Windows machine has no
iOS simulator, Android emulator or device, so **no native captures were possible**. The native project
in Jest (it renders as iOS) stands in for them:

- `tests/report/report-screen.test.tsx`
- `tests/report/report-production.test.tsx`
- `tests/report/read-report.test.ts`
- `tests/report/report-privacy.test.tsx`
- `tests/presentation/report.test.tsx`

Android-only behaviour (the "Feedback" top-bar title W12, hardware Back) is proven by Jest only.

**Selector changes for fix round 2.** One selector changed: the top-bar back arrow is now found by
the name "Back" (exact), where it was "Leave report". That affects three places in
`38-report-screen.spec.ts`. The action buttons are still found as buttons in `report-actions`, because
the text "Start a new practice" is still `role=button`. Every `data-testid` the specs use is unchanged.

**Harness fix (axe).** In earlier rounds the axe test started scanning as soon as the URL changed, before
the report had rendered. The "0 violations" reported for the report screens in those rounds therefore
can't be relied on. The scan now waits for the h1, for focus on the h1, and for the action card. The
results below come from the corrected scan.

## Checks

| Component | Command | Result |
|---|---|---|
| apps/student | `npm test` (after fix round 2) | PASS: 79/79 suites, 1904/1904 tests, 0 skipped, 142 s. `tests/web/voice-session.test.tsx` passed in this run; the coordinator reports it flaked once under parallel load, and it isn't part of #38. |
| apps/student | `npm run lint`, `npm run typecheck` | PASS, exit 0 both. These ran after fix round 1; fix round 2's own lint and typecheck results come from the implementer. |
| repo root | `python scripts/ci/check_report_contract.py`, `check_synthetic_fixtures.py` | PASS. They ran before the fix rounds, and no contract or fixture file has changed since. |
| Expo web export ×2 | `npx expo export --platform web --clear` (preview, default) | PASS, exit 0 each, rebuilt after fix round 2 |
| preview export | `npx playwright test e2e/38-report-screen.spec.ts` (fix round 2) | 65 passed, 1 failed. All failures were defect **D1**: with the corrected wait, 4 of the 6 axe tests failed. |
| preview export | the same spec, **re-check after the D1 fix**, on a rebuilt `--clear` export | **PASS: 66/66** in 1.8 min, 0 retries. axe now finds only the best-practice `region` rule on the two report screens (excluded, as in #75 O1). |
| default export | `DIST=dist-default npx playwright test e2e/38-default-export.spec.ts` | PASS: 3/3 |
| preview export | `e2e/38-demo.spec.ts`, plain and `PR_DEMO=1 --config playwright.demo.config.ts` | PASS: 5/5 both ways |

Coverage was not measured.

## Acceptance criteria

| AC | Test(s) or screenshot that prove it | Command | Result | Evidence |
|---|---|---|---|---|
| **AC1.** Fixture-based web/iOS/Android captures and tests cover all #59 states and match the design, including corrected ring alignment | **e2e:** `AC1 · <state>` for all 23 preview states × 1280 and 390 (46 tests). Each test checks the h1, focus on the h1, the state's sections and that no score shows as a percent, then writes the capture. **Jest native/web:** `tests/report/report-screen.test.tsx`, `tests/presentation/report.test.tsx`. | `npx playwright test`, `npm test` | **PASS (web + Jest native); native captures not possible** | **States covered:**<ul><li>pending</li><li>scored: standard, resistant, crisis met, 1.0, 5.0</li><li>safety_not_demonstrated, with and without an average</li><li>insufficient_evidence: routine, crisis</li><li>narrative_only: routine, crisis met, crisis not demonstrated</li><li>failed: grading, grading cleared, timeout, connectivity, evidence_check, persona, speech, conduct, lost_content</li><li>the reader's refusal (contract 2.0.0)</li></ul>**Ring (RISK-05), re-measured after the restyle** in every scored state at both widths: the number glyph, the caption and the number-plus-caption block are each **0.0 px** off the ring's centre. The caption reads "of 5", with no "%". The Figma comparison is below. |
| **AC2.** Eligible numerical examples render supplied criteria/scales/weights; unavailable, pending, failed or ineligible states show no fabricated score | **e2e:** every non-scored state runs `expectNoNumbers`. It rejects "n / 5", "/5", "out of n", "Numeric average", "rated 1–5", any level label, the ring, and any aria-label naming a level. In scored states the hero must show the report's `display`, and six rows show `{n}% weight`, the level and its label. **Jest:** `read-report.test.ts`. | same | **PASS** | Scored hero: `3.6/5` (standard), `3.8/5` (crisis met), with weights and labels from the fixture. insufficient_evidence shows the W25 notice and W32, rows with no level, "Not rated" plus a reason, no radar and no chip. narrative_only shows the W27 notice and no profile. Pending, every failure and the refusal show no number. |
| **AC3.** The crisis safety outcome takes visual and semantic precedence over an optional secondary aggregate | **e2e:** `AC3 · the safety result comes before the average in DOM, accessibility and screen order` and `AC3 · crisis met: the safety h2 precedes the overall hero`, at 1280 and 390. Every crisis state also checks that the first h2 is the safety result and that the 988 card shows. | `npx playwright test` | **PASS** | **`safety-not-demonstrated`:**<ul><li>DOM order: h1, then the safety h2, then "Numeric average: 2.1 / 5 · secondary to the safety result", then the profile.</li><li>Accessibility snapshot: the safety heading is at offset 181 and the average at 614.</li><li>On screen, the average is the last line inside the rose safety card. There is no hero.</li></ul>**`scored-crisis-met`:** the safety h2 comes before the 3.8 hero.<br>The 988 link shows on every crisis report and on the crisis pending and lost-content cards. |
| **AC4.** Evidence, developmental limitations, provenance and export/exit affordances render accessibly without persisting narrative content | **e2e:** every report state checks the disclaimer, limitations, the score-saved line, provenance, ETH-1, a turn-cited evidence item, and the action order Export → Leave → Start a new practice. Also `AC4 · leave dialog and export` (8 tests), `AC4 · axe` (6 tests) and the web-storage test. **Jest:** `report-privacy.test.tsx`, `web/report-unload-guard.test.tsx`. | same | **PASS** (after the D1 fix) | **Leave dialog:**<ul><li>It opens from "Back", from Leave and from browser Back (the URL stays on the report).</li><li>Its body matches the case: score saved, saved crisis report (names the safety result), or nothing saved (never "stay in score history").</li><li>"Keep reading" returns focus to the button that opened it.</li><li>"Start a new practice" changes the confirm button to "Leave and start a new practice".</li><li>Confirming goes to `/history`.</li></ul>**Export:** "Exporting isn't available in this version yet." appears as `role=status`, on the report and in the dialog, and focus stays on the button.<br>**Storage:** no report text in localStorage, sessionStorage or cookies.<br>**axe-core 4.11** (WCAG 2.0–2.2 A/AA plus best practice):<ul><li>failed-grading: 0 violations at both widths.</li><li>scored-standard and safety-not-demonstrated, at 1280 and 390, after the D1 fix: no WCAG violation. Only the best-practice `region` rule remains; it is the shared page frame, as in #75 O1.</li><li>Before the fix, the same four scans failed `aria-required-children` (critical), which was D1.</li></ul> |
| **AC5.** The live assessment producer passes the versioned contract integration checks; fixtures are not used as production assessments | none | n/a | **NOT THIS CYCLE** | This is deliverable 2. It needs #35 (PR #180). |
| **AC6.** Production numerical display is disabled until the #21/#35/#47 gates pass | **e2e (default export):** the bundle test and `/library/report` at 1280 and 390. **Jest:** `report-production.test.tsx`. **e2e (preview):** `expectNoNumbers` on narrative_only. | `DIST=dist-default npx playwright test`, `npm test` | **PARTIAL (as scoped)** | **Proven:**<ul><li>The default export has 0 hits for six fixture markers and for `EXPO_PUBLIC_REPORT_PREVIEW`. The preview export has 1–6 hits for each marker (control).</li><li>In the default build, `/library/report?preview=…` shows "No feedback report is open."</li><li>The reader refuses synthetic reports in a production build (Jest).</li><li>narrative_only shows no number.</li></ul>**Not proven:** the gate wiring to #21/#35/#47. |
| **AC7.** (policy) Overall shown as one decimal out of 5, no percent, including 1.0 and 5.0 | **e2e:** `AC1 · scored-lowest` and `AC1 · scored-highest` (1280, 390). `expectNoPercentScore` runs on every state. | `npx playwright test` | **PASS** | The hero shows `1.0/5` and `5.0/5`, read aloud as "1.0 out of 5" and "5.0 out of 5". The ring shows "of 5" and is centred. The only percents are the "20% weight" lines, and nothing has two decimals. |

**Score:** AC1, AC2, AC3, AC4 and AC7 pass. AC6 is partial, as scoped. AC5 is not in this cycle. The
D1 fix is confirmed, and there are no open defects.

## Defects

| ID | Severity | Where | What | Repro |
|---|---|---|---|---|
| **D1: CLOSED** (re-checked 2026-12-09) | High (a11y, axe critical, WCAG 1.3.1; blocked AC4 "render accessibly") | `apps/student/src/report/ReportBody.tsx:201` (`<View role="list">` around the category rows) with `apps/student/src/components/report/CategoryRow.tsx:36-37` (each row's root has `aria-label` but no `role="listitem"`) | axe `aria-required-children`: "Element has children which are not allowed: div[aria-label]". The category list's six children aren't list items, so a screen reader announces a list of 6 with no items, and the rows' spoken labels can be skipped in list navigation. It happens in every state with a skill profile, at both widths. The insufficient_evidence list fails too: its rows have no label and still aren't list items. Jest web axe doesn't catch it. | Open `/library/report?preview=scored-standard` on the preview export and run axe after the report renders. Or run the e2e `AC4 · axe`.<br><br>**Fix (by the Lead):** `ReportBody.tsx` now wraps each `CategoryRow` in `<View role="listitem" testID="category-row-item-<id>">` inside the list, and a Jest test was added.<br><br>**Re-check:** preview export rebuilt with `--clear`; the full spec passes 66/66; axe on scored-standard and safety-not-demonstrated at 1280 and 390 no longer reports `aria-required-children`. The rows look the same: `scored-standard-desktop.png` was rewritten by the run and opened. |

## Observations (no defect)

- **O1 (closed by fix round 2).** The back arrow and the Leave button no longer share a name. The arrow
  is "Back" with the hint "Asks before you leave this report."
- **O2 (closed).** `apps/student/src/report/preview.ts` now builds the crisis previews from
  `scored-crisis-met`, using its turn count, strengths and next steps. `crisisInsufficientEvidence()`
  marks two categories as not rated and removes the overall. So the Riley previews no longer show
  routine-intake strengths. Re-read on 2026-12-09.
- **O3 (harness).** Browser Back straight after an in-app history push can race the router, so the e2e
  waits for the router to take over the history entry first. The axe scan had a similar race; it is
  fixed, as described above.

## Figma comparison after the fidelity round (web-18 to web-22)

**Now matches the reference:**
- Chip with a check icon.
- "What you handled well" and "What to try next" are tinted sage and lavender, with sparkle and chevron
  icons.
- The category list is divided, not carded.
- The radar has A–F letters and vertex dots.
- Ink action card with white text, and Export and Leave side by side on wide screens.
- The crisis safety card is rose, with a shield icon and a rose heading.
- The resources card has a rose edge and a shield.
- Failure cards are centred, cream/amber, with a shield and full-width buttons (as web-19).
- Pending has no card: bar-chart icon, eyebrow, h1 and body centred (as web-18).
- The top-bar title is centred.

**Still differs:**
- **Intended:**
  - The ring shows "3.6 / of 5" (Figma "75 %", RISK-05).
  - No hero summary line (D-30).
  - Chip, eyebrow and W17/W24 wording, per the domain review.
  - "Try again" (decision 2), and W75 plus the conversation line instead of F-19's body.
  - No Library/History/Account nav, only a back-arrow top bar (REP-2).
  - The "About this feedback" card.
  - The text action "Start a new practice" under Export and Leave (decision 3).
  - The level label under "n / 5" (W31).
  - The crisis pending and lost-content cards add the 988 card (policy review).
- **Reported by the implementer:**
  - The 988 link is underlined (WCAG 1.4.1). Figma uses colour only.
  - Leave uses the quiet teal-bordered button (Figma: a plain white button). It still reads as white on
    the ink card.
  - Three off-palette Figma hexes are mapped to tokens.
- **Seen by QA:**
  - The resources card has a white fill with a rose edge, where Figma fills it pale pink.
  - The radar fill is lighter than Figma's.
  - On a phone, Export and Leave stack full width (ui.md's mobile rule).
  - The pending line "Preparing your feedback." is plain text under the body. There's no spinner, unlike
    the previous round.

## Screenshots

All are in `specs/38-report-screen/screenshots/`: 52 files, **all overwritten** by the e2e run after fix
round 2, and written again by the D1 re-check run; the rows look unchanged. Report screens are full length (the viewport is grown to the content), starting from 1280×800
and 390×844.

**Every state, `-desktop` and `-mobile`:**
- `pending`
- `scored-standard`, `scored-resistant`, `scored-crisis-met`, `scored-lowest`, `scored-highest`
- `safety-not-demonstrated`, `safety-not-demonstrated-no-average`
- `insufficient-evidence`, `insufficient-evidence-crisis`
- `narrative-only`, `narrative-only-crisis-met`, `narrative-only-crisis-not-demonstrated`
- `failed-grading`, `failed-grading-cleared`, `failed-timeout`, `failed-connectivity`,
  `failed-evidence-check`, `failed-persona`, `failed-speech`, `failed-conduct`, `failed-lost-content`
- `refused-version`

**Dialogs and notices (desktop):** `leave-dialog-saved`, `leave-dialog-saved-crisis`,
`leave-dialog-not-saved-export-notice`, `export-notice`.

**Default build:** `default-build-no-report-desktop`, `default-build-no-report-mobile`.

**QA opened after fix round 2:**
- `scored-standard-desktop`: chip with check, divided list, radar with letters and dots, tinted insight
  cards, ink action card.
- `safety-not-demonstrated-mobile`: rose safety card first, the average inside it, stacked full-width
  actions.
- `failed-grading-desktop`: centred cream card with a shield.
- `pending-desktop`: uncarded, with the 988 card.

## Demo

`specs/38-report-screen/demo/38-report-screen.gif`: 28.2 s, 7.54 MB, 1280 px, 10 fps. The full-quality
version is `38-report-screen.webm` (28.2 s). It was re-recorded after fix round 2 from
`e2e/38-demo.spec.ts` on the preview export, with synthetic data only. **It is not published or
pushed.**

One caption per criterion:
- **AC1:** the scored report (ring "of 5", levels and labels), then the crisis pending view with 988,
  then failed grading.
- **AC2:** insufficient evidence: no overall, no levels, "Not rated".
- **AC3:** the safety result first, with 2.1 / 5 inside it.
- **AC4:** evidence and provenance, the export notice, the leave dialog with the saved body.
- **AC7:** 1.0/5 and 5.0/5.

**Frames QA checked:**
- 1.8 s: the restyled scored report with the AC1 caption.
- 16.2 s: the rose safety card with the average inside it, AC3 caption.
- 21 s: the About card and the ink action card, AC4 caption.
- 5, 10.5 and 27 s: extracted, not opened.

No real data or error overlays.

**Cosmetic:**
- Each state change passes through about 1 s of blank page while the test student signs in again.
- At 21 s the caption bar covers the action card's lower line and the export notice. The notice itself
  is asserted in the test.

**Not shown:** native platforms, AC5, and the AC6 bundle check (proven in the e2e).

## Re-running

From `apps/student`, in Git Bash, with the synthetic env:

```bash
export EXPO_NO_DOTENV=1 CI=1 EXPO_PUBLIC_API_URL=https://api.example.test \
  EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=synthetic-web-client.example.test EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID=synthetic-ios-client.example.test
H=C:/Users/sandy/AppData/Local/Temp/claude/s/585991482236/scratchpad/38-e2e
EXPO_PUBLIC_REPORT_PREVIEW=1 npx expo export --platform web --clear --output-dir $H/dist-preview
npx expo export --platform web --clear --output-dir $H/dist-default
cd $H
npx playwright test e2e/38-report-screen.spec.ts
DIST=dist-default npx playwright test e2e/38-default-export.spec.ts
PR_DEMO=1 npx playwright test e2e/38-demo.spec.ts --config playwright.demo.config.ts
python C:/Users/sandy/.claude/skills/pr-demo/scripts/to_gif.py <repo>/specs/38-report-screen/demo/38-report-screen.gif --from-report test-results/pr-demo/report.json --keep-video <repo>/specs/38-report-screen/demo/38-report-screen.webm
```

Always export with `--clear`. `EXPO_PUBLIC_*` values are inlined at build time.
