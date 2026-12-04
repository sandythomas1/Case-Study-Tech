# Verification: 058-figma-visual-tokens (Issue #58)

QA run 2026-11-30 on `feature/58-figma-visual-tokens` (uncommitted working tree, base origin/dev aacfd1e),
then re-checked after implementer fix round 1 (P-1, Q-1, Q-2). Browser checks use headless Chromium
(Playwright 1.65.0) against `npx expo export -p web`, served locally. Off-host traffic is aborted and the
Google sign-in script is stubbed. The shared components were drawn through a temporary `/qa-gallery` route
fed with `report/fixtures/v1` data. That route was deleted from the tree after each export. By the owner's
#24 decision the Playwright scripts stay outside the repo, in the session scratchpad `058-e2e/`.

## Checks (apps/student, re-check after fix round 1)

| Command | Result |
|---|---|
| `npm test` | 24/24 suites, 462/462 tests pass (was 457; the fix round added 5) |
| `npm run lint` | clean (exit 0) |
| `npm run typecheck` | clean (exit 0) |
| `npx expo install --check` | "Dependencies are up to date" (first run; no dependency changed in the fix round) |
| Playwright `e2e/058-figma-visual-tokens.spec.ts` | 5/5 pass, with new assertions for P-1, Q-1 and Q-2 |
| Mutation check on `scoreRingGeometry.ts` (off-centre +4/-3, end angle +π/8, always short sweep) | First run: 5, 2 and 2 tests failed respectively. File restored byte-identical (hash match). The fix round did not touch the geometry. |

Flake note: in the first `npm test` re-check, `tests/navigation.test.tsx` failed 13 tests. The cause was a
5000 ms timeout on the first full-router render while the machine was under load (15 node processes), which
cascaded into missing headers. The suite passes alone (14/14), and the next full `npm test` passed 462/462.

## Acceptance criteria

| AC | Proof | Command | Result | Evidence |
|---|---|---|---|---|
| AC1 Shared components match reference tokens/assets and representative platform layouts | **Fonts:** all 7 bundled faces are registered (DM Sans 400/500/600/700, Manrope 600/700/800). Welcome and Sign in headings compute to `Manrope` and body text to `DM Sans`. Every font request goes to 127.0.0.1 and none to fonts.googleapis.com or fonts.gstatic.com. **Tokens:** scenario cards compute sage, lavender and amber backgrounds with a 24 px radius and Manrope names. The timer is a sage pill with a 99 px radius. The score hero is sage with a 28 px radius. Cards stack at 390 px. `tests/theme/tokens.test.ts` pins the tokens to tokens-assets.md. **Q-2:** each card action is more than 80% of the card width at 1280 and 390, and its chevron sits within 32 px of the button's right edge. | `npx playwright test` (AC1 x2); `npm test` | PASS (residual Low visual notes below) | `screenshots/ac1-welcome-1280.png`, `ac1-welcome-390.png`, `ac1-sign-in-1280.png`, `ac1-gallery-1280.png`, `ac1-gallery-390.png`, `ac1-nav-tabs-1280.png`, `ac1-scenario-cards-{1280,390}.png` (re-captured), `ac1-session-header-{1280,390}.png`, `ac1-score-hero-rows-{1280,390}.png` (re-captured), `ac1-notices-1280.png`, `ac1-icons-avatars-1280.png`, compared with `captures/web-03`, `web-17`, `web-20` and `web-22` |
| AC2 #24 primitives reused or extended without duplicating semantic/focus/announcement code | **Diff review:** Button, TextField, Checkbox, Banner, Dialog and SessionTimer change only styles, decorative `icon`/`appearance` props and Button `fullWidth` (layout only). No role, live region or focus logic changed. **Composition:** Notice composes Banner. ReportStatePanel composes Banner and StatusText. ScenarioCard and SessionHeader use Button and SessionTimer. The focus ring is always `focusStyles.ring` from foundation.ts. **One new focus-tracking site:** `HeaderTabLink`, a new component with no #24 equivalent that uses the same per-control pattern as #24. | `git diff origin/dev`; `npm test` | PASS (one Low note) | `Navigation.tsx:35-48` |
| AC3 Report presentation supports supplied criteria, scales and unavailable states, no grader | **No grader:** `components/report` has no fetch, grader call or rounding (grep). **Scored:** the score shows `overall.display` "3.6" (never 3.55) and "/5" from `scale.max` (a `/4` case is tested). Rows show `n / max` from the fixture. **P-1:** `ScoreHero` takes only a `role: 'primary'` overall; `@ts-expect-error` cases in report.test.tsx prove a secondary does not compile. The label is a plain uppercase eyebrow: transparent background, 0 radius, and the ring is the hero's only svg. **insufficient_evidence:** a sentence with no digit, abstained rows read "Not rated" with no reason code, and with `showLevel={false}` (Q-1, D-2) no row shows `n / 5` or any scale level label, while all 6 names and weights remain. **States:** failure has role alert and loading has role status. **safety_not_demonstrated:** "2.1" renders through ScoreRing. No off-host requests. | `npm test` (`tests/presentation/report.test.tsx`); `npx playwright test` (AC3) | PASS | `screenshots/ac3-unavailable-states-1280.png` (re-captured), `ac3-safety-secondary-1280.png` (re-captured, ring only), `ac1-score-hero-rows-1280.png` |
| AC4 Score-ring alignment corrected, geometry verified | **Unit:** `score-ring-geometry.test.ts` (16 cases) covers the centre, radius, start at the top, 50% and 75% endpoints, 0 and max, and clamping. **Mutation:** three geometry breaks were each caught. **Browser:** the svg is 148x148 with the track at cx=cy=74 and r+stroke/2 = 74. The arc starts at (74, 6) with the large-arc flag set and ends at 0.710 of a turn for 3.55/5. The "3.6" label is centred within 2 px. No percent sign. | `npm test`; mutation run; `npx playwright test` (AC4) | PASS | `screenshots/ac4-score-ring-1280.png` (compare `captures/web-20`, which shows an off-centre "75 %" ring) |
| AC5 Rendering checks and #24 a11y checks pass; remaining work has owners | **jsdom:** axe in `tests/web/presentation.test.tsx` and the #24 web suite are green. **Real browser:** axe-core (WCAG 2.2 A/AA + best practice, colour contrast on) reports 0 violations on the re-built gallery. Rule `region` is off because the gallery is not a screen and has no `main`. **Keyboard:** Tab order is Library → History → Account → first "View scenario". Only Library has `aria-current="page"`, and each tab shows a `solid 3px rgb(33,102,83)` outline with a 3 px offset. **Owners:** the "Remaining screen work" section of components.md names an owner Issue for each piece. | `npm test`; `npx playwright test` (AC5) | PASS | `screenshots/ac5-header-tab-focus-1280.png`; `docs/design/figma-reference/components.md` |

## Findings

| Severity | Where | Finding | Status |
|---|---|---|---|
| Medium (Q-1) | `apps/student/src/components/report/CategoryRow.tsx` | A rated category always showed `level / max` and its label, with no way to hide them for D-2. | **Resolved.** `showLevel` prop (default true). Covered by RNTL `report.test.tsx:133` and by Playwright: no `n / 5` and no level label in the insufficient-evidence section, names and weights kept (`ac3-unavailable-states-1280.png`). |
| Low (Q-2) | `ScenarioCard.tsx:39`, `Button.tsx:25,93` vs `web-03` | The card action was sized to its label, with the chevron beside the text. | **Resolved.** `Button fullWidth`, and the card action spans the card with the chevron at the right edge (Playwright geometry at 1280 and 390; `ac1-scenario-cards-{1280,390}.png`). Residual Low: the action keeps the `quiet` 3 px teal edge where the reference has a plain white button, and the avatar still has `badge={false}`, so the sparkle badge is absent. |
| Low (P-1 / Q-3 pill) | `ScoreHero.tsx` vs `web-20` | The label was a white pill with a check icon, and a secondary overall could lead the hero. | **Resolved.** Plain uppercase teal eyebrow, no pill or icon (Playwright: transparent background, 0 radius, one svg). A secondary overall is rejected at the type level (`report.test.tsx:71-78`). Residual Low: at 390 px the ring wraps under the score instead of sitting beside it. |
| Low | `CategoryRow.tsx` vs `web-20` | Rows are separate bordered cards, but the reference is one card with dividers. The weight reads "20%" instead of "20% weight". The level label ("Consistent") is not in the reference, though `showLevel` now hides it where D-2 requires. | Open (wording owned by #38 / D-30) |
| Low | `Navigation.tsx:35-48` | `HeaderTabLink` keeps its own focus `useState` + `onFocus/onBlur` instead of composing a #24 primitive. It reuses `focusStyles.ring` and follows the same per-control pattern as each #24 primitive, so it is not a semantic duplicate. | Open (note) |
| Low (test) | `tests/navigation.test.tsx` | Timing-sensitive under load: the first full-router render exceeded the default 5000 ms once (see flake note above). It is not caused by #58 logic. | Open (note) |
| Info | `scoreRingGeometry.ts` | The arc is `value / max`, as R6/T6 specify, so a level-1 overall fills 20% of the ring on a 1–5 scale. | As specified |
| Info | working tree | `output/CSCI_5520_CaseStudy_Tech_Software_Design_Document.docx` shows as deleted, and several untracked `specs/*/demo/` and `output/*` files are present. They are not #58 files, so keep them out of the #58 commit. | Note |

## Demo

`demo/058-figma-visual-tokens.gif` and `.webm` were re-recorded after fix round 1. The demo is 30 s,
6.5 MB, 1280 px wide at 10 fps, and the page was recorded at a true 1280x720 viewport, so there is no grey
band. One captioned segment per test covers AC1 (fonts, tokens, full-width card action), AC3
(eyebrow hero, showLevel off), AC4 (ring geometry) and AC5 (axe, tab order). The 390 px checks run only
in the plain (screenshot) run, not in the recording.

## Not verified

- iOS and Android rendering (no simulator here). Native fonts, the `TabBarLabel` selected state and the
  elevation shadows are covered only by the RNTL tests.
- The Dialog restyle was not opened in the browser gallery. jsdom axe and the #24 keyboard tests cover it.
