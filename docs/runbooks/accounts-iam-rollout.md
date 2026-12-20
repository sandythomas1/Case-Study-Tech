# Rolling out the accounts access change (#104)

One-time owner steps. No agent runs them. Project `casestudy-tech-dev-2e03d0`, region `us-central1`.
Commands run from the repository root in PowerShell.

**Not yet rehearsed:** none of this has run against the live project. Stop at the first step whose result
differs from what is written here.

## Order

The order matters because each half refuses the other's old version:

- The new accounts image refuses a web sign-in that carries no one-time value, and the old image refuses one
  that does. **Web sign-in is down between step 2 and step 3**, so do them together, with the web build ready.
- The old deletion job can't start without the sign-in key. Apply Terraform only after the new job image is live.

## 1. Build the web app first

First write down the image the accounts service runs now. A rollback needs it:

```powershell
gcloud.cmd run services describe accounts --region=us-central1 --project=casestudy-tech-dev-2e03d0 --format="value(spec.template.spec.containers[0].image)"
```

Then, from the commit you will promote:

```powershell
cd apps/student; npm ci; npm run export:web; cd ../..
python scripts/ci/check_client_vendor_free.py apps/student/dist/web
```

## 2. Promote the services

Merge `dev` into `staging` ([ci-deploy.md](ci-deploy.md)). Wait for the Deploy run to end healthy, then
check that the service and the job name the same new digest:

```powershell
$where = @("--region=us-central1", "--project=casestudy-tech-dev-2e03d0")
gcloud.cmd run services describe accounts @where --format="value(spec.template.spec.containers[0].image)"
gcloud.cmd run jobs describe account-deletion @where --format="value(spec.template.spec.template.spec.containers[0].image)"
```

## 3. Deploy the web app and sign in

```powershell
firebase.cmd deploy --only hosting --project casestudy-tech-dev-2e03d0
```

Sign in on the web app. **This is the first proof that Google and Identity Platform accept the one-time
value.** If it fails, go to [Rollback](#rollback). Then sign in on iOS or Android, which send no value until #248.

## 4. Apply Terraform

First check the numbers this change pins. For each key, the pinned number must be `ENABLED` and the newest:
**1** for `accounts-identity-api-key`, **2** for `session-state-signing-key`. If either isn't, stop and correct the
number in a reviewed PR. A wrong one stops the service from starting, or puts an old key back in use.

```powershell
gcloud.cmd secrets versions list accounts-identity-api-key --project=casestudy-tech-dev-2e03d0
gcloud.cmd secrets versions list session-state-signing-key --project=casestudy-tech-dev-2e03d0
```

Apply just after an hourly deletion run, so no run starts halfway through. Pass the live values: a plan
without `admin_uid` clears the admin.

```powershell
$env:GOOGLE_OAUTH_ACCESS_TOKEN = (gcloud.cmd auth print-access-token --project=casestudy-tech-dev-2e03d0 --quiet) -join ''
$env:USER_PROJECT_OVERRIDE = "true"; $env:GOOGLE_BILLING_PROJECT = "casestudy-tech-dev-2e03d0"
$image = gcloud.cmd run services describe accounts @where --format="value(spec.template.spec.containers[0].image)"
$sessionUrl = gcloud.cmd run services describe session @where --format="value(status.url)"
terraform -chdir=infra/accounts plan "-var=image=$image" "-var=session_service_url=$sessionUrl" "-var=admin_uid=YOUR_ADMIN_UID" "-out=accounts-iam.tfplan"
```

The plan should contain only these, and nothing else may be created, replaced or destroyed:

| Resource | Change |
|---|---|
| `google_project_iam_custom_role.accounts` | loses `firebaseauth.users.update`; new description |
| `google_cloud_run_v2_service.accounts` | `CST_IDENTITY_API_KEY` version `latest` → `1`; the admin UID too, if it was never applied |
| `google_cloud_run_v2_job.deletion` | loses `CST_IDENTITY_API_KEY` and `CST_REQUEST_URI` |
| `google_secret_manager_secret_iam_member.runtime["deletion"]` | destroyed |

```powershell
terraform -chdir=infra/accounts apply accounts-iam.tfplan
Remove-Item infra/accounts/accounts-iam.tfplan
```

Then the session service. This is the command while live grading is on and the Deepgram key and score records
are off, as in [session-grading-deploy.md](session-grading-deploy.md) 6.3:

```powershell
$session = gcloud.cmd run services describe session @where --format="value(spec.template.spec.containers[0].image)"
$grading = gcloud.cmd run services describe grading @where --format="value(spec.template.spec.containers[0].image)"
terraform -chdir=infra/session-grading plan "-out=pin.tfplan" "-var=session_image=$session" "-var=grading_image=$grading" "-var=inject_state_signing_key=true" "-var=live_grading_enabled=true"
```

Expect one change: on `session`, `CST_STATE_SIGNING_KEY` goes from `latest` to `2`. That is the version in use, so no
session ends. **If the plan removes or adds any setting, stop**: a flag differs from what is live. Never add a
flag only to match this page. Then:

```powershell
terraform -chdir=infra/session-grading apply pin.tfplan
Remove-Item infra/session-grading/pin.tfplan
```

## 5. Check it

1. Sign in on the web, open a screen that needs access, and approve or deny one request as the admin.
2. Request deletion of a synthetic account. The API must answer 202 and then refuse that account.
3. After the next hourly run, the job has succeeded and the account is gone from Identity Platform. The job disables,
   revokes and deletes in one pass, so the end state is all you can see live. `test_deletion_job.py` proves the order.

   ```powershell
   gcloud.cmd run jobs executions list --job=account-deletion @where --limit=2
   ```

4. The sign-in key lists only the accounts service:

   ```powershell
   gcloud.cmd secrets get-iam-policy accounts-identity-api-key --project=casestudy-tech-dev-2e03d0
   ```

## Rollback

- **Accounts service:** roll the web app back first, then the service. Sign-in is down in between.
  1. In the Firebase console, open **Hosting**, find the release before this one and choose **Rollback**.
  2. Find the newest revision that runs the image you wrote down in step 1, and send it all traffic. Don't just take the
     previous revision: the apply in step 4 makes a second one with the new image.

     ```powershell
     gcloud.cmd run revisions list --service=accounts @where --sort-by="~metadata.creationTimestamp" --limit=10 --format="table(metadata.name,spec.containers[0].image)"
     gcloud.cmd run services update-traffic accounts "--to-revisions=OLD_REVISION=100" @where
     ```

  To stay rolled back, follow "Make it stick" in [ci-deploy.md](ci-deploy.md#make-it-stick).
- **Deletion job, after step 4:** revert the Terraform change and apply it first, then set the old image.
  Without the key the old image can't start, and deletions stop. Access stays refused by the marker meanwhile.

## The Terraform state bucket

The state holds the sign-in key, and so does every older version of it. Terraform does not manage this
bucket, so these are manual steps.

A new bucket starts with Google's default bindings for the project's owners, editors and viewers.

1. Give yourself direct access and check that Terraform still works. Your project role also grants access, so the plan
   alone doesn't prove the new binding: look for it in the list that step 2 prints.

   ```powershell
   $bucket = "gs://casestudy-tech-dev-2e03d0-tfstate"
   gcloud.cmd storage buckets add-iam-policy-binding $bucket --member="user:YOUR_ACCOUNT" --role=roles/storage.objectAdmin
   terraform -chdir=infra/accounts plan "-var=image=$image" "-var=session_service_url=$sessionUrl" "-var=admin_uid=YOUR_ADMIN_UID"
   ```

2. Remove every `projectEditor:` and `projectViewer:` binding that this prints. Keep `projectOwner:`:

   ```powershell
   gcloud.cmd storage buckets get-iam-policy $bucket --format=json
   gcloud.cmd storage buckets remove-iam-policy-binding $bucket --member="projectEditor:casestudy-tech-dev-2e03d0" --role=ROLE_FROM_THE_LIST
   gcloud.cmd storage buckets remove-iam-policy-binding $bucket --member="projectViewer:casestudy-tech-dev-2e03d0" --role=ROLE_FROM_THE_LIST
   ```

3. Step 2 doesn't cover roles granted on the project or above it, which can reach any bucket. List them, and run
   `gcloud.cmd iam roles describe ROLE` on any you don't know:

   ```powershell
   gcloud.cmd projects get-ancestors-iam-policy casestudy-tech-dev-2e03d0 --format=json
   ```

   Look for any role that includes `storage.objects.get`, `storage.buckets.setIamPolicy` or
   `resourcemanager.projects.setIamPolicy`: basic roles such as Reader, Viewer or Editor, Storage and Cloud
   Build roles, and Google's own service agents. Replace or remove what nothing needs. Record the service agents as accepted
   exceptions. Don't write the live list in this public repository.

4. Check the bucket itself: uniform access and public access prevention are on, and there are no managed folders,
   which can carry their own access.

   ```powershell
   gcloud.cmd storage buckets describe $bucket --format="yaml(uniform_bucket_level_access,public_access_prevention)"
   gcloud.cmd storage managed-folders list $bucket
   ```

5. Delete old plan files, which can hold the key too:

   ```powershell
   Remove-Item infra/*/*.tfplan
   ```
