# Verification: 120-deploy-hardening (PR 1 of 3)

QA, 2026-12-20, on the uncommitted `feature/120-deploy-hardening` tree after devops' review fixes
(`git diff` sha256 `AE4CBF89…9365` before and after every check). Offline only: no credentials, no
`terraform plan`/`apply`, no cloud API call. Docker daemon was down, so no `docker build` ran.

Result key: **PASS** = proven here. **LIVE(owner)** = only the owner's apply and staging deploy can
prove it (runbook `docs/runbooks/ci-deploy.md`, "Deploy hardening (#120)"). **PR2** = `.github/`.
**PR3** = `.claude/settings.json`.

## Acceptance criteria

| AC | Evidence | Command | Result |
|---|---|---|---|
| AC1 no predefined API Gateway role | `cstDeployGateway` holds exactly the 6 permissions and is the bound role; no `roles/apigateway.*` in any module (`test_gateway_role_holds_exactly_what_the_gateway_step_calls`, `test_no_module_grants_a_predefined_api_gateway_role`). Mutation `apigateway_admin` turns both red | `python -m unittest discover -s scripts/ci/tests`; `mutation_check.py --in-place` | **PASS** (static) |
| AC1 deploy with a new gateway config still passes its health check | Needs the role applied and a staging deploy | owner | **LIVE(owner)** |
| AC2 outside image refused | Policy shape: exactly the 3 allow-list patterns, literal project ID, `ALWAYS_DENY` + `ENFORCED_BLOCK_AND_AUDIT_LOG`, `use_default = true` on accounts, session, grading and the deletion job; no other Cloud Run resource. Mutations `drop_use_default`, `use_default_false`, `allow_whole_project`, `dry_run` all caught | unittest; mutation check | Static shape **PASS**; refusal **LIVE(owner)** |
| AC2 runtime identity outside the named accounts refused | `act_as` is per runtime account in `infra/ci-deploy/main.tf` (read). **No invariant test locks it**: probe `project_wide_act_as` survives (see Gaps) | read + probe | **LIVE(owner)**; static lock missing |
| AC3 deploy identity can't make a service invoker-public | Citation branch: `cstDeploy` has no `setIamPolicy` anywhere in `infra/ci-deploy` (`test_cst_deploy_cannot_turn_off_the_invoker_check`, `test_no_deploy_role_can_change_iam_delete_or_create_beyond_an_api_config`); the Cloud Run doc citation is in `infra/ci-deploy/main.tf` and `infra/org-policy/main.tf`. Mutation `set_iam_policy` turns both red. Constraint module `infra/org-policy` validates; probe `invoker_not_enforced` caught | unittest; mutation check; `terraform validate` | **PASS** (citation branch); constraint read-back **LIVE(owner)** |
| AC4 service base images digest-pinned | All 4 `FROM` lines (accounts 1, session 1, grading 2) are `python:3.12-slim@sha256:d348…0c14`. Docker Hub registry: `python:3.12-slim` currently resolves to exactly that digest (OCI index; body sha256 matches; linux/amd64 + arm64 among 8 platforms). Mutations `digest_drift`, `accounts_unpinned` caught | unittest; registry API (anonymous) | **PASS** |
| AC4 grading `uv` hash-pinned (R9) | The 3 hashes are PyPI's for `uv 0.12.5` (x86_64 manylinux_2_17, aarch64 manylinux_2_17, aarch64 manylinux_2_28). `pip download --require-hashes` resolves for x86_64 and aarch64; a wrong hash is refused. Probe `uv_unhashed` caught | PyPI JSON; `pip download` | **PASS** |
| AC4 Dependabot watches the images; deploy scans before push | Not in this PR | — | **PR2** |
| AC5 `accounts` and `practice` refuse a re-pushed tag | `docker_config { immutable_tags = true }` on both (`test_both_image_repositories_have_immutable_tags`); probe `mutable_accounts_tags` caught | unittest | Static **PASS**; refusal **LIVE(owner)** |
| AC6 deny rules in `.claude/settings.json` | Not in this PR | — | **PR3** |

## Requirements without their own AC

| Req | Evidence | Result |
|---|---|---|
| R3 constraints | `run.allowedBinaryAuthorizationPolicies` = `["default"]`, `run.managed.requireInvokerIam` enforced, `orgpolicy` API; provider `billing_project` + `user_project_override`. Validates | Static **PASS**; acceptance by a no-Organization project **LIVE(owner)** |
| R9 `cst-build` writer on `practice` removed | No `google_artifact_registry_repository_iam*` and no `cst-build` in `infra/session-grading` (`test_only_cst_deploy_writes_the_practice_repository`); README row removed | **PASS** |
| R9 alerts | `alert_email` has no default, no literal address, 3 metrics, every policy notifies the channel (3 `GuardrailAlertsTest` tests). Filter field paths are unconfirmed until they fire (plan) | Static **PASS**; firing **LIVE(owner)** |
| Hello placeholder digest | `us-docker.pkg.dev/cloudrun/container/hello:latest` resolves today to `sha256:44bf…c8f6`, the allow-listed digest (anonymous registry read) | **PASS** |

## Commands and results

| Command | Result |
|---|---|
| `terraform -chdir=infra/<m> fmt -check` for accounts, ci-deploy, session-grading, org-policy | 4/4 exit 0 |
| `terraform -chdir=infra/<m> init -backend=false` then `validate` (same 4) | 4/4 "The configuration is valid." |
| `terraform -chdir=infra/session-grading test` (mock provider) | 23 passed, 0 failed |
| `python -m unittest discover -s scripts/ci/tests` | 511 tests OK (21 are the #120 invariants) |
| `python -m unittest discover -s infra/session-grading -p "test_*.py"` | 45 OK |
| `infra`: `node --test` rules, grading-records rules, data-audit, transport-secrets (Firestore emulator) | 29 pass, 0 fail |
| `services/grading`: `uv run pytest tests/test_image_contents.py` | 3 passed |
| `services/accounts`: `uv run pytest tests/test_body_logging_off.py` | 18 passed |
| `services/session`: `uv run pytest tests/test_qa_persona_harness.py -k "ocker or image"` | 1 passed |
| Full suites: accounts / session / grading `uv run pytest` | 797 / 2765 / 847 passed, 0 failed |
| `python specs/120-deploy-hardening/e2e/mutation_check.py --in-place` | 4/4 mutations CAUGHT, each file restored (sha256 unchanged), `git diff --stat` identical before and after |
| `mutation_check.py --probes` (temporary mirror) | 7/11 caught, 4 survived (below) |
| `docker build` ×3 | Not run: Docker daemon down |
| `infra/accounts/test_web_routes.py` | Not run: needs pytest + Playwright and an exported student app; unrelated to #120 |

## Mutation check (required four, in place)

| Mutation | Failing tests |
|---|---|
| `roles/apigateway.admin` bound to `cst-deploy` again | `test_gateway_role_holds_exactly_what_the_gateway_step_calls`, `test_no_module_grants_a_predefined_api_gateway_role` |
| `run.services.setIamPolicy` added to `cstDeploy` | `test_cst_deploy_cannot_turn_off_the_invoker_check`, `test_no_deploy_role_can_change_iam_delete_or_create_beyond_an_api_config` |
| session's `binary_authorization { use_default = true }` removed | `test_every_service_and_the_job_enforce_the_project_policy` (an ERROR from `str.index`, not an assertion message) |
| session `FROM` digest changed by one character | `test_every_service_image_keeps_its_tag_and_pins_one_base_digest` |

## Gaps found (probes that survived)

1. **`test_terraform_never_ignores_a_cleared_binary_authorization_setting` is hollow**
   (`scripts/ci/tests/test_deploy_hardening_invariants.py:214`). The regex `ignore_changes\s*=\s*\[([^\]]*)\]`
   stops at the first `]`, which is the `[0` in `template[0]`, so every Cloud Run `ignore_changes` list is
   cut to `template[0` and never inspected. Adding `binary_authorization` to accounts' list stays green.
   Today no `ignore_changes` contains it (checked by grep), so the code is right and the guard is not.
   Fix: capture up to the closing `]` of the list (for example match `ignore_changes\s*=\s*\[(.*?)\]\s*(?:\}|\n)`
   or strip `\[\d+\]` indexes before matching).
2. **R4 not locked**: a project-level `roles/iam.serviceAccountUser` for `cst-deploy` stays green. Suggest an
   invariant that `roles/iam.serviceAccountUser` appears only in `google_service_account_iam_member`.
3. **Repository role not locked**: `roles/artifactregistry.repoAdmin` on `practice` for `cst-deploy` stays
   green. repoAdmin could switch `immutable_tags` off or delete tags (AC5). Suggest asserting both
   `cst-deploy` repository bindings are exactly `roles/artifactregistry.writer`.
4. `global_policy_evaluation_mode = "ENABLE"` stays green. Low impact (it only exempts Google's GKE
   system images).

## Other notes

- `ruff check` passes on the invariant test. `ruff format --check` would reformat it, as it would 19 of the
  sibling files in `scripts/ci/tests`; CI lints only `services/*`. `mypy --strict` reports 29
  `attr-defined` errors from `setUpClass` class attributes; mypy is not run on `scripts/ci` in CI.
- The Firestore emulator was already listening on 8085 (an orphan, parent gone, started 18:25), so the
  node suite ran against it with `FIRESTORE_EMULATOR_HOST` instead of `emulators:exec`. It was left running.

## Demo

`specs/120-deploy-hardening/demo/120-deploy-hardening.gif` (14.9 s, 3.2 MB, 1280 px) and `.webm`.
Script: `specs/120-deploy-hardening/e2e/e2e/120-deploy-hardening.spec.ts` (3 tests, all passing): offline
`terraform validate` on the 4 modules, the 21 invariants passing, and the `apigateway_admin` mutation
caught on a temporary mirror. No cloud call. Not published.

## Lead follow-up to QA's FAILURES (2026-12-20)

- The hollow `ignore_changes` test is fixed. A bracket-depth reader (`_ignored_lists`) now reads past `template[0]`; the test asserts that a Cloud Run list was actually read, and a sample test proves the reader.
- Coverage gaps closed: `test_project_level_grants_to_cst_deploy_are_only_its_custom_roles` (R4), `test_cst_deploy_only_writes_the_image_repositories` (AC5) and `test_global_policy_evaluation_stays_off`.
- `mutation_check.py --probes`: all 11 probes caught, none survived. Each file is restored with its sha256 unchanged. Invariant suite: 25 tests OK.
