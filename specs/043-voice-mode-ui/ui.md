# UI design: #43 Voice check and voice session (controlled adapter)

Routes: `/library/session` (the voice check may be its own step, `new: /library/session/voice-check`).
Sources: spec R1–R8, matrix rows 08–11 and US-03, D-5, D-12, D-16, D-17, D-19, D-24, D-39, captures
`*-08`..`*-11`, `specs/032-text-session/ui.md`. Copy stays plain, calm, second person, in
`src/session/copy.ts` (a `voice` block). Order of words: Figma, then SDD v1.0 (D-39), then existing app
copy. **NEW** = not in the Figma reference or the app today; each needs owner sign-off (L2).

## Layout decisions

- **Voice check (row 08):** one centred white card, no navigation: mic icon (decorative), eyebrow
  "Ready for {name}", h1 "Voice check", one intro line, two status rows (Connection, Microphone), then
  "Begin session" (primary) and "Use text instead" (quiet on web, secondary on phones, as captured).
- **Voice session (rows 10–11):** reuse `SessionHeader` exactly as #32 does (client name as h1,
  "Simulated client", `SessionTimer`, "End session" quiet). Switching to text then changes only the
  body: the header, timer and End session do not move (R4). Below it: the large `ClientAvatar`
  (decorative, D-19) with pulse rings, the status pill, then a control row: "Mute microphone",
  "Use text instead", "End session" (primary). Phones stack the three full width in that order.
  Wide web adds the Figma side card: eyebrow "Your session", h2 scenario title, rows
  "{n}-minute practice", "Voice and text are available", the scenario's feedback timing (the same
  value Preparation shows), and the SDD v1.0 note "Audio and conversation are temporary. Only scores
  are retained." (D-39). The name line under the avatar is dropped: the h1 already says it.
- **Text fallback always visible (R4):** "Use text instead" is rendered in every voice-session state
  (speaking, replying, listening, muted, reply shown as text), never disabled, never behind a menu.
  It sits beside Mute so it is the next tab stop. Wide web also says "Voice and text are available".
- **Never on these screens:** a score, hint, transcript, audio level meter or recording indicator
  that implies saving (SES-7, RC-03). No keyboard shortcut for mute (WCAG 2.1.4).

## Voice check states

| State | What the student sees | Controls | Focus / announcement |
|---|---|---|---|
| Voice not available (no live adapter, R8) | Shown *instead of* the check, before any permission prompt. h1 "Voice practice isn't available yet." Body "You can practice this scenario in text instead." (both existing) | "Continue in text" (primary, Figma row 09 words) → text session, same start request. "Back to preparation" (quiet, existing) | h1 |
| Checking | Intro **NEW** "Checking your connection and microphone…". Rows: Connection **NEW** "Checking…"; Microphone **NEW** "Checking…", or while the OS/browser prompt is up **NEW** "Allow access when your device asks". No "Begin session" (S1) | "Use text instead" | h1 on arrival. Intro is a polite status |
| Ready | Intro "Everything looks ready." (Figma; the prototype's second sentence is dropped). Connection "Stable and ready" (Figma). Microphone **NEW** "Allowed and ready" (replaces prototype-only "Prototype input ready"). Teal check on each row | "Begin session" (no busy label: it moves straight to the session, which shows #32's "Starting your session with {name}…"), "Use text instead" | Focus stays put. Polite once: "Everything looks ready." |
| Offline | Connection **NEW** "Not connected"; Microphone **NEW** "Not checked yet" (no permission prompt while offline). Warning `Banner` (existing Preparation copy): "You're offline." "Practice requires an internet connection." | "Retry connection" in the banner. "Begin session" hidden, "Use text instead" disabled (SES-3), "Back to preparation" (quiet) | Banner is an alert; focus stays |
| Unreachable (online, voice not answering) | Intro polite status **NEW, approved 2026-12-03** "Voice practice isn't responding right now. Try again, or use text instead." Connection **NEW, approved** "Voice isn't responding"; Microphone "Not checked yet" | "Retry connection", "Use text instead" (enabled), "Back to preparation" (quiet) | Focus stays; the intro is a polite status |
| Microphone denied (row 09, R2) | The amber recovery card replaces the check (Figma): eyebrow "Microphone unavailable", h1 "Microphone access is off.", body "No audio was captured. You can continue this practice by typing instead." | "Continue in text" (primary) → text session; "Retry microphone permission" (secondary) → back to Checking | Focus to h1. Voice never starts; no audio captured |
| Denied again after Retry | Same card plus a line under the body. Web **NEW** "Your browser is still blocking the microphone. Allow it for this site in your browser settings, then try again." iOS/Android **NEW** "Microphone access is still off. Turn it on for Case-Study-Tech in your device's Settings, then try again." | As above | Focus stays on Retry; the line is a polite status |
| Microphone missing or unusable (recommended) | Same amber card. h1 **NEW** "We couldn't use your microphone." Body **NEW** "No audio was captured. Check that a microphone is connected and not in use by another app, or continue this practice by typing instead." | As denied | As denied |

- The check runs on arrival (the press of "Start voice practice" is the intent): connection first,
  and the microphone prompt only once online. No audio is recorded during the check.
- Each status row is one accessible element: "Connection, Stable and ready". Icons are decorative;
  the status words carry the meaning, never the check mark or colour alone.
- Document title: "Voice check · Case-Study-Tech" (the app's productName); on the denied card, its h1.
- System back (browser, Android, iOS swipe) returns to Preparation with no dialog: nothing is held yet.

## Voice session states

| State | Pill / body | Announced (polite unless noted) |
|---|---|---|
| Starting | Header without timer or End; status "Starting your session with {name}…" (existing). Start failures reuse #32 rows | The status |
| Student's turn, first | Pill "Listening to you" (Figma). Line under it until the first student turn: "{name} is ready. You start the conversation." (existing) | "{name} is ready. You start the conversation." |
| Replying | Pill "{name} is replying…" (existing #32 string; static, no animated dots) | Nothing |
| Client speaking (row 10) | Pill "{name} is speaking" (owner, 2026-12-03; Figma said "Client is speaking"); rings pulse (2.2 s) | **Nothing.** The client's voice is the announcement (D-16) |
| Listening (row 11) | Pill "Listening to you"; rings still, grey | "Listening to you." when the client's turn ends |
| Muted, student's turn | Pill **NEW** "Microphone muted"; button reads "Unmute microphone" | "Microphone muted." / "Listening to you." on toggle |
| Muted while client speaks | Pill stays "{name} is speaking"; button label changes | Nothing now; at the turn end, "Microphone muted." instead of "Listening to you." |
| Reply can't be spoken (R5) | Info `Banner` once, until a reply is spoken again: title **NEW** "You can't hear {name} right now." body **NEW** "{name}'s replies will show here as text. You can keep talking, or use text instead." Under the pill a white reply card, label **NEW** "{name}'s reply", then the full latest reply. Pill moves to "Listening to you" | Banner once; then "{name}: {reply}" (existing #32 form), then "Listening to you." |
| Time up | #32 flow: "Time is up. The session has ended.", said once (#253, `specs/032-text-session/ui.md`); mic closes and playback stops at once; a reply that lands later is never shown or played (#255); ended card as #32 | As #32 |
| Ended | #32 ended card. Mic and playback off | Focus to the h2 |

- **One announcer, not a live pill (D-16).** The pill is plain text. A separate hidden announcer
  (web live region; native `announceForAccessibility`, queued) speaks only the rows above: the start
  of the student's turn, a mute change on the student's turn, and a reply shown as text. Never on a
  timer, never while the client's voice plays, never "{name} is speaking" or "replying".
- **Mute (D-24): changing label, no pressed state.** "Mute microphone" ↔ "Unmute microphone", plain
  button role, mic icon both ways (the label, not the icon, carries the state). Focus stays on it.
  The pill gives the visible and spoken confirmation.
- **End session:** both End controls open the #32 "End this session?" dialog. Voice body **NEW**
  "You won't be able to continue this conversation." (the text version mentions unsent text, which
  voice has none of). Buttons "End session" / "Keep practicing". While it's open, no student speech
  becomes a turn; the timer keeps running. Leave (back) uses the #32 "Leave this session?" dialog.
- **Use text instead (R4):** no confirmation (the student must never be slowed getting out of
  voice). Mic closes and playback stops at once; an utterance still in progress is discarded, never
  sent. The text screen shows every earlier turn as normal bubbles ("You · turn n", "{name} · turn n"),
  a pending reply as "{name} is replying…", and a `Notice` (neutral) for the rest of the session:
  title **NEW** "Your conversation continues in text." body **NEW** "Every turn so far is kept, and
  the time keeps running." Focus moves to the message box; the notice is announced once. One-way:
  the text screen has no voice switch (#32).
- **Low confidence (R6):** nothing visible or spoken. The flag lives at the seam only.
- **Demo build only (S7):** a neutral `Notice` above the avatar for the whole session: title **NEW**
  "Voice demo" body **NEW** "{name}'s replies are sample lines. This isn't a real practice session."
  Tests never need it; a production build can't reach the fake.

## Focus order (web) and keyboard

Voice check: h1 (code focus) → Begin session (when shown) → Use text instead → Back to preparation
(offline only). Denied: h1 → Continue in text → Retry microphone permission.
Voice session: h1 → header End session → "Your session" scroll region (web only, a focusable region so keyboard users can scroll; added for D3) → Mute → Use text instead → End session. The reply-as-text card sits after the banners, above the avatar, and the region scrolls to it when it appears.
Side card has no stops. Everything works by keyboard; dialogs trap and return focus (D-14).

## Accessibility checklist (WCAG 2.2 AA, ETH-4)

- [ ] Pill is not a live region; the announcer follows the table above (S5 test lists each event).
- [ ] Mute: one pattern (label change), no `aria-pressed`/`accessibilityState` on it.
- [ ] Reduced motion (web media query, native Reduce Motion / Remove animations): rings static.
- [ ] Rings and dot colours are supporting only; the pill text says the state (1.4.1). Pill ink on
      white, teal focus ring on ivory and sage pass (tokens contrast table).
- [ ] Targets 44 pt iOS / 48 dp Android; text scales with system size; stacked controls never clip.
- [ ] Avatar and rings hidden from assistive technology (D-19); status rows one element each.
- [ ] Timer as #32 (`role="timer"`, never live, warnings at 5 and 2 minutes).
- [ ] No permission prompt in a no-adapter build or while offline; denied never starts voice (SES-6).

## Notes for the Lead

- The start request carries only `clientName`. The side card needs the scenario title, time limit and
  feedback timing: add them in memory, or hide the card when absent (it is wide-web only anyway).
- SessionTimer's polite 5/2-minute warnings can land over the client's voice. Recommend an optional
  hold (speak once the client's turn ends); that's a #24 primitive change for the architect.
- Live adapter risk (not this slice): screen-reader speech can be picked up by an open microphone on
  speakers. Echo cancellation belongs to the OQ-01 adapter.
- RESOLVED (owner 2026-12-03: "{name} is speaking"). Was OWNER CHECK: the pill mixes "Client is speaking" (Figma) with "{name} is replying…" (#32). The
  consistent alternative "{name} is speaking" would be NEW.

## Review additions (owner approved 2026-12-03: "Approve all four drafts (Recommended)")
- Spoken turn failed (retryable or rejected): warning banner "Your last turn didn't go through." / "Your conversation is still here. Say it again when you're ready. If it keeps happening, check your internet connection." No "Try again" button; listening resumes. Not shown once the time is up or at the message limit, because the student can't speak again (#255).
- Offline during the voice session: listening is held as with Mute; warning banner "You're offline." / "Practice requires an internet connection. Your conversation is still here, and the time keeps running. You can keep talking when you're back online." Listening resumes when back online.
- Mute is shown only while the student can talk (hidden after time is up, at the turn limit and while ending).
- The native settings line is built from `productName`.
