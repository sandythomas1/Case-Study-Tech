# 075 Access-state screens: UI design

Sources: Issue #75, `spec.md`, POLICY ACC-4 to ACC-9 and §2 Terms (the only glossary: "access request",
pending, approved, denied), #58 `components.md`, the Account screen and `auth/session.ts` messages.
The Figma reference has no access screens; these follow Welcome (row 01, 02) and Account (row 27, 28).

## Flow

Sign-in, restore or refresh → **Checking** → one of **Request access** (missing), **Waiting for approval**
(pending), **Access not granted** (denied), **Couldn't check** (error) or the student tabs (approved only).
Request access → (sent) → Waiting for approval. Waiting → approved → Library; → denied → Access not granted.
Approved + a protected request answered `access_not_approved` / `access_denied` → re-read access → that
state's screen with the "Your access has changed." notice. Sign out → Sign in. Delete → Sign in with the
existing "We received your request to delete your account…" notice.

## Shared layout (every state)

- One route (proposed `/access`), no HeaderTabs or tab bar (protected areas don't exist yet).
- Top to bottom: `Brand` → `PageHeader` (size `page`; title is the state's h1, `intro` is its body) →
  at most one `Notice` or `Banner` → the state's actions → **Your account** section (an h2 "Your account",
  then `Button` "Sign out" tone `quiet`, then `Button` "Delete account" tone `danger`).
- The account section and its `Dialog` sit outside the per-state content so a state change never closes an
  open dialog or moves the student's place in it. If approval arrives while the dialog is open, mount the
  tabs only after it closes.
- Delete reuses the Account screen's dialog word for word (extract it, don't copy it): title "Delete your
  account?", body "Your account and saved scores will be permanently deleted within 30 days. This can't be
  undone. You'll be signed out right away.", confirm "Delete my account" (busy "Requesting deletion…"),
  "Cancel", failure "We couldn't confirm your deletion request. Check your connection and try again."
  inside the dialog. Focus returns to "Delete account" on cancel.
- Don't use `PageFrame`/`PreviewScreen` around `PageHeader`: PageFrame draws its own brand and heading,
  which would give two h1s. Use a thin shell (safe area + scroll + `content` width) with `Brand` + `PageHeader`.
- Web document title per state: "<h1> · <product name>".
- Never shown to students: "missing", "pending", "denied", "approved" as status labels, HTTP codes,
  `access_*` codes, "token", "profile". No email or timeline promises (#74 doesn't exist).

## States

| State | h1 (`PageHeader` title) | Intro | Actions (above Your account) |
|---|---|---|---|
| Checking | Checking your access | none. `ActivityIndicator` (decorative, hidden from AT) beside a polite status "Checking your access…" | none |
| Request access | Request access | Your account needs to be approved before you can start practicing. | `Button` primary "Request access" (busy "Sending request…", `announceLabel`) |
| Waiting | Waiting for approval | Your request is waiting for approval. You can close the app and come back later. | `Button` secondary "Check again" (busy "Checking…", `announceLabel`), owner decision P1 |
| Not granted | Access not granted | This account doesn't have access to practice sessions. If you think this is a mistake, ask your instructor. | none. No request action of any kind |
| Couldn't check | We couldn't check your access | none. `Banner` tone `error`, title "Please try again.", body "If it keeps happening, check your internet connection." | `Button` primary "Try again" (busy "Checking…", `announceLabel`) |

Notices that can appear (one at a time, in the slot under the header):

| When | Component | Text | Announced |
|---|---|---|---|
| Right after a request is accepted (`POST` returns pending) | `Notice` standard | "Your request is saved." | polite, once |
| After "Check again" finds no change | `Notice` standard | "Still waiting for approval." | polite, once per press |
| Arriving from a revoke while approved | `Notice` standard | "Your access has changed." | polite, once |
| Request didn't go through (see Request access) | `Banner` error | "We couldn't send your request." + "Check your connection and try again." | alert |
| "Check again" failed | `Banner` error | "We couldn't check right now." + "Try again in a moment." | alert |

"Your request is saved." shows only in the visit where the request was sent. Later visits show the plain
Waiting screen; its intro already says the request is waiting.

## Behaviour per state

**Checking.** Shown until `GET /v1/access` answers. It must end: after a bounded wait it becomes
Couldn't check, never approved. Account actions are present (same layout as every state, so nothing jumps).

**Request access.** One button, no fields. While sending, the button is busy; account actions stay usable.
- `pending` → Waiting with "Your request is saved."; focus to the Waiting h1.
- `denied` / `approved` → that state (approved mounts the tabs).
- `profile_unusable` (Lead, threat-model C12.2): stay on Request access, `Banner` error (alert) "We couldn't
  send your request." + "This account can't be used to request access. Sign out and try a different Google
  account, or ask your instructor." (owner decision 2026-11-30: "Both (Recommended)"). "Request access" is hidden
  (not disabled) for this sign-in, and focus goes to the h1; Sign out and Delete account stay. No retry.
- Failure (network, 503): re-read `GET /v1/access` first. If it says pending, go to Waiting with "Your
  request is saved." (the request did land). Only if the state is still missing (or unreadable) show the
  "We couldn't send your request." alert; focus stays on "Request access", which is usable again.

**Waiting.** The bounded poll is invisible: no spinner, no text change, no announcement unless the state
changes. A failed poll keeps the Waiting screen (pending is already fail-closed) and says nothing.
- → approved: polite announcement "Your access is approved." then the Library; focus to its h1.
- → denied: Access not granted; focus to its h1 (state change, so polite, not an alert).
- On return to the app (foreground; on web, the tab becoming visible): re-read silently while the current
  screen stays; switch only if the state changed. Cold launch goes through Checking.
- P1 (owner decision 2026-11-30: "Add 'Check again' (Recommended)"): "Check again" lets a student whose
  poll has ended re-check without restarting, which matters on web where a tab left open never "returns".
  It sends `GET /v1/access` only, never the request.

**Access not granted.** Covers both a denied request and a revoked account (POLICY: a revoked account is
denied). Only Sign out and Delete account. Don't mention that deleting the account allows a new request
(POLICY §10 accepted risk; not advertised). Contact line per owner decision 2026-11-30 ("'Ask your instructor' line (Recommended)"): the intro ends
"If you think this is a mistake, ask your instructor." No named contact, no email address.

**Couldn't check.** "Try again" keeps this screen with the button busy (no flash back to Checking).
Success → the resulting state, focus to its h1. Failure → the alert is re-announced (re-key the Banner),
focus stays on "Try again". Never falls back to approved. Also re-checks on return to the app.
`profile_unusable` does not land here (Lead, per threat-model C12.2): see Request access; `account_deletion_pending`
and 401 keep today's Sign in messages ("This account is being deleted…", "Your sign-in expired…").

**Revoke while signed in.** The first `access_not_approved` / `access_denied` on a protected request
unmounts the tabs (closing any open dialog), re-reads access and shows that state with "Your access has
changed." Focus to the h1. The failed request is not retried, so there's no error loop.

**Sign out / switch account.** Existing sign-out → Sign in, no notice. The next account starts at Checking;
nothing from the previous account's screen or notices carries over.

## Focus and announcements

- Every screen change moves focus to the new h1 (D-15). Exceptions: a failed retry or failed request keeps
  focus on the button the student pressed.
- Polite: Checking status, all `Notice`s, "Your access is approved.", state-to-state changes.
  Alert: the two error banners and the Couldn't check banner. Couldn't check: focus lands on the h1, then the
  alert renders. QA to confirm on VoiceOver and TalkBack that the h1 and alert are both read, not cut off.
- Busy labels ("Sending request…", "Checking…", "Requesting deletion…") are read via `announceLabel`.

## Accessibility checklist

- [ ] One h1 per screen (`PageHeader`); "Your account" is h2; `Brand` is plain text.
- [ ] Keyboard and screen-reader order matches visual order: h1 → intro → notice → state action →
      Your account → Sign out → Delete account. Focus ring visible on every control.
- [ ] State is carried by the h1 text and notice titles; colour and icons are decorative only.
- [ ] Colours come from `palette` pairs already in `contrastPairs` (ink/muted on ivory, sage and rose
      banners, button tones). Add a pair for anything new.
- [ ] Controls meet the `layout` minimum sizes (42/44/48 px). Text keeps system font scaling; long copy wraps.
- [ ] No motion other than the system activity indicator; stack animation stays `none`.
- [ ] Dialog: focus to Cancel on open, trapped, Esc / Android back closes, focus returns (#24).
- [ ] Screenshots: mocked responses, synthetic accounts, all five states plus "saved" and revoke notices.

## Not settled here

- Product name: the running app says "Case-Study-Tech" (PageFrame, ETH-1 text); `Brand` and Figma say
  "CaseStudy Tech". Use whatever string the rest of the app shows at merge; the copy above avoids the name.
- R8: add rows for these states to `screen-state-matrix.md` (implementer).
