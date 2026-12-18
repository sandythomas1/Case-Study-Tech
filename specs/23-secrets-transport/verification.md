# Verification: #23 keep secrets server-side and enforce encrypted transport

Run on 2026-12-18 at `afdc2e3`, then everything the review fixes changed was run again at `f3481f4`, and
the two static suites and the history scan at `258a058`, with the QA tests below. Every result was
reproduced here, not copied from the build log. The live checks are read-only and send no credential.

| ID | Proof | Command | Result | Evidence |
|---|---|---|---|---|
| AC1 | Plain HTTP on the gateway, the web app and the three private services; the app refuses a non-HTTPS API address | `python infra/accounts/check_gateway.py`; `npx jest tests/transport.test.ts` in `apps/student` | PASS | Gateway 302 and web app 301, both to HTTPS on the same host. Accounts, session and grading answer 403 without a credential (see "Not proven"). 106 app tests pass (run at `afdc2e3`; the app has not changed) |
| AC2 | gitleaks over history, tree and exports; the client check over source and exports; both are CI steps | `scripts/ci/run-gitleaks.sh git\|dir`; `python scripts/ci/check_client_vendor_free.py` | PASS | No leaks: 141 commits, the tracked tree and the exports (7.87 MB). Client check clean over 250 files, so the wider rules raise no false positive on the real exports. `ci.yml` runs all of them on each PR and each push to `dev`; a passing run on GitHub before this change scanned all 139 commits of its base |
| AC3 | Every server key is read from Secret Manager, and none is in the client | `node --test infra/transport-secrets.test.mjs`; the client check; a search for the three setting names | PASS (by construction) | 3 key settings in 4 places, all `secret_key_ref`. The names appear in 0 of 247 client source and bundle files. No live rotation was run |
| R1 | A random fake key written over real strings in copies of the real Android and iOS bundles, and compiled with the project's own `hermesc` | gitleaks, then the client check, on each copy | PASS | Packed key: gitleaks exit 0 with all 3.15 MB scanned, client check exit 1 "Google API key". Control, the same key in quotes: gitleaks exit 1 `gcp-api-key`. OAuth secret and access token: same gap, same catch. UTF-16 strings (including one compiled by `hermesc`) and files under `assets/node_modules` are now caught too. Removing either rule fails the tests. Neither tool printed a key |
| R2 | Mutations in a scratch copy of `infra/` | `node --test transport-secrets.test.mjs` after each | PASS | All fail: each key setting made inline (4 of 4); a key-like map entry in four spellings (bare or quoted, `=` or `:`); an `http://` URL in 3 Terraform files and the gateway; `HTTP://` in the gateway; `schemes` widened or removed; a secret version declared; `.key_string` read; a `.tf.json` file. A pinned version passes in both modules, as #104 needs |
| R3 | The live check, its unit tests, and mutations | `check_gateway.py`; `python -m unittest scripts/ci/tests/test_accounts_infra_scripts.py` | PASS | Five hosts checked. Accepting any redirect, a 200, or a 403 from a public host fails the tests. QA added the test that a 403 stops the live check unless the service is private |
| R4 | The runbook covers all three keys; the script sends the requested key id and writes a new version of the same secret | same unittest file (`RotationTest`, added by QA) | PASS (offline) | Before the added test, nothing proved `--key-id` reached the request. Ignoring the id, accepting any id, or restoring a default now fails. A refused or missing id contacts nothing |
| R5 | Provider refusal and network failure, at DEBUG level | `uv run --frozen pytest -q` in `services/accounts` | PASS | Logging the key, or the request body, or lowering the `httpcore` log level, fails both cases |
| R6 | The wrapper's exit code with stubbed and real scans, and mutations | `python -m unittest scripts/ci/tests/test_run_gitleaks.py`; `run-gitleaks.sh` on scratch folders | PASS | Clean scan 0, real leak 1, logged error 2. A real history scan cut short by a broken converter exits 2. A `tee` that fails, or drops its output, never turns a leak into a pass. QA added the `tee` test. Removing the error check, `pipefail`, the exit code or the `tee` status fails the tests |

## Suites

| Command | Result |
|---|---|
| `npm run test:static` in `infra` | 13 passed |
| `python -m unittest discover -s scripts/ci/tests` | 464 passed (462 at `258a058`, plus 2 QA tests) |
| `uv run --frozen pytest -q` in `services/accounts` | 702 passed, 37 skipped |
| `ruff check .` and `mypy .` in `services/accounts` | clean, 24 source files |
| `python scripts/ci/check_synthetic_fixtures.py` | passed |

## Not proven

- **A live key rotation.** It changes the deployed environment, so it is the owner's and was not run.
- **Plain HTTP to the private services with a credential.** The accounts service answers 403 over HTTPS
  too, so a 403 shows that access is refused without a credential, not that the transport is
  refused. Sending a real token in the clear to find out would be wrong.
- **The new rules in CI.** The branch is not pushed. They sit inside steps that already run.
- **Cloud configuration against Terraform.** The static test reads files, not the live services.

## Key layouts the bundle checks do not catch

Neither scanner finds these in a bundle:

- A key split across strings that end up far apart, reversed, in base64, or hex-escaped in web JavaScript.
- A key with no fixed shape, such as Deepgram's hex. The host, SDK and public-variable rules are the
  cover, as the script says.

## Open observation

In one planting run on Windows, `run-gitleaks.sh` returned 2 instead of 1 for a real leak. The output was
not kept. The same folder then returned 1 in 88 of 88 runs, so the cause is unconfirmed. The likely one: the Lead edited the script for a few seconds for a mutation test at about that time. Either code fails CI.
