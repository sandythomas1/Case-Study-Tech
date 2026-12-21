"""Invariants of the #120 deploy hardening (stdlib unittest only).

The Terraform and Dockerfile text can't prove the live project's state, which the owner's apply and
the live checks in docs/runbooks/ci-deploy.md prove. These tests fail if a change widens the deploy
identity's roles, drops Binary Authorization from a service or the job, loosens the allow-list,
makes the accounts tags mutable again, unpins the accounts base image, or teaches the deploy
workflow a flag that turns a guardrail off. They read files only (threat model T1, T8, T9).

Run from the repository root: python -m unittest discover -s scripts/ci/tests
"""

from __future__ import annotations

import re
import unittest
from pathlib import Path

_ROOT = Path(__file__).resolve().parents[3]
_INFRA = _ROOT / "infra"
_CI_DEPLOY = _INFRA / "ci-deploy" / "main.tf"
_ALERTS = _INFRA / "ci-deploy" / "alerts.tf"
_ACCOUNTS = _INFRA / "accounts" / "main.tf"
_SESSION_GRADING = _INFRA / "session-grading" / "main.tf"
_ORG_POLICY = _INFRA / "org-policy" / "main.tf"
_WORKFLOW = _ROOT / ".github" / "workflows" / "deploy.yml"
_DOCKERFILES = [_ROOT / "services" / name / "Dockerfile" for name in ("accounts", "session", "grading")]
_PYTHON_BASE = re.compile(r"^python:3\.12-slim@sha256:[0-9a-f]{64}$")

_GATEWAY_PERMISSIONS = [
    "apigateway.apiconfigs.create",
    "apigateway.apiconfigs.get",
    "apigateway.apis.get",
    "apigateway.gateways.get",
    "apigateway.gateways.update",
    "apigateway.operations.get",
]
_ALLOWED_IMAGES = [
    "us-central1-docker.pkg.dev/casestudy-tech-dev-2e03d0/accounts/**",
    "us-central1-docker.pkg.dev/casestudy-tech-dev-2e03d0/practice/**",
    "us-docker.pkg.dev/cloudrun/container/hello@sha256:"
    "44bfcbb0d45a7e7354093bf16c66c8c3bc955151b5c7c6f52e1c19f008c4c8f6",
]
_BANNED_DEPLOY_FLAGS = [
    "--clear-binary-authorization",
    "--no-binary-authorization",
    "--binary-authorization",
    "--breakglass",
    "--no-invoker-iam-check",
    "--allow-unauthenticated",
]


def _uncommented(text: str) -> str:
    """Terraform text without `#` comments. The modules use `#` comments only."""
    return "\n".join(line.split("#", 1)[0] for line in text.splitlines())


def _terraform(path: Path) -> str:
    return _uncommented(path.read_text(encoding="utf-8"))


def _block(text: str, start: int) -> str:
    """The body of the block that opens at the first `{` at or after `start`."""
    open_at = text.index("{", start)
    depth = 0
    for index in range(open_at, len(text)):
        if text[index] == "{":
            depth += 1
        elif text[index] == "}":
            depth -= 1
            if depth == 0:
                return text[open_at : index + 1]
    raise AssertionError("unbalanced braces in Terraform")


def _bracketed(text: str, start: int) -> str:
    """The list that opens at the first `[` at or after `start`, nested brackets included."""
    open_at = text.index("[", start)
    depth = 0
    for index in range(open_at, len(text)):
        if text[index] == "[":
            depth += 1
        elif text[index] == "]":
            depth -= 1
            if depth == 0:
                return text[open_at : index + 1]
    raise AssertionError("unbalanced brackets in Terraform")


def _ignored_lists(text: str) -> list[str]:
    """Every `ignore_changes = [...]` list, read to its matching `]` (`template[0]` included)."""
    return [_bracketed(text, match.end()) for match in re.finditer(r"ignore_changes\s*=\s*", text)]


def _resource(text: str, kind: str, name: str) -> str:
    match = re.search(rf'resource\s+"{kind}"\s+"{name}"\s*\{{', text)
    assert match is not None, f"{kind}.{name} is missing"
    return _block(text, match.start())


def _permissions(role_body: str) -> list[str]:
    match = re.search(r"permissions\s*=\s*\[(.*?)\]", role_body, re.S)
    assert match is not None, "the role lists no permissions"
    return re.findall(r'"([^"]+)"', match.group(1))


def _forbidden_permissions(permissions: list[str]) -> list[str]:
    """Permissions a deploy role must never hold (threat model T9, L1)."""
    def forbidden(permission: str) -> bool:
        verb = permission.rsplit(".", 1)[-1]
        changes_iam_or_deletes = verb in {"setIamPolicy", "delete"}
        creates_more = verb == "create" and permission != "apigateway.apiconfigs.create"
        other_service = permission.startswith(("iam.", "servicemanagement.", "serviceusage.", "binaryauthorization."))
        return changes_iam_or_deletes or creates_more or other_service

    return [permission for permission in permissions if forbidden(permission)]


def _all_terraform() -> list[tuple[str, str]]:
    files = sorted(path for path in _INFRA.rglob("*.tf") if ".terraform" not in path.parts and "node_modules" not in path.parts)
    return [(path.relative_to(_ROOT).as_posix(), _terraform(path)) for path in files]


class DeployRolesTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.terraform = _terraform(_CI_DEPLOY)

    def test_gateway_role_holds_exactly_what_the_gateway_step_calls(self) -> None:
        role = _resource(self.terraform, "google_project_iam_custom_role", "gateway")
        self.assertRegex(role, r'role_id\s*=\s*"cstDeployGateway"')
        self.assertEqual(sorted(_permissions(role)), _GATEWAY_PERMISSIONS)
        binding = _resource(self.terraform, "google_project_iam_member", "gateway")
        self.assertRegex(binding, r"role\s*=\s*google_project_iam_custom_role\.gateway\.name")

    def test_no_deploy_role_can_change_iam_delete_or_create_beyond_an_api_config(self) -> None:
        for name in ("deploy", "gateway"):
            with self.subTest(role=name):
                role = _resource(self.terraform, "google_project_iam_custom_role", name)
                self.assertEqual(_forbidden_permissions(_permissions(role)), [])

    def test_cst_deploy_cannot_turn_off_the_invoker_check(self) -> None:
        # AC3 fallback: turning off the invoker IAM check needs run.services.setIamPolicy.
        self.assertNotIn("setIamPolicy", self.terraform)

    def test_project_level_grants_to_cst_deploy_are_only_its_custom_roles(self) -> None:
        # R4: actAs (roles/iam.serviceAccountUser) is bound per runtime account, never project-wide.
        bindings = re.findall(r'resource\s+"google_project_iam_member"\s+"([a-z_]+)"', self.terraform)
        self.assertEqual(sorted(bindings), ["deploy", "gateway"])
        for name in bindings:
            with self.subTest(binding=name):
                body = _resource(self.terraform, "google_project_iam_member", name)
                self.assertRegex(body, r"role\s*=\s*google_project_iam_custom_role\.[a-z_]+\.name")
        act_as = _resource(self.terraform, "google_service_account_iam_member", "act_as")
        self.assertRegex(act_as, r'role\s*=\s*"roles/iam\.serviceAccountUser"')

    def test_cst_deploy_only_writes_the_image_repositories(self) -> None:
        # AC5: repoAdmin could turn immutable tags off or delete tags.
        for name in ("accounts", "practice"):
            with self.subTest(repository=name):
                body = _resource(self.terraform, "google_artifact_registry_repository_iam_member", name)
                self.assertRegex(body, r'role\s*=\s*"roles/artifactregistry\.writer"')
        self.assertEqual(
            len(re.findall(r'resource\s+"google_artifact_registry_repository_iam_member"', self.terraform)), 2
        )

    def test_no_module_grants_a_predefined_api_gateway_role(self) -> None:
        for path, text in _all_terraform():
            with self.subTest(path=path):
                self.assertNotRegex(text, r'"roles/apigateway\.[A-Za-z_]+"')

    def test_the_forbidden_check_catches_what_it_looks_for(self) -> None:
        sample = [
            "apigateway.apiconfigs.create",
            "apigateway.gateways.create",
            "apigateway.apiconfigs.delete",
            "run.services.setIamPolicy",
            "servicemanagement.services.get",
            "run.services.update",
        ]
        self.assertEqual(
            _forbidden_permissions(sample),
            [
                "apigateway.gateways.create",
                "apigateway.apiconfigs.delete",
                "run.services.setIamPolicy",
                "servicemanagement.services.get",
            ],
        )


class BinaryAuthorizationTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.accounts = _terraform(_ACCOUNTS)
        cls.session_grading = _terraform(_SESSION_GRADING)

    def test_the_policy_admits_exactly_the_two_repositories_and_the_pinned_placeholder(self) -> None:
        policy = _resource(self.accounts, "google_binary_authorization_policy", "project")
        patterns = re.findall(r'name_pattern\s*=\s*"([^"]+)"', policy)
        self.assertEqual(patterns, _ALLOWED_IMAGES)
        for pattern in patterns:
            with self.subTest(pattern=pattern):
                self.assertNotIn("var.", pattern)
                self.assertNotIn("${", pattern)

    def test_every_other_image_is_refused_and_enforced(self) -> None:
        policy = _resource(self.accounts, "google_binary_authorization_policy", "project")
        rule = _block(policy, policy.index("default_admission_rule"))
        self.assertRegex(rule, r'evaluation_mode\s*=\s*"ALWAYS_DENY"')
        self.assertRegex(rule, r'enforcement_mode\s*=\s*"ENFORCED_BLOCK_AND_AUDIT_LOG"')
        self.assertNotIn("cluster_admission_rules", policy)
        self.assertEqual(
            len(re.findall(r'resource\s+"google_binary_authorization_policy"', "\n".join(t for _, t in _all_terraform()))),
            1,
        )

    def test_the_binary_authorization_api_is_enabled(self) -> None:
        self.assertIn('"binaryauthorization.googleapis.com"', self.accounts)

    def test_every_service_and_the_job_enforce_the_project_policy(self) -> None:
        resources = [
            (self.accounts, "google_cloud_run_v2_service", "accounts"),
            (self.accounts, "google_cloud_run_v2_job", "deletion"),
            (self.session_grading, "google_cloud_run_v2_service", "grading"),
            (self.session_grading, "google_cloud_run_v2_service", "session"),
        ]
        for text, kind, name in resources:
            with self.subTest(resource=f"{kind}.{name}"):
                body = _resource(text, kind, name)
                setting = _block(body, body.index("binary_authorization"))
                self.assertRegex(setting, r"use_default\s*=\s*true")
                self.assertNotIn("breakglass", setting)
                self.assertNotRegex(setting, r"\bpolicy\s*=")

    def test_no_cloud_run_resource_escapes_the_list_above(self) -> None:
        found = sorted(
            f"{kind}.{name}"
            for _, text in _all_terraform()
            for kind, name in re.findall(r'resource\s+"(google_cloud_run_v2_(?:service|job))"\s+"([a-z_]+)"', text)
        )
        self.assertEqual(
            found,
            [
                "google_cloud_run_v2_job.deletion",
                "google_cloud_run_v2_service.accounts",
                "google_cloud_run_v2_service.grading",
                "google_cloud_run_v2_service.session",
            ],
        )

    def test_terraform_never_ignores_a_cleared_binary_authorization_setting(self) -> None:
        lists = [(path, ignored) for path, text in _all_terraform() for ignored in _ignored_lists(text)]
        self.assertTrue(any("template" in ignored for _, ignored in lists), "no Cloud Run ignore_changes list was read")
        for path, ignored in lists:
            with self.subTest(path=path):
                self.assertNotIn("binary_authorization", ignored)

    def test_the_ignore_changes_reader_sees_past_an_index(self) -> None:
        sample = "lifecycle {\n  ignore_changes = [template[0].containers[0].image, binary_authorization]\n}"
        self.assertIn("binary_authorization", _ignored_lists(sample)[0])

    def test_global_policy_evaluation_stays_off(self) -> None:
        # ENABLE only exempts Google's GKE system images; Cloud Run never needs it (threat model T8).
        policy = _resource(self.accounts, "google_binary_authorization_policy", "project")
        self.assertRegex(policy, r'global_policy_evaluation_mode\s*=\s*"DISABLE"')


class ProjectConstraintsTest(unittest.TestCase):
    def test_the_constraints_require_the_default_policy_and_invoker_iam(self) -> None:
        text = _terraform(_ORG_POLICY)
        binauthz = _resource(text, "google_org_policy_policy", "binary_authorization")
        self.assertIn('policies/run.allowedBinaryAuthorizationPolicies"', binauthz)
        self.assertRegex(binauthz, r'allowed_values\s*=\s*\["default"\]')
        invoker = _resource(text, "google_org_policy_policy", "invoker_iam")
        self.assertIn('policies/run.managed.requireInvokerIam"', invoker)
        self.assertRegex(invoker, r'enforce\s*=\s*"TRUE"')
        self.assertIn('"orgpolicy.googleapis.com"', text)


def _bases(dockerfile: Path) -> list[str]:
    """The image each FROM line names, skipping `FROM <earlier stage>`."""
    return [
        line.split()[1]
        for line in dockerfile.read_text(encoding="utf-8").splitlines()
        if line.split()[:1] == ["FROM"]
    ]


class ImageSupplyChainTest(unittest.TestCase):
    def test_both_image_repositories_have_immutable_tags(self) -> None:
        for text, name in ((_terraform(_ACCOUNTS), "accounts"), (_terraform(_SESSION_GRADING), "practice")):
            with self.subTest(repository=name):
                repository = _resource(text, "google_artifact_registry_repository", name)
                self.assertRegex(_block(repository, repository.index("docker_config")), r"immutable_tags\s*=\s*true")

    def test_only_cst_deploy_writes_the_practice_repository(self) -> None:
        # #171 S3 / #120: CI is the only session and grading builder, so cst-build lost its writer.
        session_grading = _terraform(_SESSION_GRADING)
        self.assertNotIn("google_artifact_registry_repository_iam", session_grading)
        self.assertNotIn("cst-build", session_grading)

    def test_every_service_image_keeps_its_tag_and_pins_one_base_digest(self) -> None:
        # The tag stays so Dependabot can follow it; the digest is what Docker pulls.
        bases = {dockerfile.parent.name: _bases(dockerfile) for dockerfile in _DOCKERFILES}
        self.assertEqual({name: len(found) for name, found in bases.items()}, {"accounts": 1, "session": 1, "grading": 2})
        every_base = [base for found in bases.values() for base in found]
        for base in every_base:
            with self.subTest(base=base):
                self.assertRegex(base, _PYTHON_BASE)
        self.assertEqual(len(set(every_base)), 1, "the services pin different python:3.12-slim digests")

    def test_grading_installs_uv_by_hash_only(self) -> None:
        dockerfile = (_ROOT / "services" / "grading" / "Dockerfile").read_text(encoding="utf-8")
        self.assertRegex(dockerfile, r'"uv==0\.12\.5(?: --hash=sha256:[0-9a-f]{64})+"')
        self.assertIn("pip install --no-cache-dir --require-hashes --only-binary=:all: --no-deps -r", dockerfile)
        self.assertNotRegex(dockerfile, r"pip install --no-cache-dir uv==")

    def test_the_pin_check_catches_what_it_looks_for(self) -> None:
        self.assertRegex("python:3.12-slim@sha256:" + "a" * 64, _PYTHON_BASE)
        for unpinned in ("python:3.12-slim", "python@sha256:" + "a" * 64, "python:3.12-slim@sha256:abc"):
            with self.subTest(base=unpinned):
                self.assertNotRegex(unpinned, _PYTHON_BASE)


class GuardrailAlertsTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.raw = _ALERTS.read_text(encoding="utf-8")
        cls.text = _uncommented(cls.raw)

    def test_the_alert_address_is_a_variable_with_no_default(self) -> None:
        variable = _block(self.text, self.text.index('variable "alert_email"'))
        self.assertNotRegex(variable, r"\bdefault\s*=")
        self.assertRegex(self.text, r"email_address\s*=\s*var\.alert_email")
        # No literal address anywhere in the module, only service-account emails built from the ID.
        addresses = re.findall(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}", self.raw)
        self.assertEqual([a for a in addresses if not a.endswith(".iam.gserviceaccount.com")], [])

    def test_the_three_alerts_watch_what_the_owner_chose(self) -> None:
        self.assertEqual(
            re.findall(r"metric\s*=\s*\"([a-z_]+)\"", self.text),
            ["deploy_binary_authorization_not_kept", "cloud_run_breakglass", "gateway_config_wrong_backend_identity"],
        )
        self.assertIn("binaryAuthorization.useDefault=true", self.text)
        self.assertIn('run.googleapis.com/binary-authorization\\"=\\"default\\"', self.text)
        self.assertIn('\\"breakglass\\"', self.text)
        self.assertIn("protoPayload.request.apiConfig.gatewayServiceAccount", self.text)
        self.assertIn("protoPayload.request.apiConfig.gatewayConfig.backendConfig.googleServiceAccount", self.text)
        self.assertIn("NOT (operation.last=true AND NOT operation.first=true)", self.text)
        self.assertNotIn('"NOT operation.last=true"', self.text)
        self.assertIn("local.gateway_identity", self.text)
        self.assertIn("principalEmail=", self.text)

    def test_every_alert_notifies_the_owner(self) -> None:
        policy = _resource(self.text, "google_monitoring_alert_policy", "guardrail")
        self.assertIn("for_each     = local.guardrail_alerts", policy)
        self.assertRegex(policy, r"notification_channels\s*=\s*\[google_monitoring_notification_channel\.owner\.id\]")
        metric = _resource(self.text, "google_logging_metric", "guardrail")
        self.assertIn("for_each = local.guardrail_alerts", metric)


class DeployWorkflowGuardrailFlagsTest(unittest.TestCase):
    def test_the_deploy_never_turns_a_guardrail_off(self) -> None:
        workflow = "\n".join(line.split(" #", 1)[0] for line in _WORKFLOW.read_text(encoding="utf-8").splitlines())
        for flag in _BANNED_DEPLOY_FLAGS:
            with self.subTest(flag=flag):
                self.assertNotIn(flag, workflow)


if __name__ == "__main__":
    unittest.main()
