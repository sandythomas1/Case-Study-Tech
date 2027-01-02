# UI design: #32 Text conversation screen

Route `/library/session`. Sources: spec R1–R9, matrix rows 13, 14, 17, 18, D-5, D-12, D-17, D-18,
captures `*-13`, `*-14`, `*-17`, POLICY SES-5..7, REC-2, REC-4. Copy follows `preparation/copy.ts`:
plain, calm, second person. Put every string in one `src/session/copy.ts`. `OWNER CHECK:` marks
recommendations the sources leave open.

## Layout

- **One header, one timer.** The captures show the timer twice on web (top bar and card). Use only
  `SessionHeader`: avatar (decorative), client name as the h1, subtitle "Simulated client", then
  `SessionTimer` and the "End session" `Button` (tone `quiet`) on the right.
- **Wide (web ≥ 700 px):** header full width, then a centred card (about 820 px wide, as in `web-17`).
  The thread fills the card and the composer sits at the bottom of the card.
- **Phone and narrow web:** the header wraps. Row 1 has the avatar, name and subtitle. Row 2 has the
  timer on the left and End session at the right edge (space-between). The timer stays in row 2 when
  End session is gone, so the header never shifts. The thread is full width, and the composer stays
  pinned above the keyboard.
- **No tab bar while a session is open.** Row 17 shows none, and a tab press would silently drop the
  conversation (R5). OWNER CHECK: Android back and in-app back open a "Leave this session?" dialog:
  "Your conversation will be cleared and won't be scored." The buttons are "Leave session" and
  "Keep practicing". Browser back on web can't be stopped reliably. While the feedback is on its way the
  question has its own words (owner, 2027-01-01, #251): "Leave before your feedback is ready?" / "If you leave
  now, you won't see the feedback for this session.", with "Leave" and "Keep waiting". The question follows the
  session while it is open, and closes by itself once there is nothing left to lose.
- **Thread.** Client bubbles (sage) sit on the left, the student's bubbles (lavender) on the right.
  Each has a small label: "Alex · turn 3" or "You · turn 2". This uses the client's name, where the
  capture says "Client", so it matches the announcements and the placeholder. Turn numbers stay,
  because the report will cite turns. The thread scrolls to the newest turn, with no smooth scroll
  under reduced motion. The student opens the conversation, so there is no client-first bubble.
- **Composer.** `TextField` labelled "Your response" (D-26), placeholder "Write a response to {name}…",
  multiline. It grows with the message from 2 to 5 lines, then scrolls, and its height is always whole
  lines, so no line is cut. While a message is on its way the box is read-only and looks it: the
  `disabled` fill, `muted` text and the placeholder "You can write again when {name} replies." Focus
  stays in the box and keeps its ring (WCAG 2.4.7). Beside it is a `Button` showing "Send" with the send icon, with the accessible name
  "Send message". It keeps the word on phones too: an icon-only button would need a new variant.
  Enter inserts a new line, and Ctrl+Enter or Cmd+Enter sends on web, because an accidental half
  message can't be taken back.
- **Character limit (2,000).** No count is shown below 1,800 characters. From 1,800 a quiet counter
  appears under the field: "1,850 of 2,000 characters". It is not live, but crossing 1,800 is
  announced once, politely: "200 characters left." Above 2,000 the field shows the error "Your
  message is {n} over the 2,000-character limit. Shorten it to send.", where {n} is "1 character" or
  "{count} characters" past 2,000. Send is disabled, and the text is never
  cut. A blank or whitespace-only message keeps Send disabled with no error.
- **Never on this screen:** a score, a rating, a hint, a correction, a word count, a microphone
  control or a voice switch (SES-6, SES-7).

## States (copy, controls, focus)

| State | What the student sees | Controls | Focus |
|---|---|---|---|
| Starting | The header shows the name, with no timer and no End session. Status line: "Starting your session with {name}…" | none | Arrival focus on the h1. The status is announced politely |
| Refused: scenario unavailable | h2 "This scenario isn't available." Body: "Go back to the library to choose a scenario." | "Back to library". OWNER CHECK: the spec says "back to Preparation", but Preparation would only repeat this message | h2 |
| Refused: opt-in missing | h2 "This scenario needs one more step." Body: "Go back to preparation, read the content notice and tick the box to start." | "Back to preparation" | h2 |
| Start failed | h2 "We couldn't start your session." Body: "Please try again. If it keeps happening, check your internet connection." | "Try again" (busy label: "Starting session…", `announceLabel`), "Back to preparation" (quiet) | "Try again" on web, h2 on native (the Preparation pattern) |
| No start request | h1 "No practice session is open." Body: "Choose a scenario in the library to start one. A conversation can't be picked up again after the app reloads." Remove `PreviewNotice`, which says practice isn't available | "Back to library" | h1 |
| Voice chosen | h1 "Voice practice isn't available yet." Body: "You can practice this scenario in text instead." | "Back to preparation" | h1 |
| Active, no turns yet | Plain text in the thread: "{name} is ready. You start the conversation." It is outside the live announcer | Field, Send, End session | The message box (R8) |
| Active | The thread, the timer counting down, the composer | Field, Send, End session | Unchanged |
| Waiting for a reply | Your message appears at once in the thread, under "You · turn n". A static row "{name} is replying…" shows where the next bubble will go, with no animated dots. The box clears and is read-only until the reply, with the `disabled` fill, `muted` text and the placeholder "You can write again when {name} replies." | Send busy (`aria-busy`). End session is disabled until the reply, which takes seconds, so no stale state is ever ended | Stays in the box. The row is not announced |
| Turn failed (network, timeout, 5xx) | Your bubble is removed and its text goes back into the box. An error `Banner` above the composer: title "Your message wasn't sent." Body: "Your conversation is still here. Check your internet connection, then try again." | "Try again" in the banner (resends the held text), Send, End session | Stays in the box. The banner alert is announced |
| Message rejected (400) | The text goes back into the box with the field error "This message can't be sent. Change it and send it again." | Field, Send, End session | The box |
| Turn limit reached | The composer is replaced by a warning `Banner`: "This conversation has reached its message limit." Body: "Your last message wasn't sent. End the session when you're ready." | End session only | End session |
| Lost (persona failure, invalid state) | The thread and timer go, and End session is removed (D-5). An amber card (`*-13`). Eyebrow: "Attempt interrupted". h2: "This attempt can't continue and won't be scored." Body: "Something went wrong and the conversation was lost. Nothing from it was scored or saved. You can start again with a new conversation." It never names a cause | "Start a new text session" (primary), "Back to library" (quiet) | h2 |
| New session after a loss | Starting, then Active as above, for the same scenario with this visit's opt-in. A `Notice` (kind `neutral`) at the top of the thread for the whole session: "This is a new conversation. The incomplete attempt was not scored." The capture draws it in amber, but `content` is reserved for scenario content notices. If this start fails or is refused, use the start rows above | As Active | The message box. The notice is announced politely |
| Ending (student) | Since #228: the waiting screen (W5 to W7 and W10 in `specs/38-report-screen/ui.md`) covers everything. The conversation is kept out of sight, and the timer is removed | none. On web a reload asks first | The waiting heading |
| Ending (time limit) | As above (#228) | none. On web a reload asks first | The waiting heading, with the time-up announcement below |
| Ended by the student | The header keeps the name, with no timer and no End session. Card: h2 "Session ended". Body: "You ended your practice with {name}." Then the paragraph for the end reason the service returned (see "Why the session wasn't scored" below). | "Back to library" (primary), "Practice this scenario again", which goes to Preparation so the notice and any opt-in are shown again | h2 |
| Ended at the time limit | As above. h2 "Time's up". Body: "Your practice time with {name} is over, and the session has ended." Then the same reason paragraph | As above | h2 |
| End failed | Error `Banner` above the composer: "We couldn't end the session." Body: "Your conversation is still here. Check your internet connection, then try again." After a time-limit end the composer stays closed. After a student end it stays usable | "Try again". After a student end, End session is enabled again | "Try again" on web. The alert is announced |

- If ending returns an invalid state, show Lost.
- A reply that arrives after time is up is not shown. The app ends the session with the newest
  state it holds.
- OWNER CHECK: the interim ended paragraph ("Feedback reports aren't available in this version yet…")
  lasts until #38. Please confirm the wording, because Preparation promises feedback after the session.
- OWNER CHECK: R2 keeps the draft in the box until the server accepts it. This design moves it into
  the thread at once and puts it back if it isn't sent. The draft is never lost, and the chat reads
  naturally. The literal alternative leaves the text in a read-only box until the reply.
- Recommended, not required: if the device goes offline mid-session, reuse `DeviceConnectivity`
  to show the warning `Banner` "You're offline." with the body "Practice requires an internet
  connection. Your conversation is still here, and the time keeps running. You can send again when
  you're back online." Disable Send. It never
  implies the session works offline.

### Why the session wasn't scored

The ended card's second paragraph depends on the `reason` the session service returns with the
unscored outcome. Every one says that no score was saved and what happened to the conversation
(REC-4).

| Reason | Paragraph |
|---|---|
| `grading_unavailable` | "Feedback reports aren't available in this version yet, so this session wasn't scored. Your conversation has been cleared and wasn't saved." |
| `empty_session` | OWNER CHECK: "No messages were sent, so there was nothing to score. Nothing from this session was saved." It covers a time-limit end too, so it doesn't say "you ended" |
| `not_gradable` | OWNER CHECK: "This session couldn't be scored, and no score was saved. Your conversation has been cleared and wasn't saved." |
| Any other reason | OWNER CHECK: "This session wasn't scored, and no score was saved. Your conversation has been cleared and wasn't saved." A reason this version doesn't know still ends the session, rather than showing "We couldn't end the session." |

### Conversation hidden (app out of sight)

While a conversation is held and the app is inactive or in the background, an opaque ivory cover
hides the thread and the message box, so the app switcher's picture shows no conversation (DAT-1).
It goes away when the app is active again. It is kept from screen readers.

| Element | Text |
|---|---|
| Title | OWNER CHECK: "Conversation hidden" |
| Body | OWNER CHECK: "It shows again when you come back." Never "paused": the clock keeps running |

On the web, putting the page away (`pagehide`) clears the conversation, so Back never restores it from
the browser's page cache. The student sees the Lost card ("Attempt interrupted").

## End session confirmation (recommended)

- **Recommend a confirmation.** "End session" sits in the header next to the timer, at the top right
  on phones, and ending can't be undone. A misclick would cost the whole 10-minute attempt.
- **Why it doesn't conflict with D-5.** D-5 only governs hiding the button after an end or a loss.
- **The dialog.** Use the existing `Dialog`. Title: "End this session?" Body: "You won't be able to
  continue this conversation, and anything you haven't sent will be cleared." Confirm: "End session" (primary). Cancel: "Keep practicing".
- **Focus.** It starts on Cancel. Esc and Android back cancel, and focus returns to End session.
- **Time running out.** The timer keeps running while the dialog is open. If time runs out, the dialog
  closes and the time-limit end takes over.
- **Alternative considered.** No dialog, as in Fig. 5. That is one tap faster, but nothing protects
  against a slip.
- OWNER CHECK: the prototype has no such dialog.

## Screen-reader announcements

| Event | What is said | Politeness |
|---|---|---|
| New client turn | "{name}: {reply}", the full reply, once per turn | Polite. On web this is a hidden live region next to the thread, and on native `announceForAccessibility` queued. The thread itself is named "Practice conversation" (log role) and doesn't announce: the student's own turns, the "replying" row and the empty-state line are never spoken (D-18) |
| 5 and 2 minutes left | "5 minutes remaining." and "2 minutes remaining." (`SessionTimer` defaults `[300, 120]`, now owned by #32, D-17) | Polite. No change to the clock's look |
| Time limit | "Time is up. The session has ended.", said once by the practice screen, not by `SessionTimer` (#253) | iOS and Android: assertive, as it happens. Web: with the waiting screen's words, after focus has moved there, so the focus change doesn't cut it off. With a dialog open, focus moves only once the dialog closes, so the words come first (#277). If a last turn is still on its way, at once and assertive |
| Lost attempt | The heading, through the focus move | Focus only, with no extra live region |
| Turn, end or start failures | The banner text (`AlertText`) | Assertive |
| Starting, "Preparing your feedback." (#228), the row-14 note, 200 characters left | The status text | Polite |

## Accessibility checklist (WCAG 2.2 AA, ETH-4)

- [ ] Keyboard order on web: End session, then the thread, then any banner and Try again, then the
  message box, then Send. The thread is focusable so it can scroll (2.1.1).
- [ ] Everything works by keyboard alone. Dialog focus is trapped and returned (D-14). The focus ring
  stays visible in forced colours (D-25).
- [ ] Timer: the `role="timer"` clock is never live. The time limit is part of the exercise (SES-5;
  WCAG 2.2.1 essential exception), and the 5- and 2-minute warnings make up for that.
- [ ] Contrast: ink on sage and lavender bubbles. The field edge uses `inputBorder` (D-13), the
  placeholder `muted` (D-26). The error is not shown by colour alone.
- [ ] Targets are at least 48 dp. Text scales with the system setting. Nothing animates, so reduced
  motion is respected.
- [ ] The document title is "Practice with {name}", then "Session ended". The thread and the draft
  never reach the URL, storage, logs or analytics (R5).
- [ ] Text mode works with the microphone denied: no audio import and no permission prompt (R9, AC3).

## Notes for the Lead

- The header, placeholder and announcements need the client's name, but the start request and the
  start response don't carry it. Have Preparation add `clientName`, and the avatar tone, to the
  in-memory start request. If it's missing, fall back to "Your client".
- Reuse what exists: `SessionHeader`, `SessionTimer`, `Button`, `TextField`, `Banner`, `Notice`,
  `Dialog`, `StatusText`, `ArrivalFocus`. New pieces: the chat bubble, the thread, and the composer
  row with the counter.
