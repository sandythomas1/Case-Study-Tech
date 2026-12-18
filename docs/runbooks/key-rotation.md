# Rotate a provider key

No provider key is in the student app (RC-06), so rotating one never needs an app release. Each key
lives in Secret Manager, and Cloud Run reads the `latest` version when an instance starts. Rotation is
always the same four steps: make the new key, add it as a new secret version, start new instances,
then retire the old key.

Only the owner runs these commands. They change the development project
`casestudy-tech-dev-2e03d0`. Never paste a key into a command line, an Issue, a PR or a log.

| Secret | Read by | Setting |
|---|---|---|
| `accounts-identity-api-key` | accounts service, account-deletion job | `CST_IDENTITY_API_KEY` |
| `session-state-signing-key` | session service | `CST_STATE_SIGNING_KEY` |
| `deepgram-api-key` | session service, only when Deepgram is switched on | `CST_DEEPGRAM_API_KEY` |

Gemini and Google speech use the services' own identities, so they have no key to rotate.

**Not yet rehearsed:** the identity-key steps below have not been run against the live project. The
static checks in `infra/transport-secrets.test.mjs` prove where each key is read from, not the
rotation itself.

## Identity Platform key

1. Create a replacement key with the same two API restrictions. Use the next free number, because
   Google keeps a deleted key's id reserved for 30 days.

   ```powershell
   gcloud.cmd services api-keys create --key-id=accounts-identity-2 --display-name="Accounts server Identity Platform exchange only" --api-target=service=identitytoolkit.googleapis.com --api-target=service=securetoken.googleapis.com --project=casestudy-tech-dev-2e03d0 --format="value(name)"
   ```

2. Copy it into Secret Manager as a new version. The value stays in memory and is never printed.

   ```powershell
   python infra/accounts/bootstrap_identity_secret.py --key-id=accounts-identity-2
   ```

3. Start new accounts instances. The deletion job reads the new version on its next hourly run.

   ```powershell
   gcloud.cmd run services update accounts --update-labels=key-rotation=YYYYMMDD --region=us-central1 --project=casestudy-tech-dev-2e03d0
   ```

4. Check it before you retire anything: `python infra/accounts/check_gateway.py` passes, a test
   account can sign in on the web app that is already deployed, and the deletion job's next run
   succeeds.
5. Point Terraform at the new key in a reviewed change: set `name` on `google_apikeys_key.identity` to
   the new id, and move the state to it with `terraform state rm` and `terraform import`. Skipping
   this makes the next plan recreate or replace a key.
6. Disable the old secret version, then delete the old key.

**To go back** before step 6, run step 2 with the old key's id, then repeat step 3. Don't disable the
new secret version instead: `latest` still points at the newest version even when it is disabled, and
new instances would fail to start.

## Session signing key

Follow "Signing key" in [the session and grading runbook](session-grading-deploy.md#rollback).
Sessions in progress end on the lost-content path, so pick a quiet time.

## Deepgram key

Create the new key in the Deepgram console and add it as a new version of `deepgram-api-key` through
the Secret Manager page in the Cloud console. If Deepgram is switched on, roll a session revision as
the signing-key steps do. Then delete the old key in the Deepgram console.
