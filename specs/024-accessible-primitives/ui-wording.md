# 024 Wording proposal: Banner and SessionTimer

For owner approval. The owner chose "Hold for a wording review". No Issue or figure settles these
strings. The readers are counseling students in a timed 10-minute practice session (PA-5, SES-5),
some of them using screen readers. POLICY §2 asks for plain language with no technical jargon.

Sources: `docs/design/figma-reference/` (tokens-assets.md banner, timer and icon rows; discrepancies.md
D-12 and D-17; screen-state-matrix.md rows 10 to 17 and "States the prototype does not show") and
captures web-02, web-07, web-10, web-12, web-14, web-15, web-17 and ios-17. Neither primitive is used
on a screen yet, so there are no running-app screenshots of them. The review covers code and tests only.

## 1. Banner: drop the per-tone prefix word

What Figma does: no banner in any capture starts with a category word. Each one opens with a bold lead
phrase that names the situation, then a plain sentence. Examples: "You're offline." / "Practice requires
an internet connection." (web-07), "**Please keep language respectful.** Repeating this will end the
session." (web-15), "We couldn't complete Google sign-in." (web-02). Amber and rose states also carry a
decorative icon, hidden from assistive technology (tokens-assets "Icons"). Native has no SVG renderer
yet, so #58 adds the icons.

Recommendation: remove `defaultLabels`. Banner takes a required, caller-written bold lead phrase (for
example a `title` prop) and an optional sentence. Under WCAG 1.4.1, colour is then not the only cue,
because the lead phrase states the situation in words. Role `alert` or `status` tells screen readers
how urgent it is, and #58 adds the icon. The owner needs to agree that R3's "text label" means this
lead phrase.

| Tone | Current | Proposed | Alternative | Why |
|---|---|---|---|---|
| info | "Note:" | No prefix. Bold lead phrase written by the screen | Keep `label` as an optional prop with no default | "Note" adds nothing the sentence doesn't already say, and Figma notices use a heading ("Content notice") instead |
| success | "Done:" | No prefix (as above) | Optional `label`, no default | "Done" is ambiguous in a session ("is the session done?"), and Figma uses a check icon for done states |
| warning | "Warning:" | No prefix (as above) | Optional `label`, no default | "Warning: Please keep language respectful" sounds punitive. Figma uses a softer bold sentence and a shield icon |
| error | "Error:" | No prefix (as above) | Optional `label`, no default | "Error" is system language (POLICY §2). Figma words failures from the student's side: "We couldn't complete Google sign-in." |

## 2. SessionTimer

| String | Current | Proposed | Alternative | Why |
|---|---|---|---|---|
| Visible label | "Time left" before "mm:ss", in a smaller muted style | "08:42 remaining": the clock first, then the word, on one line in the pill | "08:42 left" | Matches the approved reference on web and mobile (web-10, web-17, ios-17, tokens-assets "mm:ss remaining"). Uses one word, "remaining", everywhere |
| Accessible name (role timer) | "Time left: 4 minutes 59 seconds" | "4 minutes 59 seconds remaining" | "Session time remaining: 4 minutes 59 seconds" | Follows the same order and word as the visible text |
| Announcement at 5:00 (polite) | "5 minutes left." | "5 minutes remaining." | "5 minutes left in the session." | Same word as the clock. The plural is already right |
| Announcement at 1:00 (polite) | "1 minute left." | "1 minute remaining." | "1 minute left in the session." | Singular "minute" is already handled by `spokenDuration` |
| Announcement after a skipped threshold | "4 minutes 10 seconds left." | "4 minutes 10 seconds remaining." | as current | Exact time is fine here. Keep it consistent with the other announcements |
| Announcement at 0:00 (assertive) | "Time is up." | "Time is up. The session has ended." | "Time is up." | SES-5 stops the conversation at the limit everywhere this timer is used. This tells a screen-reader user why they can no longer type or speak. #32 announces what comes next (grading) |

Test strings to update if approved: `tests/components/banner.test.tsx`,
`tests/components/session-timer.test.tsx` and `tests/web/keyboard.test.tsx` (lines 216 and 218).

## 3. Thresholds (5 min, 1 min): #32 decides (D-17)

These are sensible defaults for 10 minutes. The 5-minute mark is the halfway point, which helps with
pacing. The 1-minute mark is the cue to wrap up. Risk: a voice client's reply can take 20 to 30
seconds, so one minute may allow only one exchange and no room to close the session. If the rubric
rewards closing well (summarizing, agreeing next steps), use **5 and 2** instead. That is the domain
question below. Notes for #32, #43 and #45:
- Sighted students get no matching cue. Consider a visible change at the last threshold (an amber pill
  with the same text) so screen-reader users don't get information others miss.
- WCAG 2.2.1 Timing Adjustable: a fixed 10-minute limit with no way to extend it needs the "essential"
  exception recorded (the timed practice is the activity), or an accommodation path. This is an owner
  or policy decision. Don't settle it in code.
- Voice sessions (#43): check that screen-reader announcements spoken through the device speaker aren't
  picked up by the microphone as the student's turn.

## 4. Other user-visible text in the diff

| Where | Text | Verdict |
|---|---|---|
| Dialog.tsx:34 | Default cancel label "Cancel" | Keep. Screens should pass a clearer name when there is one (Figma's leave dialog uses "Keep reading", row 24) |
| TextField.tsx, Checkbox.tsx | No default strings | Nothing to review |
| account.tsx | Dialog title, body and "Requesting deletion…" | Unchanged from `dev` (R6). Fine |
| (student)/_layout.tsx:20-22 | "Library", "Score history", "Account" | The diff changes only colours. Figma's tab reads "History" (web-07). Don't change it in #24 (R6). #58 decides; lean towards keeping "Score history" because it says what the tab holds (REP-3) |

## Domain question for the owner (via Domain Expert)

Does the RC-17 rubric (the PA-4 anchors) score how the student closes the session, such as summarizing
or agreeing next steps? If it does, the last timer warning should be at 2 minutes rather than 1.
