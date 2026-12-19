# Verification: #252 microphone off in text

Independent QA, 2026-12-19, on `90386de`. Chromium against the web build of this commit, and against the build from before the fix.
Everything was synthetic. CI runs the full Jest suite.

| AC | Proof | Command | Result | Evidence |
|---|---|---|---|---|
| 1. No live microphone after "Use text instead" on the check | `252-mic.spec.ts` AC1; QA probe with Chromium's own fake device | `npx playwright test` | PASS | Track `live` on the check, `ended` in text and after a typed turn; `screenshots/text-after-check.png`. Before the fix: `live` |
| 2. Same when the browser grants it after the switch | `252-mic.spec.ts` AC2; QA probes: granted after a typed turn, after a retried denial, and after "Begin session" | `npx playwright test` | PASS | Track `ended` each time. Before the fix: `live` (AC2 and the typed-turn probe) |
| 3. A test fails if a cancelled request can clear a newer one | `live-voice.test.ts` "shares one opening microphone" | `npx jest --runInBand` on the voice suites | PASS | Always clearing `opening` fails that test and no other in the voice suites |

Jest: 110 of 110 in `live-voice`, `voice-check`, `voice-session` and `voice-recovery`. All 7 mutations were caught; without the release in
`moveToText`, 4 tests fail. Type check passes, and lint passes on `src/session`, `src/voice` and the two changed test files.

Regressions checked in Chromium, none found: first turn, mute, unmute and second turn after the check; switching mid-session, with a turn in
flight and while a reply plays; a lost voice attempt restarted in text (no "continues in text"); the denied and interrupted cards; going
back to preparation and starting in text.

## Findings (all in code this change did not touch)
1. **Medium.** If the audio context can't be created after the microphone opens, nothing stops the track (`liveVoice.ts:83`). "Continue in
   text" then starts a text session with it `live`, and it stays `live` back in the library. Forced in the probe; same before the fix.
2. **Medium.** Mute, switch to text, then start another voice session: the screen says "Listening to you", but the microphone is still muted
   and no turn is sent (`liveVoice.ts` keeps `muted`; `VoiceSession.tsx:57` starts unmuted). Same before the fix.
3. **Low.** If "Use text instead" is pressed in the moment between the "Listening" pill appearing and its effect running, the effect reopens
   the microphone after the release, and it stays `live` in text. No speech was sent. Forced in the probe; same before the fix.
4. **Low.** The microphone stays `live` on the "This attempt can't continue" and "We couldn't start your session" cards, until the student
   leaves them (`PracticeSession.tsx:158`). Neither is a text session.

## Not checked
Physical microphones, Firefox, Safari, iOS and Android (no live voice there yet), the live speech service, and screen readers.

## After the findings (the Lead's own checks, second commit)
All four findings are fixed in the second commit. `252-mic-voice.spec.ts` has one browser test for each, plus one for a session that can't
start: 5 of 5 fail on the build of `90386de` and pass with the fix. The two tests for AC1 and AC2 still pass. In Jest, 6 new tests failed
before the fix; the voice, session, conversation, palette and audit suites then passed (853). Type check and lint are clean.
## Second QA round, on `74d3385`
Independent QA again: 6 of 6 criteria proven, the four findings above come back clean, 34 of 34 of its own browser checks pass, and 741 tests
in the voice, session and conversation suites. No flow was found where the rule cuts off a running voice session: mute and unmute, a failed
or retried start, failed turns, a failed end, a cancelled end dialog, offline and back, a hidden tab and the interrupted card. All 5
mutations were caught by Jest; removing the `ending` part was not caught by the browser specs.

It had one Low finding, which the policy and PR reviews also raised: the microphone stayed on at the message limit, with no Mute button.

## Third commit (the Lead's own checks)
The microphone is now also off at the message and time limits. The new Jest test and the new browser test both fail with the second commit's
rule and pass now. Browser specs 8 of 8; the voice, session, conversation, palette and audit suites 854; type check and lint clean.
## Third QA round, on `09ac163`
Independent QA: 6 of 6 criteria proven, 44 of 44 of its own browser checks, 8 of 8 committed browser specs and 742 tests in the voice, session
and conversation suites. It tried both limits with a turn in flight, a reply playing, a failed end and a switch to text, and found no regression.

It found that no committed test failed when the rule was broken in three ways: the microphone closing on every spoken turn (dropping
`sending`), closing at the start (dropping `starting`, in Jest only), or staying on when time runs out with a turn in flight (adding `time-up`).

## Fourth commit (the Lead's own checks)
Tests and these notes only; `apps/student/src` is the same as in `09ac163`. Two new Jest tests. Each of the three broken rules now fails at
least one test, and the real rule passes all 50 in `voice-session.test.tsx`. `retry` is reached only in text, so dropping it changes nothing.
