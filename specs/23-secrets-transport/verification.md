# Verification: #23 keep secrets server-side and enforce encrypted transport

Run on 2026-12-18 at `afdc2e3` plus the QA test below. Every result was reproduced here, not copied from
the build log. The live checks are read-only and send no credential.

| ID | Proof | Command | Result | Evidence |
|---|---|---|---|---|
| AC1 | Plain HTTP on the gateway, the web app and the accounts service; the app refuses a non-HTTPS API address | `python infra/accounts/check_gateway.py`; `curl http://<host>/health`; `npx jest tests/transport.test.ts` in `apps/student` | PASS | Gateway 302 and web app 301, both to HTTPS on the same host. Accounts service 403 (see "Not proven"). The same from `curl`. 106 app tests pass |
| AC2 | gitleaks over history, tree and exports; the client check over source and exports; both are CI steps | `scripts/ci/run-gitleaks.sh git\|dir`; `python scripts/ci/check_client_vendor_free.py` | PASS | No leaks: 139 commits (9.63 MB), tree 11.89 MB, exports 7.87 MB. Client check clean over 225 files. `ci.yml` runs all of them on each PR and each push to `dev`; a passing run on GitHub also scanned 139 commits |
| AC3 | Every server key is read from Secret Manager, and none is in the client | `node --test infra/transport-secrets.test.mjs`; the client check; a search for the three setting names | PASS (by construction) | 3 key settings in 4 places, all `secret_key_ref`. The names appear in 0 of 247 client source and bundle files. No live rotation was run |
| R1 | A random fake key written over real strings in copies of the real Android and iOS bundles, and compiled with the project's own `hermesc` | gitleaks, then the client check, on each copy | PASS | Packed key: gitleaks exit 0 with all 3.15 MB scanned, client check exit 1 "Google API key". Control, the same key in quotes: gitleaks exit 1 `gcp-api-key`. OAuth secret and access token: same gap, same catch. Neither tool printed a key |
| R2 | Mutations in a scratch copy of `infra/` | `node --test transport-secrets.test.mjs` after each | PASS | Each key setting made inline (4 of 4), an `http://` URL in each of 3 Terraform files and the gateway, `schemes` widened or removed, a secret version declared, and a new inline `_TOKEN` setting: all fail. The unchanged copy passes |
| R3 | The live check, its unit tests, and mutations | `check_gateway.py`; `python -m unittest scripts/ci/tests/test_accounts_infra_scripts.py` | PASS | Accepting any redirect, or a 200, fails the tests |
| R4 | The runbook covers all three keys; the script sends the requested key id and writes a new version of the same secret | same unittest file (`RotationTest`, added by QA) | PASS (offline) | Before the added test, nothing proved `--key-id` reached the request. Ignoring the id, or accepting any id, now fails. A refused id contacts nothing |
| R5 | Provider refusal and network failure, at DEBUG level | `uv run --frozen pytest -q` in `services/accounts` | PASS | Logging the key, or the request body, fails both cases |

## Suites

| Command | Result |
|---|---|
| `npm run test:static` in `infra` | 12 passed |
| `python -m unittest discover -s scripts/ci/tests` | 457 passed (455 before the 2 QA tests) |
| `uv run --frozen pytest -q` in `services/accounts` | 702 passed, 37 skipped |
| `ruff check .` and `mypy .` in `services/accounts` | clean, 24 source files |
| `python scripts/ci/check_synthetic_fixtures.py` | passed |

## Not proven

- **A live key rotation.** It changes the deployed environment, so it is the owner's and was not run.
- **Plain HTTP to the private service with a credential.** It answers 403 over HTTPS too, so the 403 shows
  that access is refused without a credential, not that the transport is refused. Sending a real token in
  the clear to find out would be wrong.
- **The new rules in CI.** The branch is not pushed. They sit inside steps that already run.
- **Cloud configuration against Terraform.** The static test reads files, not the live services.

## Key layouts the bundle checks do not catch

Neither scanner finds these in a bundle:

- A key in the same string literal as a non-ASCII character. Hermes stores that string as UTF-16.
  Confirmed with `hermesc`.
- A key split across strings that end up far apart, reversed, in base64, or hex-escaped in web JavaScript.
- A key with no fixed shape, such as Deepgram's hex. The host, SDK and public-variable rules are the
  cover, as the script says.
- Any file under `dist/web/assets/node_modules`, which both tools skip. It holds 25 images and fonts today.

## Local scan on Windows

Git for Windows converts `.docx` to text in a diff. When that fails, `git log` stops, and gitleaks still
exits 0 after scanning only 134 of 139 commits. Set `GIT_ATTR_NOSYSTEM=1` for a full local scan.
GitHub's Linux runner is not affected.
