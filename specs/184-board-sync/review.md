# Review: 184-board-sync (#184)

Reviewers: policy-reviewer (ESCALATE), security-reviewer (audit: FINDINGS, none blocking). Lead consolidated, 2026-12-10.

| # | Severity | Finding | Source | Disposition |
|---|---|---|---|---|
| 1 | Owner decision | A partial PR that says `Refs #n` would move its Issue to Done in Dev early (PR #194 → #38, dry run on the real board). The drafted §4 `Part of #n` line also needs CLAUDE.md "Git and PRs" changed so both rule sources agree. | policy (blocking), Lead | **Parked** (DECISION NEEDED 1). Code is the same under options A and C. |
| 2 | Owner decision | Fine-grained tokens cannot reach a user-owned Project, so #184's "fine-grained token limited to Projects" cannot be met as written. Changing the requirement resets Human Review to Pending. | policy (blocking), Lead | **Parked** (DECISION NEEDED 2). Code is token-agnostic. |
| 3 | LOW | The repository secret is readable by any Write holder (by pushing a workflow); auditor `secrets-outside-env`. Only the owner and sandytdev hold Write today. | security | **Accepted**, as #184 specifies a repository secret. Revisit when a third account gets Write: switch to `push` on dev + a `board-sync` environment limited to dev. |
| 4 | LOW | Workflow comment called the token fine-grained, contradicting §6. | security, policy | Fixed. |
| 5 | LOW | Raw tracebacks: a huge `Refs #` number (int limit) and null Project nodes. | security | Fixed: numbers capped at 6 digits, nodes read with `.get()`, a last-resort handler reports through `redact()`. Tests added. |
| 6 | LOW | Quadratic regex on unclosed fences or HTML comments. | security | Fixed: linear line-based stripping. Test: 13k fences + 16k comment openers parse in well under a second. |
| 7 | INFO | urllib follows redirects with the Authorization header. | security | Fixed: the client refuses redirects (test). |
| 8 | INFO | Dry-run step could put the token in shell history. | security | Fixed: docs read it without echo and unset it after. |
| 9 | Non-blocking | Move succeeds, comment fails → a re-run skips the Issue, so its §3 comment is never posted. | policy | Fixed: the error says to post it by hand; §6 says the same. Test added. |
| 10 | Non-blocking | §6 claimed sandytdev reaches no other Project (unverified). | policy | Fixed: the owner confirms that before creating the token. |
| 11 | Note | `pull-requests: read` from #184 dropped (body and SHA come from the event payload); `contents: read` added for checkout. | policy | Accepted as least privilege; called out in the PR. |

Open blocking findings: none in the code. The feature waits on decisions 1 and 2.
