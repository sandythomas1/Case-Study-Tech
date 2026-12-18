# Spec: #23 keep secrets server-side and enforce encrypted transport

Issue: https://github.com/sandythomas1/Case-Study-Tech/issues/23 (source of truth for scope). Satisfies RC-06, DD-09.

## What earlier Issues already deliver
| Requirement | Already in place |
|---|---|
| HTTPS only in the app | `auth/transport.ts` refuses a non-HTTPS API address outside a local dev build (`tests/transport.test.ts`) |
| Credentials only in Secret Manager | `infra/accounts` and `infra/session-grading` use `secret_key_ref` |
| Scan of repo and bundles in CI | gitleaks over history, tree and `dist/`; `check_client_vendor_free.py` (#51, #20) |
| Content-free logs | #39, #63 |

## Gaps this closes
- R1. The bundle scan must catch a key compiled into an Android or iOS bundle. The pinned gitleaks does not:
  Hermes packs strings end to end and the gitleaks Google-key rule needs a delimiter after the key.
- R2. A static test keeps the gateway HTTPS-only, every gateway and Terraform URL HTTPS, every key-like
  server setting on Secret Manager (any version; #104 will pin them), and every secret version and key value
  out of the Terraform configuration. Terraform state still holds the identity key (#104).
- R3. The live check script proves plain HTTP is redirected on the gateway and the web app, and refused
  without a credential on the three private services.
- R4. A runbook rotates each provider key with no client release; the identity-key script accepts a
  replacement key's id.
- R5. A test proves the server's API key and the Google and refresh tokens reach no log on a provider
  refusal or a network failure.
- R6. A gitleaks scan that could not read everything fails instead of passing.

## Acceptance criteria (from the Issue)
- AC1. Plain HTTP requests are rejected or redirected.
- AC2. The secret scan of the client bundle and repo passes and runs automatically.
- AC3. Rotating a provider key requires no client release.

## Non-goals
IAM tightening, pinned secret versions and sign-in nonces (#104). Deploy identity and image scanning (#120).
A Content-Security-Policy (#104, S17). Any `.github/` change: the new checks run inside existing CI steps.
A live rotation: it changes the deployed environment, so it is the owner's.
