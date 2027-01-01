# Review: #76 admin access-request queue screen

Reviewers: security, policy, UX and language, QA. Two fix rounds. No Critical or High finding from
security at any point. Browser evidence is in `verification.md`.

## Blocking findings, all fixed

| Found by | Finding | Fix |
|---|---|---|
| Policy, QA | The admin title, filters and Refresh showed before the server's first answer | Only neutral "Checking your access" words show until the first 200 |
| QA | Back ignored Enter on web (WCAG 2.1.1) | Back is a real link with an address |
| QA | Focus did not reach the heading on arrival | The heading takes focus once |
| UX | The Revoke text said access ends "the next time they use the app" | It now says access ends right away, even during a session, as the session service behaves |
| UX | Pressing All, as the uncertain alert instructs, erased the alert | It stays until that account gets a definite answer |
| UX, security | A display name could read as part of the app's own sentence | The name is on its own labelled line |
| UX | Two messages claimed a reload that might have failed | The claim is gone |
| QA | Enter on Refresh lost focus and left the focus ring drawn | Focus returns after each action; the shared `Button` draws no ring while unavailable |

## Other findings fixed

- Admin calls are limited to the two exact admin addresses, so a path such as `/v1/admin/../scores` cannot skip the approval check.
- A list answer sent before a later refusal can no longer restore admin.
- Long names wrap. The table starts at 1040 px and cards show below that.

## Accepted

| Finding | Why |
|---|---|
| Approve sends on one press | The Issue asks for confirmation only on Deny and Revoke, and an approval can be revoked |
| The admin check downloads one pending request for the admin | Avoiding it needs a change to the #73 contract |
| `admin_access_refused` is now logged for ordinary students | The app asks the server who the admin is. The log can't serve as a probing alert |
| Alt+click on Back may reload the app and end the sign-in | Only the admin's own click can cause it, and nothing is exposed |
| Very long emails take two lines in a confirmation | The whole address stays readable |

## Follow-ups filed

- #240: the 988 link in the report has the same Enter fault on web.
- The same lost focus on other screens is filed as #241.
