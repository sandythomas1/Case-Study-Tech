# Rotate a provider key

No provider key is in the student app (RC-06), so rotating one never needs an app release. Each key
lives in Secret Manager, and Cloud Run reads it when an instance starts. Every service asks for a
**numbered** version, written in Terraform (#104), so adding a version changes nothing until that number
changes. Rotation always has the same order: make the new key, add it as a new secret version, change
the number in a reviewed PR, apply it, confirm the serving revision names the new number, and only then
retire the old key.

**Never disable a version while a serving revision still names it.** New instances could not start, and
the services scale to zero, so the next request would fail.

Only the owner runs these commands. They change the development project
`casestudy-tech-dev-2e03d0`. Never paste a key into a command line, an Issue, a PR or a log.

| Secret | Read by | Setting |
|---|---|---|
| `accounts-identity-api-key` | accounts service | `CST_IDENTITY_API_KEY` |
| `session-state-signing-key` | session service | `CST_STATE_SIGNING_KEY` |
| `deepgram-api-key` | session service, only when Deepgram is switched on | `CST_DEEPGRAM_API_KEY` |

Gemini and Google speech use the services' own identities, so they have no key to rotate.

**Not yet rehearsed:** the identity-key steps below have not been run against the live project.
`infra/transport-secrets.test.mjs` and `scripts/ci/check_client_vendor_free.py` prove where each key
is read from and that the app holds none. They don't prove the rotation itself. Stop at the first
step whose result differs from what is written here.

## Identity Platform key

Both keys exist side by side until the new one is proven. Terraform makes the new key, because
`gcloud services api-keys create` writes its whole response to the terminal and may show the key.

1. **Add the new key.** In a reviewed change to `infra/accounts/main.tf`, copy the
   `google_apikeys_key.identity` block to a second block named `identity_2`, with
   `name = "accounts-identity-2"` and the same two API restrictions. Use the next unused number:
   Google keeps a deleted key for 30 days, so assume its id stays taken. Leave the old block alone.
2. **Plan and apply it** with the live values, as in
   [the accounts README](../../infra/accounts/README.md). Always pass the live `image`, `admin_uid` and
   `session_service_url`. A plan without `admin_uid` clears the admin, and every admin call is then
   refused. The plan must say **1 to add, 0 to change, 0 to destroy**. The one change you may accept is
   the removal of an old `key-rotation` label. If it changes, destroys or replaces anything else, stop.
   The new key's value is stored in the private Terraform state, as the old one's is (#104).
3. **Copy it into Secret Manager.** The value stays in memory and is never printed.

   ```powershell
   python infra/accounts/bootstrap_identity_secret.py --key-id=accounts-identity-2
   ```

4. **Point the accounts service at it.** List the versions and note the new number. In a reviewed PR,
   change `version` in the `CST_IDENTITY_API_KEY` block of `infra/accounts/main.tf` to that number, then
   plan and apply as in step 2. The plan must say **0 to add, 1 to change, 0 to destroy**, and the one
   change must be that number. Applying it starts a new revision.

   ```powershell
   gcloud.cmd secrets versions list accounts-identity-api-key --project=casestudy-tech-dev-2e03d0
   ```
5. **Check it before you retire anything.** All four must hold:
   - The new key is the one in use: the newest revision names the new version number. The other checks
     also pass on the old key, so don't skip this one. This prints only that entry: the secret's name and number.

     ```powershell
     $revision = gcloud.cmd run services describe accounts --region=us-central1 --project=casestudy-tech-dev-2e03d0 --format="value(status.latestReadyRevisionName)"
     $live = gcloud.cmd run revisions describe $revision --region=us-central1 --project=casestudy-tech-dev-2e03d0 --format=json | Out-String | ConvertFrom-Json
     $live.spec.containers[0].env | Where-Object name -eq "CST_IDENTITY_API_KEY" | ConvertTo-Json -Depth 5
     ```

   - The newest revision serves 100% of traffic. After a manual rollback, traffic stays on the older
     revision, which still uses the old key. The second command sends it back to the newest one.

     ```powershell
     gcloud.cmd run services describe accounts --region=us-central1 --project=casestudy-tech-dev-2e03d0 --format="yaml(status.latestReadyRevisionName,status.traffic)"
     gcloud.cmd run services update-traffic accounts --to-latest --region=us-central1 --project=casestudy-tech-dev-2e03d0
     ```

   - `python infra/accounts/check_gateway.py` passes.
   - A test account signs in on the web app that is **already deployed**. This is the proof that no
     client release was needed.
6. **Retire the old key** at least a day later. List the versions, then disable the older number by
   name. Never disable the one the serving revision names, and remember that a manual rollback to an
   older revision needs the older number: once it is disabled, that rollback no longer starts.

   ```powershell
   gcloud.cmd secrets versions list accounts-identity-api-key --project=casestudy-tech-dev-2e03d0
   gcloud.cmd secrets versions disable OLD_VERSION_NUMBER --secret=accounts-identity-api-key --project=casestudy-tech-dev-2e03d0
   ```

   Then remove the old `google_apikeys_key.identity` block in a reviewed change and point the
   `identity_key_name` output at the new one. The plan must say **0 to add, 1 to destroy**, and it must
   name `accounts-identity`, the old id.

**To go back** before step 6, do step 4 with the old number. After
step 6, first restore the old key from the deleted keys on the Cloud console's Credentials page, which
works for 30 days. Don't use `gcloud services api-keys undelete`: like `create`, it writes its whole
response to the terminal. Then run step 3 with the old id and step 4 with the number it gives, and bring the key back under
Terraform in a reviewed change.

## Session signing key

Follow "Signing key" in [the session and grading runbook](session-grading-deploy.md#rollback).
Sessions in progress end on the lost-content path, so pick a quiet time.

## Deepgram key

Create the new key in the Deepgram console and add it as a new version of `deepgram-api-key` through
the Secret Manager page in the Cloud console. Always change its number in `infra/session-grading/main.tf`
as the signing-key steps do, even while Deepgram is switched off, or switching it on later loads the old
key. If it is on, apply and confirm the serving revision names the new number. Then delete the old key in
the Deepgram console and disable the old secret version.
