# #20 speech bake-off: owner apply runbook (O2, O5, O6, O8)

Owner only. Agents never run these commands (POLICY AGT-6). Run them from the repository root in
Windows PowerShell 5.1, signed in to gcloud as a dev-project Owner. Quote every `-out=` and `-var=`
argument, because PowerShell 5.1 splits an unquoted `-name=value` at a dot
(`docs/runbooks/session-grading-deploy.md`, step 2).

Every command targets the development project `casestudy-tech-dev-2e03d0`. Terraform refuses
`speech_bench_enabled=true` in any other project.

## Before O2 (O1, console only)

- Scope the Deepgram key to usage, with an expiry and a balance cap.
- Create a billing budget alert for the dev project at 50%, 90% and 100%.
- Turn off setting 9 (STT data logging) and save a dated screenshot.
- Set the Speech-to-Text V2 quota in the console (IAM & Admin → Quotas, service
  `speech.googleapis.com`, location `us`). Terraform doesn't set it: google provider 7.46.2 has no
  quota-override resource, and the V2 metric names couldn't be confirmed from the repo.

## O2. Import the secret and add the speech APIs and role (both flags stay false)

O2 ran on 2026-12-03. If you rerun it after `docs/runbooks/session-grading-deploy.md` step 3a, use
the O5 form: the live `$session` image and `-var=inject_state_signing_key=true`.

1. Check the hand-created secret's metadata. This reads no secret value.

   ```powershell
   gcloud.cmd secrets describe deepgram-api-key --project=casestudy-tech-dev-2e03d0 --format="yaml(replication)"
   ```

   Expect `replication: automatic: {}`. If it shows `userManaged`, stop and tell the Lead: Terraform
   declares automatic replication, and a mismatch means a replacement.

2. Initialize and plan from the PR-A branch.

   ```powershell
   $env:GOOGLE_OAUTH_ACCESS_TOKEN = (gcloud.cmd auth print-access-token --project=casestudy-tech-dev-2e03d0 --quiet) -join ''
   terraform -chdir=infra/session-grading init -backend-config=bucket=casestudy-tech-dev-2e03d0-tfstate -backend-config=prefix=session-grading/development
   $hello = "us-docker.pkg.dev/cloudrun/container/hello@" + (gcloud.cmd artifacts docker images describe us-docker.pkg.dev/cloudrun/container/hello:latest --format="value(image_summary.digest)")
   terraform -chdir=infra/session-grading plan "-out=speech.tfplan" "-var=session_image=$hello" "-var=grading_image=$hello"
   ```

   The image variables only satisfy validation. Terraform ignores image changes, because the deploy
   workflow owns the running images.

3. Read the plan before applying. Expect:

   - `Plan: 1 to import, 5 to add, 2 to change, 0 to destroy.`
   - Import: `google_secret_manager_secret.deepgram_api_key`. Its only in-place change is
     `deletion_protection` false → true.
   - Add: `google_project_service.required["speech.googleapis.com"]`,
     `google_project_service.required["texttospeech.googleapis.com"]`,
     `google_project_iam_custom_role.speech_recognize` (one permission,
     `speech.recognizers.recognize`), `google_project_iam_member.speech_recognize` (`cst-session`),
     and `google_secret_manager_secret_iam_binding.deepgram_api_key` (`cst-session` only).
   - Change: the `session` Cloud Run service gets `CST_SPEECH_LOCATION=us`,
     `CST_SPEECH_STT_HOST=us-speech.googleapis.com` and
     `CST_SPEECH_TTS_HOST=us-texttospeech.googleapis.com`. There is no `CST_SPEECH_BENCH*` and no
     `CST_DEEPGRAM_API_KEY`, because both flags are false.
   - 0 to replace: no line says `must be replaced`, and nothing is destroyed. `prevent_destroy`
     would also stop a replacement with an error.

   Stop and tell the Lead if any of this differs.

4. Apply the saved plan.

   ```powershell
   terraform -chdir=infra/session-grading apply speech.tfplan
   ```

   If apply says `speech.recognizers.recognize` isn't supported in custom roles, stop and tell the
   Lead. Don't swap in a predefined `roles/speech*` role.

## O5. Turn on the bench routes and the Deepgram key (after O4 deploys PR-A)

Prerequisites (#171):
- #173 (gateway fix) and #171 are merged and promoted to `staging`.
- `docs/runbooks/session-grading-deploy.md` step 3a is done, so the session service runs the CI-built
  image and mounts the signing key.

From here on, every plan passes the live session image and `-var=inject_state_signing_key=true`. A
plan without the flag would remove the key, and the next revision would not start. Set `$session` and `$hello`
once per PowerShell window:

```powershell
$hello = "us-docker.pkg.dev/cloudrun/container/hello@" + (gcloud.cmd artifacts docker images describe us-docker.pkg.dev/cloudrun/container/hello:latest --format="value(image_summary.digest)")
$session = gcloud.cmd run services describe session --region=us-central1 --project=casestudy-tech-dev-2e03d0 --format="value(spec.template.spec.containers[0].image)"
```

The O4 `dev → staging` deploy renders the gateway with `--environment
infra/environments/development.json`. That file sets `"speechBench": true`, so the gateway already
routes `/v1/sessions/speech-bench/clips` and `/turns`. Until this apply, the session service answers
them with not-found.

```powershell
terraform -chdir=infra/session-grading plan "-out=bench-on.tfplan" "-var=session_image=$session" "-var=grading_image=$hello" "-var=inject_state_signing_key=true" "-var=speech_bench_enabled=true" "-var=inject_deepgram_api_key=true"
```

Expect `Plan: 0 to add, 1 to change, 0 to destroy.` The only change is the `session` service gaining
`CST_SPEECH_BENCH=enabled`, `CST_SPEECH_BENCH_PROVIDERS=["google","deepgram"]` and
`CST_DEEPGRAM_API_KEY` from secret `deepgram-api-key`, version `latest`. Then:

```powershell
terraform -chdir=infra/session-grading apply bench-on.tfplan
Push-Location services/session; uv run pytest -m live; Pop-Location
```

## O6. Publish the bench web build to a preview channel and allow its origin (L2)

1. Build the bench web export and deploy it to a preview channel with an expiry. Hosting serves
   `apps/student/dist/web` (`firebase.json`).

   ```powershell
   Push-Location apps/student; $env:EXPO_PUBLIC_SPEECH_BENCH = '1'; npm run export:web; Remove-Item Env:EXPO_PUBLIC_SPEECH_BENCH; Pop-Location
   python -I scripts/ci/check_client_vendor_free.py apps/student/dist/web
   firebase.cmd hosting:channel:deploy speech-bench --expires 7d --project casestudy-tech-dev-2e03d0
   ```

   The vendor check must print `No vendor host, SDK or public key variable`. Copy the exact
   channel URL that the deploy prints, for example
   `https://casestudy-tech-dev-2e03d0--speech-bench-<hash>.web.app`.

2. Add that exact origin, with no trailing slash, to the two default origins and apply.

   ```powershell
   $origins = '["https://casestudy-tech-dev-2e03d0.web.app","https://casestudy-tech-dev-2e03d0.firebaseapp.com","<channel origin>"]'
   terraform -chdir=infra/session-grading plan "-out=bench-origin.tfplan" "-var=session_image=$session" "-var=grading_image=$hello" "-var=inject_state_signing_key=true" "-var=speech_bench_enabled=true" "-var=inject_deepgram_api_key=true" "-var=allowed_origins=$origins"
   terraform -chdir=infra/session-grading apply bench-origin.tfplan
   ```

   Expect `1 to change, 0 to destroy`, with only the session service's allowed origins changing.

   Sign-in from the channel needs two more lists, found on 2026-12-06:
   - **Accounts allowed origins.** After sign-in, the app calls `GET /v1/access` on the accounts
     service, which has its own CORS list. Plan `infra/accounts` with the same origins, the live
     accounts image and `session_service_url`. Expect only `CST_ALLOWED_ORIGINS` to change.
   - **The web OAuth client's authorized JavaScript origins** (Cloud console → APIs & Services →
     Credentials). Google sign-in refuses an origin that isn't listed. It's console only, so the
     owner does it. Firebase Auth authorized domains don't need it: the server exchange uses a
     fixed `requestUri`.

   PowerShell 5.1 strips the quotes from a JSON list passed with `-var=`. Pass the list in a
   `.tfvars.json` file with `-var-file` instead.

3. Build the physical-device dev build with `EXPO_PUBLIC_SPEECH_BENCH=1`, following
   `apps/student` dev-build instructions.

## O8. Clean up after O7

```powershell
terraform -chdir=infra/session-grading plan "-out=bench-off.tfplan" "-var=session_image=$session" "-var=grading_image=$hello" "-var=inject_state_signing_key=true"
terraform -chdir=infra/session-grading apply bench-off.tfplan
firebase.cmd hosting:channel:delete speech-bench --project casestudy-tech-dev-2e03d0 --force
```

Also plan and apply `infra/accounts` with the default `allowed_origins` (expect `1 to change`, only
`CST_ALLOWED_ORIGINS`), and remove the channel origin from the web OAuth client's JavaScript origins
in the console.

Expect `1 to change, 0 to destroy` in each module. The session service drops `CST_SPEECH_BENCH*`,
`CST_DEEPGRAM_API_KEY` and the channel origin. The imported secret, the role and the APIs stay. PR-B
removes `"speechBench": true` from `infra/environments/development.json`, and its `staging` deploy
removes the bench routes from the gateway. Until that deploy runs, the gateway routes there but the
session service answers not-found.

Finally, confirm in the Deepgram console that the key has no further usage, and revoke it if the
decision is Google.
