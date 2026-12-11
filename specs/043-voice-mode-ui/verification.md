# Verification: 043 voice mode presentation slice (#43)

QA ran this on 2026-12-03 against the uncommitted working tree on `feature/43-voice-ui` (base `origin/dev`). No product code was changed by QA. **The "Re-verification after the D3 fix" section at the very end is the current state. It supersedes the earlier counts, defects and demo where they differ.**

There are three kinds of evidence:

- **Jest** in `apps/student`. The `native` project renders as iOS. The `web` project renders with react-native-web in jsdom.
- **Playwright on three Expo web exports** of the working tree. By owner decision (#24) the Playwright harness stays out of the repo. It lives in the QA scratchpad as `043-e2e/` (copied from the #32 harness): `e2e/043-voice-mode-ui.spec.ts` (15 tests), `e2e/043-demo.spec.ts` (3 tests, the recording) and `e2e/support/voice.ts` (new).
  - Every export was built with `EXPO_NO_DOTENV=1`, `--clear`, and synthetic values only (`EXPO_PUBLIC_API_URL=https://api.example.test`, fake Google client ids):
    - **default**: no `EXPO_PUBLIC_VOICE_DEMO` (what deploys build);
    - **granted**: `EXPO_PUBLIC_VOICE_DEMO=granted`;
    - **denied**: `EXPO_PUBLIC_VOICE_DEMO=denied`.
  - Every `/v1/*` answer is mocked by route interception, with the #31 shapes. Auth is the #32 Google stub with synthetic account `a`. Every client reply is one of the four fixed fake lines in `support/session.ts`.
  - Full Chromium (`channel: 'chromium'`) with `--use-fake-device-for-media-stream`, as #32 AC3. Traces, HARs and failure screenshots are off.
- **Bundle greps** of the exports (inside the e2e run, with a control on the demo export).

**Scripted adapter, not live speech.** The voice in the demo exports is the scripted fake (`src/voice/demo.ts`). It "hears" four fixed synthetic student lines on a 4 s timer and "plays" silence for about as long as the reply would take. There is no microphone, speaker or speech service anywhere in this run. Nothing here is an integrated voice session, and nothing here proves real speech.

**Platform honesty.** The 390 px captures are a web viewport at phone size, not a native build. No simulator, emulator or device was run. Native announcements (`announceForAccessibilityWithOptions`), native Reduce Motion and the native denied-again line are proven by Jest iOS only.

## Checks

| Component | Command | Result |
|---|---|---|
| apps/student | `npm test` | PASS: 65/65 suites, 1575/1575 tests, 0 skipped, 207.6 s |
| apps/student | `npm run lint` | PASS, exit 0 |
| apps/student | `npm run typecheck` | PASS, `tsc --noEmit` exit 0 |
| Expo web export ×3 | `npx expo export --platform web --clear` (default, granted, denied) | PASS, exit 0 each |
| Expo web export | `npx playwright test e2e/043-voice-mode-ui.spec.ts` (out of repo) | PASS: 15/15 in 2.4 min, 0 skipped, 0 retries |
| Expo web export | `npx playwright test e2e/043-demo.spec.ts`, plain and with `PR_DEMO=1 --config playwright.demo.config.ts` | PASS: 3/3 both ways |

A first `npm test` run, made while the three exports were building in parallel, had one timeout: `preparation-screen.test.tsx` › "says so for no scenario, without reading the library" (5 s limit, the file's first test). The rerun on an idle machine passed 1575/1575. This matches the known load-sensitive flake noted in #32. It isn't a #43 regression.

Coverage was not measured.

Existing tests: the diff to existing test files only adds cases. The one edited assertion (`tests/web/preparation-screen.test.tsx`) widens an exact `toEqual` to include the three new side-card fields. `session-timer.test.tsx` and `conversation.test.ts` have additions only (0 deleted lines). The #32 `session-*` suites and the #20 bench guards pass unedited.

## Acceptance criteria (spec S1–S7)

| AC | Test(s) or screenshot that prove it | Command | Result | Evidence |
|---|---|---|---|---|
| **S1.** The voice check shows connection and microphone readiness, and "Begin session" appears only when both are ready | **Jest iOS:** `voice-check.test.tsx` › `voiceCheckState` (all states) and "shows 'Begin session' only when both rows are ready"; "the voice check (S1)" › "checks the connection, then the microphone, and offers 'Begin session' only once both are ready", "shows 'Checking…' on both rows while it checks", "begins the voice session from the check, and only then starts the session", "opens the text session for the same request with 'Use text instead', and never listens", "…while offline, asks for no microphone and holds text (SES-3)", "…when voice can't run, and still offers text". **Jest web:** `web/voice-check.test.tsx` › "focuses its heading, names the page, reads each row as one element, and passes axe when ready", "goes h1 → Begin session → Use text instead by keyboard", "passes axe while offline…". **e2e (granted):** `S1 · the voice check shows connection and microphone ready…` at 1280 and 390, and `S1 · "Use text instead" on the check…` at 1280 | `npm test`, `npx playwright test` | **PASS** | In the browser: h1 "Voice check" has focus. The title is "Voice check · Case-Study-Tech". The eyebrow reads "Ready for Jordan", with "Everything looks ready.". Each row is one accessible element: "Connection, Stable and ready" and "Microphone, Allowed and ready". "Begin session" sits above "Use text instead". **No `POST /v1/sessions` is made during the check.** The audio probe stays `[]`, and axe is clean. Begin then starts exactly one session, `{scenario_id:"routine_intake", crisis_opt_in:false, save_transcript:false, modality:"text"}`. "Use text instead" from the check starts the same text request, and no turn is taken after more than 4 s. The checking and prompting states are too quick to catch on the demo adapter; Jest proves them. Screenshots: `voice-check-ready-1280.png`, `voice-check-ready-390.png`. |
| **S2 = Issue AC2 (this slice).** Denying the microphone shows the denied state with "Continue in text", and the voice session never starts | **Jest iOS:** `voice-check.test.tsx` › "a denied microphone (S2 = Issue AC2, SES-6)": "shows the denied card with 'Continue in text', focuses its heading, and never starts voice", "shows the denied card at once when the microphone was already blocked", the denied-again `it.each` (web and native lines), "goes on to the ready check when Retry is allowed", "says the microphone can't be used when it is missing or busy, with the same ways on". **Jest web:** `web/voice-check.test.tsx` › "the denied card on the web (S2)" (2 tests). **e2e (denied export + CDP-denied mic):** `S2 · a denied microphone shows the denied card…` at 1280 and 390 | `npm test`, `npx playwright test` | **PASS** (for the controlled adapter) | Chromium's own permission store denies the microphone through CDP `Browser.setPermission`, and `permissions.query` reads `denied`. The page shows the amber card: "Microphone unavailable", h1 "Microphone access is off." (focused, also the document title), "No audio was captured. You can continue this practice by typing instead.". "Continue in text" sits above "Retry microphone permission", and there is no "Begin session". Retry shows "Your browser is still blocking the microphone. Allow it for this site in your browser settings, then try again." with focus kept on Retry. After 4.5 s there are **0 session starts, 0 turns and no pill**. "Continue in text" starts one text session (`modality:"text"`), with no Mute and no pill. The audio probe (getUserMedia, enumerateDevices, getDisplayMedia, permissions.query, AudioContext, MediaRecorder, Audio, speechSynthesis.speak) stays `[]` throughout. As a control, a deliberate `getUserMedia({audio:true})` is logged and refused with `NotAllowedError`. **Limit:** the denial the app reacts to comes from the scripted adapter (`requests:['denied']`). The browser denial only shows that nothing reaches for audio. See the Issue AC2 status below. Screenshots: `mic-denied-1280.png`, `mic-denied-390.png`, `mic-denied-again-1280.png`. |
| **S3.** The voice session shows the timer, End session and "Use text instead" at all times, and switching to text keeps every turn | **Jest iOS:** `voice-session.test.tsx` › "the voice session screen (S3)" (5 tests, with `expectWayOut()` in every state), "switching to text (S3, R4)" › "keeps every turn, including one in flight, and the same timer; the voice adapter is released", "drops what was being said and sends nothing", "switches while the client is speaking, stopping the voice at once"; "ending a voice session" (3 tests); "going away". **Jest web:** `web/voice-session.test.tsx` › focus order h1 → End → Mute → Use text instead → End, the side card, and "moves focus to the message box on 'Use text instead'…". **e2e (granted):** `S3 · the voice session keeps the timer…` at 1280 and 390, and `S3 · End session in voice uses the voice wording…` at 1280 | `npm test`, `npx playwright test` | **PASS, with defect D1** | In the browser, across listening, replying and speaking:<ul><li>The timer, the header End and the body End, and an enabled "Use text instead" are all present.</li><li>**While a reply is pending, both End buttons are disabled and "Use text instead" stays enabled.** This confirms the implementer's note.</li><li>The pill reads "Listening to you", then "Jordan is replying…", then "Jordan is speaking" (the owner's wording). The reply is never shown while it "plays".</li><li>The demo notice ("Voice demo / Jordan's replies are sample lines. This isn't a real practice session.") shows throughout.</li><li>At 1280 the side card shows "Your session", "Routine intake", "10-minute practice", "Voice and text are available", "After completion" and the D-39 note. At 390 it is absent, and Mute → Use text instead → End stack at full width.</li><li>axe is clean.</li></ul>**Switching** with turn 2 in flight needs no confirmation. The text view shows the "Your conversation continues in text." notice, turn 1 (the demo line plus the fake reply) and "Jordan is replying…". There is one End, no Mute, no pill, and the same h1 and clock. When the in-flight reply lands, turn 2 appears with its heard line. The box has focus. The clock follows the reply (09:00). A typed message then goes out with `synthetic-state-1-2`, and the adapter takes no more turns. Only one session is started. **End in voice:** the dialog body is "You won't be able to continue this conversation.". No turn is taken while it is open (more than 5 s). Keep practicing resumes listening. End from the header while the client speaks ends the session (1 end call), with no further turns. Screenshots: `voice-session-listening-{1280,390}.png`, `voice-session-speaking-{1280,390}.png`, `after-switch-to-text-{1280,390}.png`. **D1:** on a phone, in the R5 state, "Use text instead" is below the fold. |
| **S4.** When synthesis fails, the reply appears as text and the session continues. Text mode is unaffected | **Jest iOS:** `voice-session.test.tsx` › "a reply that can't be spoken (S4, R5)" › `it.each(['unavailable','fails'])` "shows it as text and carries on listening", and "switching to text" (text never calls `takeTurn`/`speak`). **Jest web:** `web/voice-session.test.tsx` › "shows and announces a reply it can't speak, and passes axe". **e2e (granted):** `S4 · when the reply can't be spoken…` at 1280 and 390 | `npm test`, `npx playwright test` | **PASS** | The browser test uses a **test seam**: the demo port's `speak()` is swapped in the page, through Metro's module registry, for one that answers `'unavailable'`. That is the port's own word for "can't play". The demo script has no failing turn, so the seam is needed. The app is unchanged. The info banner reads "You can't hear Jordan right now. Jordan's replies will show here as text. You can keep talking, or use text instead.". The "Jordan's reply" card shows the reply, the pill goes back to "Listening to you", and the announcer says "Jordan: {reply}" then "Listening to you.". The next spoken turn goes out with the newer state, and its reply replaces the card. After "Use text instead", a typed turn works. axe is clean. Screenshots: `synthesis-unavailable-1280.png`, `synthesis-unavailable-390.png`. |
| **S5.** The status pill announces only turn changes, and Mute has one accessible pattern | **Jest iOS:** `voice-session.test.tsx` › "the pill and the announcer, as rules (S5)" (2 tests), "mute (R7, D-24)" (2 tests), "holds the 5-minute warning while the client speaks and says it after". `components/session-timer.test.tsx` › "SessionTimer holding its warnings (#43…)". **Jest web:** `web/voice-session.test.tsx` › "marks mute by its label only, never a pressed state (D-24)" and "says nothing while the client speaks, then 'Listening to you.' in the announcer…". **e2e (granted):** `S5 · the announcer says only turn changes…` at 1280 | `npm test`, `npx playwright test` | **PASS, with defect D2 (web ordering)** | A MutationObserver logs every live-region change in DOM order, with the pill's words at that moment:<ul><li>The announcer says exactly "Jordan is ready. You start the conversation." and then "Listening to you.". It never says "speaking" or "replying".</li><li>**No live region changes at all while the pill reads "Jordan is speaking" or "Jordan is replying…".**</li><li>The pill is not inside any live region.</li><li>The 5-minute mark, crossed about 1.5 s into the client's "speech", is held: the clock shows 04:5x, and nothing is said.</li><li>The mark is said once the client's turn ends, as "5 minutes remaining.".</li></ul>Mute: the label goes "Mute microphone" ↔ "Unmute microphone" with no `aria-pressed`. Focus stays on the button. The pill reads "Microphone muted", and no turn is sent while muted (more than 5 s). The announcer says "Microphone muted." then "Listening to you.", and it is `aria-live="polite"`. Pressing "m" does nothing (no shortcut). **D2:** on web, the released timer warning and "Listening to you." are written in the same commit, with the timer's region first. |
| **S6.** A low-confidence student turn carries an uncertain flag at the seam the safeguard reads | none | n/a | **DEFERRED: needs server contract after OQ-01** | Owner decision 2026-12-03: "Defer to live voice (Recommended)". `plan.md` "Low-confidence turns" explains why: the flag must come from the server transcript, never the client. The port deliberately has no confidence field. The Issue requirement stays open. |
| **S7.** Without a live adapter, the app says voice isn't available yet and offers text. The fake is reachable only in tests or an explicit demo build | **Jest iOS:** `voice-availability.test.tsx` › "a build without a voice adapter (S7)" (3 tests), "a build with a voice adapter" (2 tests), "the voice words…" (2 tests). `voice-source-guards.test.ts` › "reaches the demo only from the runtime switch, and the fake only from the demo", "requires the demo only behind the build-time flag", "the voice port a build gets (S7)" › "is none in a default build", the `it.each` "is none for any other flag value" (`''`, `'1'`, `'true'`, `'GRANTED'`, `'live'`), and "is the labelled demo in a demo build". Also the no-console/storage/vendor guards. **e2e (default):** `S7 · voice says it isn't available yet…` at 1280 and 390, `S7 · "Back to preparation"…`, and `S7 · the default export contains no demo lines…` | `npm test`, `npx playwright test` | **PASS** | In the default export, "Start voice practice" shows h1 "Voice practice isn't available yet." (focused) and "You can practice this scenario in text instead.". "Continue in text" (primary) sits above "Back to preparation". There is no voice check, no demo notice and no session start, and axe is clean. "Continue in text" starts the same request as a text session (`modality:"text"`, no Mute, no pill), and a turn works. The audio probe stays `[]`. "Back to preparation" returns to `/library/preparation?scenario=routine_intake` with nothing started. **Bundle grep of the default export:** 0 hits for each of the four demo lines, "manageable first step", `createDemoVoice`, `createFakeVoice`, `fakeVoice`, `finishSpeaking`, `listenMs`, `getUserMedia`, `mediaDevices`, `AudioRecorder` and `RECORD_AUDIO`. Also 0 hits for `googleusercontent`, `run.app` and `EXPO_PUBLIC_VOICE_DEMO`. **Control:** the granted export contains all four demo lines, `createDemoVoice` and `createFakeVoice`, in the lazily loaded `session-*.js` chunk only. So the grep can find them, and Metro drops the `require('./demo')` when the flag is unset. Screenshots: `voice-not-available-1280.png`, `voice-not-available-390.png`. |

**Score:** 6 of 6 in-scope criteria pass (S1, S2, S3, S4, S5, S7). S6 is deferred by owner decision. S3 and S5 carry one defect each (D1, D2), and neither blocks the criterion as written in Jest. The Lead should weigh D1 against S3's "at all times".

## Issue #43 acceptance criteria: all stay unticked for this slice

| Issue AC | Status | Why |
|---|---|---|
| AC1. End to end on web, iOS and Android | **Unticked** | This slice has no live adapter, provider or transport (OQ-01 open, spec Non-Goals). Only the scripted adapter on web, plus Jest iOS, was run. No device or emulator was used. |
| AC2. Denying microphone permission offers text and does not start voice mode | **Unticked** | Owner decision 2026-12-03, "Controlled adapter only (Recommended)": mic permission is answered by the controlled adapter, and the app makes no real OS or browser permission request (the #20 T3 no-capture guards stay in force). S2 proves the screens and the no-voice-after-denial rule, against the adapter and with the browser's microphone also denied. It can't prove a real permission prompt. AC2 is ticked when a live adapter adds the real permission. |
| AC3. (Spoken half) voice turns, timer and fallback in a live session | **Unticked** | The spoken half needs live speech, which is out of scope. The fallback and timer behaviour is proven on the scripted adapter only (S3, S5). |

## Defects

| ID | Severity | Where | What | Repro |
|---|---|---|---|---|
| **D1** | Medium (UX, S3/R4 "in view the whole time") | `apps/student/src/session/VoiceSession.tsx:117-157`. The Mute / Use text instead / End row is the last child of the body `ScrollView`, after the demo notice, the R5 banner, the avatar, the pill and the reply card. | On a phone in the R5 state (reply shown as text), "Use text instead" and the body End are pushed below the fold. Measured at 390×844: "Use text instead" top is at y=931. At 1280×800 it just fits (y=735, see `synthesis-unavailable-1280.png`). A longer reply would push it off at 1280 too. The header End and the timer stay visible, but the only way to text needs a scroll. `ui.md` says "Use text instead is rendered in every voice-session state… never behind a menu", and the user story says "in view the whole time". Jest `expectWayOut()` checks presence and enabled, not viewport. In a demo build the demo notice adds about 120 px. Without it, a reply of 4 or more lines still overflows. | Run the e2e `S4 …` at 390 (logs `USE-TEXT-BOX 390 {"y":931,…} viewport {"height":844}`), or see `synthesis-unavailable-390.png`. |
| **D2** | Low (a11y, web only) | `apps/student/src/session/VoiceSession.tsx:187` (the web announcer defers through `setSaid` state), with `PracticeSession.tsx:159` / `SessionTimer.tsx:88-91` (the hold releases when `speaking` flips through `onSpeakingChange`) | The implementer's note says "a timer warning crossed during client speech comes out after 'Listening to you.'". That holds on native, where the announcer calls `announceForAccessibility` in the first effect flush (Jest proves it). On web, both live regions update in the **same commit**, and the timer's polite region is written first (mutation seq 10 vs 11, same batch, reproduced in 2 of 2 runs). A screen reader will most likely read "5 minutes remaining." before "Listening to you.". The key guarantee holds: nothing is said while the client speaks. | Run the e2e `S5 …` at 1280. It prints `LIVE-ORDER {"listen":{…"batch":249,"seq":11},"warning":{…"batch":249,"seq":10}}`. |

## Observations (no defect)

- **O1 (info).** `ui.md` gives document titles as "Voice check · CaseStudy Tech". The app's shared `documentTitle()` uses the product name "Case-Study-Tech", as every existing screen does. The e2e asserts the app's form.
- **O2 (info).** The axe best-practice `region` note is excluded, as in #28 O1 and #32 O1. No other axe violations were found on the voice not available, check ready, denied, listening, speaking, reply-as-text and after-switch states.
- **O3 (info).** The demo notice and the R5 banner render as `role="status"`, so each is announced once when it appears, alongside the announcer's "{name}: {reply}". This matches ui.md's "Banner once".
- **O4 (info, harness).** The mocked turn replies keep `remaining_ms` at 600000 unless a test sets it, so in the GIF the clock resyncs to 10:00 after a reply. This is a mock artifact. The e2e S3 sets 540000 and sees 09:00.
- **O5 (info).** The web announcer joins its messages as sibling `<div>`s, so the region's `textContent` reads "Jordan: …Listening to you." with no space. Jest web asserts the same string. Screen readers treat them as separate nodes. Worth a look only if a reader runs them together.

## Screenshots

All are in `specs/043-voice-mode-ui/screenshots/`, written by the passing e2e run. QA opened the ones marked ✓.

| Screen | Files | Checked |
|---|---|---|
| Voice not available (default export) | `voice-not-available-1280.png`, `voice-not-available-390.png` ✓390 | h1, body, "Continue in text" primary above "Back to preparation" |
| Voice check ready | `voice-check-ready-1280.png`, `voice-check-ready-390.png` ✓390 | "Ready for Jordan", "Everything looks ready.", both rows with ticks, Begin session, Use text instead |
| Microphone denied | `mic-denied-1280.png` ✓, `mic-denied-390.png`, `mic-denied-again-1280.png` | Amber card, eyebrow, h1, body, Continue in text, Retry |
| Voice session, listening | `voice-session-listening-1280.png`, `voice-session-listening-390.png` ✓390 | Demo notice, avatar with still rings, "Listening to you", ready line, stacked Mute / Use text instead / End, timer and header End |
| Jordan is speaking | `voice-session-speaking-1280.png` ✓, `voice-session-speaking-390.png` | Lavender "Jordan is speaking" pill, teal ring, controls and side card |
| Synthesis unavailable (R5) | `synthesis-unavailable-1280.png` ✓, `synthesis-unavailable-390.png` ✓ | Banner, "Jordan's reply" card, "Listening to you". At 390 the controls are below the fold (D1). |
| After switching to text | `after-switch-to-text-1280.png`, `after-switch-to-text-390.png` ✓390 | "Your conversation continues in text." notice, turns 1–2 (voice lines and replies), 09:00, box focused |

## Demo

`specs/043-voice-mode-ui/demo/043-voice-mode-ui.gif`: 27.1 s, 5.22 MB (5,222,699 bytes), 1280 px, 10 fps. The full-quality version is `043-voice-mode-ui.webm` (27.1 s). It was recorded from `e2e/043-demo.spec.ts` on the synthetic exports. It is **not published or pushed**.

- **Granted flow:**
  - S1: both rows ready.
  - S3: listening with all controls.
  - S5: "Jordan is speaking", then Mute's label change.
  - S4: speak made unavailable, so the reply shows as text.
  - S3: "Use text instead" keeps both turns.
- **Denied:** S2, the denied card.
- **Default:** S7, voice not available with "Continue in text".

The first caption says "(scripted voice adapter, not an integrated session)", and the demo notice is on screen in every voice frame.

S1, S3, S4 and S5 share one flow because the adapter's 4 s listen and about 3.6 s of fake playback per turn put separate tests over the 30 s cap (49 s). The "Continue in text" halves of S2 and S7 are proven in the e2e and screenshots, not in the GIF.

QA checked frames at about 10, 13.5, 16.3, 17, 22.5 and 26.7 s. Each caption matches its criterion, and the outcome is on screen. There are no real names, emails, tokens or error overlays. Cosmetic issue: the caption bar covers the reply card's text at 16 s.

**Not shown:** real speech, real OS or browser permission prompts, native platforms, and S6 (deferred).

## Re-running

The harness is at `C:/Users/sandy/AppData/Local/Temp/claude/s/497235705999/scratchpad/043-e2e`. Run these in Git Bash:

```bash
# 1. Exports (synthetic env only), from apps/student
export EXPO_NO_DOTENV=1 CI=1 EXPO_PUBLIC_API_URL=https://api.example.test \
  EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=synthetic-web-client.example.test EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID=synthetic-ios-client.example.test
H=C:/Users/sandy/AppData/Local/Temp/claude/s/497235705999/scratchpad/043-e2e
npx expo export --platform web --clear --output-dir $H/dist-default
EXPO_PUBLIC_VOICE_DEMO=granted npx expo export --platform web --clear --output-dir $H/dist-granted
EXPO_PUBLIC_VOICE_DEMO=denied  npx expo export --platform web --clear --output-dir $H/dist-denied
# 2. e2e (rewrites the screenshots), from $H
npx playwright test e2e/043-voice-mode-ui.spec.ts
# 3. GIF (delete test-results/pr-demo first)
npx playwright test e2e/043-demo.spec.ts
PR_DEMO=1 npx playwright test e2e/043-demo.spec.ts --config playwright.demo.config.ts
python C:/Users/sandy/.claude/skills/pr-demo/scripts/to_gif.py <repo>/specs/043-voice-mode-ui/demo/043-voice-mode-ui.gif --from-report test-results/pr-demo/report.json --keep-video <repo>/specs/043-voice-mode-ui/demo/043-voice-mode-ui.webm
```

Run the exports with `--clear`. `EXPO_PUBLIC_*` values are inlined at build time, and a warm Metro cache can carry the previous flag into the next export. Run the e2e on an idle machine: the voice timings are real-time.


## Re-verification after fix rounds 1–2

QA ran this on 2026-12-03, after the implementer's two fix rounds:

- **D1:** the Mute / Use text instead / End row became a fixed footer outside the scrolling stage.
- **D2:** the web timer warning was moved after "Listening to you.".
- **F1:** wording for the "unreachable" check state.
- **F2:** a spoken-turn-failed banner.
- **F3:** the native settings line now uses `productName`.
- **F4:** offline during voice holds listening, with "You're offline.".
- **F5:** Mute is hidden once the student can't talk.
- **F6:** the check rows stack at compact width.

The new words are in `sessionCopy.voice` and `ui.md` "Review additions". All three exports were rebuilt with `--clear`, using the same synthetic env.

### Checks

| Component | Command | Result |
|---|---|---|
| apps/student | `npm test` | PASS: 65/65 suites, 1588/1588 tests, 0 skipped, 98.3 s |
| apps/student | `npm run lint`, `npm run typecheck` | PASS, exit 0 both |
| Expo web export ×3 | `npx expo export --platform web --clear` | PASS, exit 0 each |
| Expo web export | `npx playwright test e2e/043-voice-mode-ui.spec.ts` | **FAIL: 16 passed, 4 failed** (20 tests, 3.3 min). The 4 failures are S4 and F4 at 1280 and 390, all from **D3** below. Every other assertion in those 4 tests passed: the axe and in-view checks are `expect.soft`, so the rest of each criterion still ran. |
| Expo web export | `043-voice-check-demo.spec.ts` (3 tests), `043-voice-session-demo.spec.ts` (1 test), plain and `PR_DEMO=1` | PASS both ways |

### New e2e checks (test side only)

- **D1 probe.** `expectWayOutInView` asserts that "Use text instead", the body End and the header End are each fully inside the viewport. It runs in S4 (R5 state), F4 (offline) and F2 (turn failed).
- **D2 probe.** In S5 the live-region log must show the held warning *after* "Listening to you." (`warning.seq > listen.seq`).
- **F4.** `context.setOffline(true)` in the granted demo, at 1280 and 390.
- **F2.** The first turn aborts (`networkFailure`), at 1280.
- **F5.** Two tests at 1280: turn limit then ending, and time up crossed during speech.
- **S4.** Now also checks the reply text sits inside the visible stage.

### Defects

| ID | Status | Evidence |
|---|---|---|
| **D1** | **CLOSED** | At 390×844 in the R5 state: Use text instead y=720–768, body End y=780–828, header End y=62. At 1280×800: Use text instead and body End y=712–760. The same numbers hold offline (F4) and after a failed turn (F2). See `synthesis-unavailable-390.png` and `voice-session-offline-390.png`. |
| **D2** | **CLOSED** | `LIVE-ORDER`: "Listening to you." is batch 246, seq 10, and "5 minutes remaining." is batch 247, seq 11, in a separate later mutation batch. Nothing is said while the pill reads speaking or replying, as before. |
| **D3** (new, from the D1 fix) | **OPEN, Medium**: S4/R5 and a11y (WCAG 2.1.1, axe "serious") | **Where:** `apps/student/src/session/VoiceSession.tsx:137` (`<ScrollView testID="voice-stage">`) with the reply card at `:155-160`.<br><br>Now that the footer is fixed, the stage scrolls on its own, and two problems follow:<ul><li>**(a) The reply shown as text is out of view.** The stage doesn't scroll to the newest reply. At 390×844 the reply text sits at y=788–834 while the stage ends at y=643, entirely under the footer (`synthesis-unavailable-390.png` shows the avatar but no reply card). At 1280×800 its bottom is clipped by 3 px (698 vs 695), and the card's lower edge sits under the footer (`synthesis-unavailable-1280.png`). R5 says "the reply is shown as text". The screen-reader announcement still says it, but a sighted student has to scroll to find it.</li><li>**(b) axe `scrollable-region-focusable`** on `div[data-testid="voice-stage"]` in the R5 state and the offline state, at both widths. The region overflows, and nothing in it can take focus, so a keyboard-only user can't scroll to the reply.</li></ul>Jest web axe can't see this, because jsdom has no layout or overflow.<br><br>**Repro:** run the e2e `S4` and `F4` (logs `REPLY-IN-STAGE` and `AXE …`). |

### Fixes confirmed

| Fix | Result | Evidence |
|---|---|---|
| F1. Unreachable wording | PASS (Jest only) | `voice-check.test.tsx` › "says voice isn't responding when it can't run, offers to retry, and still offers text (F1)". The demo adapter's connection is always ready, so the browser can't reach this state. |
| F2. Turn-failed banner | PASS | e2e `F2` at 1280: "Your last turn didn't go through." with its body, and no "Try again" button. The pill goes back to "Listening to you", and the way out stays in view. The next spoken turn goes out, and the banner clears once the reply plays. |
| F3. Native settings line | PASS (Jest only; native) | `copy.ts:138` builds `againNative` from `productName` ("Case-Study-Tech"). The web line is unchanged. |
| F4. Offline in voice | PASS for behaviour; **FAIL on axe (D3b)** | e2e `F4` at 1280 and 390. "You're offline." with the voice body shows in the stage, and only one is visible (Preparation's banner stays mounted but hidden). No turn is sent in more than 5 s. The timer, Mute, Use text instead and End stay visible and in view. Back online, the banner goes, the first line is sent with `synthetic-state-1-0`, and the client speaks. Jest: `voice-session.test.tsx` › "offline in voice (F4)". Screenshots: `voice-session-offline-1280.png`, `voice-session-offline-390.png`. |
| F5. Mute only while the student can talk | PASS | e2e `F5 · … turn limit and while ending`: after a 409 `turn_limit_reached` there is no Mute, and "This conversation has reached its message limit." shows with Use text instead and End. While "Ending session…" there is still no Mute. e2e `F5 · … time is up`: 00:00 with "Time's up. You can't send more messages.", no Mute and no pill, then one end call and the "Time's up" card. Jest: `voice-session.test.tsx` › "Mute only while the student can talk (F5)" (2 tests). |
| F6. Check rows stacked at compact width | PASS | `voice-check-ready-390.png`: each row has its label above the tick and status. Jest: `voice-check.test.tsx` › "stacks each row's label above its status on a phone… (F6)". |

### Acceptance criteria now

| AC | Result |
|---|---|
| S1 | PASS |
| S2 | PASS (controlled adapter) |
| S3 | **PASS.** D1 is closed: the timer, End and Use text instead are in view in every state measured. |
| S4 | **FAIL, D3.** The reply is shown as text, the session continues, and text mode is unaffected (all asserted and passing). But the reply card is not in view at 390, it is clipped at 1280, and its scroll region fails axe. |
| S5 | **PASS.** D2 is closed. |
| S6 | DEFERRED: needs server contract after OQ-01 |
| S7 | PASS. The default-export bundle grep is still clean (the e2e test re-ran on the rebuilt exports). |

Issue AC1–AC3 stay unticked for the reasons above.

### Screenshots refreshed

The passing parts of the e2e run rewrote every screenshot. QA opened these:

- `voice-check-ready-390` (F6 stacked rows);
- `voice-session-speaking-390` (footer);
- `voice-session-offline-1280` and `-390` (new);
- `synthesis-unavailable-1280` and `-390` (D3 visible: the reply card is clipped or hidden under the footer).

`voice-session-listening-*`, `after-switch-to-text-*`, `mic-denied-*` and `voice-not-available-*` were rewritten by the same run.

### Demo (replaces the single GIF above, which was deleted)

| GIF | Length and size | Shows |
|---|---|---|
| `specs/043-voice-mode-ui/demo/043-voice-check.gif` (+ `.webm`) | 11.4 s, 1.96 MB, 1280 px, 10 fps | S1 (check ready, captioned "scripted voice adapter, not an integrated session"), S2 (denied card), S7 (voice not available) |
| `specs/043-voice-mode-ui/demo/043-voice-session.gif` (+ `.webm`) | 14.6 s, 3.20 MB, 1280 px, 10 fps | S1 → Begin; S3 (controls in the footer); S5 ("Jordan is speaking", nothing announced; Mute changes its label only); F4 (offline banner, listening waits, back online); S3 ("Use text instead" keeps the turn and the clock) |

**Not shown:**

- **S4 is left out on purpose while D3 is open.** A first take showed the "reply shows as text" caption over a screen where the reply card was hidden under the footer, so it would have claimed a failing criterion as done.
- Also not shown: real speech, real permission prompts, native platforms, and S6.

QA checked frames: check GIF at 3.5, 7.5 and 11 s; session GIF at 8, 12 (first take) and 13 s. The captions match, and there are no real names, tokens or error overlays. Neither GIF is published.

The harness is the same as before. The demo specs are now `e2e/043-voice-check-demo.spec.ts` and `e2e/043-voice-session-demo.spec.ts`; encode each separately with `to_gif.py`.


## Re-verification after the D3 fix

QA ran this on 2026-12-03, after the D3 fix:

- The reply-as-text card now sits right after the banners, above the avatar.
- The stage scrolls to the top when a reply card or banner appears.
- On web, the stage is a focusable region named "Your session", which adds one tab stop.

All three exports were rebuilt with `--clear`, using the same synthetic env.

### Checks

| Component | Command | Result |
|---|---|---|
| apps/student | `npm test` | PASS: 65/65 suites, 1594/1594 tests, 0 skipped, 99.9 s |
| apps/student | `npm run lint`, `npm run typecheck` | PASS, exit 0 both |
| Expo web export ×3 | `npx expo export --platform web --clear` | PASS, exit 0 each |
| Expo web export | `npx playwright test e2e/043-voice-mode-ui.spec.ts` | **PASS: 20/20** in 3.2 min, 0 retries. axe is clean in every state checked, including reply-as-text and offline. |
| Expo web export | `043-voice-session-demo.spec.ts`, plain and `PR_DEMO=1` | PASS both ways |

### D3: CLOSED

- **Reply in view.** At 390×844 the reply text sits at y=490–536 inside a stage that runs y=119–643. At 1280×800 it sits at y=377–400 inside a stage that runs y=90–695 (`REPLY-IN-STAGE`). Before the fix, the reply was under the footer at 390 (y=788–834) and clipped by 3 px at 1280.
- **axe `scrollable-region-focusable`** no longer fires on `voice-stage`, in the reply-as-text state (S4) or the offline state (F4), at either width.
- **Keyboard order.** A new e2e check in S3 at 1280 and 390 confirms the order from the focused h1, by Tab: header End session → region "Your session" → Mute microphone → Use text instead → End session.
- **D1 and D2 stay closed.**
  - The way out is still fully in view in the R5, offline and turn-failed states.
  - `LIVE-ORDER`: "Listening to you." is batch 247, seq 10, and the warning is batch 248, seq 11.

**Info:** on wide web the region's name "Your session" matches the side card's eyebrow text "Your session". They are different things, a landmark name and visible text, but a screen-reader user may hear the same name twice. This isn't a defect against ui.md.

### Acceptance criteria now

| AC | Result |
|---|---|
| S1 | PASS |
| S2 | PASS (controlled adapter) |
| S3 | PASS |
| S4 | **PASS.** The reply is shown as text and in view, the session continues, text mode is unaffected, and axe is clean. |
| S5 | PASS |
| S6 | DEFERRED: needs server contract after OQ-01 |
| S7 | PASS |

**Score:** 6 of 6 in-scope criteria pass, with no open defects. F1–F6 remain confirmed as in the previous section, and F4 is now clean on axe too. Issue AC1–AC3 stay unticked, for the reasons given earlier.

### Screenshots refreshed

The passing run rewrote every screenshot in `screenshots/`. QA opened these:

- **`synthesis-unavailable-390`:** the reply card sits under the two banners and above the avatar, fully visible, with the footer below.
- **`synthesis-unavailable-1280`:** rewritten by the same run, not opened.
- **`voice-session-offline-1280`:** the offline banner, the pill and the footer are all visible.
- **`voice-session-offline-390`:** rewritten by the same run, not opened.

### Demo

| GIF | Length and size | Shows |
|---|---|---|
| `demo/043-voice-check.gif` (+ `.webm`) | 11.4 s, 1.96 MB. Unchanged; the voice-check screens weren't touched by the D3 fix. | S1, S2, S7 |
| `demo/043-voice-session.gif` (+ `.webm`) | 20.6 s, 4.29 MB, 1280 px, 10 fps. Re-recorded. | S1 → Begin; S3 (footer controls); S5 (speaking with nothing announced; Mute label only); F4 (offline, then online); **S4** (speak made unavailable through the test seam; "Jordan's reply" shows under the banner and is asserted in the viewport); S3 ("Use text instead" keeps both turns) |

QA checked session-GIF frames at 14, 16, 17.5 and 19.5 s. At 17.5 s the "Jordan's reply" card is fully visible, with the S4 caption. At 19.5 s both voice turns are in the text thread. There is no real data. Neither GIF is published.
