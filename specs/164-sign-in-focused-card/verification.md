# Verification: #164 sign-in focused card (T6, re-check after two fix rounds)

**Date:** 2026-12-03 · **Tree:** `feature/164-sign-in-focused-card` working tree on `ce23b96` (uncommitted). It includes
the owner-amended helper line ("First time here? After you sign in, you'll request access. You can start once it's
approved.") and fix rounds 1–2 (D1, U1–U3, U7–U9). · **Verdict:** PASS on all six criteria. D1 is fixed. One new finding:
keyboard focus is lost after pressing Try again (F1, not a blocker).

All screenshots and the demo come from two web exports of this tree built with `EXPO_NO_DOTENV=1` and synthetic
`EXPO_PUBLIC_*` values. `dist-web` has a synthetic Google client ID. `dist-noclient` has none, for U8. Both are served
locally. Every API call is answered by Playwright route mocks with synthetic tokens. Google's GSI script is replaced by a
local stand-in that draws Google's button from the options the app passes (outline, pill, `signin_with`, large = 40 px,
width). No real account was used and no request reached Google. The harness is in the scratchpad
(`C:\Users\sandy\AppData\Local\Temp\claude\s\770855989788\scratchpad\164-e2e`), because the repo has no committed
Playwright setup (owner decision under #24).

## Acceptance criteria

| AC | Proven by | Command | Result | Evidence |
|---|---|---|---|---|
| AC1: direction B at 1280 and 390, signed out | `164-screens.spec.ts` (Sign in and Welcome at 1280×800 and 390×844, and renders of the canvas artboards BWeb/BPhone); demo `AC1 ·` (card ≤ 480 px, centred to within 1 px, on sage `rgb(228,237,230)`; at 390 the card spans 354 px and the button is above the fold) | harness `npx playwright test` | PASS | `screenshots/ac1-web-1280-app-vs-canvas.png` and `ac1-phone-390-app-vs-canvas.png` (app on the left, canvas on the right), plus `signin-*.png` and `welcome-*.png`. The canvas rendered without its `support.js`, using the app's bundled fonts. Intended differences: no password claim or lock icon in the trust line (owner), the added helper line, a 480 px card (the Issue says about 480), Google's own 40 px button on web (owner), and the existing `Brand` component (Info 1). |
| AC2: owner-approved words; "CaseStudy Tech" wherever `productName` shows | jest `tests/sign-in-card.test.tsx` and `tests/voice-availability.test.tsx` (`expo.name` == `productName`); demo `AC2 ·` (words in the Issue's order, no "Case-Study-Tech") | `npm test`; harness | PASS | **Owner amendment 2026-12-03:** after policy review (POLICY §1 has no instructor role) the helper line is "First time here? After you sign in, you'll request access. You can start once it's approved." Every screenshot and the demo show it. **U2:** the h1 keeps "CaseStudy Tech" together with a no-break space. At 390 it wraps as "Sign in to / CaseStudy Tech" on 2 lines, with the name on one line; at 1280 it is a single line (measured with a text Range; `signin-390.png`). `document.title` is "CaseStudy Tech". |
| AC3: full ETH-1 boundary on Welcome and Sign in, visible without scrolling past the card, ≥ 14 px, AA | jest AC3 cases; demo `AC3 ·`; measurements in all 18 state runs of `164-screens.spec.ts` | `npm test`; harness | PASS | 14 px. Body #52645F is 5.25:1 on sage (web) and 6.27:1 on white (phone); the bold lead is 9.74:1 and 11.66:1. The boundary is fully inside the viewport in all 9 states at 1280×800 and 390×844. |
| AC4: busy and errors in one place in the card, banner title then body | jest AC4 cases; `164-screens.spec.ts` busy/refused, unreachable/Try again, not-configured and notice tests; demo `AC4 ·`, which in one take goes from Google unreachable to Try again, then Google loads, then busy, then refused | `npm test`; harness | PASS | **Busy (D1 fixed):** the "Signing in…" button is 400×48 at 1280 and 354×48 at 390, the same width as the Google button, centred (offset 0), and disabled (`busy-*.png`). **U7:** a hidden `aria-live="polite"` region reads "Signing in…" while busy and empties afterwards. When busy turns into an error, focus moves to the error banner ("We couldn't sign you in. Please try again in a moment."). **U3:** the refused banner has the bold title "We couldn't sign you in." (weight 700) and the body "Please try again in a moment." (`refused-*.png`). **U1:** if Google fails to load, the banner "We couldn't reach Google sign-in." / "Check your connection and try again." shows with a secondary Try again button, 400×48 / 354×48 (`google-unreachable-*.png`). Pressing it while Google is still down reloads the script (GSI loads 1 → 2) and brings the banner and Try again back (`try-again-failed-again-*.png`). Pressing it once Google is back (load 3) renders the Google button and clears the banner (`try-again-recovered-*.png`). See F1 for focus. **U8:** with no client ID, the banner reads "Google sign-in isn't available right now." / "Please try again later." in the message slot. There is no Try again, no Google button, and the script is never requested (0 loads) (`not-configured-*.png`). **U9:** the signed-out notices show in the card above the Google button: "Your sign-in expired. Please sign in again." (`notice-expired-*.png`, reached through a 401 after sign-in), and "We received your request to delete your account. Your account and saved scores will be permanently deleted within 30 days." (`notice-deletion-*.png`, reached through the real Delete account → Delete my account flow). |
| AC5: axe clean, every control ≥ 44 px, Google button named | jest `web/sign-in-card.test.tsx`, `web/axe.test.tsx`; Playwright axe-core 4.11 (WCAG 2.0–2.2 A/AA + best-practice) on **9 states × 2 viewports (18 runs)**: Welcome, Sign in, busy, refused, Google unreachable, Try again recovered, not configured, notice expired, notice deletion | `npm test`; harness | PASS | 0 WCAG A/AA violations in every state. The only rule that fires is the page-level best-practice rule `region`, which is pre-existing (D2). App-drawn controls: "Signing in…" and "Try again" are 48 px tall. Google's own button is 40 px tall (owner accepted; WCAG 2.5.8 needs 24 px). The Google button's accessible name is "Sign in with Google". |
| AC6: sign-in behavior unchanged | demo `AC6 ·`: exactly `POST /v1/auth/google` with `{credential}`, then `GET /v1/access` with the Bearer id token, landing on "Request access"; nothing in localStorage, sessionStorage or cookies; the 6 auth suites pass (266 tests); `git diff origin/dev` shows no change to session, transport, runtime, tokenStore or errors code or their tests | harness; `npx jest session session-access transport access access-edges navigation` | PASS | The edits to existing tests are renames, plus the busy assertion on "Signing in…" that the Issue requires. The `voice-availability` assertion was replaced to follow the owner's rename. No test was weakened. The refused message split (U3) is done in `SignInPanel`; the session still sends the whole sentence. |

## Checks (apps/student, final tree)

| Check | Result |
|---|---|
| `npm test` | 71/71 suites, **1701/1701** tests, exit 0 |
| `npm run lint` | exit 0 |
| `npm run typecheck` | exit 0 |
| `npx expo install --check` | "Dependencies are up to date" after `npm ci`; the local node_modules had been stale against the correct lockfile, which is an environment issue only. |
| `npx expo export --platform web` (to the scratchpad, two builds) | exit 0, 937 modules each. The repo's `dist/` is untouched. |
| Playwright harness | 16/16 screens tests and 6/6 demo tests pass |
| Coverage (earlier run, round 0 tree) | statements 96.43%, branches 93.91%, functions 94.42%, lines 98.26% |

## Defects and findings (by severity)

- **D1 (Medium): FIXED.** The busy button now matches the Google button's width and is centred (400 px at 1280, 354 px at 390).
- **F1 (Medium, finding, not a blocker; U1):** after pressing Try again, keyboard focus drops to `<body>`. That happens when the retry fails again (Try again remounts) and when it succeeds (the Google button replaces it). A keyboard or screen-reader user loses their place; this touches WCAG 2.4.3. Cause: `apps/student/src/auth/GoogleButton.web.tsx:102` (`retry` unmounts the focused button through `setFailed(false)`) and `:125`. Possible fix: move focus to the error banner when it returns, and to the Google button's slot (or the h1) on success.
- **D2 (Low, pre-existing, not from #164):** the axe best-practice rule `region` fires because the app has no `<main>` landmark. The repo's jest axe turns it off (`tests/web/support/dom.ts:38`). It isn't a WCAG A/AA failure.
- **D3 (Low, pre-existing, not from #164):** `tests/web/voice-session.test.tsx:275` is flaky (it reads "05:01 remaining"). It failed in 2 of 3 full runs and 1 of 3 isolated runs in round 0, and passed in the final full run.
- **Info 1:** the brand is the existing `Brand` component, not the canvas's 56 px tile. This conforms to the Issue.
- **Info 2:** at 390 the unreachable banner's bold title breaks inside "sign-in" at the hyphen ("sign- / in."), which is cosmetic (`google-unreachable-390.png`).

## Screenshots (`specs/164-sign-in-focused-card/screenshots/`, all retaken from the final tree)
`welcome-*`, `signin-*`, `busy-*`, `refused-*`, `google-unreachable-*`, `try-again-failed-again-*`,
`try-again-recovered-*`, `not-configured-*`, `notice-expired-*`, `notice-deletion-*` (each at 1280 and 390),
`canvas-BWeb-1280.png`, `canvas-BPhone-390.png`, `ac1-web-1280-app-vs-canvas.png`, `ac1-phone-390-app-vs-canvas.png`.

## Demo
`specs/164-sign-in-focused-card/demo/164-sign-in-focused-card.gif` (26.1 s, 3.7 MB, 1280 px, 10 fps) and `.webm`, with
AC1–AC6 in order and captioned. AC4 shows Google unreachable, then Try again, then the Google button back, then busy at
full width, then the refused banner with focus on it. I checked frames across AC3–AC4 at 0.5 s steps and the last frame:
the captions match their criteria and only synthetic data shows. It isn't published yet. Script:
`C:\Users\sandy\AppData\Local\Temp\claude\s\770855989788\scratchpad\164-e2e\e2e\164-sign-in-focused-card.spec.ts`.

## Lead addendum (2026-12-03): F1 fixed after this QA pass
Focus after Try again: SignInPanel.tsx moves focus to the h1 on retry, then to the error banner if Google fails again. Two new tests in tests/web/sign-in-card.test.tsx failed first, then passed. Final tree: 71/71 suites, 1703/1703 tests; lint and typecheck clean. jsdom only; the demo GIF predates this change, which has no visual effect.
