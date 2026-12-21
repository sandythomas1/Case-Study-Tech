# Review: 120-deploy-hardening (PR 1: infra + Dockerfiles)

| # | Reviewer | Severity | Finding | Disposition |
|---|---|---|---|---|
| 1 | security (threat model) | HIGH | If the project refuses `run.allowedBinaryAuthorizationPolicies`, `cst-deploy` can turn Binary Authorization off. | **Accepted by owner** ("Accept, with alerts"): apply order, constraint read-back, bypass-flag ban test, 3 log alerts emailed to the owner. |
| 2 | security (threat model) | HIGH | The allow-list checks where an image is stored, not who built it, so a writer can roll its own image. | **Accepted by owner** ("Accept + follow-up Issue"); AC2 reworded; follow-up is #260. |
| 3 | security (threat model) | MEDIUM ×6 | Breakglass; gateway backend identity; reused tag; Trivy `id-token` scope; partial apply; allow-list glob scope. | Fixed in PR 1: breakglass ban and alert, gateway alert, literal allow-list, preflight. **PR 2** (`.github/`): scanning the reused digest, and Trivy in a job without `id-token`. |
| 4 | policy | ESCALATE | Alert email channel and cost not chosen by the owner (DAT-5). | **Resolved**: owner chose "Email from Cloud Monitoring (Recommended)"; recorded on #120 with cost and DAT-5 reasoning. |
| 5 | policy | Non-blocking ×5 | Stale spec and Issue body; AC5 pushed over a live tag; no Token Creator removal step; ARCHITECTURE omitted `hello`; spec R1 wording. | **Fixed.** |
| 6 | security (audit) | MEDIUM ×3, LOW ×6 | AC5 probe; AC2 identity test run as the owner; gateway alert missing `backendConfig`; `create_before_destroy`; step 0 scope; org-policy billing project; wording. | **Fixed**; re-check CLEAR. |

Accepted residuals: R4 (a service can move between the named runtime accounts); #260; alert
request paths unproven until runbook step 6; whether a no-Organization project accepts the
constraints, proven at the owner's apply; the AC5 probe tag stays permanently on an image the
repository already holds.

## PR 2 (`.github/`: Dependabot `docker`, Trivy scan)

| # | Reviewer | Severity | Finding | Disposition |
|---|---|---|---|---|
| 7 | policy | ESCALATE ×2 | How strict the gate is; approval of the artifact handoff. | **Owner decided**: "Block the whole deploy (Recommended)", "Approve both actions (Recommended)"; recorded on #120. |
| 8 | policy | BLOCKING (suspected) | Trivy telemetry and version check vs DAT-5. | **Fixed**: `--disable-telemetry --skip-version-check` on every call (confirmed in 0.77.0 `--help`), locked by test; egress record corrected. |
| 9 | policy | Non-blocking ×3 | upload-artifact record; cost on the Issue; 30-day cap not enforced. | **Fixed**: records updated; cost posted on #120; cap tested. |
| 10 | security | LOW ×5 | Reuse scan after auth sees credentials; cosign; download-artifact residual; line endings; runbook. | **Fixed**: offline mode with credential variables removed; cosign Verified OK; residual recorded; LF; runbook rows. Re-check CLEAR. |

Residual: the post-auth reuse scan can still read the credential file by its path (pinned binary, sha256 plus cosign). It is accepted.
