# Verification: 024-accessible-primitives (T5, QA)

Date: 2026-11-30 · Branch `feature/24-accessible-primitives` (working tree on 3a50b89) · Windows 11, node 24,
Chromium via Playwright 1.65.1 (headless). Re-checked after two implementer rounds. Those rounds made
four changes: an offset focus ring with `TabButton`, a muted TextField placeholder, a Banner `title`, and
the "mm:ss remaining" timer with thresholds [300, 120].

Owner decisions recorded: (1) the new Banner and SessionTimer wording is approved. (2) "Keep it out of
the repo": the Playwright spec and configs are used for verification only, and the Lead moves them out
before commit.

## Suite (re-check)

| Command (in `apps/student`) | Result |
|---|---|
| `npm test` | 16/16 suites, **307 passed**, 0 failed, 0 skipped (first pass: 15 suites, 288). web project 35 (axe 20, keyboard 15), native 272 across 14 files, including the new `tests/components/tab-button.test.tsx` |
| `npx jest --listTests` | Exactly the 16 files under `tests/`, none from `node_modules`. No `.skip`, `.only`, `xit` or `todo` |
| `npm run lint` | exit 0 |
| `npm run typecheck` | exit 0 |
| Playwright `e2e/024-accessible-primitives.spec.ts --repeat-each 3` against a fresh `expo export -p web` of the final code | 9/9 passed. The ring assertion now checks `solid 3px rgb(33,102,83)` at a 3px offset on Sign out, Delete account and the Account tab |
| The first-pass spec against the base 3a50b89 export | 2 of 4 failed (dialog colour contrast, focus-ring colour), so the spec tells before from after |

Coverage: not measured; the project has no coverage script.

## Acceptance criteria

| AC | Proof | Command | Result | Evidence |
|---|---|---|---|---|
| AC1. Automated accessibility checks pass for all shared components | `tests/web/axe.test.tsx` runs axe-core on every primitive in every state, plus a self-test that axe still reports an unnamed checkbox. In a real browser, e2e "AC1" runs axe-core (WCAG 2.0–2.2 A/AA, colour contrast on) on Account and inside the open Dialog | `npm test`; Playwright | PASS | 20/20 axe tests; 0 browser violations. First-pass QA mutation check: removing the Dialog's web `aria-label` failed 3 tests, and axe alone reports `aria-dialog-name`; a nameless Button failed 15 tests with `button-name`. Both reverted, and the diff hash matched the implementer's state |
| AC2. Web components are operable keyboard-only | Real Chromium, keyboard only: sign in with Tab+Enter, then open Account. Tab goes Sign out → Delete account → Library → Score history → Account, and Shift+Tab reverses it. The ring is on each focused control and on none of the others. Enter opens the Dialog, focus lands on Cancel, and Tab/Shift+Tab ×3 stay inside. Escape closes it and focus returns to Delete account. Space opens it and Space on Cancel closes it, with no request sent. Enter on "Delete my account" sends exactly 1 request. jsdom keyboard tests (15) cover Checkbox Space and TextField order | Playwright e2e "AC2"; `npm test` | PASS (one minor defect below) | `screenshots/after-account-focus-ring.png`, `after-account-dialog.png`, `after-quiet-button-*-zoom.png`; demo GIF |
| AC3. The colour palette passes an AA contrast check | `tests/palette.test.ts`. QA independently recomputed all 28 `contrastPairs` on the final palette (Python, WCAG 2.x; #000/#FFF = 21.00): 0 fail, lowest inputBorder/ivory 3.83 (ui) and muted/disabled 5.01 (text). Browser axe `color-contrast` found 0 violations on Sign in, Library and Account | `npm test`; QA script; Playwright e2e "AC3" | PASS | Base 3a50b89 had 3 contrast violations inside the delete Dialog |

Verdict: 3/3 criteria proven. T5 stays ticked.

## Re-check of the focus ring

- **Quiet and secondary buttons are now clearly distinct when focused.** The control keeps its teal edge,
  and a second teal ring appears 3px outside with a page-coloured gap. See
  `after-quiet-button-{unfocused,focused}-zoom.png` (3×). No screen uses the secondary tone. The
  `after-secondary-button-*-zoom-simulated.png` pair restyles Sign out with Button.tsx's secondary
  colours (sage fill, teal edge, tealDark label) in the browser, and is labelled simulated for that
  reason. The ring geometry is the same for every tone.
- **The tab bar now uses the shared ring** (`TabButton`, verified `solid 3px rgb(33,102,83)` at a 3px offset).
- **Defect (minor): the tab ring's bottom edge is cut off.** The tab bar sits flush with the bottom of
  the viewport (focused "Score history" tab: rect bottom 720 = `innerHeight` 720). The ring is drawn
  3+3px outside, so its bottom edge ends at 726, off-screen, and `body` is `overflow: hidden`. Only the
  top, left and right sides show (`after-tab-bar-focus-bottom-zoom.png`). Focus is still visible
  (2.4.7 holds), but the ring is incomplete on every tab. Source: `src/components/TabButton.tsx:21`
  applies `focusStyles.ring` (`src/components/foundation.ts:27-32`, `outlineOffset: 3`) to an item at the
  viewport edge. Possible fix: use a tab-specific style with a negative `outlineOffset` (for example -6)
  so the ring sits inside the item.
- **Fixed (re-check 2).** `TabButton.tsx:22` now applies `focusStyles.insetRing` (`foundation.ts:35-40`,
  3px teal, `outlineOffset: -6`). Measured on a fresh export: the focused "Score history" ring spans
  y 660–717 inside the 720px viewport. `after-tab-bar-focus-bottom-zoom.png` (3×) shows all four sides.
  The e2e now asserts `offset -6px` on the Account tab and `offset 3px` on the buttons, and passes 6/6
  (`--repeat-each 2`). The GIF was re-recorded (24 s, 5.4 MB). In it, the caption bar partly covers the
  focused tab in the AC2 tab-bar step; the zoom screenshot is the evidence for the full ring.

## Screenshots (1280×720 unless noted, Chromium, fake signed-in student)

- `before-*.png`: from a temporary worktree of 3a50b89 (removed and pruned). States: `sign-in`,
  `library-tab-bar`, `account`, `account-focus-ring`, `account-dialog`.
- `after-*.png`: the same five states. `after-library-tab-bar.png` and `after-account-focus-ring.png`
  were refreshed on the final code.
- 3× zooms: `after-quiet-button-{unfocused,focused}-zoom.png`,
  `after-secondary-button-{unfocused,focused}-zoom-simulated.png`, `after-tab-bar-focus-bottom-zoom.png`.

## Demo

`demo/024-accessible-primitives.gif` (24 s, 5.4 MB, 1280 px, 10 fps) and `.webm`, re-recorded on the final
code. It shows AC1, AC2 and AC3 in order with captions; frames checked. The Banner and SessionTimer
strings aren't shown. Not published to `pr-media`.

## Other notes

- The e2e harness runs from a scratch `@playwright/test@1.65.1` install via `NODE_PATH`, and the repo has
  no Playwright dependency. Under the owner's "Keep it out of the repo" decision, `apps/student/e2e/`,
  `playwright.config.ts`, `playwright.demo.config.ts` and the `apps/student/.gitignore` edit are not part
  of the commit.

## Lead note
Per the owner decision "Keep it out of the repo", the Playwright spec (`e2e/024-accessible-primitives.spec.ts`), its support files and both Playwright configs are not committed; the Lead kept them with the PR evidence. After moving them out, the Lead reran `npm test` (16/16 suites, 307 passed), `npm run lint` and `npm run typecheck`, and all pass.
