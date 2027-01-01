# Discrepancy and decision log

This log separates what is approved from what must change. It has six parts:

- (a) the approved baseline;
- (b) known defects, fixed while building and never copied;
- (c) accessibility and native adjustments;
- (d) unresolved assessment wording and data, kept as contract placeholders;
- (e) other open wording;
- (f) approved differences and links from the fidelity audit (#60).

Evidence points to a capture in [captures/](captures/INDEX.md) or to a line in the pinned
`src/App.tsx` or `src/index.css` (hashes in [README.md](README.md)). Captures are named by number,
for example `*-20` means `web-20`, `ios-20` and `android-20`.

The report contract has its own open decisions, also named D-1 to D-6. This log always calls those
"contract decision D-n".

## (a) Approved baseline

The owner approves this revision by approving the PR. These parts are the baseline. Build them as
shown:

- The flow in SDD §6.1 and Fig. 2: Welcome, sign-in, Library, Preparation, voice check or text,
  session, grading, report, export or leave, score history, new practice. The Account path with
  sign-out and a confirmed deletion request.
- The screen layouts in Figs. 3 to 10 and the captures, on web, iOS and Android, except where (b) or
  (c) says otherwise.
- Three fixed scenarios with their client names, objectives and content notices. "Scenarios cannot
  be created or edited."
- The crisis opt-in checkbox. Both start buttons stay disabled until it is ticked and while offline
  (SES-2, SES-3).
- Text stays available throughout a voice session. Voice never starts after the microphone is
  denied (SES-6).
- No score or hint during a session (SES-7).
- The four recovery branches and their sentences on whether the conversation is safe and whether a
  score was saved (REC-1 to REC-4). See the [matrix](screen-state-matrix.md#recovery-branches).
- One conduct warning banner, then an unscored end (SAF-2).
- Six categories with their names and fixed weights: 20%, 20%, 15%, 15%, 10%, 20% (SCO-2, RC-17).
  Showing a weight as a percent is fine. Showing a score as a percent is not (SCO-9).
- Category levels shown as whole numbers on a 1 to 5 scale.
- The crisis report leads with the safety result. The average is secondary (SCO-5). The crisis
  report includes the 988 Suicide & Crisis Lifeline (ETH-2).
- Every report says it is developmental feedback, not a validated assessment (SCO-8). The welcome
  page has the "What this is not" card (ETH-1).
- The leave dialog: it offers export first and says written feedback will not be available again
  (REP-2).
- Score history: scores only, no transcripts, dates or replay, newest first (REP-3, REP-5).
- The palette, type, radii and component styles in [tokens-assets.md](tokens-assets.md), with the
  owner's 2026-11-30 change for control edges (D-13).

## (b) Known defects

Fix these while building. Do not copy them.

| Id | Where | Evidence | Decision owner | Status |
|---|---|---|---|---|
| D-1 | Report score hero | The ring shows "75 %" and the overall reads "3.75 /5" with two decimals. Capture `*-20`, `*-21`; `App.tsx` score hero. Remove the percent sign and the ring's percent figure. Show the overall as 1.0 to 5.0 with one decimal, for example "3.8" (PA-8, SCO-9). The value comes from `overall.display`; the app never rounds it itself | #38 | Decided (PA-8, SCO-9). Rounding method: see D-29 |
| D-2 | Score history | The empty-state card ("Your score history will appear here") shows under populated rows. Capture `*-25`. `History` always renders the empty card. Show it only when there are no entries (PA-8, RISK-05) | #41 | Decided (PA-8) |
| D-3 | Score history | Overall scores read "3.75 / 5" and "3.15 / 5", with two decimals. Capture `*-25`. Use one decimal, from the history entry's `overall.display` (SCO-9) | #41 | Decided (SCO-9) |
| D-4 | Score history | No entry shows a scenario or a crisis safety result. Capture `*-25`. A crisis entry must show its safety result before the numbers (REP-4). The scenario name comes from `scenario_id` | #41 | Decided (REP-4). Layout open for #41 |
| D-5 | Voice session header in recovery states | "End session" stays in the header in the voice-interrupted, conversation-lost and conduct-ended states, and it leads to grading and a scored report. Capture `*-12`, `*-13`, `*-16`; `SessionHeader` is always rendered. A lost or ended attempt must never be graded (REC-2, SCO-1, SCO-3, SAF-1). Hide or disable "End session" once the attempt has ended or lost content. While the conversation is intact (voice interrupted), ending it normally is still allowed | #44 (lost, interrupted), #33 (conduct) | Decided by policy. Not drawn in the SDD |
| D-6 | Crisis report | "Numeric average: 2.10 / 5" uses two decimals. Capture `*-22`. Use one decimal, from `overall.display` (SCO-9) | #38 | Decided (SCO-9) |
| D-7 | Report radar chart | Both the drawn shape and the accessible name are fixed: `RadarChart` in `App.tsx` uses hard-coded `points` and the name "A 4, B 4, C 3, D 4, E 3, F 4 out of 5". On the crisis report F is 1 in the list but plotted at about 4. Capture `*-22`, SDD Fig. 7, Fig. 10 (Android). Draw the shape and build the name from the same levels the list shows. Leave out categories that are not rated | #38 | Open for #38. Fix is clear |
| D-8 | Preparation format choice | The Voice or Text radio buttons do nothing (`setMode` is empty), and both start buttons always show. Capture `*-04`. Pick one pattern: either the choice sets one start button, or drop the radios and keep two start buttons. SDD Fig. 4 shows both, so the SDD does not settle it | #29 | Needs a UX decision in #29 |
| D-9 | Every screen | A reviewer state stays on after navigating away. For example, offline stays on after going back to the Library and opening a scenario again. This comes from the prototype's reviewer panel. In the app each state comes from the real condition | Prototype only | No action |
| D-10 | Flow page | The "Conversation lost" node says "Unscored · back to library", but the screen offers "Start a new text session". Capture `*-30`, `*-13`. Follow the screen and REC-2 | Prototype only | No action. The screen wins |
| D-11 | Android export | The caption "Prototype: no file was saved." overlaps the Close button. Capture `android-23` | Prototype only | No action. The caption is not built |
| D-12 | Session timer | The timer always reads "08:42 remaining" and never counts down. Capture `*-10`, `*-17`. The real timer counts down from the scenario's configured limit (10 minutes, PA-5, SES-5) and ends the session at zero | #32, #43 | Decided (PA-5) |

## (c) Accessibility and native adjustments

Web targets WCAG 2.2 AA. Native builds expose the same semantics to VoiceOver and TalkBack (ETH-4).
#45 runs the full platform audit.

| Id | Where | Evidence | Decision owner | Status |
|---|---|---|---|---|
| D-13 | Text area, format options, crisis checkbox | Control edges use `--border` `#CBD6CE`: 1.39:1 on ivory and 1.49:1 on white. WCAG 1.4.11 needs 3:1. [Contrast table](tokens-assets.md#contrast). Owner decision, 2026-11-30: #24 adopts the Figma teal palette now and adds an `inputBorder` token, `#6F817A` (3.83:1 on ivory, 4.12:1 on white, 3.44:1 on sage), for field and checkbox edges. `--border` stays for decorative edges only | Owner | **Decided, 2026-11-30.** #24 builds it |
| D-14 | Delete-account dialog (and leave dialog) | The delete dialog has no focus trap, no Esc to close and no first focus. Capture `*-28`; `DeleteDialog` in `App.tsx`. The leave dialog traps focus and closes on Esc, but neither dialog returns focus to the button that opened it. Every dialog: move focus in, trap it, close on Esc (web) or back gesture (Android), return focus on close, and mark the content behind as hidden (native: modal) | #24 (dialog primitive), #46, #42 | Fix is clear |
| D-15 | Grading and screen changes | The grading screen has no status announcement. Capture `*-18`. On every screen change the prototype leaves focus where it was. Announce "grading" progress as a polite status. Move focus to the new screen's heading, or let the native screen reader do so | #38, #24 | Fix is clear |
| D-16 | Voice session status pill | The pill is a polite live region that changes every 3.5 s, so a screen reader would speak "Client is speaking" and "Listening to you" all session. Capture `*-10`, `*-11`. Announce only real turn changes, and never over the client's voice | #43 | Open for #43 |
| D-17 | Session timer | The timer has no announcements. #32 and #45 require time warnings to be announced. The #24 timer primitive announces set thresholds politely, not every second. The thresholds themselves are not set anywhere yet | #24 (behavior), #32, #43 (thresholds) | Thresholds need a decision in #32 |
| D-18 | Text chat | New client turns are not announced. The thread has a name ("Practice conversation") but no live behavior. #32 requires new persona turns to be announced. Use a log-style region that announces only new client turns | #32 | Fix is clear |
| D-19 | Avatar | The wrapper has a name ("Alex, simulated client avatar") but no role, and the image inside is hidden. Assistive technology may ignore or misread it. The client's name already shows next to it. Hide the avatar, or give it one image name | #58 | Fix is clear |
| D-20 | Export | Mobile shows a custom share sheet with "Save to Files", "Messages" and "Mail" buttons that do nothing. It is a dialog without modal behavior. Capture `ios-23`, `android-23`. In the app, build the PDF on the device (PA-6) and open the system share sheet on iOS and Android. On web, download the file and keep the "Report ready to download" card | #42 | Decided (PA-6). Method open for #42 |
| D-21 | Welcome and sign-in | The prototype signs in straight from Welcome. The app's Welcome leads to a separate Sign in screen (`/sign-in`), which also shows the deletion confirmation. Keep that. Use Google's official sign-in button, not the custom "G" mark | #25 (closed) | Built. Visual alignment through #58 |
| D-22 | Fonts and text size | The prototype loads fonts from Google at run time and uses 11 px labels on mobile tabs and the mobile chat timer. Bundle the fonts (see [tokens-assets.md](tokens-assets.md#typography)). Native text must scale with the system text size. Keep 11 px only where it still reads at the largest setting | #58 | Fix is clear. A font package needs owner approval |
| D-23 | Navigation tabs | The active tab is shown only by color and a pill. It is not exposed as the current page. Expose it (web: current page; native: selected tab) | #58, #17 | Fix is clear |
| D-24 | Mute button | The label changes between "Mute microphone" and "Unmute microphone" but there is no pressed state. Either is fine on its own; do not combine a changing label with a pressed state | #43 | Fix is clear |
| D-25 | Focus on native and in forced colors | The focus ring is a `box-shadow`, which disappears in Windows forced-colors mode, and React Native has no `:focus-visible`. Icon buttons are 42 px. Add a transparent outline on web. Give native primitives a visible focused state. Make icon buttons 44 pt on iOS and 48 dp on Android | #24 | Fix is clear |
| D-26 | Text area placeholder | The placeholder color is not set, so it is the browser default. Set it to `--muted` (6.27:1 on white). The visible label "Your response" stays | #24 | Fix is clear |

## (d) Unresolved assessment wording and data

Each item is a placeholder; visual work proceeds with layout. Build the layout now, with the field
from report contract v1 (`report/report-contract.v1.md`) and the synthetic fixtures in
`report/fixtures/v1/`. Do not wait for rubric approval (the proposed `rubric/anchor-spec.v1.md`) or calibration (#47). The final words and
numbers come from the owning Issue.

| Id | Where | Evidence | Decision owner | Status |
|---|---|---|---|---|
| D-27 | Report: level label per category | The prototype shows "4 / 5" with no label. Policy shows each level with its anchor-spec label (PA-4). Contract field `categories[].label` and `scale.levels`. The proposed labels are Beginning…Advanced (levels 1–5). Capture `*-20` | `rubric/anchor-spec.v1.md` (from #21, now closed; status proposed) | Placeholder; visual work proceeds with layout |
| D-28 | Report: category names | Names match SCO-2. The anchor spec may adjust how they are worded on screen, not the categories or weights | `rubric/anchor-spec.v1.md` (from #21, now closed; status proposed) | Placeholder; visual work proceeds with layout |
| D-29 | Report and history: overall rounding | One decimal is decided (SCO-9). Half-up is provisional (contract decision D-1) | #35 | Placeholder; visual work proceeds with layout |
| D-30 | Report: score hero label and summary | "Overall weighted score" and the sentence "A steady foundation with clear next steps." The contract carries no summary sentence, and the report shows nothing the contract doesn't carry. Capture `*-20` | #38, with #59 | Placeholder; visual work proceeds with layout |
| D-31 | Report: strengths and next steps | Insight text and turn citations ("Turn 2 reflected…"). Contract fields `strengths`, `next_steps` and their evidence turns. Capture `*-20`, `*-21` | #35 | Placeholder; visual work proceeds with layout |
| D-32 | Resistant report: motivational interviewing note | "Selected motivational interviewing principles; this is not an official MITI score." The rule is decided (SCO-6). The words are not. Capture `*-21` | `rubric/anchor-spec.v1.md` (from #21, now closed; status proposed) | Placeholder; visual work proceeds with layout |
| D-33 | Crisis report: safety banner and secondary average | "Safety requirement not demonstrated" leads (SCO-5). The sentence under it and the label "secondary developmental measure" are open. Contract `safety`, `overall.role` and the `average_is_secondary` limitation. Capture `*-22` | #37, with #38 | Placeholder; visual work proceeds with layout |
| D-34 | Report: disclaimer | "Developmental practice feedback, not a validated assessment." Required by SCO-8. The exact words come from the contract's `disclaimer` field | #38, with #59 | Placeholder; visual work proceeds with layout |
| D-35 | Report: unavailable scores (proposed addition) | The prototype has no screen for a report without numbers. Contract states `insufficient_evidence` (no overall; whether rated levels show is contract decision D-2), `narrative_only` (no numbers; how a crisis safety result shows is contract decision D-4) and `safety_not_demonstrated` with no average (contract decision D-3). Proposal: the same report layout, with the score hero replaced by a plain sentence that no overall score is available and why | #38, with #35 and #37 | Placeholder; visual work proceeds with layout |
| D-36 | Report: rubric provenance and limitations (proposed addition) | The prototype shows no limitations. Every v1 report carries `rubric_not_approved`, and fixtures carry `synthetic_example`. Proposal: a short "About this feedback" note under the disclaimer that lists each limitation in plain words. The codes are identifiers; #38, #41 and #42 own the words | #38, #42, with #59 | Placeholder; visual work proceeds with layout |
| D-37 | Failure screens: wording per reason | The prototype words only grading failure, conversation lost and conduct ended. The contract adds `speech`, `persona`, `timeout`, `connectivity` and `evidence_check`, and the actions `retry_grading`, `new_text_session` and `new_practice`. Each must say whether the conversation is safe and that no score was saved (REC-4) | #38, #44 | Placeholder; visual work proceeds with layout |
| D-38 | History: comparison and provenance | The prototype has no comparison between sessions. Contract decisions D-5 (keep versions on score records) and D-6 (different scenarios are not comparable) are open | #41, owner (D-5) | Placeholder; visual work proceeds with layout |

## (e) Other open wording

| Id | Where | Evidence | Decision owner | Status |
|---|---|---|---|---|
| D-39 | Voice session side panel, history, leave dialog | "Audio and conversation are temporary. Only scores are retained." "Review retained scores without transcripts…" "Only overall and category scores are kept." These match SDD v1.0 (RC-03, RC-04). The owner's transcript-storage decision (`docs/decisions/transcript-storage.md`) will change them when its SDD change note lands. Until then SDD v1.0 holds. The first-use notice about saved transcripts and any saved-transcript screen have no Issue | Owner (SDD change note); screens unowned — needs Issue | Open. Build the SDD v1.0 words for now |
| D-40 | Grading in progress: body text | Capture `*-18` says "Your complete conversation is being reviewed against the six fixed categories. No score is shown until a complete report is ready." The app says "Your conversation is being reviewed against the six fixed categories. This can take a minute or two. Keep this page open." No score is still shown before the report (SES-7) | Owner | Decided 2026-12-19 (#228): the app's wording stands |

## (f) Approved differences and links from the fidelity audit (#60)

The #60 audit compared every reference capture with the built app (`specs/60-figma-fidelity/matrix.md`,
findings F-1 to F-12 in `specs/60-figma-fidelity/verification.md`). These differences are approved,
or owned by another Issue. Do not "fix" them back to the prototype.

| Id | Where | Evidence | Decision owner | Status |
|---|---|---|---|---|
| D-41 | Grading failed: no "Retry grading" (F-5) | The prototype offers "Retry grading". The session service claims the session before grading, so a second end can't regrade, and the card offers "Start a new practice" instead. Capture `*-19` | #68 (R7) | Accepted, UX review 2026-12-14 |
| D-42 | Failed report with `retry_grading` (F-6) | "Try again" would open the pending view with no request behind it. No service sends `retry_grading` in the MVP, so the state can't be reached | #38 follow-up, if a regrade route is ever added | Accepted for the MVP (unreachable), UX review 2026-12-14 |
| D-43 | Conduct ended: "Return to scenarios" (F-9) | The button is the teal primary, not the prototype's rose. The danger tone is kept for destructive actions, such as Delete account. Capture `*-16` | Owner, 2026-12-14 | Approved difference |
| D-44 | Session header (F-11) | The header shows the client's avatar and name, the timer and an outlined End session, where the prototype shows the brand, a centred timer and a quiet red link. Captures `*-08` to `*-11`, `*-17` | #43, #58; owner, 2026-12-14 | Approved difference |
| D-45 | Library client names (F-12) | The client names follow the scenario configs (routine intake is Jordan), so they are swapped against the prototype. Capture `*-03` | #27; owner, 2026-12-14 | Approved difference |
| D-46 | Text session turn labels (F-10) | Turns are counted per exchange ("You · turn 1", "Jordan · turn 1"), where the prototype counts messages. Capture `*-17` | #216 | Resolved by #216 (2026-12-19): the report now counts turns the same way, so the count per exchange stands |
| D-47 | Grading screen in the live flow (F-1) | After End session the session screen stays, with "Ending session…", until the report arrives. The grading screen shows only for a delivered `pending` report. Capture `*-18` | #228 | Resolved by #228 (2026-12-19): the grading screen shows from End session until the report arrives |
| D-48 | Educational boundary | The boundary shows only on sign-in (as a footer) and in the report. The prototype also has a "What this is not" card and repeats the boundary on other screens. ETH-1 asks for it on the welcome screen and in reports, and both have it. Captures `*-01`, `*-20` | #30 (ETH-1), #164 | Resolved by #30 (2026-12-19), which closed with evidence for both places. What remains is a layout difference |
| D-49 | Crisis screens | Crisis preparation before and after the opt-in and the crisis report are switched off in the MVP (CD-6). Captures `*-05`, `*-06`, `*-22` | #34 (CD-6) | Linked, approved difference for the MVP |

Fixed in #60: the Preview notice wording (F-2, owner wording, 2026-12-14), the Account layout with no
identity (F-4, owner, 2026-12-14), the web header and the mobile tab icons (F-3), Export as the leave
dialog's primary action (F-7) and the centred session recovery cards (F-8).
