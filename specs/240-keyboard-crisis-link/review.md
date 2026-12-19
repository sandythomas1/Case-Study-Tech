# Review: #240 keyboard access to the 988 link

Reviewer: qa-tester, PASS on 3 of 3 criteria. No blocking finding is open. Evidence is in `verification.md`.

| Finding | Severity | Disposition |
|---|---|---|
| The palette guard read `#240` in two source comments as a hex colour | Suite failure | Fixed: comments reworded |
| The `HeaderTabs` test could not fail, because React Native Web stops the click before it reached the listener | Medium | Fixed: the listener now runs in the capture phase. Deleting `preventDefault` makes the test fail; restoring it makes it pass |
| The demo run had overwritten a screenshot with its caption bar | Low | Fixed: screenshot retaken |
| The browser's focus outline sits 1 px further out, because the link is now an `<a>` | Low | Accepted: the same outline, and changing it would mean overriding the browser's own focus style |

Not sent: policy-reviewer and security-reviewer. The diff changes no wording, data, access, logging, dependency or
contract. The one outbound link existed before, and it now sends less (`noreferrer`).
