# Verification: #104 accounts IAM and web sign-in replay protection

2026-12-19, commit acfc5b1 plus the QA test file `services/accounts/tests/test_deletion_job.py` (uncommitted when checked).
Nothing was run against the live project. Google, Identity Platform and the Firebase admin API were local stubs.

| Issue criterion | Local evidence | Command | Result |
|---|---|---|---|
| 1. The role loses `firebaseauth.users.update`, the reason for `datastore.entities.update` is documented, live flows pass | `transport-secrets.test.mjs` checks both permissions; the reason is in `infra/accounts/main.tf`. API tests show it never disables a user | `node --test infra/transport-secrets.test.mjs`; `uv run pytest` | Files PASS. **Plan and live flows not proven** |
| 2. A live test shows the worker disables the user and revokes tokens | `test_deletion_job.py`. QA also ran the real job process against the Firestore emulator: disable, revoke, erase, delete, complete, in that order. A failure at disable, revoke or delete kept the marker, and the next run finished | `uv run pytest` | Local PASS. **Live not proven** |
| 3. The job has no binding to the sign-in key | Same infra test; the job started with `CST_PROJECT_ID` as its only setting | as above | Files PASS. **Live binding not proven** |
| 4. Only the deployer reads the state bucket; no plan files remain | Owner steps in `docs/runbooks/accounts-iam-rollout.md` | none | **Not met yet**: four old `.tfplan` files are still under `infra/` on this workstation |
| 5. A web credential exchange without the matching nonce is rejected | `test_google_credential.py`, `test_firebase.py`, `test_accounts.py`, `sign-in-card.test.tsx`, `e2e/e2e/104-nonce.spec.ts`, `screenshots/sign-in.png`. QA sent 51 bad requests through the real route: 400 for a bad shape, 401 otherwise, and no provider call | `uv run pytest`; `npx jest`; `npx playwright test 104-nonce` | PASS |

Other spec rules: every secret reference is a numbered version (infra test, PASS). A marker that is not `completed` is never purged
(`test_store_emulator.py`, PASS). With a marker, every route refuses the account except health and a repeat deletion request (PASS).

**Suites.** Accounts: 797 passed, 38 skipped; ruff and mypy clean. Firestore emulator: 35 passed. Infra: 8 passed. App: the 51 test files
that touch sign-in, 1278 passed, 2 skipped; lint and typecheck clean. Browser: 2 passed. The full app suite was left to CI.

**Do the tests catch a broken rule?** Yes for each one asked: nonce check skipped, API disable restored, purge rule removed, job accessor
restored, `latest` in either module, nonce reused. `test_deletion_job.py` closes four gaps: the job skipping the disable, not
revoking tokens, completing too early, and starting with the API's settings. Three gaps remained, closed since (below): the job's accessor added as a second Terraform
resource, the browser's one-use guard removed, and the nonce written to the console.

## Fixed after QA

**A double click can turn a good sign-in into an error (low to medium).** If Google returns two credentials for one value and gives the second
to the newest callback, the page sends it with the new value. The service refuses it, and the sign-in in progress is dropped. The
student sees "We couldn't sign you in" and can try again. The build before #104 signed in. This was reproduced with a stub; whether Google's real
script does it is unknown. Now the page ignores a credential while a sign-in is in progress (`SignInPanel.tsx`), with a test that failed
before the fix. New tests also cover the other three gaps: the one-use guard, the nonce in the console, and a second grant on the secret.

## Not proven

- That Google and Identity Platform accept the one-time value, or that Google's real button redraws after each attempt.
- Any Terraform plan or apply, live IAM, the pinned numbers against the live secrets, or the state bucket.
- iOS and Android sign-in on a device. Their credential shape was synthetic.
