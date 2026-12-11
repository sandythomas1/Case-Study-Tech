# Verification: 028 scenario library (#28)

QA ran this on 2026-11-30 against the uncommitted working tree on `feature/28-scenario-library`, on top of `origin/dev` (431fd44). QA re-checked it the same day after fix round 1 (see [Re-check after fix round 1](#re-check-after-fix-round-1)). The tables below show the re-check results.

Three kinds of evidence:

- **pytest, ruff and mypy** in `services/session`, plus the CI unittests at the repo root.
- **Jest** in `apps/student`. The `native` project renders as iOS. The `web` project renders with react-native-web in jsdom. QA added `tests/library-android.test.tsx`, which switches `Platform.OS` to `android`.
- **Playwright on the Expo web export.** By owner decision these tests stay out of the repo. They live in the session scratchpad (`028-e2e/`, copied from the #75 harness).
  - The export was built from the working tree with `EXPO_NO_DOTENV=1`, so `.env` was not loaded. It used synthetic values only: `EXPO_PUBLIC_API_URL=https://api.example.test` and a fake web client id. A grep of the bundle found no real API host or Google client id.
  - Every `/v1/*` answer is mocked through route interception, and Google Identity Services is stubbed. The student is the synthetic account `a`, with the token `synthetic-id-a`. The `/v1/scenarios` body is the real service output, dumped from `LibraryScenario.of(s) for s in load_catalogue().library()`. It contains synthetic config text only.
  - Traces, HARs, failure screenshots and video are turned off (`trace: 'off'`, `screenshot: 'off'`, `video: 'off'`). Only the demo config records video. A `find` for `*.zip`, `*.har` and `trace*` came back empty.

**Platform honesty.** The "iOS" and "Android" screenshots are **web viewports** at phone sizes: 390 × 844 (iOS-size) and 412 × 915 (Android-size). There is also a 320 × 640 capture of the narrowest common phone width, added in the re-check. They are not native builds, and no simulator or emulator was run. Web always shows the web heading, "What would you like to practice?". The iOS heading, "Choose a practice", depends on `Platform.OS`, so the Jest native project proves it. That project renders as iOS (`tests/library-screen.test.tsx`). The Android heading and the three cards are proven by `tests/library-android.test.tsx`.

## Checks

| Component | Command | Result |
|---|---|---|
| services/session | `uv run pytest` | PASS: 1519 passed, 4 deselected, 0 failed (1 Starlette deprecation warning). First pass only: fix round 1 changed no backend files |
| services/session | `uv run ruff check .` | PASS: "All checks passed!" (first pass) |
| services/session | `uv run mypy .` | PASS: no issues in 78 source files (first pass) |
| repo root | `python -m unittest discover -s scripts/ci/tests` | PASS: 197 tests OK, including the gateway `/v1/scenarios` template checks (first pass) |
| apps/student | `npm test` | PASS: 32/32 suites, 794/794 tests (re-check after fix round 1; it includes QA's 2 Android tests). The first pass had 785/785 |
| apps/student | `npm run lint` | PASS, 0 problems (re-check) |
| apps/student | `npm run typecheck` | PASS, `tsc --noEmit` clean (re-check) |
| Expo web export | `npx playwright test e2e/028-scenario-library.spec.ts` (out of repo) | PASS: 27/27 in 48.2 s, against an export rebuilt from the fixed tree. The first pass had 18/18 |
| Expo web export | `npx playwright test e2e/028-demo.spec.ts` (out of repo) | PASS: 3/3, both plain and recorded |

Coverage was not measured in this run.

## Acceptance criteria

| AC | Test(s) or screenshot that prove it | Command | Result | Evidence |
|---|---|---|---|---|
| AC1. A signed-in student sees exactly three scenarios on web, iOS and Android | **Jest iOS:** `library-screen.test.tsx` › "shows the three released scenarios as cards, in server order, with the server words", "draws each scenario in its own tone", "opens Preparation for the chosen scenario", "the library copy" (heading per OS). **Jest Android (new):** `library-android.test.tsx` › "shows exactly the three released scenarios under the Android heading". **Jest web:** `web/library-screen.test.tsx` › "uses the web heading and page title", "has no axe problems with the cards shown". **e2e:** `AC1 ·` at 1280, 390 and 412; `AC1 · every badge stays inside its card` at 320, 390, 412 and 1280; `R5 ·` View scenario. **Jest (fix round 1):** `presentation/components.test.tsx` › "lets a long badge shrink and wrap beside an avatar that keeps its size". **Backend:** `test_scenario_library_api.py` (released only, library order, exact fields, no `released`/`version`), `test_session_access.py` (401, both 403 codes and 503 on `GET /v1/scenarios`) | `npm test`, `uv run pytest`, `npx playwright test` | PASS | **iOS (Jest):** h1 "Choose a practice", then exactly 3 cards: Jordan, Alex, Riley. Tones are sage, lavender and amber. Each card has one action, named per ui.md.<br>**Android (Jest):** h1 "What would you like to practice?", with no "Choose a practice". The headings are exactly [h1, Jordan, Alex, Riley], there are 3 cards, and there are 6 buttons (3 actions + 3 tabs).<br>**Web (e2e):** at every width the page has exactly 3 cards with the server text in server order. The h2s are Jordan, Alex and Riley. The intro is the Fig. 3 sentence. `document.title` is "What would you like to practice? · Case-Study-Tech". There is exactly one `GET /v1/scenarios`, sent with account a's bearer token, and no other protected call. The View scenario action for Riley opens `/library/preparation?scenario=crisis_risk`. axe finds nothing apart from `region` (see O1).<br>**R7:** no content notice, opt-in statement, "self-harm", "imminent" or "I understand" text appears on screen (Jest and e2e). The crisis badge's middle dot is `aria-hidden`.<br>**Badge fit (fix round 1):** at 320, 390, 412 and 1280 px, every card's badge box lies inside its card box, within 1 px. It starts right of the avatar and doesn't cover it, and its content isn't clipped (`scrollWidth − clientWidth ≤ 1`).<br>**Screenshots:** `ac1-three-cards-{1280,412,390,320}.png`, plus `ac1-three-cards-scrolled-{412,390,320}.png` showing the third card at phone sizes. |
| AC2. There are no create or edit controls | **Jest iOS:** `library-screen.test.tsx` › "offers only the three View scenario actions and the tabs", "only ever reads the library". **Jest Android:** the same checks in `library-android.test.tsx`. **e2e:** `AC2 · there is no control to create, edit, delete or reorder a scenario`. **Backend:** `test_the_library_is_read_only` (POST, PUT, PATCH and DELETE return 405), `test_t2_the_only_route_that_names_a_scenario_is_the_library_read` | `npm test`, `npx playwright test`, `uv run pytest` | PASS | **In the browser at 1280:** the buttons are exactly the 3 "View scenario: …" actions. There are no links. The tabs are exactly Library, Score history and Account. The page has 6 focusable elements in total. No name matches create, new, add, edit, delete, remove, reorder, move or save. There are 0 textboxes, checkboxes, switches, sliders, comboboxes, menus, listboxes, inputs, contenteditable elements or draggable elements. Tabbing from the h1 reaches the 3 card actions in order, then the tabs. No non-GET call to `/v1/scenarios` was made.<br>The intro says "Scenarios cannot be created or edited." in every state. |
| AC3. Loading and error states are covered by component tests | **Jest iOS:** `library-screen.test.tsx` › "loading (AC3)"; "error and retry (AC3)", which covers 6 causes (network, 500, 503, malformed, non-text id, not a list), keeping the banner while retrying, focus on the h1, and reading the alert out again; "no scenarios released" (3 tests); and R8 (3 tests: an access 403 goes to Waiting, a deletion-pending 403 to Sign in, a 401 to Sign in, never to the error). **Jest web:** axe plus focus on Try again and Check again. **Jest Android:** "shows the error with Try again on Android". **e2e:** `AC3 · loading…`, `AC3 · an error…`, `Empty ·` at 3 widths, plus `R8 ·` ×2 and `R2 ·` ×3: a malformed known item, an unknown id that is skipped, and an all-unknown list. **Unit (fix round 1):** `scenarios.test.ts` › "skips a scenario this build does not know and keeps the known ones in order", "skips an unknown scenario even when the rest of it is malformed", "gives an empty list when the only scenario is unknown", "treats an id that only differs in case as unknown and skips it", "rejects a malformed known scenario even next to an unknown one" | `npm test`, `npx playwright test` | PASS | **Loading:** "Loading scenarios…" in a polite status region, the count-free intro, and 0 cards. The cards replace it once the answer arrives.<br>**Error:** a `role=alert` with the ui.md title and body. Try again is enabled and there are 0 cards. A failed keyboard retry keeps focus on Try again. A successful retry disables the button as "Loading scenarios…", keeps the banner, then shows 3 cards, removes the alert and moves focus to the h1. That makes 3 reads in total.<br>**Empty:** a polite status reading "No scenarios are available right now. Check back later." Check again is enabled and there is no alert.<br>**R8 in the browser:** a 403 `access_not_approved` leads to "Waiting for approval" and "Your access has changed.", with no error banner. `account_deletion_pending` leads to Sign in.<br>**Unknown scenario ids (behaviour changed in fix round 1):** an item whose `id` is a string this build doesn't know is **skipped**, and the list never fails because of it. In the browser, the reply [Jordan, *newer_scenario* "Casey", Riley] shows 2 cards (Jordan, Riley), the intro "Two guided scenarios, …", no Casey and no alert. A reply with only an unknown id shows the empty notice, not the error. A *known* item that is malformed (empty `client_name`) still shows the error, with 0 cards. The app never shows an id outside its known set.<br>**Screenshots:** `ac3-loading-*`, `ac3-error-*` and `empty-*`, each at 1280, 390 and 412. |

**Score:** 3 of 3 ACs proven.

## Test gap closed by QA

- `apps/student/tests/library-android.test.tsx` (new, 2 tests). Before it, Android was covered only by the pure `libraryTitle('android')` unit check. No rendered test showed the three cards under the Android heading. The file uses `jest.replaceProperty(Platform, 'OS', 'android')` inside the iOS-preset native project. No product code changed.

## Comparison with Fig. 3 (`docs/design/figma-reference/captures/*-03-library.png`)

These are observations for the UX review, not AC failures:

- **V1.** Client names differ from Fig. 3 by owner decision D2: Jordan, Alex and Riley, instead of Alex, Jordan and Sam.
- **V2.** The card action is an outlined quiet button with a green border. Fig. 3 shows a filled white button with no border.
- **V3.** The avatar has no sparkle badge (`badge={false}`). Fig. 3 shows one.
- **V4.** Each eyebrow is coloured by its tone: green, purple and brown. Fig. 3 uses green for all three.
- **V5.** On web the shell has a bottom tab bar, where Fig. 3 has a top nav bar. The prototype footer is absent, as ui.md requires. The shell predates #28 (#58 and #75).

### Observations

- **O1. axe `region`.** This is the same best-practice note as #75 O1: content sits outside a landmark in the shared page frame. It appears on all 12 captures, and nothing else was found.
- **O2 (resolved in fix round 1).** In the first pass, one unknown id made the app reject the whole list, so a fourth scenario released on the server would have broken the library for older clients. `parseScenarioLibrary` now skips unknown string ids (`isNewerScenario`, `src/library/scenarios.ts`). The unit tests and the 2 new e2e tests above prove it.
- **O3 (cosmetic, not blocking).** At 1280 px the crisis badge wraps at the hyphen in "opt-in", which leaves "in" alone on its second line (`ac1-three-cards-1280.png`). It stays inside the card. At 390 it breaks as "…explicit / opt-in", and at 320 as "Sensitive content / · explicit opt-in". Both read well. A non-breaking hyphen in the badge copy, or a wider badge at desktop width, would avoid the orphan. That is for the UX reviewer to decide.

## Demo

- `demo/028-scenario-library.gif`: 23.7 s, 4.91 MB (4,914,926 bytes), 1280 px wide, 10 fps. Re-recorded in the re-check from the fixed export.
- `demo/028-scenario-library.webm`: 0.39 MB.
- Recorded with Playwright from `e2e/028-demo.spec.ts` (out of repo) on the web export, using mocked answers and the synthetic account `a`. It has three captioned flows:
  1. **AC1:** an approved student signs in and lands on Library, which shows exactly three scenarios (Jordan, Alex, Riley). The crisis card shows only its badge.
  2. **AC3:** the server is unavailable, so the error and "Try again" show with no cards. The retry shows "Loading scenarios…", then the three cards.
  3. **AC2:** Tab reaches only the three "View scenario" actions, then the tabs. There are no create, edit, delete or reorder controls.
- QA checked frames at 3 s intervals (frames 2, 4 and 8, from both recordings). The captions match the criteria, the outcomes are on screen, and there are no real names, emails, tokens or error overlays.
- Not published. The lead publishes it to `pr-media`.

## Re-check after fix round 1

Fix round 1 made two changes:

- **ScenarioCard badge** (`src/components/presentation/ScenarioCard.tsx:108-119`): the avatar keeps its size, and the badge can shrink and wrap (`flexShrink: 1`, `minWidth: 0`, centred text). It also gained `testID="scenario-card-badge"`. This fixes the UX-review BLOCKING finding: the crisis badge ran past the card edge at 390 px.
- **`parseScenarioLibrary`** (`src/library/scenarios.ts:109-126`): an unknown id is skipped instead of failing the whole list.

QA's re-check:

1. QA rebuilt the web export from the working tree with the same synthetic env and `EXPO_NO_DOTENV=1`. A grep of the bundle found no real API host and no `*.apps.googleusercontent.com` id.
2. QA re-ran the e2e and demo specs: 27/27 and 3/3. They now include the badge-fit test at 4 widths and the reworked R2 tests. The first pass's R2 test expected an unknown id to show the error; that is now the wrong behaviour, so QA replaced it with the three R2 tests listed under AC3 and kept the malformed-known-item case. No other test was weakened.
3. QA recaptured `ac1-three-cards-*` and `ac1-three-cards-scrolled-*` at 390, 412 and 1280, and added both at 320.
4. QA inspected the captures by eye.
   - **320:** the crisis badge wraps to two lines, "Sensitive content" / "· explicit opt-in". The routine badge wraps to "A supportive" / "place to begin". Both sit inside their cards, beside the avatar.
   - **390:** the crisis badge wraps to "Sensitive content · explicit" / "opt-in", inside the card.
   - **1280:** the cards look the same as before, apart from the centred badge text and O3.
5. The badge-fit test could not be shown red against the pre-fix export. That build has no `scenario-card-badge` testID, so the locator timed out instead of measuring overflow. The UX review's 390 px finding is the before evidence.
6. `npm test` passed 794/794 in 32 suites, and lint and typecheck are clean. The backend checks were not re-run, because the fix touched only `apps/student`.
