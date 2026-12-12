# Verification: Grading image in CI (#204)

Date 2026-12-12 · branch `feature/204-grading-image-ci` (uncommitted, base 929e4b4) · QA-verified, offline.
This state includes the Lead's "option B" change after the security review: `gradingImage` stays the pinned
placeholder in `infra/environments/development.json` until the owner's S12 apply, then a one-line follow-up PR
flips it to `"built"`. No Terraform apply, no cloud call, nothing committed.

## Requirements and acceptance criteria

| Item | Test(s) or evidence | Command | Result | Evidence |
|---|---|---|---|---|
| R1 build from repo root, tag over every copied path, reuse, digest pin, callee first | `test_deploy_workflow_invariants.py`: `test_grading_is_built_from_the_repository_root_with_its_own_dockerfile`, `test_grading_tag_covers_the_dockerfile_and_every_path_it_copies`, `test_grading_rolls_before_session`; tag probe below | `python -m unittest discover -s scripts/ci/tests` | PASS | 445 tests OK. Tag probe: 21/21 changes to copied paths gave a new tag, 7/7 changes outside the image kept it. Mutations M1, M2, M5, M6 are each caught by a failing test. |
| R2 validator accepts only `"built"` or the pinned placeholder; development.json | `test_deploy_config.py` (13 tests); validator probe below | `python -m unittest scripts/ci/tests/test_deploy_config.py -v` | PASS | 54 probe cases (both fields), 0 mismatches. `"Built"`, unpinned `hello:latest`, a hand-pinned `practice/grading` or `practice/session` digest, a tag instead of a digest, sha512, `"built\n…"` injection and a missing field are all rejected. development.json holds the placeholder (option B) and validates. |
| R3 S12 closed: `cst-grading` holds no `datastore.*`; role kept, DISABLED, no `entities.create` | `tests/grading_identity.tftest.hcl` (2 runs); `test_grading_identity_terraform.py` (4 tests) | `terraform -chdir=infra/session-grading test`; `python -m unittest discover -s infra/session-grading -p "test_*.py"` | PASS | 22/22 terraform runs, 44 Python tests OK. Mutations M7 (binding re-added), M8 (`entities.create` back), M9 (stage not DISABLED) each fail `terraform test`. Neither the grading code nor the session modules it copies use Firestore. |
| R4 runbooks give the order: S12 apply, then the flip, then G5/G8 | Read `docs/runbooks/session-grading-deploy.md` (S12 gate), `ci-deploy.md`, `infra/session-grading/README.md` | `git diff docs/runbooks infra/session-grading/README.md` | PASS (doc review) | The S12 gate says: apply S12 with the expected plan (1 change, 1 destroy), check 10, then the follow-up PR sets `gradingImage` to `"built"`, then G5 and G8, then 6.3. The validator text matches the code. |
| R5 health check verifies the image this deploy chose | `test_grading_rolls_the_built_image_only_when_the_config_says_built` | `python -m unittest scripts/ci/tests/test_deploy_workflow_invariants.py -v` | PASS | The rollout and the health check both read `steps.images.outputs.grading_rollout` (2 uses). Mutations M3 (health check reads the config) and M4/M4b (wrong branch output) each fail. |
| AC1 a CI run builds and rolls the grading image to dev | Offline: R1, R2, R5 evidence above | n/a | PENDING LIVE | Built and pushed by this PR's first `staging` deploy. Rolled after the owner's S12 apply and the flip PR. |
| AC2 non-session caller gets 403; session's call succeeds | Offline: #68 invoker IAM unchanged; `terraform test` 22/22 | n/a | PENDING LIVE | G5 and G8 (runbook 6.2) run on the real image after the flip. |
| AC3 a synthetic session ended on staging shows a written report | Offline: grading suite 802 passed, including `tests/test_image_contents.py` (3 passed) | `uv run --frozen pytest` (services/grading) | PENDING LIVE | Needs the flip, G5/G8, then live grading on (6.3, owner). |

## Suite runs (rerun after option B)

| Check (from `.github/workflows/ci.yml`) | Command | Result |
|---|---|---|
| Synthetic-fixture job, unit tests | `python -m unittest discover -s scripts/ci/tests` | 445 OK |
| Synthetic-fixture job, tracked files | `python scripts/ci/check_synthetic_fixtures.py` | passed, 1395 tracked files |
| Infra static | `npm run test:static` (infra) | 7 pass, 0 fail |
| Python (grading) | `uv run --frozen pytest`, `ruff check .`, `mypy .` | 802 passed; ruff clean; mypy 37 files clean |
| Workflow lint | pinned zizmor 1.32.0, CI flags | no findings (1 suppressed, the same on base 929e4b4) |
| Infra Python tests | `python -m unittest discover -s infra/session-grading -p "test_*.py"` | 44 OK |
| Terraform | `fmt -check -recursive`, `validate` (session-grading, ci-deploy), `test` (session-grading) | clean, valid, 22 passed 0 failed |
| Not run | gitleaks (not installed); local `docker build` (Docker daemon not running) | The image-contents test stands in for the build |

## Adversarial probes (scratch clone, nothing left behind)

- **Tag sensitivity.** The exact tag lines were cut from the workflow and run in a scratch clone at 929e4b4.
  Editing any of the 15 listed paths changed the tag: each file, two files inside each copied directory,
  and a new file in each copied directory (21 cases). Editing paths outside the image kept the tag (7
  cases): `services/grading/README.md`, a grading test, `cst_session/main.py`,
  `cst_session/scenarios/prompts.py`, `check_synthetic_fixtures.py`, `deploy.yml`, `rubric/README.md`. The
  same tree on another branch gives the same tag.
- **Invariant tests catch drift.** In the scratch clone with this branch's files: a new `COPY` missing
  from `grading_sources` (M1), dropping `uv.lock` from the list (M2), the health check reading the config
  (M3), either rollout branch writing the wrong output (M4, M4b), a non-root context (M5), and grading
  rolling after session (M6) each fail `test_deploy_workflow_invariants.py`.
- **Validator.** Probed through `deploy_config.parse` and the real CLI. See R2.

## Observations (non-blocking)

- Every placeholder digest under `us-docker.pkg.dev/cloudrun/container/hello` is accepted, not only the
  pinned one. That is unchanged from before #204.
- `M8` and `M9` are caught only by `terraform test`, not by the static Python test. `ci.yml` runs neither
  `terraform test` nor the `infra/session-grading` Python tests (the infra job runs `npm run test:static`
  only), so S12 drift is caught only locally and by the owner's plan review.

## Demo

`demo/204-grading-image-ci.gif` (4.4 MB, 1280 px, 27.8 s) and `demo/204-grading-image-ci.webm`, recorded by
`demo-recording.py` from real runs: the validator accepts the committed placeholder and `"built"`; it
rejects `"Built"`, an unpinned image and hand-pinned practice digests; the validator unit tests; the four
grading workflow invariants; `terraform test` (grading_identity runs, 22 passed) and the static IAM test.
Frames checked: captions match, outcomes visible, no token, no local path. Not published.
