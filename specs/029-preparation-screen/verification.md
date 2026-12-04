# Verification: 029 preparation screen (#29)

QA ran this on 2026-11-30 against the uncommitted working tree on `feature/29-preparation-screen` (base origin/dev 853deb7), after T6 and T7. QA re-verified it the same day after the fix round. That round changed six things:

- The starts moved to the end of Session setup on every layout.
- The sticky phone start bar was removed.
- The opt-in hint was added.
- The preview links became "Back to library" and "Back to preparation".
- Preparation clears an earlier start request on mount.
- Sign-out clears the start request too.

Every result below comes from the re-run.

Three kinds of evidence:

- **Jest** in `apps/student`. The `native` project renders as iOS. The `web` project renders with react-native-web in jsdom.
- **Playwright on the Expo web export.** By owner decision (#24) Playwright stays out of the repo. The harness lives in the session scratchpad (`029-e2e/`, copied from the #28 harness):
  - `e2e/029-preparation-screen.spec.ts` (17 tests) and `e2e/029-demo.spec.ts` (3 tests, the recording).
  - The export was rebuilt from the working tree after the fix round, with `EXPO_NO_DOTENV=1` so `.env` was not loaded. It used synthetic values only: `EXPO_PUBLIC_API_URL=https://api.example.test` and fake Google client ids. A grep of the bundle found no `googleusercontent`, `run.app` or project host.
  - Every `/v1/*` answer is mocked through route interception, and Google Identity Services is stubbed. The student is the synthetic account `a`. The `/v1/scenarios` body is the real service output on this branch, dumped from `LibraryScenario.of(s) for s in load_catalogue().library()`. It contains synthetic config text only.
  - Offline is Chromium's own network emulation (`context.setOffline`), which flips `navigator.onLine` and fires the browser's `offline`/`online` events. The app's real `BrowserConnectivity` reacts to them.
  - Traces, HARs, failure screenshots and video are off. Only the demo config records video.

**Platform honesty.** The 390 px captures are a **web viewport** at phone size, not a native build. No simulator or emulator was run. The native connectivity path (expo-network, R8) is proven only by Jest: `tests/preparation-network.test.tsx` and `tests/connectivity.test.tsx` run the real provider over a mocked `expo-network`. The native hint (`accessibilityHint`) is proven only by Jest iOS.

## Checks

| Component | Command | Result |
|---|---|---|
| apps/student | `npm run lint` | PASS, 0 problems |
| apps/student | `npm run typecheck` | PASS, `tsc --noEmit` clean |
| apps/student | `npm test` | PASS: 39/39 suites, 929/929 tests, 0 skipped, 44.8 s. The 7 QA tests from the first pass are still in. |
| Expo web export | `npx playwright test e2e/029-preparation-screen.spec.ts` (out of repo) | PASS: 17/17 in 41.8 s |
| Expo web export | `npx playwright test e2e/029-demo.spec.ts`, plain and `PR_DEMO=1 --config playwright.demo.config.ts` | PASS: 3/3 both ways |

Coverage was not measured in this run.

**Focus-reset re-run (2026-11-30).** The mount-only clear was replaced with a clear on every focus (`useFocusEffect`). After that change, on a rebuilt export, `e2e/029-preparation-screen.spec.ts` passed 18/18 in 42.0 s. The new test, "R7 · browser back from the session preview lands on Preparation with the opt-in reset and the start cleared", runs the crisis scenario at 1280: tick, Start in text, then `page.goBack()`. The box is unticked, both starts are disabled and the hint shows. Opening `/library/session` afterwards offers only "Back to library". The screenshots and the GIF were not re-recorded, because nothing visible changed.

## Acceptance criteria

| AC | Test(s) or screenshot that prove it | Command | Result | Evidence |
|---|---|---|---|---|
| AC1. Every scenario shows its preparation information before a session can start | **Jest iOS:** `preparation-screen.test.tsx` › "every scenario shows its preparation information (AC1, R3)" for `routine_intake`, `resistant_client` and `crisis_risk`; "draws the content notice in amber/sage"; "opens from the library card for that scenario". **QA:** "offers no start while the scenario is still loading (AC1)", "offers no start when the scenario cannot load (AC1)", "offers no start for an unknown scenario / a scenario that is not released (AC1, R1)". **SES-1 ordering:** Jest iOS "ends the setup panel, after the content notice and the opt-in, so the notice comes first (SES-1, RC-13)". Jest web "ends the setup panel with the two starts on a wide/stacked screen, after the content notice and the opt-in (SES-1)". **Jest web:** "has one level-1 heading and names the page after it", axe for the routine and crisis scenarios. **e2e:** `AC1 · <title> shows its objective, format, length, feedback timing and content notice before a start` × 3 scenarios × 1280 and 390. Each also checks the start layout (`expectStartLayout`). Then `R1 · an unknown scenario…` and `a11y · axe…` | `npm test`, `npx playwright test` | PASS | In the browser at both widths, each scenario is opened from its library card. The page shows: the eyebrow (the scenario title), h1 "Prepare to meet <client>", "Your objective" with the server's objective, "Session setup" with Conversation = "One-to-one simulation", Length = "10-minute session", Feedback = "After completion", and "Content notice" with the server text. Both starts are rendered only once that information is there. There are no radios. The loading, error and "not available" states have no start control at all.<br>**SES-1 in the browser, both widths, all 3 scenarios:**<ul><li>There is no `start-bar` element, and the page has exactly one of each start, both inside `setup-panel`.</li><li>By `compareDocumentPosition`, the content notice comes before "Start voice practice", which comes before "Start in text". For the crisis scenario, the notice comes before the opt-in, which comes before the starts.</li><li>At 1280 the starts are stacked full width with voice on top: same x and same width, and text below voice.</li><li>At 390 they are side by side at equal height and width. On a phone the student scrolls past the notice to reach them.</li></ul>axe finds nothing apart from the known `region` note (#28 O1).<br>**Screenshots:** `screenshots/ac1-routine-{1280,390}.png`, `screenshots/ac1-resistant-{1280,390}.png`. |
| AC2. The crisis-risk scenario can't start without the opt-in (component test) | **Jest iOS (component test):** `preparation-screen.test.tsx` › "keeps both disabled for the crisis scenario until the opt-in is ticked, and again once unticked (AC2)"; "does nothing when Start voice practice / Start in text is pressed before the opt-in (AC2)"; "the crisis opt-in (R4)", including "starts unticked again on the next visit"; the hand-off tests (opt-in in app memory, not the URL). **QA:** "closes again when the crisis opt-in is unticked offline, and stays closed back online until it is ticked (AC2, AC3)". **Hint:** Jest iOS checks the hint text and its order (opt-in, then hint, then voice), and that both starts carry it as `accessibilityHint`. Jest web checks it through `aria-describedby`. **Jest web:** keyboard reach after the opt-in, "does not start from a disabled button", starts with Enter and Space. **e2e:** `AC2 · the crisis scenario cannot start until the opt-in is ticked, and unticking closes it again` at 1280 and 390; `R7 · …back link returns to Preparation with the opt-in reset` at 1280 and 390; `R7 · signing out ends a start that was handed over…` | `npm test`, `npx playwright test` | PASS | In the browser: the checkbox is labelled with the server's opt-in statement and starts `aria-checked="false"`. Both starts are disabled, and "Tick the box above to start this scenario." shows above them. Both buttons have that line as their accessible description. A forced click on either stays on `/library/preparation?scenario=crisis_risk`. Ticking enables both, and the hint and the description go. Unticking disables both again and brings the hint back. After "Start in text" the URL is `/library/session` with no query. "Back to preparation" returns to the crisis scenario with the opt-in unticked, both starts disabled and the hint shown. Preparation clears the start on mount, so opening `/library/session` afterwards offers only "Back to library". After sign-out and a fresh sign-in, `/library/session` also offers only "Back to library".<br>**Screenshots:** `screenshots/ac2-crisis-before-opt-in-{1280,390}.png`, `screenshots/ac2-crisis-after-opt-in-{1280,390}.png`, `screenshots/r7-session-preview-back-link-{1280,390}.png`. |
| AC3. The start buttons are disabled while offline, and the message doesn't suggest offline sessions | **Jest iOS:** `preparation-screen.test.tsx` › "offline (R6, AC3)"; "keeps both disabled while offline, even after the opt-in, and never offers offline practice (AC3)"; "disables both when the device goes offline while the screen is open (AC3)"; "keeps both disabled while the connection is still unknown"; "the preparation copy" › "never suggests that practice works offline (R6, AC3)". **Native connectivity (R8):** `preparation-network.test.tsx` (disconnected, connected without internet, online, Retry, live offline/online) and `connectivity.test.tsx`. **Jest web:** "has no axe problems while offline, and announces the banner as an alert"; `web/connectivity.test.tsx`. **QA (web):** "disables both starts when the browser goes offline, never offers offline practice, and re-enables them back online" and "opens offline with both starts disabled, and Retry connection clears it once the browser is back", both over the real `DeviceConnectivity`. **e2e:** `AC3 · offline disables both starts…; back online re-enables them` and `AC3 · the crisis opt-in does not open the starts while offline; Retry connection clears the banner once back`, each at 1280 and 390 | `npm test`, `npx playwright test` | PASS | In the browser, with `context.setOffline(true)`: a `role=alert` reads exactly "You're offline. Practice requires an internet connection.", with an enabled "Retry connection" in the setup panel. Both starts are disabled, and a forced click on each stays on Preparation. The scenario's information stays on screen. The whole page text is checked against `/offline (mode\|practice\|session)\|practi[cs]e offline\|without (a\|an internet) connection\|continue offline\|works offline/i`, with no match. While offline the opt-in hint is never shown, even for an unticked crisis scenario, because offline comes first in the gate. Ticking the opt-in while offline leaves both starts disabled. Retry while still offline keeps the banner. Back online, the banner and alert go away with no retry, and both starts are enabled again.<br>**Screenshots:** `screenshots/ac3-offline-banner-{1280,390}.png`. |

**Score:** 3 of 3 ACs proven.

## Tests added by QA (no product code changed)

- `apps/student/tests/preparation-screen.test.tsx`, 5 tests in "the start buttons (R5, R7, D-8)":
  - **Gap:** no test showed that no start appears in the loading, error or "not available" states. These tests cover the "before a session can start" half of AC1: "offers no start while the scenario is still loading (AC1)", "offers no start when the scenario cannot load (AC1)", and "offers no start for an unknown scenario / a scenario that is not released (AC1, R1)".
  - "closes again when the crisis opt-in is unticked offline, and stays closed back online until it is ticked (AC2, AC3)". It covers the two gate inputs interacting.
- `apps/student/tests/web/preparation-screen.test.tsx`, a describe block, "the preparation screen over the browser connection (AC3)", with 2 tests.
  - **Gap:** the web screen tests used a fixed `ConnectivityContext` value, and `web/connectivity.test.tsx` used a probe component, so no Jest test joined the browser's `offline`/`online` events to the start buttons. The new tests render the screen inside the real `DeviceConnectivity`.
- In the fix round, QA added or changed these e2e checks (out of the repo):
  - `expectStartLayout`: checks that there is no start bar, the DOM order, and the wide/narrow geometry.
  - `expectHint`: checks the hint text and the accessible description, present and absent.
  - The R7 check that the start request is cleared on mount.
  - A new test showing that sign-out clears the start request.

## Screenshots

All captures are in `specs/029-preparation-screen/screenshots/`, at 1280 × 800 and 390 × 844 (a web viewport at phone size). QA re-captured all 12 after the fix round, opened each one and checked it by eye.

| File | Shows |
|---|---|
| `ac1-routine-{1280,390}.png` | Jordan, Routine intake. Setup rows, sage content notice, then both starts enabled at the end of the panel. At 1280 they are stacked full width, voice on top. At 390 they are side by side at equal height, scrolled into view under the notice. |
| `ac1-resistant-{1280,390}.png` | Alex, Resistant client, laid out the same way. |
| `ac2-crisis-before-opt-in-{1280,390}.png` | Riley, Crisis-risk scenario. Amber content notice, unticked opt-in, then "Tick the box above to start this scenario." above both greyed-out starts. |
| `ac2-crisis-after-opt-in-{1280,390}.png` | The same screen with the opt-in ticked (focus ring on it), no hint, and both starts enabled. |
| `ac3-offline-banner-{1280,390}.png` | The amber "You're offline. Practice requires an internet connection." banner and "Retry connection" at the top of Session setup. The rows and the content notice follow, then both starts greyed out at the end of the panel. Both widths show the banner and the starts together. |
| `r7-session-preview-back-link-{1280,390}.png` | The Session preview after "Start in text", with "Back to preparation" under "Preview Report". |

## Demo

- `demo/029-preparation-screen.gif`: 26.0 s, 7.31 MB (7,307,992 bytes), 1280 px wide, 10 fps. Re-recorded after the fix round.
- `demo/029-preparation-screen.webm`: 0.65 MB.
- Recorded with Playwright from `e2e/029-demo.spec.ts` (out of repo) on the web export, using mocked answers and the synthetic account `a`. It has three captioned flows:
  1. **AC1:** Jordan, Alex and Riley open from the library in turn. Each shows its objective, format, length, feedback and content notice.
  2. **AC2:** the crisis scenario shows the notice, then the opt-in, then "Tick the box above…" above both disabled starts. Ticking removes the hint and enables both. Unticking disables them again.
  3. **AC3:** the browser goes offline. The banner appears and both starts are disabled at the end of the panel. Back online, the banner clears and both starts are enabled.
- QA extracted frames at 1 per second, plus 2 per second around the tick, and looked at frames 13, 16, 17, 22 and 24 and the dense frames 4 and 5.
  - The captions match the criteria, and the hint, the starts, the banner and the notice are all on screen above the caption bar.
  - There are no real names, emails, tokens or error overlays.
  - A 1-per-second frame can catch the instant between a click and the next caption, for example the untick still under the "Opt-in ticked" caption. The dense frames show each state held under its own caption.
- Not published. The lead publishes it to `pr-media`.

## Observations for the UX and policy reviews (not AC failures)

- **O1. axe `region`.** This is the same best-practice note as #75 O1 and #28 O1, from the shared page frame. Nothing else was found.
- **O2. The content notice is a live region.** The setup panel's content notice is exposed as `status`, because the shared `Notice` component (`src/components/presentation/Notice.tsx`) gives a static notice `role=status`. A screen reader may read the crisis notice out as the screen loads. That may be wanted for a content warning. It is for the UX reviewer to decide.
- **O3 (updated). The starts are reached by scrolling on every layout,** which is intended (owner decision, SES-1).
  - At 1280 × 800 the crisis panel (notice, opt-in, hint and two stacked starts) and the offline panel (banner, Retry, rows and notice) both run to the bottom edge of the viewport. The last start sits just above the tab bar (`ac2-crisis-before-opt-in-1280.png`, `ac3-offline-banner-1280.png`).
  - At 390 a student always scrolls past the objective and the notice to reach the starts.
  - This is cosmetic only.
- **O4 (resolved).** The phone start bar is gone, so the notice can no longer sit below the fold while a start is already visible. The starts now follow the notice in both reading order and scroll order.
- **O5. Ticking the opt-in shifts the starts up.** When the hint line disappears, the starts move up by about one line. You can see it in the GIF. This is cosmetic and is for the UX reviewer to judge.
