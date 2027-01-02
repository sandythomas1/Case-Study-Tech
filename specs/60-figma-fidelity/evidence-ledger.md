# #60 evidence ledger: fixture-based vs real integration

**fixture-based** means the check ran against the deploy-style web export with every service mocked
by route interception (synthetic account "a", contract fixtures from `report/fixtures/`, a synthetic
tone standing in for the microphone). It proves the client's screens, routes and controls, not the
services behind them. **real integration** means a recorded run against deployed services (the dev
project), or against an emulator where noted, linked to where it is recorded. Nothing in this Issue
called a live service.

## Checks run for #60 (2026-12-14, `origin/dev` cb0ed0c)

| Check | Kind | Where | Result |
|---|---|---|---|
| R1 captures of 26 MVP states × web 1280, mobile web 390, 412 (81 files) | fixture-based | `e2e/e2e/60-captures.spec.ts`, `captures/` | 24/24 tests pass |
| R3 navigation: sign-in → library → preparation → text → End → report → export → leave (stay/Esc/Back/leave) → history → account → delete (cancel and confirm) → sign out | fixture-based | `e2e/e2e/60-navigation.spec.ts` | pass |
| R3 voice: check → Use text instead; microphone denied → retry → continue in text; Mute/Unmute; interrupted → Retry voice / Continue in text with turns kept; lost → new text session / Back to library; conduct warning → ended → Return to scenarios | fixture-based (live browser voice adapter, synthetic microphone, mocked `/v1/sessions/voice-turns`) | `60-navigation.spec.ts` | pass |
| R3 end failure → Try again; grading failed → Start a new practice; session Back → Leave this session? (stay/leave); offline → Retry connection; empty history → Browse scenarios; tabs; `/library/report` with nothing open | fixture-based | `60-navigation.spec.ts` | pass |
| R3 no dead controls: each screen's visible controls equal the list the suite presses | fixture-based | `expectControls` in `60-navigation.spec.ts` | pass (one latent dead end, F-6) |
| R4 history empty state only with no entries; ring centred, one decimal, no percent (1280, 390); grading failed / unavailable shows no score; conduct-ended and lost never reach a report; crisis can't start, and a crisis report leads with the safety result and never shows a ring | fixture-based | `e2e/e2e/60-regressions.spec.ts` | 8/8 pass. The crisis-report half first checked the waiting screen, not the report, so it proved nothing. Corrected and re-run on 2027-01-01, on `dev` d5886e7: 8/8 |

## Real-integration evidence already on record

| Area | Kind | Evidence | What it proves | Not proven live |
|---|---|---|---|---|
| Sign-in, sign-out, access (#25, #72, #75) | real integration | [#25 progress 2026-10-21](https://github.com/sandythomas1/Case-Study-Tech/issues/25#issuecomment-6328274565); [#186 dry run 2026-12-12](https://github.com/sandythomas1/Case-Study-Tech/issues/186#issuecomment-7662539709) (steps 1–6 live on the dev web app) | Google sign-in through Identity Platform and the gateway on the dev project | Native sign-in (#69, #50) |
| Account deletion (#46) | real integration | [#46 live deletion worker 2026-10-22](https://github.com/sandythomas1/Case-Study-Tech/issues/46#issuecomment-6346911652); [gateway probes](https://github.com/sandythomas1/Case-Study-Tech/issues/46#issuecomment-6347274018) | A synthetic queued request removed the account and scores within the deadline | The deletion UI path on a deployed web build (fixture-only here) |
| Text session and End (#32, #31) | real integration | [#186 dry run](https://github.com/sandythomas1/Case-Study-Tech/issues/186#issuecomment-7662539709), PR #154 (#32, fixture e2e) | A live text conversation on the dev web app with the live persona | Time-limit end live |
| Live grading → report (#68, #38) | real integration | [#68 live checks G5–G8](https://github.com/sandythomas1/Case-Study-Tech/issues/68#issuecomment-7649506037), [§6.3 live grading on](https://github.com/sandythomas1/Case-Study-Tech/issues/68#issuecomment-7649680782), [#38 deliverable 2](https://github.com/sandythomas1/Case-Study-Tech/issues/38#issuecomment-7642061481) (PR #202), #186 dry run, #213 fix (PR #214) | A real session graded by the live grader and shown on the report screen | Grading failure and evidence-check failure live (fixture-only) |
| Voice on the web (#219, PR #220; #43) | real integration | [#219 live check 2026-12-13](https://github.com/sandythomas1/Case-Study-Tech/issues/219#issuecomment-7683593564) (3 spoken turns, 6.3–8.2 s, report ~43 s after End; Chrome fake capture device, scripted synthetic lines); #43 PR #161 is fixture-based | Live STT → persona → TTS round trips and a report from a voice session | Microphone denial, Mute, Use text instead and every recovery card live; the heard-text AC1 of #219 is left for the owner |
| Voice recovery (#44) | fixture-based only | PR #182; #186 step 7 ran only the "voice isn't available" fallback ([comment](https://github.com/sandythomas1/Case-Study-Tech/issues/186#issuecomment-7662647881)) | n/a | Interrupted, lost and Continue in text have never run against deployed services |
| Conduct safeguards (#33, #48) | fixture-based + local labelled set | PR #196; #48 set run locally by the owner (#186 step 8) | Classifier behaviour on the labelled set | A live conduct ending in the app |
| Score records and history (#40, #41, #224) | emulator + fixture-based | #40 [owner decisions 2026-12-13](https://github.com/sandythomas1/Case-Study-Tech/issues/40#issuecomment-7682763746): writer proven on the Firestore emulator, and **`score_records_enabled` defaults to false**; PR #222, PR #225, PR #226 (sample scores seeded by tool, emulator-proven) | Records are create-only and owner-scoped (emulator) | With the flag off, a live session writes no score record, so live history shows only seeded samples; promotion PR #227 merged on 2026-12-15 |
| Report export (#42) | fixture-based | PR #221 (exported PDF text matches the screen, built in the browser, no request) | Web print path on fixtures | Native share sheet and a real PDF on device (#69) |

## Remaining gaps for #56

| Gap | Owner | Status |
|---|---|---|
| iOS captures of every state (no Mac in this environment) | owner device check; #103, #50 | Open owner check |
| VoiceOver walk-through of the core flow | #45 | Open: an owner device check. The web audit merged in PR #230 |
| TalkBack walk-through of the core flow | #45 | Open: waits for the Android OAuth client (owner), which an Android build needs to sign in |
| Android emulator captures | Lead (#60) | Pending Lead: waits for the same client |
| Native parity and release builds | #69 | Open |
| Live voice recovery (interrupted, lost, Continue in text) and live conduct ending | #44, #33, #219 | Fixture-only so far |
| Crisis screens (states 05, 06 and 22) | #34 | Open, and approved as out of the MVP (CD-6) |
| Live score records (flag off) and live history beyond seeded samples | #40, #47 | Re-decided at #47 |
| Grading screen during a live end (F-1) and stale Preview notice (F-2) | see `verification.md` | Closed: F-1 by #228, F-2 here |
