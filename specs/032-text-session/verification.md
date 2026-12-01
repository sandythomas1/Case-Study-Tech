# Verification: 032 text session (#32)

QA ran this on 2026-12-01 against the uncommitted working tree on `feature/32-text-session` (HEAD c5aa8c2, base `dev`), before the policy and security fix round. QA re-ran the web evidence after fix rounds 1 and 2; see "Re-verification after fix rounds 1–2" at the end, which supersedes the counts, copy and screenshot notes below where they differ.

There are three kinds of evidence:

- **Jest** in `apps/student`. The `native` project renders as iOS. The `web` project renders with react-native-web in jsdom.
- **Playwright on the Expo web export.** By owner decision (#24), Playwright stays out of the repo. The harness lives in the session scratchpad as `032-e2e/`, copied from the #29 harness:
  - It runs `e2e/032-text-session.spec.ts` (25 tests) and `e2e/032-demo.spec.ts` (3 tests, the recording). The support code is in `e2e/support/session.ts`. It is new, and it extends the #29 `PreparationApi`.
  - The export was rebuilt from this working tree with `EXPO_NO_DOTENV=1`, so `.env` was not loaded. It used synthetic values only: `EXPO_PUBLIC_API_URL=https://api.example.test` and fake Google client ids. A grep of the bundle found no `googleusercontent`, `run.app`, `getUserMedia`, `mediaDevices` or audio module.
  - Every `/v1/*` answer is mocked through route interception. That covers `/v1/sessions`, `/v1/sessions/turns` and `/v1/sessions/end`, plus the library and access routes from #29. The mocked shapes match `services/session/cst_session/api.py`. The student is the synthetic account `a`. Every client reply is one of four fixed fake lines (`fakeReplies`), so no persona output is ever shown. Session states are opaque fake strings, `synthetic-state-<session>-<turn>`, so the tests can show which state each request carried.
  - The run uses full Chromium in new headless mode (`channel: 'chromium'`) with `--use-fake-device-for-media-stream`. It doesn't use the headless shell, which has no media capture stack at all (see O5). A fake capture device exists in every test, so in AC3 a refusal can only come from the denied permission.
  - Traces, HARs, failure screenshots and video are off. Only the demo config records video.

**Platform honesty.** The 390 px captures are a **web viewport** at phone size, not a native build. No simulator, emulator or device was run. These native behaviours are proven only by Jest iOS (`tests/session-screen.test.tsx`):

- the native `accessibilityLiveRegion` announcements;
- the hardware back button;
- the keyboard-avoiding layout;
- the native microphone permission path.

The web e2e proves the browser behaviour only.

## Checks

| Component | Command | Result |
|---|---|---|
| apps/student | `npm run lint` | PASS, 0 problems |
| apps/student | `npm run typecheck` | PASS, `tsc --noEmit` clean |
| apps/student | `npm test` | PASS: 43/43 suites, 1217/1217 tests, 0 skipped, 46.9 s |
| apps/student | `npx jest tests/preparation-screen.test.tsx` × 5 (flake check) | PASS 5 of 5, 60/60 each time. The flake was not reproduced. |
| Expo web export | `npx expo export --platform web` (synthetic env, see below) | PASS, exit 0 |
| Expo web export | `npx playwright test e2e/032-text-session.spec.ts` (out of repo) | PASS: 25/25 in 1.7 min |
| Expo web export | `npx playwright test e2e/032-demo.spec.ts`, plain and with `PR_DEMO=1 --config playwright.demo.config.ts` | PASS: 3/3 both ways (14.4 s / 25.1 s) |

Coverage was not measured in this run.

## Acceptance criteria

| AC | Test(s) or screenshot that prove it | Command | Result | Evidence |
|---|---|---|---|---|
| AC1. A student can start, conduct and end a text session | **Jest iOS:** `session-screen.test.tsx`, in the describe "a text session from start to end (AC1)" (4 tests), plus "waiting for a reply", "starting", "when the session can't end" and "leaving and connection". **Jest web:** `web/session-screen.test.tsx`, in the describe "the text session on the web" (5 tests: focus, Ctrl/Cmd+Enter, polite live region, end dialog focus, Try again). **e2e:** `AC1 · a student starts a text session from Preparation, converses, and ends it through the confirm dialog` at 1280 and 390. Also `R6 · network failure / temporary 503`, `R4 · a failed end…`, `R1 · a failed start…`, `R1 · a direct visit…`, `Layout · …`, `R5 · a reload…` and `a11y · axe…` | `npm test`, `npx playwright test` | PASS | In the browser, from the library, then Preparation, then "Start in text":<ul><li>The URL is `/library/session` with no query. The start request body is exactly `{scenario_id:"routine_intake", crisis_opt_in:false, save_transcript:false, modality:"text"}`. For the crisis scenario after the opt-in, the body has `crisis_opt_in:true`.</li><li>While the session starts, the screen shows h1 "Jordan", "Starting your session with Jordan…", and no timer or End.</li><li>Once it is active, the box has focus and the title is "Practice with Jordan".</li><li>On Send, the message shows at once and the box clears and goes read-only. Send shows `aria-busy` and End is disabled until the reply comes.</li><li>The reply is shown as "Jordan · turn 1" and is announced once, as "Jordan: …", in a polite live region. The thread itself is not live. The timer resyncs to the reply's `remaining_ms`.</li><li>Ctrl+Enter sends. Enter alone adds a newline. Each turn carries the previous reply's state.</li><li>End opens "End this session?" with focus on "Keep practicing", and Escape returns focus to End. On confirm, the button reads "Ending session…", then the "Session ended" card shows with focus on its h2, and the title is "Session ended".</li><li>Nothing about the session (state or text) is found in localStorage, sessionStorage, cookies, IndexedDB names, the URL, the title or the console.</li><li>A network failure or a temporary 503 puts the text back into the box with a banner. Try again resends the same text with the same held state.</li><li>A failed end keeps the conversation and offers Try again.</li><li>No tab bar shows while the session is open. An in-app back opens "Leave this session?".</li><li>axe finds nothing on the active, end-dialog, ended or lost states apart from the known `region` note (#28 O1).</li></ul>**Screenshots:** `waiting-for-reply`, `active-with-turns`, `end-dialog`, `ended-by-student`, `turn-failed`, `leave-dialog`, `counter-1850`, `over-limit-error`, `no-session-open`, each at `-1280` and `-390`. |
| AC2. The session closes at the time limit and accepts no further input | **Jest iOS:** `session-screen.test.tsx`, in the describe "the time limit (AC2)": "closes the box at zero, ends the session itself and shows 'Time's up'", "never shows a reply that arrives after the time, and ends with its state", and "closes the end confirmation when the time runs out". Also `conversation.test.ts` (the reducer phases, including time-up). **e2e:** `AC2 · the timer resyncs from a reply, and at zero the box closes…` at 1280 and 390. `R3 · 5- and 2-minute warnings…`, `R3 · a turn refused with 409 session_time_limit…` and `R3 · a reply that arrives after time is up…` at 1280 | `npm test`, `npx playwright test` | PASS | In the browser, a reply sets `remaining_ms` to 6000, and the clock resyncs from 10:00 down to 00:0x. At zero:<ul><li>"Time's up. You can't send more messages." replaces the box. The clock reads 00:00, and the box, Send and End are all gone.</li><li>An assertive live region says "Time is up. The session has ended."</li><li>The app calls `/v1/sessions/end` once, with the newest held state `synthetic-state-1-1`. Then the "Time's up" card shows with focus on its h2.</li><li>Afterwards, typing and Ctrl+Enter make no call: there is still exactly 1 turn call and 1 end call.</li></ul>On the clock (`page.clock`), the polite warnings "5 minutes remaining." and "2 minutes remaining." are announced. Time running out closes an open end dialog and ends the session. A 409 `session_time_limit` turn closes the box the same way. A reply that arrives after zero is never shown, and the end request uses that reply's newer state.<br>**Screenshots:** `times-up-closing-{1280,390}`, `ended-time-limit-{1280,390}`. |
| AC3. Text mode works with microphone permission denied | **Jest iOS:** `session-screen.test.tsx`, in the describe "what the session never shows or uses (AC3, AC4)". **e2e:** `AC3 · with the microphone denied the text session runs start to end and never asks for audio` at 1280 and 390. **Bundle:** grep of the export | `npm test`, `npx playwright test` | PASS | The microphone is denied for the origin through CDP `Browser.setPermission({name:'microphone'}, 'denied')`, and `navigator.permissions.query({name:'microphone'})` reads `denied`. An init script records every call to `getUserMedia`, `enumerateDevices`, `getDisplayMedia`, `permissions.query`, `AudioContext` and `MediaRecorder`. A full session (start, two turns, end) runs, and the audio log stays `[]`. As a control, a deliberate `getUserMedia({audio:true})` is recorded and refused with `NotAllowedError`. This shows the probe works and the denial is real. The exported bundle contains no `getUserMedia`, `mediaDevices` or audio module. |
| AC4. No scoring UI appears during the session | **Jest iOS:** `session-screen.test.tsx` › "shows no score, rating, hint or microphone control during a session". **e2e:** `expectNoScoring(page)` runs in every state of AC1, AC2, AC3 and R6 at both widths. The demo (`AC1 · …(AC4: nothing is scored)`) runs it too | `npm test`, `npx playwright test` | PASS | In each state (starting, active, waiting, time's up, ended, lost, new session after a loss), the rendered text is checked with the unscored notices and the character counter removed. It matches none of these words or patterns, case-insensitive:

- score, rating, rated, grade, hint(s), tip(s), suggest, correct;
- well done, good job, great job, nice work;
- point(s), `n%`, `n/n`, star(s), feedback;
- try saying, you should, instead say or try;
- word count, words;
- microphone, mic, voice, record. The page also has no `meter`, `progressbar` or `slider` role. The only scoring words on screen are the policy notices that say nothing was scored: "this session wasn't scored and no score was saved", "won't be scored" and "The incomplete attempt was not scored." |

**Score:** 4 of 4 ACs proven on web. Native-only paths are proven by Jest iOS only, as described under Platform honesty.

## Other requirements covered by the e2e (beyond the ACs)

- **R6, persona failure.** This runs the crisis scenario with the opt-in. A 503 `persona_unavailable` shows the amber "Attempt interrupted" card, "This attempt can't continue and won't be scored.", with focus on its h2. The thread, timer, End and box are gone, and no end call is made. "Start a new text session" sends a second start, again with `crisis_opt_in:true`. The new conversation shows "This is a new conversation. The incomplete attempt was not scored." for the whole session (the row-14 note). It has no earlier turns, and its first turn carries `synthetic-state-2-0`. Screenshots: `lost-attempt-*`, `new-session-after-loss-*`.
- **R6, other refusals.** `turn_limit_reached` leaves only End session, with focus on it. `invalid_turn` keeps the text and shows a field error. `state_invalid` on a turn or on the end shows the lost card.
- **R2, the counter.** At 1,850 characters it shows "1,850 of 2,000 characters", announced politely as "150 characters left.". Over 2,000, it shows "Your message is over 2,000 characters. Shorten it to send.", Send is disabled, and the text (2,001 characters) is kept.
- **R1.** Visiting `/library/session` directly shows "No practice session is open." with only "Back to library", and makes no start call. A failed start (500) offers Try again. A 404 or a 403 opt-in refusal explains itself. Voice shows "not available yet".
- **R5.** A reload mid-conversation drops the session. After signing in again, `/library/session` has nothing to resume.

## Tests added by QA (no product code changed)

- No Jest tests were added. The implementer's Jest suite already tagged AC1 to AC4.
- QA added the out-of-repo e2e: `e2e/032-text-session.spec.ts` (25 tests), `e2e/032-demo.spec.ts` (3 tests) and `e2e/support/session.ts`.
- QA made one test-only harness change: `e2e/support/api.ts` gained `abort` replies, so a network failure can be simulated.

## Screenshots

All are in `specs/032-text-session/screenshots/`, at `-1280` and `-390`, 26 files in total. They were written by the passing e2e run, and QA opened them to check them.

| Screen | Files | Checked |
|---|---|---|
| Waiting for a reply | `waiting-for-reply-*` | "Jordan is replying…". The box is empty with its placeholder, and Send and End are greyed. |
| Active with two turns | `active-with-turns-*` | "You · turn n" / "Jordan · turn n" bubbles, the clock at 08:50, and End session. At 390 the timer and End sit under the name. |
| End dialog | `end-dialog-*` | "End this session?", with focus shown on Keep practicing. |
| Ended by the student | `ended-by-student-*` | "Session ended", the unscored text, Back to library and Practice this scenario again. |
| Time's up, closing | `times-up-closing-*` | 00:00. No End or box, only "Time's up. You can't send more messages." |
| Ended at the time limit | `ended-time-limit-*` | The "Time's up" card. |
| Lost attempt | `lost-attempt-*` | The amber "Attempt interrupted" card, with Start a new text session and Back to library. |
| New session after a loss | `new-session-after-loss-*` | The "This is a new conversation." notice above the new turns, and the clock at 10:00. |
| Turn failed | `turn-failed-*` | The red banner "Your message wasn't sent…", Try again, and the text back in the box. |
| Counter | `counter-1850-*` | "1,850 of 2,000 characters", with Send enabled. |
| Over the limit | `over-limit-error-*` | The red border, the error text, Send disabled, and "2,001 of 2,000 characters". |
| No session open | `no-session-open-*` | "No practice session is open." with Back to library only. |
| Leave dialog | `leave-dialog-*` | "Leave this session?", with Leave session and Keep practicing. |

## Demo

The demo is `specs/032-text-session/demo/032-text-session.gif`: 24.8 s, 4.56 MB, 1280 px, 10 fps. The full-quality version is `032-text-session.webm`, 24.8 s. It was recorded with Playwright from `e2e/032-demo.spec.ts` on the synthetic export, and it is **not published or pushed**.

It shows three flows:

- **AC1 (with AC4):** start in text, two turns, the end dialog, and "Session ended".
- **AC2:** 4 seconds left, then 00:00 and "Time's up. You can't send more messages.", then the "Time's up" card.
- **R6:** a persona failure, the lost card, "Start a new text session", and the new-conversation notice.

QA extracted frames at 6, 13, 16 and 23 s and checked them. Each caption matches its flow, and the outcome is on screen. There are no real names, emails, tokens or error overlays. The caption bar covers the lower edge of the message box in the recording. That is cosmetic, and the screenshots show the box in full.

## Open observations (none blocks an AC)

- **O1 (info).** axe reports the known best-practice `region` note, as in #28 O1. It is excluded in both the e2e and Jest.
- **O2 (low, theoretical).** If a timer tick runs late, it could skip the 300 s or 120 s mark. The warning would then read the time at that moment ("4 minutes 58 seconds remaining.") instead of "5 minutes remaining.". This was seen only under the test clock's `fastForward`, and it is not reproduced with 1 s steps. See `apps/student/src/components/SessionTimer.tsx` (threshold crossing) and `apps/student/src/session/useNow.ts` (1 s `setInterval`, ceil).
- **O3 (low).** After End is confirmed, focus stays for a moment on the fading dialog's End session button, then moves to the "Session ended" h2. The e2e polls for the final focus. A screen reader may briefly announce the stale button.
- **O4 (info).** On web, browser back *does* open the leave dialog in Chromium, while ui.md said this can't be stopped reliably on web. Other browsers were not checked.
- **O5 (info, harness).** AC3 needs full Chromium, because the Playwright headless shell has no capture stack (`NotSupportedError`). The harness pins `channel: 'chromium'`.
- **O6 (info).** At 390 px, a long message in the box scrolls inside the field rather than growing it (`turn-failed-390`). That matches the fixed field height. It is not a defect.

## Re-running (after the fix round)

The harness is at `C:/Users/sandy/AppData/Local/Temp/claude/f7d9e048d1cdabf2/c29622a0-f01b-4299-ac04-e23890fe9bd3/scratchpad/032-e2e`. Run these in PowerShell:

```powershell
# 1. Rebuild the export from the worktree (synthetic env only)
cd C:/Users/sandy/Desktop/dev/applied_ai_behavioral_sciences-overnight-032-text-session/apps/student
$env:EXPO_NO_DOTENV='1'; $env:CI='1'; $env:EXPO_PUBLIC_API_URL='https://api.example.test'
$env:EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID='synthetic-web-client.example.test'; $env:EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID='synthetic-ios-client.example.test'
npx expo export --platform web --output-dir C:/Users/sandy/AppData/Local/Temp/claude/f7d9e048d1cdabf2/c29622a0-f01b-4299-ac04-e23890fe9bd3/scratchpad/032-e2e/dist-web

# 2. e2e (also rewrites the screenshots)
cd C:/Users/sandy/AppData/Local/Temp/claude/f7d9e048d1cdabf2/c29622a0-f01b-4299-ac04-e23890fe9bd3/scratchpad/032-e2e
npx playwright test e2e/032-text-session.spec.ts

# 3. GIF
npx playwright test e2e/032-demo.spec.ts
$env:PR_DEMO='1'; npx playwright test e2e/032-demo.spec.ts --config playwright.demo.config.ts; Remove-Item Env:PR_DEMO
python C:/Users/sandy/.claude/skills/pr-demo/scripts/to_gif.py C:/Users/sandy/Desktop/dev/applied_ai_behavioral_sciences-overnight-032-text-session/specs/032-text-session/demo/032-text-session.gif --from-report test-results/pr-demo/report.json --keep-video C:/Users/sandy/Desktop/dev/applied_ai_behavioral_sciences-overnight-032-text-session/specs/032-text-session/demo/032-text-session.webm
```

Before step 3, delete `test-results/pr-demo` by hand, so that old videos aren't mixed into the new report.

Don't edit the spec files with PowerShell 5.1 `Get-Content`/`Set-Content`. That pair re-encodes the `·` in the captions as `Â·`.

When you re-run the demo step, don't pass `--reporter=...` to the `PR_DEMO=1` run. That flag replaces the demo config's JSON reporter, so `test-results/pr-demo/report.json` is never written and `to_gif.py` fails.

## Re-verification after fix rounds 1–2

QA ran this on 2026-12-01 against the uncommitted working tree after fix rounds 1 and 2. The Lead ran Jest, lint and typecheck on the same tree, and QA didn't repeat them.

### Checks

| Component | Command | Result |
|---|---|---|
| apps/student | `npm test` (run by the Lead) | PASS: 47/47 suites, 1278/1278 tests |
| apps/student | `npm run lint`, `npm run typecheck` (run by the Lead) | PASS |
| Expo web export | `npx expo export --platform web` (synthetic env, step 1 above) | PASS, exit 0 |
| Expo web export | `npx playwright test e2e/032-text-session.spec.ts` (out of repo) | PASS: 26/26 in 1.7 min, 0 skipped, 0 retries |
| Expo web export | `npx playwright test e2e/032-demo.spec.ts`, plain and with `PR_DEMO=1 --config playwright.demo.config.ts` | PASS: 3/3 both ways (13.9 s / 25.4 s) |

### What changed in the e2e (test side only, no product code)

- **Copy brought in line with `src/session/copy.ts`:**
  - the `grading_unavailable` ended text: "…so this session wasn't scored. Your conversation has been cleared and wasn't saved.";
  - the lost-card body;
  - the over-limit error, now "Your message is 1 character over the 2,000-character limit. Shorten it to send." for 2,001 characters.
- **`support/session.ts` › `unscoredCopy`:** it now lists all four `ended.unscored` reasons and the new lost body, so `expectNoScoring` (AC4) strips only these policy notices.
- **New assertions in AC1, at both widths:**
  - While a reply is pending, the box has the placeholder "You can write again when Jordan replies." and is not editable.
  - The end dialog body is exactly "You won't be able to continue this conversation, and anything you haven't sent will be cleared."
  - While the end request is in flight, `document.activeElement` is not inside any `[role="dialog"]`. When "Session ended" shows, its h2 has focus (`toBeFocused`). This closes **O3**.
- **New test:** `R5 · a pagehide (bfcache) clears the conversation from the DOM`, at 1280. It runs a session with one turn and an unsent draft, then dispatches `new PageTransitionEvent('pagehide', { persisted: true })` on `window`. Afterwards:
  - `page.content()` contains neither message, the client reply, the draft nor `synthetic-state`;
  - no student or client bubbles remain;
  - no field holds the draft;
  - storage holds no state.

### Acceptance criteria

| AC | Result | Evidence |
|---|---|---|
| AC1. Start, conduct and end a text session | **PASS** | e2e AC1 at 1280 and 390, with the new waiting placeholder, the new dialog body and focus on "Session ended". R6, R4, R1, R5 (reload and pagehide), Layout and a11y also pass. |
| AC2. Closes at the time limit and accepts no further input | **PASS** | e2e AC2 at 1280 and 390, the three R3 tests, and the new ended copy on the "Time's up" card. The R3 test still sees exactly "5 minutes remaining." and "2 minutes remaining." with 1 s ticks. |
| AC3. Works with microphone permission denied | **PASS** | e2e AC3 at 1280 and 390: the audio log is `[]`, and the control call is refused with `NotAllowedError`. |
| AC4. No scoring UI during the session | **PASS** | `expectNoScoring` passes in every state, with the updated unscored-notice list. |

**Score:** 4 of 4 ACs proven on web.

### Screenshots refreshed

The passing e2e run rewrote all 26 files in `specs/032-text-session/screenshots/`. QA opened these and confirmed the new content:

| Screenshot | Confirmed |
|---|---|
| `waiting-for-reply-1280` | The read-only box is greyed and reads "You can write again when Jordan replies." Send and End session are greyed. |
| `active-with-turns-390` | The phone header has the name in row 1, and in row 2 the timer "08:50 remaining" is on the left with End session on the right. |
| `end-dialog-390` | The new body, with focus on Keep practicing. |
| `ended-by-student-1280` | The new `grading_unavailable` text. |
| `ended-time-limit-390` | The new `grading_unavailable` text. |
| `lost-attempt-390` | The new lost body. |
| `over-limit-error-390` | "Your message is 1 character over the 2,000-character limit. Shorten it to send." The box shows 5 lines and scrolls. |
| `counter-1850-1280` | The box has grown to 5 whole lines, with "1,850 of 2,000 characters". |
| `turn-failed-390` | The box has grown to 4 lines to fit the restored text, under the red banner. |

The other files were rewritten by the same run. Their screens didn't change in fix rounds 1–2.

### Demo

`specs/032-text-session/demo/032-text-session.gif`: 25.1 s, 4.40 MB (4,401,505 bytes), 1280 px, 10 fps. The full-quality `032-text-session.webm` is also 25.1 s. It shows the same three flows (AC1 with AC4, AC2, R6). QA checked frames at 5, 12, 16 and 23 s:

- the new end dialog body;
- the clock at 00:03;
- 00:00 with "Time's up. You can't send more messages.";
- the new-conversation notice.

The frames show no real names, tokens or error overlays. It is **not published or pushed**.

### Observations updated

- **O2 (late tick):** the fix says a late tick now reads "Less than 5 minutes remaining." and "Less than 2 minutes remaining.". The e2e still steps in 1 s ticks and sees the exact-mark text. The late-tick path was not driven in the browser here, so the proof is Jest only.
- **O3 (stale focus on the fading dialog):** fixed on web. The e2e now asserts that focus is outside the dialog while the end is in flight.
- **O6 (fixed field height):** superseded. The box now grows from 2 to 5 whole lines, then scrolls.

### Not verifiable here

- **The "Conversation hidden" cover** depends on the native `AppState`, so it can't be shown on web. It is proven by Jest only. No device, simulator or app switcher was run.
- **Real Safari bfcache:** the pagehide test dispatches a synthetic `PageTransitionEvent` in Chromium. Safari's real back-forward cache, and whether its snapshot could show the thread before `pagehide` runs, were not exercised.
- **Native screen readers** (VoiceOver and TalkBack) were not run, so the live-region announcements and focus moves are proven by Jest iOS and Chromium's accessibility tree only.
- **Native-only paths:** the hardware back button, the keyboard-avoiding layout and the native microphone permission path are proven by Jest iOS only, as before.
