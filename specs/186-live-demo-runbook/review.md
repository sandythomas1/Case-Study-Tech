# Review: Live-demo runbook (#186)

Reviewers: security-reviewer (audit). No blocking findings.

| # | Severity | Finding | Disposition |
|---|---|---|---|
| S1 | LOW | On Windows, `shutil.which` checks the current folder before PATH, so a planted `gcloud.cmd` in the repo root would run with the owner's login | Fixed. `trusted_executable` accepts only an absolute path outside the current folder. Two tests. |
| S2 | LOW | `http.client.HTTPException` (a malformed reply) would crash the run and skip the remaining checks | Fixed. It counts as no answer. Test with a local server sending a garbage status line. |
| S3 | LOW | The runbook steered the demo account away from 2-Step Verification, and the account stays approved indefinitely | Fixed. The runbook requires a unique password and 2SV by passkey or authenticator app, and says to deny the account when the demo series ends. |
| S4 | LOW | The Firestore-console approval step didn't say "off camera" (the console shows other accounts' names and emails) | Fixed in §2 step 3. |
| S5 | LOW | Terminal hygiene for step 8 on camera | Fixed in §6. |
| S6 | — | The `ValueError` from `headers_for` isn't caught | Accepted. It fires only for a misconfigured check (a programming error), and failing loudly is correct. It contains no token. |

Confirmed by the audit: the token never reaches output, argv, the environment or another host;
redirects aren't followed (two controls); no response body is read; no generation endpoint is called.
