# Review: #32 Text conversation screen

Review depth: **Standard review**. Reviewers:
- policy-reviewer (`policy-review.md`)
- security-reviewer, audit mode (`security-review.md`)
- ux-language-advocate, review mode (`ux-review.md`)
- qa-tester (`verification.md`)

There are **no open blocking findings**. No reviewer returned ESCALATE.

## Fixed

Fixes were made in two implementer rounds. Full checks after both rounds: jest 47/47 suites and 1278/1278 tests, lint 0 problems, typecheck 0 errors.

| # | Source | Finding | Fix and evidence |
|---|---|---|---|
| P1 | policy | The ended card gave the same reason for every end reason | Copy now depends on the reason: `copy.ts` `ended`, `SessionScreen.tsx` ended card, and `sessionApi.ts` parses an unknown reason as `'unknown'`. `tests/session-screen.test.tsx` covers every reason, plus a REC-4 test that every variant says nothing was scored or saved |
| P6 | policy | The comment cited SES-6 for no-live-score | Now cites SES-7 |
| S1 | security MEDIUM | The iOS/Android app switcher could snapshot the thread | `useAppAway.ts` plus `PrivacyCover`: an opaque "Conversation hidden" cover on AppState `inactive`/`background` while a conversation is held. Tested with a mocked AppState. Android FLAG_SECURE is still an owner decision (below) |
| S3 | security LOW | A web bfcache restore could show the old thread | `usePageHide.web.ts`: on `pagehide`, `flushSync` clears the conversation before the page is frozen. A restore shows the lost card. Web test included; it fails without `flushSync` |
| S4 | security LOW | The source guards were weak | `tests/session-privacy.test.tsx` runs one journey (start → turn → end → lost → leave) with sentinel strings and spies on SecureStore, TokenStore, console.* and every router method. The import regex is wider (8 forms self-tested), storage matching is case-insensitive, and more files are scanned |
| UX-1 | UX SHOULD-FIX | The read-only box looked editable while waiting | Disabled fill, muted text and the placeholder "You can write again when {name} replies." The focus ring is kept, per WCAG 2.4.7 |
| UX-2 | UX SHOULD-FIX | The end dialog didn't warn that an unsent draft would be lost | The body now adds "…and anything you haven't sent will be cleared." |
| UX-3 | UX SHOULD-FIX | The box cut a line in half on phones | The box grows from 2 to 5 whole lines, then scrolls (`TextField` `heightForLines`). On web it shrinks only when a message is sent or cleared |
| UX-4/5/8 | UX NIT | Lost-card, over-limit and offline copy | Reworded as the reviewer proposed. The over-limit error now gives the exact excess |
| UX-6 | UX NIT | End session's position on phones | The timer is on the left and End on the right, in row 2. The timer stays in row 2 once End is gone |
| O2 | QA low | A late tick could skip the 5:00 or 2:00 warning | Says "Less than N minutes remaining." once, for the lowest threshold crossed, and never for a threshold already passed at start. 10 tests |
| O3 | QA low | Focus rested on the fading dialog's button | On web the Dialog blurs on close, and focus lands on "Session ended". The web test records every focus change |

## Accepted or deferred

| # | Source | Finding | Disposition |
|---|---|---|---|
| S5 | security LOW | Error bodies are read with no size cap | **Accepted.** A Content-Length gate would drop real error codes when a proxy strips the header. The bodies are small JSON from our own service |
| S2 | security LOW | Spellcheck and autocorrect may send text to the OS or keyboard vendor | **Owner check.** Left at the platform default |
| S1-b | security | Android FLAG_SECURE needs `expo-screen-capture`, a new dependency | **Owner decision**, a follow-up. Without it Android may capture the app-switcher picture before JavaScript draws the cover |
| P2 | policy | Preparation says "Feedback: After completion", but the ended card says no report yet | **Owner check.** It clears when #38 ships |
| P3 | policy | `save_transcript: false` is hard-coded, so the D4 "don't save" notice needs an Issue | **Owner follow-up.** #68 depends on it |
| P4 | policy | A late reply after zero stays in the signed state sent to `/end` | **Note for #38/#68:** a report must not quote a turn the student never saw |
| P5 | policy | On web, browser back or reload abandons the attempt with no unscored message | **Disclosed.** QA O4: in Chromium, back does open the leave dialog. A reload loses the attempt (memory only, by design) |
| UX-7 | UX NIT | Notice `neutral` uses a sparkle icon | **Deferred follow-up.** Notice is a shared component |
| — | implementer | An unknown end reason gets a fallback paragraph: "This session wasn't scored, and no score was saved. Your conversation has been cleared and wasn't saved." | **Owner check** on the wording |

## Not verified here

- Native iOS and Android: the app-switcher cover, keyboard avoidance and the screen readers.
- Real Safari bfcache.
