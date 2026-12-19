# Screen and state matrix

Each row is one screen, state or dialog from the pinned prototype (see [README.md](README.md)). Row
numbers match the capture numbers in [captures/INDEX.md](captures/INDEX.md).

How to read the columns:

- **Prototype id** is the name the prototype uses: a `Screen`, a `ReviewState`, or a dialog.
  `FlowTarget` names are mapped [below](#flow-targets).
- **Route** comes from the navigation table in `apps/student/README.md`. "new:" marks a proposed
  path that does not exist yet. The owner Issue decides it.
- **Owner** is the Issue that builds the screen or state. #58 styles every screen with shared
  presentation, #24 owns the accessible primitives, and #60 verifies fidelity. Those three are not
  repeated on each row.
- **Controls** lists every button and link on the screen and where it goes in the prototype.
  "Clears" means the state closes and the same screen stays. Corrections to these destinations are
  in [discrepancies.md](discrepancies.md) and are noted here with their D number.

## Shared navigation

| Control | Platform | Destination | Notes |
|---|---|---|---|
| Brand mark "CaseStudy Tech" | Web header | Library | |
| Library, History, Account tabs | Web header | `/library`, `/history`, `/account` | The active tab has a sage pill |
| Library, History, Account tabs | iOS and Android bottom bar | Same as web | Icon above label. Android bar is 76 px on `#F2F5F1`; iOS is 78 px on white |
| Top bar title | iOS | Always "CaseStudy Tech" | |
| Top bar title | Android | Screen name: Library, History, Account, the scenario type, or Feedback | |
| Back arrow | iOS and Android top bar | Preparation → Library. Report → leave dialog (row 24) | Shown only on Preparation and Report |
| "Demo student" with initials | Web header | None | Prototype-only demo account. Not built |
| Any tab or the brand while the report is open | All | Opens the leave dialog (row 24), not the tab | Leaving the report always asks first (REP-2) |

Navigation is hidden on Welcome, the voice check, both sessions, grading, export and the deletion
screen. Owner: #17 built the route tree (closed). #58 owns the web and native navigation
presentation.

## Matrix

| # | Prototype id | Screen or state | SDD figure | US | Route | Owner | Platform differences | Controls → destination |
|---|---|---|---|---|---|---|---|---|
| 01 | `Screen welcome` | Welcome with Google sign-in | Fig. 3 | US-01 | `/` | #25 (closed). #30 owns the "What this is not" boundary card | Web: two columns with artwork. Mobile: stacked, no navigation | "Continue with Google" → Library (row 03). In the app, Welcome leads to Sign in (`/sign-in`) first (D-21) |
| 02 | `ReviewState signin-failed` | Sign-in failure | Fig. 3 (named in §6.3) | US-01 | `/sign-in` | #25 (closed) | Same on all | "Try again" → clears and stays on sign-in. "Continue with Google" stays available |
| 03 | `Screen library` | Scenario library: three fixed scenarios | Fig. 3, Fig. 10 (iOS) | US-02 | `/library` | #28 | Heading is "Choose a practice" on iOS and "What would you like to practice?" on web and Android. Web: three cards in a row. Mobile: stacked cards | "View scenario" on each card → Preparation for that scenario (row 04). The crisis opt-in resets each time |
| 04 | `Screen prep` (routine) | Preparation | Fig. 4 | US-02, US-03 | `/library/preparation` | #29 | Web: "Back to library" link at top. Mobile: top-bar back arrow, and the start buttons stick to the bottom | "Back to library" or back arrow → Library. Voice or Text format choice (decorative in the prototype, D-8). "Start voice practice" → Voice check (row 08). "Start in text" → Text session (row 17) |
| 05 | `Screen prep` (crisis, opt-in unchecked) | Crisis preparation before opt-in | Fig. 4 | US-02 | `/library/preparation` | #29 | As row 04 | Opt-in checkbox → row 06. Both start buttons are disabled until it is ticked (SES-2). Back → Library |
| 06 | `Screen prep` (crisis, opted in) | Crisis preparation after opt-in | Fig. 4 | US-02 | `/library/preparation` | #29 | As row 04 | Unticking the box disables both starts again. "Start voice practice" → row 08. "Start in text" → row 17 |
| 07 | `ReviewState offline` | Preparation while offline | §6.1 text (no figure) | US-03 | `/library/preparation` | #29 | Same on all | "Retry connection" → clears when the device is back online. Both start buttons stay disabled while offline (SES-3). Back → Library |
| 08 | `Screen voice-check` | Voice check: connection and microphone | Fig. 2 node, §6.1 | US-03 | `/library/session`, a step before the conversation. #43 may give it its own route (new: `/library/session/voice-check`) | #43 | No navigation on any platform | "Begin session" → Voice session (row 10). "Use text instead" → Text session (row 17) |
| 09 | `ReviewState mic-denied` | Microphone denied | §6.3 US-03 row (Figs. 4–5) | US-03 | Same as row 08 | #43 | Same on all | "Continue in text" → Text session (row 17). "Retry microphone permission" → clears and stays on the voice check. Voice never starts after a denial (SES-6) |
| 10 | `Screen voice` (client speaking) | Voice session | Fig. 5, Fig. 10 (iOS) | US-03, US-04 | `/library/session` | #43 | Web: avatar left, session info right. Mobile: stacked, timer under the status pill | Session header "End session" → Grading (row 18). "Mute microphone" / "Unmute microphone" toggles. "Use text instead" → Text session, same conversation. "End session" button → Grading |
| 11 | `Screen voice` (listening) | Voice session, listening | Fig. 5 | US-03, US-04 | `/library/session` | #43 | As row 10 | As row 10. The pill switches every 3.5 s in the prototype (D-16) |
| 12 | `ReviewState voice-interrupted` | Voice dropped, conversation intact | Fig. 9 | US-05 | `/library/session` | #44 | Same on all | "Retry voice" → clears, back to the voice session. "Continue in text" → Text session with every turn kept (REC-1). The header "End session" stays live (D-5) |
| 13 | `ReviewState conversation-lost` | Conversation lost, unscored | Fig. 9 | US-05 | `/library/session` | #44 | Same on all | "Start a new text session" → row 14, a fresh conversation (REC-2). The header "End session" stays live and would grade a lost attempt (D-5) |
| 14 | `Screen text` (fresh) | New text session after a lost conversation | Fig. 9 (follow-on) | US-05 | `/library/session` | #44 for the notice, #32 for the screen | As row 17 | Note: "This is a new conversation. The incomplete attempt was not scored." Controls as row 17 |
| 15 | `ReviewState conduct-warning` | Conduct warning banner | §6.3 US-06 (not drawn in Fig. 9) | US-06 | `/library/session` | #33 | Same on all | Banner only. The session continues with the row 10 controls. A second offence ends it (row 16, SAF-2) |
| 16 | `ReviewState conduct-ended` | Session ended for conduct, unscored | Fig. 9 | US-06 | `/library/session` | #33 | Same on all | "Return to scenarios" → Library. The header "End session" stays live (D-5) |
| 17 | `Screen text` | Text session | Fig. 5 | US-03, US-04 | `/library/session` | #32 | Web: chat card with the timer in the header. Mobile: full-width chat, the header timer moves into the client row | "Send" (named "Send message") adds the turn. "End session" → Grading (row 18). The time-limit end is not shown in the prototype (see [missing states](#states-the-prototype-does-not-show)) |
| 18 | `Screen grading` | Grading in progress | Fig. 2 node, §6.1 | US-04, US-07 | `/library/session` while the session ends (#228), and `/library/report`, contract state `pending` | #228 and #38 show it. #35 grades | No navigation on any platform | No controls. Moves to the report after 2.1 s in the prototype. No partial score appears (SES-7) |
| 19 | `ReviewState grading-failed` | Grading failed, nothing saved | Fig. 9 | US-05, US-07 | `/library/report`, contract state `failed` | #38 shows it. #35 raises it | Same on all | "Retry grading" → Grading (row 18), only while the conversation is still in memory (REC-3). "Start a new practice" → Library |
| 20 | `Screen feedback` (routine) | Standard report | Fig. 6 | US-07, US-08 | `/library/report`, contract state `scored` | #38 | Web: score hero, radar beside the category list, two insight cards side by side. Mobile: stacked, smaller score ring, Android title "Feedback" | "Export report to device" → Export (row 23). "Leave report" → leave dialog (row 24). Back arrow and any tab → leave dialog |
| 21 | `Screen feedback` (resistant) | Standard report with the motivational interviewing note | Fig. 6 | US-07 | `/library/report` | #38. The proposed `rubric/anchor-spec.v1.md` owns the note's wording (SCO-6) | As row 20 | As row 20 |
| 22 | `Screen feedback` (crisis) | Crisis report with the safety outcome first | Fig. 7, Fig. 10 (Android) | US-07 | `/library/report`, contract state `safety_not_demonstrated` | #38. #37 decides the override. #34 owns the crisis resources | As row 20. The safety banner leads on every platform | "988 Suicide & Crisis Lifeline" link → external. Export and Leave as row 20 |
| 23 | `Screen export` | Export | Fig. 6, Fig. 8 (§6.3 US-08 row) | US-08 | No route. An action on `/library/report` that builds the PDF on the device (PA-6) | #42 | Web: "Report ready to download" card with "Done". iOS: share sheet titled "Share" with "Cancel". Android: "Share with" with "Close". Mobile uses the system share sheet in the app (D-20) | "Done", "Cancel" or "Close" → back to the report (row 20). "Save to Files", "Messages", "Mail" do nothing in the prototype |
| 24 | `Dialog LeaveDialog` | Leave-report confirmation | Fig. 8 | US-08 | Dialog over `/library/report` | #42 | Same on all, centered | Close (X), Esc or "Keep reading" → closes, report stays. "Export report" → Export (row 23). "Leave and view scores" → Score history (row 25) |
| 25 | `Screen history` | Score history with sessions | Fig. 8 | US-09 | `/history` | #41. #40 writes the records | Same layout, stacked on mobile | Each session row opens or closes its category scores (newest is open first). "Browse scenarios" on the empty card → Library. The empty card should not show here (D-2) |
| 26 | `ReviewState empty-history` | Score history, no sessions | Fig. 8 (§6.3 US-09 row) | US-09 | `/history` | #41 | Same on all | "Browse scenarios" → Library |
| 27 | `Screen account` | Account | Fig. 2 (§6.1 Account path) | US-01 (sign-out) | `/account` | #25 for sign-out, #46 for deletion (both closed) | Same on all | "Sign out" → Welcome (`/`). In the app, Sign in (`/sign-in`). "Delete account" → delete dialog (row 28) |
| 28 | `Dialog DeleteDialog` | Delete account confirmation | §6.1 (no figure) | none (RC-04, DAT-3) | Dialog over `/account` | #46 (closed) | Same on all | "Request deletion" → Deletion requested (row 29). "Cancel" → closes. No Esc or focus trap in the prototype (D-14) |
| 29 | `Screen deletion` | Deletion requested | §6.1 (no figure) | none (DAT-3) | Shown on `/sign-in` after the request, per `apps/student/README.md` | #46 (closed) | No navigation | "Return to welcome" → Welcome |
| 30 | `Screen flow` | Experience flow | Fig. 2 | All | None. Prototype-only reviewer tool | Not built | Same content, stacked on mobile | Each node opens its screen (see [Flow targets](#flow-targets)). "Close flow" → Library |

Prototype tools that are never built: the platform toggle, the reviewer panel and its "Experience
flow" link, the footer, and the "Prototype: …" captions.

## Recovery branches

SDD §6.1 names four recovery branches. Each one says whether the conversation is safe and whether a
score was saved (REC-4).

| Branch | Starts from | Row | Conversation | Score | Next step | Owner |
|---|---|---|---|---|---|---|
| Voice dropped, conversation intact | Voice session | 12 | Safe, in memory | Not yet. The session continues | "Retry voice", or "Continue in text" with every turn kept (REC-1) | #44 |
| Conversation lost | Voice session | 13 → 14 | Gone | None, no history entry | "Start a new text session" from the beginning (REC-2) | #44 |
| Ended for conduct | Voice or text session | 15 → 16 | Ended | None | "Return to scenarios" → Library (SAF-1, SAF-2) | #33 |
| Grading failed | Grading | 19 | In memory if retry is offered | None saved | "Retry grading" or "Start a new practice" (REC-3) | #38, #35 |
| Microphone denied | Voice check | 09 | Not started | None | "Continue in text" or retry the permission (SES-6) | #43 |
| Offline | Preparation | 07 | Not started | None | Retry the connection. Both starts stay disabled (SES-3) | #29 |

The flow page labels "Conversation lost" as "Unscored · back to library", but the screen offers
"Start a new text session". The screen follows REC-2 and wins (D-10).

## Flow targets

The prototype's `FlowTarget` names are the nodes on the flow page (Fig. 2). Each one opens a row.

| `FlowTarget` | Flow node | Opens row |
|---|---|---|
| `welcome` | Welcome | 01 |
| `signin` | Google sign-in | 01 (the app's `/sign-in` screen) |
| `library` | Library | 03 |
| `crisis-prep` | Preparation, crisis opt-in branch | 05 |
| `voice-check` | Voice check | 08 |
| `voice` | Voice or Text; "Voice session" choice | 10 |
| `text` | "Text session" choice | 17 |
| `grading` | End / time limit; Grading | 18 |
| `feedback` | Feedback | 20 |
| `export` | Export or Leave; "Export report" choice | 23 |
| `leave` | "Leave report" choice | 24 |
| `history` | Score history | 25 |
| `new-practice` | New practice | 03 |
| `voice-interrupted` | Recovery: Voice interrupted | 12 |
| `conversation-lost` | Recovery: Conversation lost | 13 |
| `conduct-ended` | Recovery: Conduct ended | 16 |
| `grading-failed` | Recovery: Grading failed | 19 |
| `signin-failed`, `offline`, `mic-denied`, `conduct-warning`, `empty-history` | Reviewer panel only | 02, 07, 09, 15, 26 |

## User story coverage

| US | Pass needs | Rows | Figures | Routes | Owners | Not shown in the prototype |
|---|---|---|---|---|---|---|
| US-01 Sign in with Google | Google is the only sign-in. Protected screens need it. Sign-out works | 01, 02, 27 | 3 | `/`, `/sign-in`, `/account` | #25 (closed), #30 | The separate Sign in screen, and the access states (`/access`, #75) |
| US-02 Select and review a scenario | Three scenarios. Preparation shows the objective, format, time limit and notice. Crisis needs an explicit opt-in | 03, 04, 05, 06 | 3, 4 | `/library`, `/library/preparation` | #28, #29 | None |
| US-03 Choose voice or text | Either mode starts online. Text needs no microphone. No start after a denial or while offline | 04, 07, 08, 09, 10, 17 | 4, 5 | `/library/preparation`, `/library/session` | #29, #43, #32 | A working format choice (D-8) |
| US-04 Complete or end a session | The student can end it. It ends at the time limit | 10, 11, 17, 18 | 5 | `/library/session` | #32, #43 | The time-limit end and timer warnings |
| US-05 Recover from a technical failure | Continue in text if the conversation is intact. Otherwise end unscored and offer a fresh text session | 12, 13, 14, 19 | 9 | `/library/session`, `/library/report` | #44, #38 | Failure reasons other than grading (persona, speech, timeout, connectivity, evidence check) |
| US-06 Apply conduct safeguards | One warning, then the session ends with no score | 15, 16 | 9 | `/library/session` | #33 | None |
| US-07 Receive developmental feedback | Overall score, six 1–5 ratings, turn-cited strengths and next steps. Crisis safety override | 18, 20, 21, 22 | 6, 7 | `/library/report` | #38, #35, #37, #34 | Contract states `insufficient_evidence` and `narrative_only`; level labels; rubric provenance (D-27 to D-38) |
| US-08 Export a feedback report | Local export that matches the displayed report. Leave asks first | 20, 23, 24 | 6, 8 | `/library/report` | #42 | A real PDF and the system share sheet |
| US-09 View score history | Own overall and category scores only. Empty state | 25, 26 | 8 | `/history` | #41, #40 | The crisis safety result shown before the numbers (REP-4, D-4) |

## Access states

A signed-in student sees `/access` until the service says their access is approved (#75). Only
approved opens Library and the other student screens. Any other state, or a deep link to a student
screen, shows `/access` and calls nothing protected; the only other call asks whether the account is the
admin (see [Admin access requests](#admin-access-requests)). Every state has the "Your account" section with
Sign out and Delete account (the same confirmation as Account). The layout is `Brand` plus `PageHeader`,
nearest to rows 01 and 02. Copy and focus rules are in `specs/075-access-state-screens/ui.md`.

| State | Heading (h1) | When | Action | Announced as |
|---|---|---|---|---|
| Checking | Checking your access | After sign-in or launch, until the service answers | None | Polite status "Checking your access…" |
| Request access | Request access | The account has never asked | Request access, which sends one request per press | Heading |
| Waiting | Waiting for approval | The request is waiting for the admin | Check again, which only reads access | Heading |
| Access not granted | Access not granted | The admin denied or revoked access | None. The intro says to ask their instructor (owner decision 2026-11-30) | Heading |
| Couldn't check | We couldn't check your access | The check failed or the answer couldn't be read. Never treated as approved | Try again, which only reads access | Heading, then an alert. A failed Try again reads the alert again and keeps focus on the button |

Notices on `/access`. They appear on Request access, Waiting and Access not granted, never on
Checking or Couldn't check.

| Notice | When | Tone |
|---|---|---|
| Your request is saved. | Request access succeeded | Polite, with the success tick |
| Still waiting for approval. | Check again found no change | Polite, neutral (no tick) |
| Your access has changed. | Access was taken away from an approved student: a student screen was refused (one re-check runs, however many were refused), or a re-check on returning to the app found it | Polite, neutral (no tick) |
| We couldn't send your request. | The request failed and access did not change. Focus stays on Request access | Alert |
| We couldn't send your request. This account can't be used to request access. Sign out and try a different Google account, or ask your instructor. | This account can't be used to ask. Request access is hidden for this sign-in and focus moves to the heading | Alert |
| We couldn't check right now. | Check again failed while waiting | Alert |

When Waiting turns into approved (Check again, coming back to the app, or the timed re-check), the app
says "Your access is approved." and opens Library with focus on its heading. If the delete confirmation
is open at that moment, Library opens after it closes.

## Admin access requests

Built in #76 from the #58 primitives. The prototype has no screen for it, so there is no capture or
figure. Layout, copy and focus rules are in `specs/76-admin-queue-screen/ui.md`. The route is
`/admin/access-requests`. It needs a sign-in but no approved access, and the server (#73) decides who
the admin is.

| State | Heading (h1) | When | Controls |
|---|---|---|---|
| Admin section | Admin (an h2 on Account and `/access`) | Only after the server says this account is the admin. Never on Checking | "Review access requests" → Access requests |
| First load | Checking your access, or We couldn't check your access | Until the server first says this account is the admin. Nothing names the admin page. Skipped when arriving through the Admin section | Back. Try again after a failed check |
| List | Access requests | The server said this account is the admin. Web from 1040 px shows a table; narrower screens show labelled cards | Back. Filters Pending (default), Approved, Denied, All. Refresh. Load more requests. Per request: Approve and Deny, Revoke, or Approve again |
| Confirmation | Access requests | Deny or Revoke was pressed. It opens in place of that request's buttons | "Deny access" or "Revoke access" sends the decision. Cancel (or Esc on web) → closes, focus returns to the button |
| Request changed, or outcome not confirmed | Access requests | The request changed first, or the answer never arrived. The list reloads and nothing is sent again. An unconfirmed outcome stays on screen until that account's decision is answered | As List |
| Empty | Access requests | No requests for the filter | As List, without requests |
| Couldn't load | Access requests | The list failed to load after the first answer | Try again |
| Not available | This page isn't available | Anyone who is not the admin opens the page, or the admin loses that role. All requests are cleared | Back |

## States the prototype does not show

These states are required by policy or the report contract, but the pinned prototype has no screen
for them. Build them from the policy and the Issue, using the nearest row's layout.

| State | Required by | Nearest row | Route | Owner |
|---|---|---|---|---|
| Access checking, request access, waiting, not granted, error | PA-12, ACC-4 to ACC-7 | 01, 02 | `/access` (see Access states below) | #75, with #72 for the guard |
| Admin access-request queue | RC-02, RC-11, ACC-6, ACC-7 | none | `/admin/access-requests` (see Admin access requests above) | #76, with #73 for the decisions |
| Separate Sign in screen | `apps/student/README.md` (Welcome leads to Sign in) | 01 | `/sign-in` | #25 (closed) |
| Deletion request failed (message stays in the dialog) | `apps/student/README.md`, #46 | 28 | Dialog over `/account` | #46 (closed) |
| Session ended at the time limit | SES-5, US-04 | 17, 10 | `/library/session` | #32 (text), #43 (voice) |
| Timer warnings | #32 and #45 ask for them to be announced | 17, 10 | `/library/session` | #32, #43, with #24 for the timer primitive |
| Crisis disclosure during the session, with the session continuing | SES-8 | 17, 10 | `/library/session` | #34 |
| Report `insufficient_evidence`: no overall, some categories not rated | Contract §3, SCO-3 | 20 | `/library/report` | #38 (placeholder) |
| Report `narrative_only`: strengths and next steps, no numbers | Contract §3, #47 | 20 | `/library/report` | #38 (placeholder) |
| Report `safety_not_demonstrated` without an average | Contract §3, contract decision D-3 | 22 | `/library/report` | #38, #37 |
| Report `failed` for persona, speech, timeout, connectivity or evidence-check reasons | Contract §6, REC-4 | 19 | `/library/report` or `/library/session` | #38 for the report screen, #44 for speech |
| History entry for a crisis attempt, safety result first | REP-4 | 25 | `/history` | #41 |
| First-use notice that transcripts are saved, and any saved-transcript screen | DAT-1 amendment, `docs/decisions/transcript-storage.md` | none | none yet | unowned — needs Issue |
