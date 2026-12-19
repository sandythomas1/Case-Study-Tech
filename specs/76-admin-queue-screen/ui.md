# UI: #76 admin access-request queue screen

User: the project owner acting as admin (POLICY §1), on web first. No figure exists, so the screen uses only
the #58 primitives and tokens (Page styles, PageHeader, Button, Banner/Notice, StatusText/AlertText,
`palette`, `spacing`, `radii`, `layout`). No new library. Tags: **[D: source]** derived, **[OWNER]** owner call.
Visible text is fixed client copy plus the row's email and name, which are rendered as plain `Text` only (R9).

## 1. Route and entry point
- Route `app/admin/access-requests.tsx`, a root `Stack.Screen` in its own `Stack.Protected guard={signedIn}`.
  It must not sit in `(student)` (needs approval) or behind the `access` guard (needs no approval). It renders
  for any signed-in account, so a non-admin's direct visit shows the not-available state (AC1). Signed out:
  the existing redirect to Sign in. [D: `_layout.tsx` guards; E1, README "admin needs no access record"]
- Admin is known only from a list call that answers 200 (`state=pending&limit=1`, body discarded). The
  answer is kept in memory with the signed-in account, never stored, and is cleared on sign-out, on an
  account change, and on any 403 `not_authorized`. [D: Lead decision; R1, R7, R9]
- Entry, shown only after that 200: a section headed **Admin** (h2) with a link **Review access requests**
  (link role, trailing chevron, same look as `BackLink`). One shared component, placed in two spots:
  - Account tab, above Sign out / Delete account (approved admin).
  - The access screen, above "Your account" (admin with no approved record, any access state except
    Checking). This is how an unapproved admin reaches the queue. [OWNER O1]
- Page, once the server has answered an admin call with 200 in this sign-in: eyebrow none; h1 **Access
  requests**; intro "Approve new students or change who has access."; document title
  `Access requests · CaseStudy Tech`. Before that, see "First load" in §4. [D: POLICY §2 term "Access
  request"; `documentTitle`]
- A **Back** link at the top goes back if there is history, otherwise to the home route (library or
  access screen). On web it is a real link to that home route, so Enter works. The root stack has no header or tab bar, so native needs it. [D: report W13 "Back"]

## 2. Layout
Order: Back, h1 + intro, filter group, Refresh, message slot, list, Load more.
- **Filters**: a group labelled "Show requests" with four toggle buttons, **Pending** (default), **Approved**,
  **Denied**, **All**. The current one is exposed (`aria-pressed` on web, `selected` on native) and drawn
  with the HeaderTabs current style (sage, tealDark, bold, plus an underline so colour is not the only
  cue). 44 px minimum height. Wraps onto two lines on narrow screens. [D: Issue; `Navigation.tsx` tokens]
  Changing the filter loads page 1 of that filter, clears the message slot, keeps focus on the pressed
  filter, and announces the count.
- **Refresh**: a secondary Button beside the filters (under them when narrow). It reloads page 1 of the
  current filter. [D: the Issue's conflict string tells the admin to "Refresh", so the control must exist]
- **Wide (web ≥ 1040 px)**: a table (web roles table / row / columnheader / cell) with a visible header row:
  **Google email**, **Name**, **Requested**, **Status**, **Actions**. Email first because it is verified
  and names can look alike. Long emails wrap at any character. [D: README "For #76"; ACC-5 "Google email"]
- The 1040 px limit is this list's own: below it five columns are too cramped, and an ordinary email breaks
  mid-word in the confirmation. A very long email may still take two lines. The filters and Refresh keep
  the app's 700 px layout.
- **Narrow (web < 1040, every phone)**: one card per request in a list named "Access requests", with no
  heading above it. The email is the card's h2 (so
  screen readers can jump request to request), and every other value keeps its column header as a
  visible label: "Name  Maria L." / "Requested  Dec 18, 2026, 2:05 PM" / "Status  Pending", then the
  action buttons, which wrap. This is how "tables keep headers on narrow screens" is met. [D: R8; `layoutModeFor`]
- **Request time**: `requested_at` in the device's locale and time zone, `dateStyle: 'medium'`,
  `timeStyle: 'short'` (e.g. "Dec 18, 2026, 2:05 PM"). An unreadable time shows "Time not available".
  Decision time is not shown (not in R2).
- **Status**: the word **Pending**, **Approved** or **Denied** in a pill using existing pairs
  (amber/amberInk, sage/tealDark, rose/red). The word carries the meaning, not the colour. A revoked
  account shows **Denied**, because POLICY §2 says "A revoked account is denied". An empty name shows
  "No name on the account" in muted text.
- **Actions per state**: Pending → **Approve** (primary), **Deny** (quiet). Approved → **Revoke** (quiet).
  Denied → **Approve again** (secondary). Each button's accessible name is "<label>, <email>" (starts with
  the visible label, WCAG 2.5.3). [D: Issue; `Button.accessibilityLabel`]
- **Paging**: 25 per page. When `next_cursor` is set, a secondary **Load more requests** button follows
  the list (busy "Loading more requests…"). New rows are appended, focus moves to the first new row's
  email, and "N more requests shown." is announced. A failed Load more keeps the rows, shows an alert
  under the list, and keeps the button. Any filter change, Refresh or reload drops the cursor.

## 3. Actions, row state and inline confirmation
- **Approve / Approve again** send at once (no confirmation; the Issue asks for none).
- **Deny / Revoke** swap that row's action buttons for an inline confirmation group: `role="group"`,
  labelled by its question, described by the consequence (`aria-describedby`), focusable from code, and
  focused when it opens. Contents, in order: the question (bold), which names the account by email; the
  label **Name** with the display name as plain wrapping text, alone on its line because it is untrusted;
  the consequence as a separate block; the danger confirm button, then a quiet **Cancel**. **Cancel** (and Escape on web)
  closes it and returns focus to the Deny or Revoke button that opened it. Only one confirmation is open
  at a time; opening another closes the first. [D: R3, R8; `Dialog` button order and tones]
- **Row busy** (R5): from the press until the answer arrives, only that row's buttons are disabled. The
  pressed or confirm button shows its busy label with `aria-busy`. Other rows, filters, Refresh and Load
  more stay usable. A second press cannot send twice.
- **Success**: the row stays where it is, showing its new status, actions and version until the next
  load. It does not vanish from the Pending view, so focus has a place to land and the admin can undo a
  mistake. Focus moves to the row's status (focusable from code), because the pressed button is gone and
  focusing the new action could repeat by accident. The message slot shows a polite Notice (tick).
  [D: R5; AccessScreen "focus goes back on the same screen" pattern]
- **Conflict** (409 `version_conflict` or `invalid_transition`): an alert in the message slot with the
  fixed string, then page 1 of the current filter reloads. Focus moves to the message.
- **Uncertain** (network error, timeout, any 5xx, or a 200 the app cannot read): an alert that claims
  neither outcome. The list reloads, and the app never resends. Focus moves to the message. The alert
  tells the admin to look under All, so it stays through filter changes and Refresh. It goes only when a
  later decision on that account gets a definite answer, or when the page closes. A message for another
  account shows beside it. Every other message is replaced by the next one and cleared by a filter
  change or Refresh. If the reload
  fails too, both the alert and the load error stay. [D: R4, #73 review finding 6]
- **Target being deleted** (409 `account_deletion_pending`) and **not found** (404): alerts, then a reload.
- **Admin's own deletion pending** (403 `account_deletion_pending`) or 401: hand off to the existing session
  end; Sign in shows its existing messages. [D: `session.ts` `endsSession`]
- **Not admin now** (403 `not_authorized` on any call, R7): rows are cleared at once, any confirmation
  closes, the admin entry disappears, the page shows the not-available state, and focus moves to its h1.

## 4. Page states
- **First load** (until the server has answered an admin call with 200 in this sign-in): only Back, the h1
  and the status or error, in the access screen's words (`accessCopy`), so nothing names the admin page.
  Waiting: h1 **Checking your access** and the status "Checking your access…". Failed: h1 **We couldn't
  check your access**, its error Banner and **Try again** (busy "Checking…"). The document title follows
  the h1. Arriving through the Admin link skips this, because that link's own check was the 200.
- **Loading** (filter change, Refresh, reload, or opening from the Admin link): spinner (hidden from assistive tech) plus
  StatusText. Rows are cleared during a reload so nothing stale stays visible. [D: HistoryScreen]
- **Load failed** (503, network, unexpected): error Banner plus **Try again** (busy label, focus stays on it
  after a failed retry, and the Banner re-announces via `key`). [D: HistoryScreen error pattern]
- **Not available** (non-admin direct visit, or admin lost): the h1 changes to the not-available title,
  the body text, and the Back link. Nothing else renders. [D: access copy "program administrator"]
- **Empty**: Pending or All with no rows → "No access requests to review."; Approved or Denied with no rows
  → "No requests match this filter." The client cannot tell whether other filters have rows without extra
  calls, so the filter decides. Shown as plain text, not as an alert. [D: Issue strings]

## 5. Accessibility checklist (WCAG 2.2 AA)
- One h1. "Admin" is an h2 on the entry screens. Narrow card emails are h2, directly under the h1.
- Keyboard-only path: Back → filters → Refresh → message → each row (email … actions) → Load more. Every
  control has a visible `focusStyles.ring` and a size of at least 44 px (filters) or 48 px (buttons).
- Focus moves: on entry, to the h1, once (it keeps focus while its words change, and no background
  load takes focus); on filter change, stays on the filter; when a
  confirmation opens, to its group; on Cancel, back to the opener.
- A button that waits for an answer is unavailable meanwhile, and a web browser then drops its focus, so
  every one has a target when the answer arrives:
  - Refresh: back to Refresh, whether the list loaded or not (web only; iOS and Android keep their place).
  - Try again: back to Try again if it failed, otherwise to the h1.
  - Load more: to the first new row's email; back to the button if it failed (web only).
  - A decision: to the row's status on success (or to the message if the row has left the list), and to
    the message on a conflict, an uncertain outcome, not found, being deleted or rejected (400).
  - Losing admin, from any of them: to the h1. A sign-in that ended goes to Sign in, like every screen.
  - On web, focus moves only if the reader is still on the pressed control or on nothing. If they have
    moved on, it stays where they are.
- The focus ring shows only on the control that has focus, never on an unavailable one.
- The list is a table from 1040 px on web, and cards below that and on every phone.
- Live regions: counts and success are polite (StatusText / Notice). Conflict, uncertain, not found,
  being deleted and load failures are alerts (AlertText / Banner). One message slot means one
  announcement per event.
- Counts and the not-available title after the first answer are also spoken on web, through a polite live
  region, because `announceForAccessibility` does nothing there.
- Labels: the filter group has a name and its current item is exposed; action buttons name the account;
  confirmation groups are labelled by their question; the table has column headers.
- Colour is never the only cue (status words, underlined current filter). Only token pairs already
  checked by the palette tests are used.
- No motion beyond the existing spinner. Text scales: cells and buttons wrap, with no fixed heights.

## 6. Copy (`apps/student/src/admin/copy.ts`)
| Key | String |
|---|---|
| entry.heading | Admin |
| entry.link | Review access requests |
| title | Access requests |
| intro | Approve new students or change who has access. |
| back | Back |
| filters.label | Show requests |
| filters.pending / approved / denied / all | Pending / Approved / Denied / All (Issue, verbatim) |
| refresh / refreshBusy | Refresh / Refreshing… |
| columns.email / name / requested / status / actions | Google email / Name / Requested / Status / Actions |
| noName | No name on the account |
| noTime | Time not available |
| state.pending / approved / denied | Pending / Approved / Denied |
| actions.approve / deny / revoke / approveAgain | Approve / Deny / Revoke / Approve again (Issue, verbatim) |
| actions.busyApprove / busyDeny / busyRevoke | Approving… / Denying… / Revoking… |
| actionName(label, email) | `${label}, ${email}` |
| confirmDeny.question(email) | Deny access for ${email}? |
| confirmDeny.body | This account won't be able to practice or ask for access again. You can still approve it later. |
| confirmDeny.confirm | Deny access |
| confirmRevoke.question(email) | Revoke access for ${email}? |
| confirmRevoke.body | This account loses access right away, even during a practice session. Its saved scores are kept. You can approve it again later. |
| confirmRevoke.confirm | Revoke access |
| cancel | Cancel |
| done.approve(email) | Access approved for ${email}. |
| done.deny(email) | Request denied for ${email}. |
| done.revoke(email) | Access revoked for ${email}. |
| done.approveAgain(email) | Access approved again for ${email}. |
| conflict | This request changed. Refresh to see its current status. (Issue, verbatim) |
| uncertain.title(email) | We couldn't confirm whether your decision for ${email} was saved. |
| uncertain.body | Look for this account under All and check its status before you decide again. |
| notFound(email) | The request from ${email} no longer exists. The account may have been deleted. |
| beingDeleted(email) | ${email} is being deleted, so its access can't be changed. |
| rejected(email) | We couldn't save that decision for ${email}. Nothing was changed. Refresh, then try again. (a 400) |
| loading | Loading access requests… |
| loadError.title / body | We couldn't load access requests. / Please try again. If it keeps happening, check your internet connection. |
| loadError.action / busy | Try again / Loading access requests… |
| shown(n, more) | One request shown. / ${n} requests shown. + " More are available." when more |
| moreShown(n) | One more request shown. / ${n} more requests shown. |
| loadMore / loadMoreBusy | Load more requests / Loading more requests… |
| loadMoreError | We couldn't load more requests. Try again. |
| emptyQueue | No access requests to review. (Issue, verbatim) |
| emptyFilter | No requests match this filter. (Issue, verbatim) |
| notAvailable.title | This page isn't available |
| notAvailable.body | Access requests can only be reviewed by the program administrator. |
| notAvailable.lost | Your account can no longer review access requests, so the list was closed. |

Copy sources: the revoke and deny bodies follow ACC-6 (a denied account can't re-request; it can be
re-approved), ACC-7 (a revoke applies on the next request) and ACC-8 (scores kept). The load and error
lines follow `history/copy.ts`. "program administrator" follows `access/copy.ts`.

## OWNER decisions
- **O1. Where the admin entry lives.** (a, recommended) An "Admin" section with **Review access
  requests** on the Account tab and the access screen: one component that works whether or not the admin
  has an approved record, and the tab bar is unchanged (PRs #230–#232 touch the shared layouts).
  (b) A fourth **Access requests** tab for an approved admin, plus the access-screen link: easier to
  find, but two different entry points and a tab-layout change.
