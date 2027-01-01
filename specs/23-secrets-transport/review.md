# Review: #23 secrets and transport

Reviewers on afdc2e3: policy-reviewer, security-reviewer (audit), qa-tester. No Critical or High.

| # | Source | Severity | Finding | Disposition |
|---|---|---|---|---|
| 1 | Policy | Blocking | The static test required secret version `latest`; #104 asks for pinned versions | Fixed: any `secret_key_ref` version passes |
| 2 | Security | Medium | `gcloud api-keys create` may print the new key | Fixed: Terraform makes the replacement key |
| 3 | Security | Medium | The Terraform state step could plan to destroy the live key | Fixed: two keys side by side, with a "0 to destroy" stop condition |
| 4 | Security, policy | Low | "Terraform holds no secret value" ignored state; `.key_string` unchecked | Fixed: reworded, and `.key_string` is refused |
| 5 | Security | Low | Quoted and colon map keys bypassed the inline-key check | Fixed, with positive controls |
| 6 | Security, QA | Low | A 403 from a private service does not prove plain HTTP is refused | Fixed: 403 counts only for private services and the limit is stated. No credential is sent in the clear to test further. Callers' addresses are HTTPS-only |
| 7 | Security | Low | The copy script's default key id goes stale after a rotation | Fixed: `--key-id` is required |
| 8 | Security, policy | Low | Runbook: version choice, same-day label, pinned traffic, plan drift, plan variables | Fixed |
| 9 | Security | Low | CI scans its own export, not the build the owner deploys by hand | Fixed: the live-demo runbook runs the check on that build first |
| 10 | Security | Low | The log test's comment claimed httpcore coverage | Fixed: comment corrected, levels asserted |
| 11 | QA | Low | UTF-16 strings and `assets/node_modules` were not scanned | Fixed |
| 12 | QA | Low | gitleaks can stop partway through history and exit 0 | Fixed: the wrapper fails on a logged error |
| 13 | QA | Low | Uppercase `HTTP://` and `.tf.json` files missed by the static test | Fixed |
| 14 | Policy | Note | The private session and grading services were not probed | Fixed: both added |
| 15 | Security | Low | The copy script does not check the key's API restrictions | Accepted: Terraform sets them, and the id is limited to this key and its numbered replacements |
| 17 | Security recheck | Low | Runbook: `undelete` output, proof the new key is in use, in-place plan changes, restoring traffic; live-demo deployed even when the key check failed | Fixed |
| 18 | Security recheck | Low | The partial-scan failure had no committed test | Fixed: `test_run_gitleaks.py` |
| 16 | Security, QA | Low | Split, reversed or encoded keys, and Deepgram's plain hex, pass the scan | Accepted: documented in the script; the host, SDK and variable rules cover Deepgram |
