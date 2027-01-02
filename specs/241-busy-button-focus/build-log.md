# Build log · 241-busy-button-focus

- Owner, 2027-01-01 (/build loop, picking the next work): "3 small app bugs (Recommended)" = #241, #253, #255.
- Gates: Ready, no blockers, no open decision. Cost and approval: not applicable.
- Branch `feature/241-busy-button-focus` from `origin/dev` a155c05, moved to 3d0d5c2 after #231 merged.

## Reproduced first (Chromium, `dev` a155c05, `PROBE=1`)

| Case in the Issue | Where focus went | Real? |
|---|---|---|
| Export on the report, success and failure | the page | Yes |
| Export in the leave dialog, success and failure | the page | Yes |
| Deletion request that fails | the page | Yes |
| Score history, Try again fails | the page | Yes |
| Sign in after the session expires | the page | Yes |
| Library, access and start retries (not listed) | the button | Already handled by each screen |

## Decisions

- **Shared fix in `Button`**, not one fix per screen. A browser only drops focus from a button that is
  `disabled`, so on the web a working button is no longer `disabled`: it carries `aria-disabled` and ignores
  presses. Every present and future button gets it. The per-screen option would have needed the same code in
  five more places, and the next screen could forget it.
- `aria-disabled` is set on the element by hand, because React Native Web turns an `aria-disabled` prop into
  a real `disabled` attribute. Tests check both states and the change between them.
- The code that put focus back on the button in the library, preparation, access and admin screens is
  removed. It is no longer needed, and in the first three it also pulled a reader back who had moved on.
- Where the button goes away, those three screens still move focus to the heading, but now only if the
  reader is still there (QA finding D1; older than this change).
- Enter held down presses a button once. The button now keeps its focus, so the key's repeats would have
  resent a failing request until the key came up (QA finding D2; new in the first version of this change).
- A button that is disabled is still out of reach, as before, even if it is also busy (Send while a message
  is on its way).
- Sign in takes focus through the existing arrival flag when a signed-in session ends, for any reason.
  The web only: on iOS and Android the system moves the screen reader to the new screen.
- Changed behavior for the admin: approving a request and then pressing Refresh now leaves focus on Refresh
  when the decision arrives. Before, the browser had dropped focus, so the code could not tell that the
  reader had moved on.

## Dispatches

- qa-tester (verify). Routing: "did removing the refocus code from four screens lose a case that the Issue
  does not list, such as an emptied library or a blocked access request?"
- No policy-reviewer, security-reviewer or UX dispatch: no wording, layout, service, contract, data or access
  rule changes.
- pr-reviewer before the merge (mandatory).

## QA result (on d5cb636)

Both criteria passed in 57 scenarios compared with the build from before this change. Two defects, both
fixed with tests that failed first (D1, D2 above). After the fixes, QA's own scenarios were run again on the
new build: 41 passed and 8 failed. None of the 8 is a regression. Two expect the wrong words, and the other
six give the same result on the old build. Two of those became Issues: #274 (two quick presses can start two
sessions) and #275 (focus on the page after opening a section, signing in again or leaving the report).
