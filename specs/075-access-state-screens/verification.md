# Verification: 075 access state screens (#75)

QA ran this on 2026-11-30 against the uncommitted working tree on `feature/75-access-state-screens`, on top of HEAD `6a9c1be`.

Two kinds of test produced the evidence:

- **Jest.** These run from `apps/student`.
- **Playwright on the Expo web export.** These tests are kept out of the repo by owner decision.
  - Every `/v1/*` response is mocked through route interception, and Google Identity Services is stubbed.
  - Accounts are synthetic: `a`, `b` and `c`, with tokens of the form `synthetic-id-<x>`. No real accounts were used.
  - No traces, HARs or Playwright screenshots-on-failure were saved. The config sets `trace: 'off'`, `screenshot: 'off'` and `video: 'off'`; only the separate demo config records video.
  - To trigger a revoke, the test page calls the app's own `session.protectedRequest` seam through the Metro module registry (`window.__r(<runtime module id>)`). This stands in for a protected screen, which won't exist until #28.

**Re-check (same day, after both fix rounds).** QA rebuilt the web export from the fixed source with synthetic `EXPO_PUBLIC_*` values. The five expected-fail pins for D1–D3 are now plain assertions, and new tests cover O2 and the round-2 changes. All of them pass in the browser. The rows below show the re-check results; the first-pass numbers are kept for reference.

## Q1 checks (apps/student)

| Command | Result |
|---|---|
| `npm test` (re-check) | PASS: 28/28 suites, 665/665 tests |
| `npm run lint` (re-check) | PASS, 0 problems |
| `npm run typecheck` (re-check) | PASS, `tsc --noEmit` clean |
| Playwright e2e (re-check): 49 tests plus the 3-test demo spec | PASS: 52/52 in 2.8 min. There are no expected-fail pins left, and no trace or HAR files exist (checked with `find`) |
| `npm test` (first pass) | PASS: 27/27 suites, 638/638 tests |
| `npx jest --coverage` | PASS: 638/638 tests. Coverage: statements 93.55%, branches 91.2%, functions 92.72%, lines 95.8% |
| `npm run lint` | PASS, 0 problems |
| `npm run typecheck` | PASS, `tsc --noEmit` clean |
| `npx expo install --check` | PASS: "Dependencies are up to date" |
| Playwright e2e, out of repo: 45 tests plus the 3-test demo spec | PASS: 48 passed in 2.7 min. 5 of these are expected failures that record D1–D3 |

## Acceptance criteria

| AC | Test(s) or screenshot that prove it | Command | Result | Evidence |
|---|---|---|---|---|
| AC1. Rendered tests for each state: checking, missing, pending, denied, error, approved | **Jest:** `tests/access-screens.test.tsx` › "each access state has its own screen and only approved opens the student screens", "requesting access", "waiting for approval", "couldn't check"; `tests/session-access.test.ts` › "reading the access state". **e2e:** `AC1 · each access state…` (6 tests, including five malformed-body cases that must never fall back to approved) and `Notices and alerts` (11 tests) | `npm test`, `npx playwright test` | PASS | **Screenshots** (`screenshots/`, each at 390 px and desktop size):<br>• states: `ac1-checking`, `ac1-missing`, `ac1-pending`, `ac1-denied`, `ac1-error`, `ac1-approved-library`<br>• notices: `notice-saved`, `notice-still-waiting`, `notice-access-changed`, `notice-access-changed-denied`<br>• alerts: `alert-request-failed`, `alert-check-failed`, `alert-profile-unusable`<br>**Copy** matches ui.md word for word. The denied screen carries the instructor line and has no request action. |
| AC2. No protected screen or data request before an approved response | **Jest:** `access-screens.test.tsx` › "deep links while not approved"; `session-access.test.ts` › "protected requests"; `access.test.tsx`. **e2e:** `AC2 · nothing protected before an approved response` | `npm test`, `npx playwright test` | PASS | **Deep links:** 6 URLs × 4 states (missing, pending, denied, error), plus checking with the access read held, plus pushState/popstate. Every one stays on the access screen and makes 0 protected calls.<br>**No POST without a press:** 0 POSTs until the student presses. One press sends exactly 1 POST with an empty body. Check again sends a GET only.<br>**Nothing stored:** localStorage, sessionStorage, cookies, IndexedDB and the URL hold nothing about approval, and a reload signs the student out.<br>**Revoke:** 3 concurrent 403s cause exactly 1 re-check and no loop. After that, `protectedRequest` throws without sending. |
| AC3. A late response for a previous account doesn't change the current screen | **Jest:** `access-screens.test.tsx` › "switching accounts"; `session-access.test.ts` › "switching accounts". **e2e:** `AC3 ·` (2 tests) | `npm test`, `npx playwright test` | PASS | Account A's held response comes back approved after account B has signed in. B stays on Waiting with 0 protected calls, and A's notice doesn't carry over to B.<br>Screenshot: `ac3-account-switch-b-waiting-{390,desktop}.png` |
| AC4. Sign-out and deletion reachable from pending and denied | **Jest:** `access-screens.test.tsx` › "the account actions work in every state that is not approved"; `session-access.test.ts` › "account actions in every access state"; `access-edges.test.tsx` › "account deletion edge cases". **e2e:** `AC4 ·` (6 tests) | `npm test`, `npx playwright test` | PASS | Tested from checking, missing, pending, denied and error:<br>• Sign out returns to Sign in.<br>• Delete opens the unchanged dialog with focus on Cancel. Cancel returns focus to Delete account.<br>• Confirming sends a POST with a bearer token and `{confirmation:"DELETE"}`, then shows the deletion notice.<br>• An approval that arrives while the dialog is open waits until the dialog closes.<br>Screenshot: `ac4-delete-dialog-pending-{390,desktop}.png` |
| AC5. Accessibility: labels, focus order, live regions | **Jest:** `access-screens.test.tsx`; `access-watch.test.tsx`. **e2e:** `AC5 ·` (4 tests); axe runs on every capture; `Fixes: D1-D3, O2 and round 2` (9 tests) | `npm test`, `npx playwright test` | **PASS (re-check)** | **Re-check (all pass in the browser):**<br>• **D1:** after a failed Request access, Check again or Try again (pressed with Enter), focus is back on the pressed button. The click-driven failure tests assert the same thing.<br>• **D2:** `document.title` is "<h1> · Case-Study-Tech" for checking, missing, pending, error and denied, and the access title is dropped after sign-out.<br>• **D3:** after waiting, approval fills an `aria-live="polite"` region with exactly "Your access is approved.", and focus is on the Library h1. A sign-in that is already approved announces nothing.<br>• **O2:** a foreground re-read that finds access revoked (to pending, or to denied) shows "Your access has changed." as a polite status, with focus on the h1 and no protected calls.<br>• **Round 2, profile_unusable:** the alert reads exactly "We couldn't send your request. This account can't be used to request access. Sign out and try a different Google account, or ask your instructor." Request access is gone (only Sign out and Delete account remain), focus is on the h1, and only one POST is sent.<br>• **Round 2, notice icons:** "Your request is saved." keeps the tick. "Still waiting for approval." and "Your access has changed." show the neutral sparkle and no tick.<br>• **axe** was re-run on every changed screen at both sizes: 0 violations apart from `region` (O1).<br><br>**First pass:** | **Passes:**<br>• axe-core 4.11 (WCAG 2.0–2.2 A/AA plus best-practice) finds 0 violations on all 15 captures at both sizes, apart from `region` (see O1).<br>• The h1 takes focus on every state change.<br>• Keyboard order is h1 → state action → Sign out → Delete account.<br>• The checking status and the notices use polite `role=status`; the error banners use `role=alert`. The spinner is `aria-hidden`.<br>• The foreground re-check is silent and throttled. The poll runs at 15 s, then 30 s, and stops in the background.<br>**Fails:**<br>• **D1:** focus is lost after a failed action, which contradicts ui.md.<br>• **D2** and **D3:** see Defects. |
| AC6. Screenshots use mocked responses and synthetic accounts only | The Playwright `MockApi` route handler: 127.0.0.1 continues, GSI is stubbed, `api.example.test` is mocked, and everything else is aborted. `expectNoLeaks` runs on every screen. | `npx playwright test` | PASS | **No real traffic:** no request left the machine, and every non-local request was aborted.<br>**No identifying data on screen:** no tokens, emails, `access_*` codes or HTTP statuses appear, and no bare status label appears on its own line.<br>**Nothing recorded:** no trace or HAR files exist (checked with `find`). |

**Score (re-check):** 6 of 6 ACs proven. In the first pass, AC5 was partial because of D1.

**Screenshots re-taken after the fixes:**
- `notice-still-waiting`, `notice-access-changed` and `notice-access-changed-denied`: the icon is now the neutral sparkle.
- `alert-profile-unusable`: new copy, and no Request access button.
- `ac1-checking`: only the spinner frame differs.
- New: `notice-access-changed-foreground`, for O2.

Every other screenshot is pixel-identical to the first pass.

## Defects found in the first pass (all fixed and verified in the re-check)

| ID | Severity | Where | What | Repro |
|---|---|---|---|---|
| D1 | Medium (a11y; contradicts ui.md "focus stays on the pressed button") | `apps/student/src/components/Button.tsx:43-52` (busy sets `disabled`), used by the busy buttons in `apps/student/src/access/AccessScreen.tsx` (~113-136) | When Request access, Check again or Try again turns busy, it becomes disabled, and the browser drops focus to `<body>`. The button doesn't get focus back after the failure, so a keyboard or screen-reader user loses their place. | 1. Sign in as a missing account.<br>2. Tab to Request access and press Enter, with the POST returning 503 and the re-read returning missing.<br>3. `document.activeElement` is BODY, both while the button is busy and after the alert appears.<br>The same happens with Check again (GET returns 503) and with Try again on Couldn't check. |
| D2 | Low | `apps/student/src/app/access.tsx:7`, `apps/student/src/app/_layout.tsx` (`Stack.Screen name="access"` title) | On web, `document.title` stays "Case-Study-Tech". It never becomes "<h1> · Case-Study-Tech". `navigation.setOptions({ title })` has no effect on the web document title here. | Open any access state on web and read `document.title`. |
| D3 | Low | `apps/student/src/app/_layout.tsx:~70` | `AccessibilityInfo.announceForAccessibility(accessCopy.approved)` does nothing in react-native-web, so "Your access is approved." is never announced on web. Focus does move to the Library h1. | Start on Waiting, press Check again with the access read returning approved, then look for a live region containing that text. There is none. |

### Observations (not blocking)

- **O1. axe `region` best-practice.** Every screen, including the ones built before #75, has content outside a landmark. The cause is the shared page frame, not #75.
- **O2 (fixed, verified).** A revoke found by a re-read used to show no notice. Now `applyRead` sets "changed" whenever it leaves approved. The poll only runs while pending, so the foreground re-read is the path that matters here, and it is proven for both pending and denied.
- **O3 (changed in source, not separately re-tested).** The poll budget is now kept in a ref per waiting period (`useAccessWatch.ts`). The existing poll-schedule e2e test still passes.
- **O4. Intermittent coverage-run timeout.** The first test in `tests/access-screens.test.tsx` once hit the 5 s timeout under `--coverage`. It passed on the rerun and always passes without coverage.

## Demo

Re-recorded after the fixes.

- `demo/075-access-state-screens.gif`: 26.8 s, 3.91 MB, 1280 px wide, 10 fps.
- `demo/075-access-state-screens.webm`: 0.46 MB.
- It shows three flows:
  1. **AC1 and AC2:** sign in → Request access → "Your request is saved." → "The admin approves" → Check again → Library.
  2. **AC1 and AC4:** a denied account reaches Access not granted. The student opens the delete dialog, presses Cancel and pauses, then presses Sign out (the button is shown focused first) and lands back on Sign in.
  3. **Access removed:** captions say "Access is refused" in plain words, with no "R7" or "403". One re-check leads to "Your access has changed." with the neutral icon.
- The caption bar sits 72 px above the bottom, so the Library tab bar (Library, Score history, Account) stays visible.
- QA checked a contact sheet of frames at 2 s intervals, plus the Sign out frame.
- There is a brief blank frame between flows where a new browser page opens.
