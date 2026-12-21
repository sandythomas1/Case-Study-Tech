"""Invariants of .github/workflows/deploy.yml and infra/ci-deploy that #105's AC2 and AC3 rely on
(stdlib unittest only).

GitHub settings and Google Cloud IAM cannot be checked offline, but the files that configure them
can. These tests fail if a change gives a job other than the development deploy an OIDC token,
drops the production approval gate, adds a stored credential, adds another trigger, or lets the
workflow and the Workload Identity provider disagree on the branch or environment.

Run from the repository root: python -m unittest discover -s scripts/ci/tests
"""

from __future__ import annotations

import json
import re
import unittest
from pathlib import Path

_ROOT = Path(__file__).resolve().parents[3]
_WORKFLOW = _ROOT / ".github" / "workflows" / "deploy.yml"
_CI_DEPLOY = _ROOT / "infra" / "ci-deploy" / "main.tf"
_ENVIRONMENT = _ROOT / "infra" / "environments" / "development.json"
_GRADING_DOCKERFILE = _ROOT / "services" / "grading" / "Dockerfile"


def _lines(path: Path) -> list[str]:
    return path.read_text(encoding="utf-8").splitlines()


def _dockerfile_context_sources(path: Path) -> list[str]:
    """The build-context paths a Dockerfile's COPY/ADD lines read (not COPY --from=<stage>)."""
    instructions = path.read_text(encoding="utf-8").replace("\\\n", " ").splitlines()
    sources: list[str] = []
    for line in instructions:
        words = line.split()
        if not words or words[0].upper() not in {"COPY", "ADD"}:
            continue
        arguments = words[1:]
        if any(word.startswith("--from") for word in arguments):
            continue
        paths = [word for word in arguments if not word.startswith("--")]
        # The JSON form would need its own parser; fail instead of reading it wrong.
        assert paths and not paths[0].startswith("["), f"unparsed instruction: {line}"
        sources += paths[:-1]
    return sources


def _bash_array(text: str, name: str) -> list[str]:
    """The words of a multi-line bash array assignment `name=( ... )`."""
    match = re.search(rf"(?ms)^\s*{name}=\(\s*$(.*?)^\s*\)\s*$", text)
    assert match is not None, f"{name}=( ... ) is missing"
    return match.group(1).split()


def _top_level_block(lines: list[str], key: str) -> list[str]:
    """The lines under a column-0 YAML key, up to the next column-0 key."""
    start = lines.index(f"{key}:")
    block: list[str] = []
    for line in lines[start + 1 :]:
        if line and not line[0].isspace() and not line.startswith("#"):
            break
        block.append(line)
    return block


def _jobs(lines: list[str]) -> dict[str, str]:
    """Each job's body text, keyed by job ID (two-space indented keys under `jobs:`)."""
    jobs: dict[str, list[str]] = {}
    current: str | None = None
    for line in _top_level_block(lines, "jobs"):
        match = re.fullmatch(r"  ([A-Za-z0-9_-]+):\s*", line)
        if match:
            current = match.group(1)
            jobs[current] = []
        elif current is not None:
            jobs[current].append(line)
    return {name: "\n".join(body) for name, body in jobs.items()}


def _uncommented(text: str) -> str:
    return "\n".join(line.split(" #", 1)[0] for line in text.splitlines())


class WorkflowInvariantsTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.lines = _lines(_WORKFLOW)
        cls.text = "\n".join(cls.lines)
        cls.jobs = _jobs(cls.lines)

    def test_has_exactly_the_scan_development_and_production_jobs(self) -> None:
        self.assertEqual(set(self.jobs), {"scan", "development", "production"})

    def test_only_pushes_to_staging_and_main_start_a_deploy(self) -> None:
        trigger = "\n".join(_top_level_block(self.lines, "on"))
        self.assertRegex(trigger, r"(?m)^  push:\s*$")
        self.assertRegex(trigger, r"(?m)^    branches: \[staging, main\]\s*$")
        for event in (
            "workflow_dispatch",
            "workflow_call",
            "workflow_run",
            "pull_request",
            "pull_request_target",
            "schedule",
            "repository_dispatch",
            "tags",
        ):
            self.assertNotRegex(trigger, rf"\b{event}\b", event)

    def test_workflow_token_defaults_to_read_only(self) -> None:
        permissions = "\n".join(_top_level_block(self.lines, "permissions"))
        self.assertEqual(permissions.strip(), "contents: read")

    def test_a_started_deploy_is_never_cancelled(self) -> None:
        concurrency = "\n".join(_top_level_block(self.lines, "concurrency"))
        self.assertRegex(concurrency, r"(?m)^  cancel-in-progress: false\s*$")

    def test_production_waits_for_the_production_environment(self) -> None:
        production = _uncommented(self.jobs["production"])
        self.assertRegex(production, r"(?m)^    environment: production\s*$")
        self.assertRegex(production, r"(?m)^    if: github\.ref == 'refs/heads/main'\s*$")

    def test_production_has_no_way_to_reach_google_cloud(self) -> None:
        production = _uncommented(self.jobs["production"])
        self.assertNotIn("id-token", production)
        self.assertNotIn("google-github-actions/auth", production)
        self.assertNotIn("gcloud", production)

    def test_development_runs_only_on_staging_in_the_development_environment(self) -> None:
        development = _uncommented(self.jobs["development"])
        self.assertRegex(development, r"(?m)^    environment: development\s*$")
        self.assertRegex(development, r"(?m)^    if: github\.ref == 'refs/heads/staging'\s*$")
        self.assertRegex(development, r"(?m)^      id-token: write\s*$")

    def test_no_stored_credential_is_read(self) -> None:
        workflow = _uncommented(self.text)
        self.assertNotRegex(workflow, r"\bsecrets\.")
        self.assertNotIn("credentials_json", workflow)
        self.assertNotIn("GOOGLE_APPLICATION_CREDENTIALS", workflow)
        self.assertNotIn("GOOGLE_CREDENTIALS", workflow)

    def test_auth_uses_workload_identity_from_the_validated_config(self) -> None:
        development = _uncommented(self.jobs["development"])
        self.assertEqual(development.count("google-github-actions/auth@"), 1)
        self.assertRegex(
            development,
            r"workload_identity_provider: \$\{\{ steps\.config\.outputs\.wif_provider \}\}",
        )
        self.assertRegex(
            development,
            r"service_account: \$\{\{ steps\.config\.outputs\.deploy_service_account \}\}",
        )
        # The config is validated before the job signs in.
        self.assertLess(
            development.index("scripts/ci/deploy/deploy_config.py"),
            development.index("google-github-actions/auth@"),
        )

    def test_every_rollout_returns_traffic_to_the_newest_revision(self) -> None:
        # The runbook's rollback test relies on the next deploy undoing a pinned rollback.
        self.assertIn('update-traffic "$name" --to-latest', self.jobs["development"])

    def test_gateway_backends_come_from_the_live_services(self) -> None:
        development = _uncommented(self.jobs["development"])
        self.assertIn('if [ "$accounts_url" != "$ACCOUNTS_URL" ]; then', development)
        self.assertIn('--accounts-url "$accounts_url" --session-url "$session_url"', development)
        self.assertNotIn('--accounts-url "$ACCOUNTS_URL"', development)

    def test_speech_bench_routes_follow_the_development_file_only(self) -> None:
        # #20 T2: the gateway emits the bench paths only when this file sets speechBench.
        development = _uncommented(self.jobs["development"])
        self.assertIn("--environment infra/environments/development.json", development)
        self.assertNotIn("--environment", _uncommented(self.jobs["production"]))


    def test_session_image_is_built_from_its_source_into_the_practice_repository(self) -> None:
        # #171 AC1: built like accounts, tagged by the source tree. Built in the scan job (#120).
        scan = _uncommented(self.jobs["scan"])
        self.assertIn('build_image session services/session "$SESSION_REPOSITORY"', scan)
        self.assertIn("SESSION_REPOSITORY: ${{ steps.config.outputs.session_repository }}", scan)
        self.assertIn('tree="$(git rev-parse "HEAD:$source")"', scan)

    def test_session_rolls_only_what_the_rollout_decision_chose(self) -> None:
        # #171 AC4: the decision keeps the signing key off the placeholder, so nothing may
        # bypass it and roll the configured target directly.
        development = _uncommented(self.jobs["development"])
        self.assertLess(
            development.index("scripts/ci/deploy/session_rollout.py"),
            development.index('roll_service session "$SESSION_IMAGE"'),
        )
        self.assertEqual(development.count("SESSION_IMAGE: ${{ steps.session.outputs.image }}"), 2)
        # The target feeds only the two rollout decisions, never an update directly.
        self.assertEqual(development.count("steps.config.outputs.session_image"), 2)
        self.assertIn("  TARGET: ${{ steps.config.outputs.session_image }}", development)
        self.assertIn("SESSION_TARGET: ${{ steps.config.outputs.session_image }}", development)
        self.assertEqual(development.count('roll_service session "$SESSION_IMAGE"'), 1)

    def test_a_waiting_session_is_never_updated(self) -> None:
        # Security review (TOCTOU): `wait` changes no image, so a deploy can't overwrite the
        # owner's step 3a revision with a stale snapshot.
        development = _uncommented(self.jobs["development"])
        branch = development[development.index('if [ "$SESSION_ACTION" = "wait" ]; then') :]
        wait_branch = branch[: branch.index("else")]
        self.assertNotIn("roll_service", wait_branch)
        self.assertNotIn("--image", wait_branch)
        self.assertIn("update-traffic session --to-latest", wait_branch)

    def test_session_is_decided_again_on_a_fresh_read_right_before_its_update(self) -> None:
        development = _uncommented(self.jobs["development"])
        roll = development.index('roll_service session "$SESSION_IMAGE"')
        fresh = development.rindex("gcloud run services describe session", 0, roll)
        recheck = development.rindex("scripts/ci/deploy/session_rollout.py", 0, roll)
        stop = development.rindex('if [ "$recheck" != "$(printf \'action=roll\\nimage=%s\' "$SESSION_IMAGE")" ]; then', 0, roll)
        self.assertLess(fresh, recheck)
        self.assertLess(recheck, stop)
        self.assertIn("exit 1", development[stop:roll])

    def test_grading_is_built_from_the_repository_root_with_its_own_dockerfile(self) -> None:
        # #204 R1: the context is the repo root and Dockerfile.dockerignore (BuildKit) is the allowlist.
        # Built in the scan job (#120); the deploy job builds nothing.
        scan = _uncommented(self.jobs["scan"])
        self.assertEqual(scan.count("publish_image grading "), 1)
        self.assertIn(
            'publish_image grading "$GRADING_REPOSITORY" "$grading_tag" --file services/grading/Dockerfile .',
            scan,
        )
        self.assertIn("GRADING_REPOSITORY: ${{ steps.config.outputs.grading_repository }}", scan)
        self.assertIn("DOCKER_BUILDKIT: '1'", scan)
        self.assertIn('docker build --pull --tag "$tagged" "$@"', scan)
        self.assertNotIn("docker build", _uncommented(self.jobs["development"]))

    def test_grading_tag_covers_the_dockerfile_and_every_path_it_copies(self) -> None:
        # #204 R1: a change in any copied path must build a new image, so a COPY added to the
        # Dockerfile without a matching entry here fails CI instead of reusing a stale image.
        development = _uncommented(self.jobs["scan"])
        tagged = _bash_array(development, "grading_sources")
        copied = _dockerfile_context_sources(_GRADING_DOCKERFILE)
        self.assertTrue(copied)
        self.assertEqual(
            tagged,
            ["services/grading/Dockerfile", "services/grading/Dockerfile.dockerignore", *copied],
        )
        for path in tagged:
            with self.subTest(path=path):
                self.assertTrue((_ROOT / path).exists(), path)
        self.assertIn('for path in "${grading_sources[@]}"; do', development)
        self.assertIn('object="$(git rev-parse --verify "HEAD:$path")"', development)
        self.assertIn(
            'grading_tag="src-$(printf \'%s\' "$manifest" | sha256sum | cut -c1-64)"', development
        )

    def test_grading_rolls_the_built_image_only_when_the_config_says_built(self) -> None:
        # #204 R2 and R5: the rollout and the health check use the same decided image.
        development = _uncommented(self.jobs["development"])
        self.assertEqual(development.count("steps.config.outputs.grading_image"), 1)
        self.assertIn("GRADING_TARGET: ${{ steps.config.outputs.grading_image }}", development)
        self.assertEqual(development.count("GRADING_IMAGE: ${{ steps.images.outputs.grading_rollout }}"), 2)
        decision = development[development.index('if [ "$GRADING_TARGET" = "built" ]; then') :]
        end = re.search(r"(?m)^\s*fi\s*$", decision)
        assert end is not None
        decision = decision[: end.start()]
        built, placeholder = decision.split("else")
        self.assertIn('echo "grading_rollout=$published"', built)
        self.assertIn('echo "grading_rollout=$GRADING_TARGET"', placeholder)
        self.assertIn('--service "grading=$work/grading.json=$GRADING_IMAGE"', development)

    def test_grading_rolls_before_session(self) -> None:
        # Callee first: session calls grading.
        development = _uncommented(self.jobs["development"])
        self.assertEqual(development.count('roll_service grading "$GRADING_IMAGE"'), 1)
        self.assertLess(
            development.index('roll_service grading "$GRADING_IMAGE"'),
            development.index('if [ "$SESSION_ACTION" = "wait" ]; then'),
        )

    def test_the_deploy_never_wires_or_reads_a_secret(self) -> None:
        # The signing key reaches the session service only through the owner's runbook and
        # Terraform, never through CI.
        workflow = _uncommented(self.text)
        for fragment in (
            "--update-secrets",
            "--set-secrets",
            "--clear-secrets",
            "--remove-secrets",
            "--set-env-vars",
            "--update-env-vars",
            "--env-vars-file",
            "gcloud secrets",
            "gcloud run deploy",
            "services replace",
        ):
            self.assertNotIn(fragment, workflow, fragment)


class ProviderMatchesWorkflowTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.terraform = _CI_DEPLOY.read_text(encoding="utf-8")

    def test_provider_accepts_only_staging_in_the_development_environment(self) -> None:
        self.assertRegex(self.terraform, r'(?m)^\s*environment\s*=\s*"development"\s*$')
        self.assertIn("\"assertion.ref == 'refs/heads/staging'\"", self.terraform)
        self.assertIn("\"assertion.environment == '${local.environment}'\"", self.terraform)
        self.assertIn(
            "\"assertion.repository_id == '${var.github_repository_id}'\"", self.terraform
        )

    def test_provider_rejects_reruns_other_events_and_other_workflows(self) -> None:
        self.assertIn("\"assertion.event_name == 'push'\"", self.terraform)
        self.assertIn("\"assertion.run_attempt == '1'\"", self.terraform)
        workflow_ref = re.search(
            r"\"assertion\.job_workflow_ref == '\$\{var\.github_repository\}/"
            r"(\.github/workflows/[A-Za-z0-9_.-]+)@refs/heads/staging'\"",
            self.terraform,
        )
        assert workflow_ref is not None, "job_workflow_ref condition is missing"
        self.assertEqual(_ROOT / workflow_ref.group(1), _WORKFLOW)

    def test_impersonation_is_bound_to_the_environment_subject_only(self) -> None:
        self.assertNotIn("principalSet://", self.terraform)
        self.assertEqual(self.terraform.count('"roles/iam.workloadIdentityUser"'), 1)
        members = re.findall(r'member\s*=\s*"principal://[^"]*"', self.terraform)
        self.assertEqual(len(members), 1)
        self.assertTrue(
            members[0].endswith('/subject/${local.github_subject}"'), members[0]
        )

    def test_subject_uses_githubs_immutable_format(self) -> None:
        # The repository sets use_immutable_subject, so the token's sub is
        # repo:OWNER@OWNER_ID/REPO@REPO_ID:environment:ENV (#124).
        self.assertRegex(
            self.terraform,
            r'github_subject\s*=\s*"repo:\$\{local\.github_owner\}@\$\{var\.github_owner_id\}/'
            r'\$\{local\.github_repo_name\}@\$\{var\.github_repository_id\}'
            r':environment:\$\{local\.environment\}"',
        )

    def test_old_name_based_subject_is_gone(self) -> None:
        # The name-based subject never matches an immutable-format token (run 45109763808).
        self.assertNotRegex(self.terraform, r"subject/repo:\$\{var\.github_repository\}")
        self.assertNotRegex(self.terraform, r"repo:[A-Za-z0-9-]+/[A-Za-z0-9_.-]+:environment:")

    def test_owner_and_repository_ids_are_the_live_ones(self) -> None:
        owner_id = re.search(
            r'variable "github_owner_id" \{\s*type\s*=\s*string\s*default\s*=\s*"([0-9]+)"',
            self.terraform,
        )
        repository_id = re.search(
            r'variable "github_repository_id" \{\s*type\s*=\s*string\s*default\s*=\s*"([0-9]+)"',
            self.terraform,
        )
        assert owner_id and repository_id
        self.assertEqual(owner_id.group(1), "145699956")
        self.assertEqual(repository_id.group(1), "1382155772")

    def test_environment_file_names_what_terraform_creates(self) -> None:
        data = json.loads(_ENVIRONMENT.read_text(encoding="utf-8"))
        pool = re.search(r'workload_identity_pool_id\s*=\s*"([a-z0-9-]+)"', self.terraform)
        provider = re.search(
            r'workload_identity_pool_provider_id\s*=\s*"([a-z0-9-]+)"', self.terraform
        )
        account = re.search(r'account_id\s*=\s*"(cst-deploy)"', self.terraform)
        assert pool and provider and account
        self.assertEqual(
            data["workloadIdentityProvider"],
            f"projects/{data['projectNumber']}/locations/global/workloadIdentityPools/"
            f"{pool.group(1)}/providers/{provider.group(1)}",
        )
        self.assertEqual(
            data["deployServiceAccount"],
            f"{account.group(1)}@{data['projectId']}.iam.gserviceaccount.com",
        )

    def test_deployer_writes_images_to_two_named_repositories_only(self) -> None:
        # #171 R4: repository-scoped writer on accounts and practice; never project-wide.
        bindings = re.findall(
            r'resource "google_artifact_registry_repository_iam_member" "[a-z_]+" \{(.*?)\n\}',
            self.terraform,
            re.S,
        )
        repositories = sorted(re.search(r'repository\s*=\s*"([a-z-]+)"', b).group(1) for b in bindings)  # type: ignore[union-attr]
        self.assertEqual(repositories, ["accounts", "practice"])
        for body in bindings:
            self.assertRegex(body, r'role\s*=\s*"roles/artifactregistry\.writer"')
        self.assertNotRegex(self.terraform, r'"google_project_iam_member"[^{]*\{[^}]*artifactregistry')
        self.assertNotIn("secretmanager", self.terraform)

    def test_no_terraform_module_creates_a_service_account_key(self) -> None:
        for path in sorted((_ROOT / "infra").rglob("*.tf")):
            if ".terraform" in path.parts:
                continue
            with self.subTest(path=path.relative_to(_ROOT).as_posix()):
                self.assertNotIn("google_service_account_key", path.read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()
